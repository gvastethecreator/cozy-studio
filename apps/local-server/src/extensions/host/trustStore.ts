import { existsSync, readFileSync } from 'node:fs';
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
}

export interface ExtensionTrustFile {
  schemaVersion: 1;
  extensions: Record<string, ExtensionTrustDecision>;
  /** Reserved for remote release signing: Ed25519 publisher keys the user accepted. */
  trustedPublisherKeys: { keyId: string; publicKey: string; acceptedAt: string }[];
}

export interface ExtensionTrustStore {
  read(): ExtensionTrustFile;
  get(id: string): ExtensionTrustDecision | null;
  set(id: string, decision: ExtensionTrustDecision): void;
  /** Turns an extension off and keeps its approval history. */
  disable(id: string): void;
}

const EMPTY: ExtensionTrustFile = { schemaVersion: 1, extensions: {}, trustedPublisherKeys: [] };

export function resolveExtensionTrustFilePath() {
  return path.join(path.dirname(resolveSubscriptionAuthFilePath()), 'extension-trust.json');
}

export function createExtensionTrustStore(
  filePath: string = resolveExtensionTrustFilePath(),
): ExtensionTrustStore {
  const read = (): ExtensionTrustFile => {
    if (!existsSync(filePath)) return structuredClone(EMPTY);
    try {
      const value = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<ExtensionTrustFile>;
      if (value.schemaVersion !== 1 || typeof value.extensions !== 'object' || !value.extensions)
        return structuredClone(EMPTY);
      return {
        schemaVersion: 1,
        extensions: value.extensions,
        trustedPublisherKeys: Array.isArray(value.trustedPublisherKeys)
          ? value.trustedPublisherKeys
          : [],
      };
    } catch {
      // An unreadable file trusts nothing: every extension stays off until enabled again.
      return structuredClone(EMPTY);
    }
  };
  const write = (file: ExtensionTrustFile) =>
    atomicWrite(filePath, `${JSON.stringify(file, null, 2)}\n`);
  return {
    read,
    get: (id) => read().extensions[id] ?? null,
    set(id, decision) {
      const file = read();
      file.extensions[id] = decision;
      write(file);
    },
    disable(id) {
      const file = read();
      const current = file.extensions[id];
      if (!current?.enabled) return;
      file.extensions[id] = { ...current, enabled: false };
      write(file);
    },
  };
}
