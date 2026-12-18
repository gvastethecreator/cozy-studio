import { afterEach, expect, it, vi } from 'vitest';
import {
  getGenerationProviderCapabilities,
  getGenerationProviderRuntimePreflight,
  invalidateGenerationProviderReads,
  removeProviderSecret,
  saveProviderSecret,
} from './providers';
afterEach(() => {
  vi.unstubAllGlobals();
  invalidateGenerationProviderReads();
});

it('shares concurrent diagnostics, releases failures, and invalidates reads after auth changes', async () => {
  const pending: Array<(response: Response) => void> = [];
  const fetchMock = vi.fn(() => new Promise<Response>((resolve) => pending.push(resolve)));
  vi.stubGlobal('fetch', fetchMock);
  const first = getGenerationProviderCapabilities();
  const second = getGenerationProviderCapabilities();
  const preflight = getGenerationProviderRuntimePreflight();
  const repeated = getGenerationProviderRuntimePreflight();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  pending[0](Response.json({ providers: [] }));
  pending[1](Response.json({ error: 'offline' }, { status: 503 }));
  await expect(first).resolves.toEqual(await second);
  await expect(preflight).rejects.toThrow('offline');
  await expect(repeated).rejects.toThrow('offline');
  const retry = getGenerationProviderRuntimePreflight();
  expect(fetchMock).toHaveBeenCalledTimes(3);
  invalidateGenerationProviderReads();
  const afterAuth = getGenerationProviderRuntimePreflight();
  expect(fetchMock).toHaveBeenCalledTimes(4);
  pending[2](Response.json({ providers: ['old'] }));
  await retry;
  expect(getGenerationProviderRuntimePreflight()).toBe(afterAuth);
  pending[3](Response.json({ providers: [] }));
  await afterAuth;
});

it('drops in-flight provider reads when a secret is saved or removed', async () => {
  const pendingGets: Array<(response: Response) => void> = [];
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'PUT' || init?.method === 'DELETE') {
      return Promise.resolve(Response.json({ secrets: [] }));
    }
    return new Promise<Response>((resolve) => pendingGets.push(resolve));
  });
  vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);

  const preSaveRead = getGenerationProviderCapabilities();
  expect(fetchMock).toHaveBeenCalledTimes(1);

  const secret = { providerId: 'chatgpt', slot: 'api_key' } as never;
  await saveProviderSecret(secret, 'sk-test');
  const afterSave = getGenerationProviderCapabilities();
  expect(
    fetchMock.mock.calls.filter(([, init]) => !init?.method || init.method === 'GET'),
  ).toHaveLength(2);

  await removeProviderSecret(secret);
  void getGenerationProviderCapabilities();
  expect(
    fetchMock.mock.calls.filter(([, init]) => !init?.method || init.method === 'GET'),
  ).toHaveLength(3);

  for (const settle of pendingGets) settle(Response.json({ providers: [] }));
  await preSaveRead;
  await afterSave;
});
