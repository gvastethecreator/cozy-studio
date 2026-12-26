import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { atomicWrite, resolveSubscriptionAuthFilePath } from '../../auth/store';
import type { CodeExtensionPermission } from '../../../../../packages/shared/src/extensionApi/manifest';

// The extension trust store (ADR 0016 → Trust and signing): one private file next to the sign-in
// tokens, never in Studio Settings or SQLite, so no settings route or agent can change it.

export interface ExtensionTrustDecision {
  enabled: boolean;
  /** Version and permissions the user approved in the trust dialog. */
  version: string;
  permissions: CodeExtensionPermission[];
  /** Hash of the installed file list at approval; null for a dev source, which skips pinning. */
  filesHash: string | null;
  origin: 'installed' | 'dev';
  approvedAt: string;
  /** The exact provider declarations the user reviewed, including every destination. */
  providerPolicySha256?: string;
  /** The user confirmed this execution-capable policy for this installation. */
  providerApprovalId?: string;
  /** Execution revisions change on each activation or key mutation, independently per provider. */
  providerExecutionIds?: Record<string, string>;
  /** Set only after Studio verifies the corresponding run handover. */
  animationLibraryId?: string;
  spriteAtlasLibraryId?: string;
}

/**
 * Where an installed copy came from, written by Studio after it verified the archive. The source
 * decides whether the copy counts as official (ADR 0016 → Trust and signing).
 */
export interface ExtensionInstallRecord {
  /** Opaque lineage. Updates from the same verified source retain it, reinstalls do not. */
  runOwnerKey?: string;
  /** A verified workflow release available for grouped review (ADR 0019). */
  verifiedWorkflowOffer?: boolean;
  /** The remote source id (`owner/repo`), or `local` for a file the user picked. */
  source: string;
  version: string;
  /** sha256 of the release archive, as the source's release index named it. */
  archiveSha256: string;
  /** Hash of the installed file list right after the install. */
  filesHash: string;
  installedAt: string;
  /** Present only for a verified provider package with valid descriptors. */
  providerPolicySha256?: string;
}

/** The user allowed one extension to start ComfyUI at one detected install (API 1.6.0). */
export interface ComfyLaunchGrantRecord {
  label: string;
  grantedAt: string;
}

/** No secret or hint here. Remains discoverable after disable, upgrade and uninstall. */
export interface ExtensionSecretReceipt {
  approvalId: string;
  providerId: string;
  slot: string;
  source: 'os_store' | 'file';
}
export function sameSecret(
  a: Omit<ExtensionSecretReceipt, 'source'>,
  b: Omit<ExtensionSecretReceipt, 'source'>,
) {
  return a.approvalId === b.approvalId && a.providerId === b.providerId && a.slot === b.slot;
}

export interface ExtensionTrustFile {
  schemaVersion: 1;
  extensions: Record<string, ExtensionTrustDecision>;
  installs: Record<string, ExtensionInstallRecord>;
  providerSecrets: ExtensionSecretReceipt[];
  /** Per extension id, per opaque install id: where `ctx.comfy.start` may run. */
  comfyGrants: Record<string, Record<string, ComfyLaunchGrantRecord>>;
  /** Reserved for remote release signing: Ed25519 publisher keys the user accepted. */
  trustedPublisherKeys: { keyId: string; publicKey: string; acceptedAt: string }[];
}

export class ExtensionTrustError extends Error {}

export interface ExtensionTrustStore {
  read(): ExtensionTrustFile;
  get(id: string): ExtensionTrustDecision | null;
  set(id: string, decision: ExtensionTrustDecision): void;
  /** Turns an extension off, revokes launch grants and keeps its approval history. */
  disable(id: string): void;
  install(id: string): ExtensionInstallRecord | null;
  forgetInstall(id: string): void;
  beginSecretChange(receipt: ExtensionSecretReceipt): void;
  forgetSecret(receipt: ExtensionSecretReceipt): void;
  recordInstall(
    id: string,
    record: ExtensionInstallRecord,
    permissions: readonly CodeExtensionPermission[],
  ): void;
  comfyGrants(id: string): Record<string, ComfyLaunchGrantRecord>;
  grantComfy(id: string, installId: string, record: ComfyLaunchGrantRecord): void;
  /** Without `installId`: every grant of the extension, as on disable. */
  revokeComfy(id: string, installId?: string): void;
}

const EMPTY: ExtensionTrustFile = {
  schemaVersion: 1,
  extensions: {},
  installs: {},
  providerSecrets: [],
  comfyGrants: {},
  trustedPublisherKeys: [],
};

export function resolveExtensionTrustFilePath() {
  return path.join(path.dirname(resolveSubscriptionAuthFilePath()), 'extension-trust.json');
}

export function createExtensionTrustStore(
  filePath: string = resolveExtensionTrustFilePath(),
): ExtensionTrustStore {
  let cached: { version: string; text: string } | null = null;
  /**
   * The text of the file, read again only after it changed. One tool listing asks dozens of times,
   * and on a busy Windows disk each open can hold the event loop for several milliseconds.
   */
  const readText = (fresh: boolean) => {
    const file = statSync(filePath, { bigint: true, throwIfNoEntry: false });
    if (!file) return null;
    const version = `${file.dev}:${file.ino}:${file.size}:${file.mtimeNs}:${file.ctimeNs}`;
    if (!fresh && cached?.version === version) return cached.text;
    const text = readFileSync(filePath, 'utf8');
    // Two writes in one clock tick look the same: keep only the text of a file at rest.
    if (!fresh) cached = Date.now() - Number(file.mtimeMs) > 1000 ? { version, text } : null;
    return text;
  };
  const load = (fresh: boolean): ExtensionTrustFile => {
    const text = readText(fresh);
    if (text === null) return structuredClone(EMPTY);
    const value = JSON.parse(text) as Partial<ExtensionTrustFile>;
    if (
      value.schemaVersion !== 1 ||
      typeof value.extensions !== 'object' ||
      !value.extensions ||
      Array.isArray(value.extensions)
    )
      throw new Error('Unknown trust file.');
    const parsed: ExtensionTrustFile = {
      ...value,
      schemaVersion: 1,
      extensions: value.extensions,
      providerSecrets: Array.isArray(value.providerSecrets)
        ? value.providerSecrets.filter(
            (r) =>
              r &&
              typeof r === 'object' &&
              typeof r.approvalId === 'string' &&
              /^[a-f0-9]{64}$/.test(r.approvalId) &&
              typeof r.providerId === 'string' &&
              /^[a-z0-9.-]+\/[a-z0-9-]+$/.test(r.providerId) &&
              typeof r.slot === 'string' &&
              /^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(r.slot) &&
              (r.source === 'file' || r.source === 'os_store'),
          )
        : [],
      installs:
        typeof value.installs === 'object' && value.installs && !Array.isArray(value.installs)
          ? value.installs
          : {},
      comfyGrants:
        typeof value.comfyGrants === 'object' &&
        value.comfyGrants &&
        !Array.isArray(value.comfyGrants)
          ? value.comfyGrants
          : {},
      trustedPublisherKeys: Array.isArray(value.trustedPublisherKeys)
        ? value.trustedPublisherKeys
        : [],
    };
    // A writer cannot silently discard malformed records during normalization.
    if (
      fresh &&
      ((value.providerSecrets !== undefined &&
        (!Array.isArray(value.providerSecrets) ||
          value.providerSecrets.length !== parsed.providerSecrets.length)) ||
        (value.installs !== undefined && parsed.installs !== value.installs) ||
        (value.comfyGrants !== undefined && parsed.comfyGrants !== value.comfyGrants) ||
        (value.trustedPublisherKeys !== undefined &&
          parsed.trustedPublisherKeys !== value.trustedPublisherKeys))
    )
      throw new Error('Invalid approval records.');
    return parsed;
  };
  const read = () => {
    try {
      return load(false);
    } catch {
      // An unreadable file trusts nothing. Writers refuse to overwrite it.
      return structuredClone(EMPTY);
    }
  };
  const update = (edit: (file: ExtensionTrustFile) => void | false) => {
    // SQLite holds the OS file lock even while the JSON file is replaced.
    // Closing the connection or losing the process releases it. Never unlink this sibling.
    let lock: DatabaseSync | undefined;
    try {
      try {
        mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
        lock = new DatabaseSync(filePath + '.lock');
        lock.exec('PRAGMA busy_timeout = 2000; PRAGMA journal_mode = MEMORY; BEGIN EXCLUSIVE');
      } catch (cause) {
        throw new ExtensionTrustError(
          'Could not lock extension approvals. Nothing changed. Try again.',
          {
            cause,
          },
        );
      }
      let file: ExtensionTrustFile;
      try {
        file = load(true);
      } catch (cause) {
        throw new ExtensionTrustError(
          'Could not read extension approvals. Nothing changed. Check the file and its permissions.',
          { cause },
        );
      }
      if (edit(file) === false) return;
      const contents = JSON.stringify(file, null, 2) + '\n';
      // A Windows reader can briefly deny replacement. Keep the same snapshot and lock.
      for (let attempt = 0; ; attempt++) {
        try {
          atomicWrite(filePath, contents, { requireAtomicReplace: true });
          break;
        } catch (cause) {
          const code = (cause as NodeJS.ErrnoException).code;
          if (
            process.platform !== 'win32' ||
            attempt >= 4 ||
            (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY')
          )
            throw new ExtensionTrustError(
              'Could not save extension approvals. Nothing changed. Try again.',
              { cause },
            );
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * 2 ** attempt);
        }
      }
    } finally {
      cached = null;
      lock?.close();
    }
  };
  return {
    read,
    get: (id) => read().extensions[id] ?? null,
    set(id, decision) {
      update((file) => {
        if (file.extensions[id]?.origin !== decision.origin) delete file.comfyGrants[id];
        file.extensions[id] = decision;
      });
    },
    disable(id) {
      update((file) => {
        const current = file.extensions[id];
        if (!current?.enabled && !file.comfyGrants[id]) return false;
        if (current?.enabled) file.extensions[id] = { ...current, enabled: false };
        delete file.comfyGrants[id];
      });
    },
    install: (id) => read().installs[id] ?? null,
    beginSecretChange(receipt) {
      update((file) => {
        // Invalidate queued work in the same durable write that records the key intent.
        // Even a crash between this write and the OS operation cannot transfer a job.
        const decision = file.extensions[receipt.providerId.split('/')[0]];
        if (
          decision?.enabled &&
          decision.providerApprovalId === receipt.approvalId &&
          decision.providerExecutionIds
        )
          decision.providerExecutionIds[receipt.providerId] = randomBytes(32).toString('hex');
        if (!file.providerSecrets.some((r) => sameSecret(r, receipt)))
          file.providerSecrets.push(receipt);
      });
    },
    forgetSecret(receipt) {
      update((file) => {
        file.providerSecrets = file.providerSecrets.filter((r) => !sameSecret(r, receipt));
      });
    },
    forgetInstall(id) {
      update((file) => {
        delete file.installs[id];
      });
    },
    recordInstall(id, record, permissions) {
      // Read after the async install and update both records in one write. A disable while
      // Studio was checking the new files must win over the previous approval.
      update((file) => {
        const previous = file.installs[id];
        const decision = file.extensions[id];
        // A local archive has no repository identity.
        const sameSource =
          !!previous?.source &&
          previous.source === record.source &&
          (record.source !== 'local' || previous.archiveSha256 === record.archiveSha256);
        if (decision?.enabled) {
          if (
            !sameSource ||
            decision.origin !== 'installed' ||
            previous.version !== decision.version ||
            previous.filesHash !== decision.filesHash ||
            previous.providerPolicySha256 !== decision.providerPolicySha256 ||
            record.providerPolicySha256 !== decision.providerPolicySha256 ||
            (permissions.includes('providers.contribute') &&
              (!record.providerPolicySha256 ||
                !decision.providerApprovalId ||
                !decision.providerExecutionIds))
          ) {
            file.extensions[id] = { ...decision, enabled: false };
            delete file.comfyGrants[id];
          } else if (permissions.every((permission) => decision.permissions.includes(permission))) {
            file.extensions[id] = {
              ...decision,
              version: record.version,
              filesHash: record.filesHash,
            };
          }
        }
        file.installs[id] = {
          ...record,
          runOwnerKey: (sameSource && previous.runOwnerKey) || randomUUID(),
        };
      });
    },
    comfyGrants: (id) => ({ ...read().comfyGrants[id] }),
    grantComfy(id, installId, record) {
      update((file) => {
        file.comfyGrants[id] = { ...file.comfyGrants[id], [installId]: record };
      });
    },
    revokeComfy(id, installId) {
      update((file) => {
        const grants = file.comfyGrants[id];
        if (!grants || (installId !== undefined && !grants[installId])) return false;
        if (installId === undefined) delete file.comfyGrants[id];
        else delete grants[installId];
      });
    },
  };
}
