import { spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import path from 'node:path';
import type { ProviderSecretSource } from '../../../../packages/shared/src/providerSecrets';
import { atomicWrite, resolveSubscriptionAuthFilePath } from '../auth/store';

/**
 * Provider Secret store (ADR 0017): the OS credential store through `Bun.secrets` (Windows
 * Credential Manager, macOS Keychain, Linux libsecret), or a private 0600 file when the OS store
 * is not available. Values never leave the server: routes return `ProviderSecretStatus`.
 */

export const PROVIDER_SECRET_SERVICE = 'Cozy Studio';
export const PROVIDER_SECRETS_FILE_NAME = 'provider-secrets.json';
const PROVIDER_SECRETS_FILE_VERSION = 1;

export type StoredSecretSource = Exclude<ProviderSecretSource, 'env'>;

/** Says, also after a restart, that nobody confirmed the saved value of one secret. */
export interface PendingMark {
  /** True as well when Studio cannot find out. */
  isSet(): boolean;
  set(): void;
  clear(): void;
}

export interface ProviderSecretBackend {
  readonly source: StoredSecretSource;
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
  /** Only the private file has a place for marks, beside it. */
  pending?(name: string): PendingMark;
}

export function providerSecretName(providerId: string, slot: string) {
  return `provider/${providerId}/${slot}`;
}

interface BunSecrets {
  get(options: { service: string; name: string }): Promise<string | null>;
  set(options: { service: string; name: string; value: string }): Promise<void>;
  delete(options: { service: string; name: string }): Promise<boolean>;
}

/** The OS credential store, or null when this runtime has no `Bun.secrets` (Node tests). */
export function createOsSecretBackend(
  service = PROVIDER_SECRET_SERVICE,
  secrets = (globalThis as { Bun?: { secrets?: BunSecrets } }).Bun?.secrets,
): ProviderSecretBackend | null {
  if (!secrets) return null;
  return {
    source: 'os_store',
    get: (name) => secrets.get({ service, name }),
    set: (name, value) => secrets.set({ service, name, value }),
    delete: async (name) => {
      await secrets.delete({ service, name });
    },
  };
}

/** A private JSON file written with `atomicWrite` (0600 file in a 0700 folder). */
export function createFileSecretBackend(filePath: string): ProviderSecretBackend {
  const read = (): Record<string, string> => {
    if (!existsSync(filePath)) return {};
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as { secrets?: unknown };
    const secrets = parsed?.secrets;
    if (!secrets || typeof secrets !== 'object' || Array.isArray(secrets)) return {};
    return Object.fromEntries(
      Object.entries(secrets).filter((entry): entry is [string, string] => {
        return typeof entry[1] === 'string';
      }),
    );
  };
  const write = (secrets: Record<string, string>) => {
    if (Object.keys(secrets).length === 0) {
      if (existsSync(filePath)) unlinkSync(filePath);
      return;
    }
    atomicWrite(
      filePath,
      `${JSON.stringify({ version: PROVIDER_SECRETS_FILE_VERSION, secrets }, null, 2)}\n`,
    );
  };
  return {
    source: 'file',
    get: async (name) => read()[name] ?? null,
    set: async (name, value) => write({ ...read(), [name]: value }),
    delete: async (name) => {
      const secrets = read();
      if (!(name in secrets)) return;
      delete secrets[name];
      write(secrets);
    },
    pending: (name) => createPendingMark(`${filePath}.${name.replaceAll('/', '-')}.pending`),
  };
}

/** An empty file: the mark is that it exists. */
function createPendingMark(filePath: string): PendingMark {
  return {
    isSet: () => {
      try {
        statSync(filePath);
        return true;
      } catch (error) {
        return (error as NodeJS.ErrnoException).code !== 'ENOENT';
      }
    },
    set: () => {
      mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
      const file = openSync(filePath, 'a', 0o600);
      try {
        // On the disk before the change that it announces.
        fsyncSync(file);
      } finally {
        closeSync(file);
      }
    },
    clear: () => rmSync(filePath, { force: true }),
  };
}

export interface StoredProviderSecret {
  value: string;
  source: StoredSecretSource;
}

export interface ProviderSecretStore {
  /** A receipt pins a provider extension to one backend for its whole lifetime. */
  readonly preferredSource: StoredSecretSource;
  /** Reads the named secrets into memory. Studio calls it once at startup. */
  load(names: readonly string[]): Promise<void>;
  /** The saved secret from memory, so readiness checks stay synchronous. */
  read(providerId: string, slot: string): StoredProviderSecret | null;
  /** Saves in the OS store, or in the private file when the OS store fails. */
  save(
    providerId: string,
    slot: string,
    value: string,
    source?: StoredSecretSource,
  ): Promise<StoredSecretSource>;
  remove(providerId: string, slot: string, source?: StoredSecretSource): Promise<void>;
  /** For an owner that must know after a restart whether its last change was confirmed. */
  pending(providerId: string, slot: string): PendingMark;
}

export function createProviderSecretStore({
  os,
  file,
}: {
  os: ProviderSecretBackend | null;
  file: ProviderSecretBackend;
}): ProviderSecretStore {
  const cache = new Map<string, StoredProviderSecret>();
  const finishRemoval = async (store: ProviderSecretBackend, name: string) => {
    await store.delete(name);
    if ((await store.get(name)) === null) await file.delete(name);
  };
  // A successful OS save removes the file copy, so a file entry is always the newer one. An empty
  // entry means "removed while the OS store could still hold a key".
  const readFromBackends = async (name: string): Promise<StoredProviderSecret | null> => {
    try {
      const value = await file.get(name);
      if (value) return { value, source: 'file' };
      if (value === '') {
        if (os) await finishRemoval(os, name).catch(() => undefined);
        return null;
      }
    } catch {
      // An unreadable file; the OS store may still hold the secret.
    }
    if (os) {
      try {
        const value = await os.get(name);
        if (value) return { value, source: 'os_store' };
      } catch {
        // The OS store is locked or missing.
      }
    }
    return null;
  };
  return {
    preferredSource: os ? 'os_store' : 'file',
    async load(names) {
      for (const name of names) {
        const stored = await readFromBackends(name);
        if (stored) cache.set(name, stored);
        else cache.delete(name);
      }
    },
    read(providerId, slot) {
      return cache.get(providerSecretName(providerId, slot)) ?? null;
    },
    async save(providerId, slot, value, pinned) {
      const name = providerSecretName(providerId, slot);
      // A pinned write must not leave a stale key usable while the outcome is uncertain.
      if (pinned) cache.delete(name);
      let source: StoredSecretSource = 'file';
      if (pinned === 'os_store' && !os) throw new Error('Credential store unavailable.');
      if (os && pinned !== 'file') {
        try {
          await os.set(name, value);
          source = 'os_store';
        } catch {
          if (pinned) throw new Error('Credential store unavailable.');
          // Fall back to the private file below.
        }
      }
      if (source === 'os_store') {
        // A copy saved while the OS store was unavailable must not outlive the new key.
        if (!pinned) {
          await file.delete(name).catch(() => undefined);
          if ((await file.get(name).catch(() => null)) !== null)
            throw new Error('Credential save could not be verified.');
        }
      } else {
        await file.set(name, value);
      }
      if (pinned && (await (source === 'file' ? file : os!).get(name)) !== value)
        throw new Error('Credential save could not be verified.');
      cache.set(name, { value, source });
      return source;
    },
    async remove(providerId, slot, pinned) {
      const name = providerSecretName(providerId, slot);
      const verifyOs = pinned === 'os_store' || (!pinned && cache.get(name)?.source === 'os_store');
      if (pinned) cache.delete(name);
      if (verifyOs && !os) throw new Error('Credential store unavailable.');
      let osCopyMayRemain = false;
      if (os && pinned !== 'file') {
        try {
          await os.delete(name);
          osCopyMayRemain = !verifyOs && (await os.get(name)) !== null;
        } catch {
          if (verifyOs) throw new Error('Credential removal failed.');
          osCopyMayRemain = true;
        }
        if (verifyOs && (await os.get(name)) !== null)
          throw new Error('Credential removal could not be verified.');
        if (verifyOs) cache.delete(name);
      }
      if (osCopyMayRemain) {
        // Keep the removal: an older key in the OS store must not come back on the next start.
        await file.set(name, '');
      } else if (pinned !== 'os_store') {
        await file.delete(name);
        if (pinned && (await file.get(name)) !== null)
          throw new Error('Credential removal could not be verified.');
      }
      cache.delete(name);
    },
    pending(providerId, slot) {
      const mark = file.pending?.(providerSecretName(providerId, slot));
      if (!mark) throw new Error('No place for a pending mark.');
      return mark;
    },
  };
}

function isTestRun() {
  return process.env.VITEST === 'true' || process.env.NODE_ENV === 'test';
}

/** Whether a test run or whoever started Studio asked for the private file. */
export const isFileSecretStoreChosen = () =>
  isTestRun() || process.env.STUDIO_SECRET_STORE?.trim() === 'file';

/** Tests use a per-process file and never the OS store, like the subscription auth store. */
function defaultSecretsFilePath() {
  if (isTestRun()) {
    return path.join(
      process.cwd(),
      'tmp',
      'vitest-secrets',
      String(process.pid),
      PROVIDER_SECRETS_FILE_NAME,
    );
  }
  return path.join(path.dirname(resolveSubscriptionAuthFilePath()), PROVIDER_SECRETS_FILE_NAME);
}

/**
 * On Linux, `Bun.secrets` loads the system GLib before it looks for libsecret. Without libsecret,
 * that GLib stays loaded and takes the GLib calls of sharp's bundled libvips, so the server
 * crashes on its first image. A child process checks for libsecret first. `bun:ffi` needs one
 * symbol, and it runs in Bun's own folder because a failed lookup also tries the working folder.
 */
function linuxSecretStoreLoadable() {
  const probe =
    'require("bun:ffi").dlopen("libsecret-1.so.0", { secret_password_lookup_sync: { args: [], returns: "ptr" } }).close()';
  return (
    spawnSync(process.execPath, ['-e', probe], {
      cwd: path.dirname(process.execPath),
      stdio: 'ignore',
    }).status === 0
  );
}

let defaultStore: ProviderSecretStore | null = null;

/** `STUDIO_SECRET_STORE=file` keeps secrets in the private file, for example on a headless host. */
export function getProviderSecretStore() {
  defaultStore ??= createProviderSecretStore({
    os:
      isFileSecretStoreChosen() || (process.platform === 'linux' && !linuxSecretStoreLoadable())
        ? null
        : createOsSecretBackend(),
    file: createFileSecretBackend(defaultSecretsFilePath()),
  });
  return defaultStore;
}

export interface ResolvedProviderSecret {
  value: string;
  source: ProviderSecretSource;
  envName: string | null;
}

/** The error when a provider has neither a saved key nor an environment variable. */
export function missingProviderSecretMessage(envNames: readonly string[]) {
  return `Missing Provider Secret: add an API key in Studio Settings or set ${envNames.join(' or ')}.`;
}

/** A provider's secret: the first set environment variable wins over a saved key. */
export function resolveProviderSecret(
  providerId: string,
  slot: string,
  envNames: readonly string[],
  env: Record<string, string | undefined> = process.env,
  store: ProviderSecretStore = getProviderSecretStore(),
): ResolvedProviderSecret | null {
  for (const envName of envNames) {
    const value = env[envName]?.trim();
    if (value) return { value, source: 'env', envName };
  }
  const stored = store.read(providerId, slot);
  return stored ? { value: stored.value, source: stored.source, envName: null } : null;
}
