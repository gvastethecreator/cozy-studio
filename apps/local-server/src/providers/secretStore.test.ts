import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCredentialBroker,
  type ProviderExecution,
} from '../extensions/host/credentialBroker';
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

    const deletion = vi
      .spyOn(os.backend, 'delete')
      .mockRejectedValueOnce(new Error('OS store locked'))
      .mockResolvedValueOnce(undefined);
    await expect(restarted.remove('fal', 'api_key')).rejects.toThrow('Credential removal failed.');
    await expect(restarted.remove('fal', 'api_key')).rejects.toThrow(
      'Credential removal could not be verified.',
    );
    expect(restarted.read('fal', 'api_key')?.source).toBe('os_store');
    deletion.mockRestore();
    await restarted.remove('fal', 'api_key');
    expect(os.entries.size).toBe(0);
    expect(restarted.read('fal', 'api_key')).toBeNull();
  });

  it('limits extension credentials to the current worker job and its verified destinations', async () => {
    const store = createProviderSecretStore({
      os: fakeOsBackend().backend,
      file: createFileSecretBackend(tempFile()),
    });
    const extensionId = 'example.vendor';
    const providerId = extensionId + '/image';
    const host = 'api.vendor.example';
    const slot = 'imageKey';
    const secret = 'fixture-0123456789-abcdef';
    await store.save(providerId, slot, secret);
    const controller = new AbortController();
    let current = true;
    const scope: ProviderExecution = {
      extensionId,
      permissions: ['providers.contribute', 'credentials.broker'],
      job: { id: 'synthetic', providerId, attempt: 1 },
      signal: controller.signal,
      isCurrent: ({ attempt }) => current && attempt === 1,
      provider: {
        id: providerId,
        manifest: 'providers/image.json',
        credentials: [
          {
            slot,
            labelKey: 'ext.vendor.imageKey',
            hosts: [host, 'other.vendor.example'],
            methods: ['GET', 'POST'],
            pathPrefixes: ['/v1/images/'],
            inject: { header: 'Authorization', format: 'Bearer {secret}' },
          },
        ],
      },
    };
    const request = {
      url: 'https://' + host + '/v1/images/render',
      method: 'POST',
      headers: { AUTHORIZATION: 'ignored', 'x-api-key': 'ignored' },
      body: '{}',
    };
    const audit = vi.fn();
    const resolve = vi.fn(async () => ['93.184.216.34']);
    let answer: () => Response = () =>
      Response.json({ ok: true }, { headers: { 'set-cookie': 'secret', 'x-vendor': secret } });
    const send = vi.fn(async (endpoint: URL, init: BunFetchRequestInit) => {
      expect(endpoint.hostname).toBe('93.184.216.34');
      expect(init.tls?.serverName).toBe(host);
      expect(init.redirect).toBe('manual');
      expect(init.proxy).toBe(false);
      const headers = new Headers(init.headers);
      expect(headers.get('host')).toBe(host);
      expect(headers.get('authorization') === 'Bearer ' + secret).toBe(true);
      expect(headers.has('x-api-key')).toBe(false);
      return answer();
    });
    const open = createCredentialBroker({ store, audit, resolve, send });
    const client = open(scope);
    expect(client.status(slot)).toMatchObject({ configured: true, hint: 'fixt…cdef' });
    const reject = async (operation: Promise<unknown>) =>
      expect(operation).rejects.toThrow('Provider request refused');
    await reject(open({ ...scope, permissions: ['providers.contribute'] }).fetch(slot, request));
    await reject(open({ ...scope, job: { ...scope.job, attempt: 2 } }).fetch(slot, request));
    await reject(
      open({ ...scope, job: { ...scope.job, providerId: 'other.vendor/image' } }).fetch(
        slot,
        request,
      ),
    );
    await reject(client.fetch('unknown', request));
    await reject(
      client.fetch(slot, { ...request, url: 'https://elsewhere.example/v1/images/render' }),
    );
    await reject(client.fetch(slot, { ...request, url: 'https://' + host + '/v1/images-old/' }));
    await reject(client.fetch(slot, { ...request, headers: { host: 'ignored.example' } }));
    expect(resolve).not.toHaveBeenCalled();
    resolve.mockResolvedValueOnce(['93.184.216.34', '169.254.169.254']);
    await reject(client.fetch(slot, request));
    expect(send).not.toHaveBeenCalled();
    const response = await client.fetch(slot, request);
    expect(response.headers).toEqual({ 'content-type': 'application/json' });
    expect(JSON.parse(new TextDecoder().decode(response.body))).toEqual({ ok: true });
    answer = () =>
      new Response(null, {
        status: 307,
        headers: { location: 'https://other.vendor.example/v1/images/get' },
      });
    await reject(client.fetch(slot, request));
    expect(send).toHaveBeenCalledTimes(2);
    answer = () => new Response(secret);
    await reject(client.fetch(slot, request));
    const cancel = vi.fn();
    answer = () =>
      new Response(new ReadableStream({ cancel }), { headers: { 'content-length': '20000000' } });
    await reject(client.fetch(slot, request));
    expect(cancel).toHaveBeenCalledOnce();
    current = false;
    await reject(client.fetch(slot, request));
    expect(send).toHaveBeenCalledTimes(4);
    current = true;
    vi.useFakeTimers();
    try {
      resolve.mockImplementationOnce(() => new Promise(() => {}));
      const timeout = reject(client.fetch(slot, request));
      await vi.advanceTimersByTimeAsync(60_000);
      await timeout;
    } finally {
      vi.useRealTimers();
    }
    resolve.mockImplementationOnce(() => new Promise(() => {}));
    const pending = client.fetch(slot, request);
    controller.abort();
    await reject(pending);
    expect(send).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(audit.mock.calls)).not.toContain(secret);
    expect(JSON.stringify(audit.mock.calls)).not.toContain(request.url);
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

    // The OS store works again and still holds the key from before the fallback.
    const os = fakeOsBackend();
    const reopen = async () => {
      os.entries.set('provider/openai/api_key', 'sk-old-1234567890');
      const reopened = createProviderSecretStore({
        os: os.backend,
        file: createFileSecretBackend(filePath),
      });
      await reopened.load(['provider/openai/api_key']);
      return reopened.read('openai', 'api_key')?.value ?? null;
    };
    expect(await reopen()).toBe('sk-file-1234567890');
    await restarted.remove('openai', 'api_key');
    expect(restarted.read('openai', 'api_key')).toBeNull();
    expect(await reopen()).toBeNull();
    // The delayed removal also clears the OS copy and then its own mark.
    expect(os.entries.size).toBe(0);
    expect(existsSync(filePath)).toBe(false);
  });
});
