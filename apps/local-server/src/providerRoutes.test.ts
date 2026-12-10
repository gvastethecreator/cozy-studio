import { describe, expect, it } from 'vitest';
import { UNKNOWN_CHATGPT_USAGE } from '../../../packages/shared/src/chatgptUsage';
import {
  type CodexRuntimeDoctorReport,
  createDefaultEditableStudioSettings,
  type GenerationProviderId,
} from '../../../packages/shared/src';
import { createProviderRoutes } from './providerRoutes';
import {
  createProviderRuntimeSnapshotReader,
  type ProviderRuntimeSources,
} from './providerRuntimeSnapshot';
import type { GrokRuntimeDoctorReport } from './providers/grok/grokRuntimeDoctor';
import type { AntigravityRuntimeDoctorReport } from './providers/antigravity/antigravityRuntimeDoctor';
import { createProviderSecretStore, type ProviderSecretBackend } from './providers/secretStore';

function createCodexRuntimeReport(
  overrides: Partial<CodexRuntimeDoctorReport> = {},
): CodexRuntimeDoctorReport {
  return {
    status: 'ready',
    canRunJobs: true,
    checkedAt: '2026-05-31T00:00:00.000Z',
    selectedExecutable: 'codex',
    selectedCommand: 'codex --version',
    selectedVersion: 'codex-cli 1.0.0',
    selectedVersionNumber: '1.0.0',
    appServerSupported: true,
    recommendedAction: 'Codex Product Runtime is ready.',
    issues: [],
    candidates: [],
    ...overrides,
  };
}

function createGrokRuntimeReport(): GrokRuntimeDoctorReport {
  return {
    status: 'ready',
    canRunJobs: true,
    checkedAt: '2026-08-08T00:00:00.000Z',
    selectedExecutable: 'grok',
    selectedVersion: 'grok 1.0.0',
    selectedVersionNumber: '1.0.0',
    defaultModel: 'grok-4.5',
    availableModels: ['grok-4.5'],
    headlessSupported: true,
    imagineAvailable: true,
    recommendedAction: 'Grok Imagine is ready.',
    issues: [],
    candidates: [],
  };
}

function createAntigravityRuntimeReport(): AntigravityRuntimeDoctorReport {
  return {
    status: 'ready',
    canRunJobs: true,
    checkedAt: '2026-09-02T00:00:00.000Z',
    selectedExecutable: 'agy',
    selectedVersion: '1.1.24',
    selectedVersionNumber: '1.1.24',
    defaultModel: null,
    availableModels: ['gemini-3.8-flash-low'],
    headlessSupported: true,
    generateImageSupported: true,
    recommendedAction: 'Antigravity is ready.',
    issues: [],
    candidates: [],
  };
}

function createRoutes(sources: ProviderRuntimeSources) {
  return createProviderRoutes({
    readProviderRuntimeSnapshot: createProviderRuntimeSnapshotReader(sources),
    readChatgptUsageStatus: async () => UNKNOWN_CHATGPT_USAGE,
    readChatgptCreditSpend: () => 'ask',
  });
}

describe('providerRoutes', () => {
  it('saves and removes a provider key without ever returning its value', async () => {
    const memory = (source: 'os_store' | 'file'): ProviderSecretBackend => {
      const entries = new Map<string, string>();
      return {
        source,
        get: async (name) => entries.get(name) ?? null,
        set: async (name, value) => void entries.set(name, value),
        delete: async (name) => void entries.delete(name),
      };
    };
    const routes = createProviderRoutes({
      readProviderRuntimeSnapshot: async () => {
        throw new Error('not used');
      },
      readChatgptUsageStatus: async () => UNKNOWN_CHATGPT_USAGE,
      readChatgptCreditSpend: () => 'ask',
      secretStore: createProviderSecretStore({ os: memory('os_store'), file: memory('file') }),
      env: { OPENAI_API_KEY: 'sk-env-abcdefghijklmnop' },
    });
    const put = (body: string, type = 'application/json') =>
      routes.request('/fal/secrets/api_key', {
        method: 'PUT',
        headers: { 'content-type': type },
        body,
      });

    expect((await put('value=x', 'application/x-www-form-urlencoded')).status).toBe(415);
    expect((await put(JSON.stringify({ value: 'has space' }))).status).toBe(400);
    expect((await routes.request('/codex/secrets/api_key', { method: 'DELETE' })).status).toBe(404);
    const saved = await put(JSON.stringify({ value: ' fal-secret-1234567890 ' }));
    expect(saved.status).toBe(200);
    const body = await saved.text();
    expect(body).not.toContain('fal-secret-1234567890');
    expect(body).not.toContain('sk-env-abcdefghijklmnop');
    const { secrets } = JSON.parse(body) as { secrets: Array<Record<string, unknown>> };
    expect(secrets.find((secret) => secret.providerId === 'fal')).toMatchObject({
      configured: true,
      source: 'os_store',
      hint: 'fal-…7890',
    });
    expect(secrets.find((secret) => secret.providerId === 'openai')).toMatchObject({
      source: 'env',
      envName: 'OPENAI_API_KEY',
    });

    await routes.request('/fal/secrets/api_key', { method: 'DELETE' });
    const after = (await (await routes.request('/secrets')).json()) as {
      secrets: Array<Record<string, unknown>>;
    };
    expect(after.secrets.find((secret) => secret.providerId === 'fal')).toMatchObject({
      configured: false,
      source: null,
      hint: null,
    });
  });

  it('serves one usage shape for the providers that report usage', async () => {
    const routes = createRoutes({
      readSettings: () => createDefaultEditableStudioSettings(),
      readCodexRuntime: () => createCodexRuntimeReport(),
      readGrokRuntime: () => createGrokRuntimeReport(),
      readAntigravityRuntime: () => createAntigravityRuntimeReport(),
    });
    expect(await (await routes.request('/chatgpt/usage')).json()).toMatchObject({
      providerId: 'chatgpt',
      state: 'unknown',
      notice: null,
      detail: { state: 'unknown', creditPolicy: 'ask', creditCost: [] },
    });
    expect(await (await routes.request('/antigravity/usage')).json()).toMatchObject({
      providerId: 'antigravity',
      state: 'unknown',
      detail: { available: false },
    });
    const none = await routes.request('/grok/usage');
    expect(none.status).toBe(404);
    expect(await none.json()).toMatchObject({ code: 'provider_usage_unavailable' });
  });

  it('uses one doctor snapshot per capability response', async () => {
    let codexReads = 0;
    let grokReads = 0;
    let antigravityReads = 0;
    const routes = createRoutes({
      readSettings: () => createDefaultEditableStudioSettings(),
      readCodexRuntime: () => {
        codexReads += 1;
        return createCodexRuntimeReport();
      },
      readGrokRuntime: () => {
        grokReads += 1;
        return createGrokRuntimeReport();
      },
      readAntigravityRuntime: () => {
        antigravityReads += 1;
        return createAntigravityRuntimeReport();
      },
    });
    const response = await routes.request('/');
    expect(response.status).toBe(200);
    expect([codexReads, grokReads, antigravityReads]).toEqual([1, 1, 1]);
  });

  it('returns provider capabilities from Studio Settings', async () => {
    const routes = createRoutes({
      readSettings: () => createDefaultEditableStudioSettings(),
      readCodexRuntime: () => createCodexRuntimeReport(),
      readGrokRuntime: () => createGrokRuntimeReport(),
      readAntigravityRuntime: () => createAntigravityRuntimeReport(),
    });

    const response = await routes.request('/');
    expect(response.status).toBe(200);

    const payload = (await response.json()) as { providers?: unknown[] };
    expect(Array.isArray(payload.providers)).toBe(true);
  });

  it('returns runtime preflight providers snapshot', async () => {
    const routes = createRoutes({
      readSettings: () => createDefaultEditableStudioSettings(),
      readCodexRuntime: () => createCodexRuntimeReport(),
      readGrokRuntime: () => createGrokRuntimeReport(),
      readAntigravityRuntime: () => createAntigravityRuntimeReport(),
    });

    const response = await routes.request('/preflight');
    expect(response.status).toBe(200);

    const payload = (await response.json()) as {
      providers?: Array<{ providerId: string; canAttemptExecution: boolean }>;
    };
    expect(payload).toHaveProperty('providers');
    expect(payload.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ providerId: 'codex', canAttemptExecution: true }),
      ]),
    );
  });

  it('marks Codex preflight blocked when the Runtime Doctor blocks execution', async () => {
    const routes = createRoutes({
      readSettings: () => createDefaultEditableStudioSettings(),
      readCodexRuntime: () =>
        createCodexRuntimeReport({
          status: 'blocked',
          canRunJobs: false,
          appServerSupported: false,
          recommendedAction: 'Use the OpenAI Codex desktop CLI binary.',
          issues: [
            {
              code: 'codex_cli_legacy',
              severity: 'error',
              message: 'Selected Codex CLI looks legacy.',
              action: 'Use the OpenAI Codex desktop CLI binary.',
            },
          ],
        }),
      readGrokRuntime: () => createGrokRuntimeReport(),
      readAntigravityRuntime: () => createAntigravityRuntimeReport(),
    });

    const response = await routes.request('/preflight');
    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      providers: Array<{ providerId: string; localRuntimeState: string; diagnostics: string[] }>;
    };
    expect(payload.providers[0]).toEqual(
      expect.objectContaining({
        providerId: 'codex',
        localRuntimeState: 'invalid',
      }),
    );
    expect(payload.providers[0].diagnostics.join(' ')).toContain('legacy');
  });

  it('reads Studio Settings fresh for every provider capability request', async () => {
    let defaultProviderId: GenerationProviderId = 'codex';
    const routes = createRoutes({
      readSettings: () => ({ ...createDefaultEditableStudioSettings(), defaultProviderId }),
      readCodexRuntime: () => createCodexRuntimeReport(),
      readGrokRuntime: () => createGrokRuntimeReport(),
      readAntigravityRuntime: () => createAntigravityRuntimeReport(),
    });

    const first = (await (await routes.request('/')).json()) as {
      providers: Array<{ providerId: string; isDefault: boolean }>;
    };
    defaultProviderId = 'dry_run';
    const second = (await (await routes.request('/')).json()) as {
      providers: Array<{ providerId: string; isDefault: boolean }>;
    };

    expect(first.providers.find((provider) => provider.providerId === 'codex')?.isDefault).toBe(
      true,
    );
    expect(second.providers.find((provider) => provider.providerId === 'dry_run')?.isDefault).toBe(
      true,
    );
  });
});
