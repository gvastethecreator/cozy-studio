import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createFileSecretBackend,
  createProviderSecretStore,
  resolveProviderSecret,
  type ProviderSecretBackend,
} from './secretStore';

function fakeOsBackend({ broken = false } = {}) {
  const entries = new Map<string, string>();
  const fail = async () => {
    throw new Error('OS store locked');
  };
  const backend: ProviderSecretBackend = {
    source: 'os_store',
    get: broken ? fail : async (name) => entries.get(name) ?? null,
    set: broken ? fail : async (name, value) => void entries.set(name, value),
    delete: broken ? fail : async (name) => void entries.delete(name),
  };
  return { backend, entries };
}

const dirs: string[] = [];
function tempFile() {
  const dir = mkdtempSync(path.join(tmpdir(), 'cozy-secrets-'));
  dirs.push(dir);
  return path.join(dir, 'auth', 'provider-secrets.json');
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('provider secret store', () => {
  it('saves in the OS store, reloads from it and removes the key', async () => {
    const os = fakeOsBackend();
    const filePath = tempFile();
    const store = createProviderSecretStore({
      os: os.backend,
      file: createFileSecretBackend(filePath),
    });

    await expect(store.save('fal', 'api_key', 'fal-key-1234567890')).resolves.toBe('os_store');
    expect(os.entries.get('provider/fal/api_key')).toBe('fal-key-1234567890');
    expect(existsSync(filePath)).toBe(false);

    const restarted = createProviderSecretStore({
      os: os.backend,
      file: createFileSecretBackend(filePath),
    });
    await restarted.load(['provider/fal/api_key']);
    expect(restarted.read('fal', 'api_key')).toEqual({
      value: 'fal-key-1234567890',
      source: 'os_store',
    });
    expect(
      resolveProviderSecret('fal', 'api_key', ['FAL_KEY'], { FAL_KEY: ' env-key ' }, restarted),
    ).toEqual({ value: 'env-key', source: 'env', envName: 'FAL_KEY' });

    await restarted.remove('fal', 'api_key');
    expect(os.entries.size).toBe(0);
    expect(restarted.read('fal', 'api_key')).toBeNull();
  });

  it('falls back to the private file when the OS store fails', async () => {
    const filePath = tempFile();
    const store = createProviderSecretStore({
      os: fakeOsBackend({ broken: true }).backend,
      file: createFileSecretBackend(filePath),
    });

    await expect(store.save('openai', 'api_key', 'sk-file-1234567890')).resolves.toBe('file');
    expect(JSON.parse(readFileSync(filePath, 'utf8'))).toEqual({
      version: 1,
      secrets: { 'provider/openai/api_key': 'sk-file-1234567890' },
    });

    const restarted = createProviderSecretStore({
      os: fakeOsBackend({ broken: true }).backend,
      file: createFileSecretBackend(filePath),
    });
    await restarted.load(['provider/openai/api_key']);
    expect(restarted.read('openai', 'api_key')?.source).toBe('file');

    await restarted.remove('openai', 'api_key');
    expect(existsSync(filePath)).toBe(false);
  });
});
