import { describe, expect, it } from 'vitest';

import { getProviderExecutionBlocker, readProviderCapabilities } from './providerCapabilities';

const READY_GROK_RUNTIME = {
  status: 'ready' as const,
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

describe('providerCapabilities', () => {
  it('projects execution from the supplied preflight rather than rereading credentials', () => {
    const report = readProviderCapabilities(
      { defaultProviderId: 'google' },
      {
        env: {},
        codexRuntime: { canRunJobs: false },
        grokRuntime: READY_GROK_RUNTIME,
        preflights: [
          {
            providerId: 'google',
            runtimeKind: 'hosted_api',
            secretState: 'configured',
            secretSource: 'fixture',
            subscriptionAuthReady: true,
            localRuntimeState: 'not_required',
            localRuntimeSource: null,
            canAttemptExecution: true,
            diagnostics: [],
          },
        ],
      },
    );
    expect(report.providers.find((provider) => provider.providerId === 'google')?.canExecute).toBe(
      true,
    );
    expect(report.providers.find((provider) => provider.providerId === 'google')?.detail).toContain(
      'Google OAuth is connected',
    );
    expect(report.providers.find((provider) => provider.providerId === 'codex')?.canExecute).toBe(
      false,
    );
  });

  it('reports configured provider state without returning secret values', () => {
    const report = readProviderCapabilities(
      { defaultProviderId: 'google' },
      {
        env: {
          GOOGLE_API_KEY: 'secret-google-key',
          FAL_KEY: undefined,
          NEON_AI_GATEWAY_TOKEN: 'test-neon-value',
          NEON_AI_GATEWAY_BASE_URL: 'https://br-example-api.ai.c-2.us-east-2.aws.neon.tech/gemini',
          COMFY_API_URL: 'http://127.0.0.1:8188',
        },
        grokRuntime: READY_GROK_RUNTIME,
      },
    );

    expect(report.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: 'google',
          label: 'Nano Banana',
          isDefault: true,
          secretState: 'configured',
          status: 'active',
          canExecute: true,
        }),
        expect.objectContaining({
          providerId: 'comfy',
          status: 'not_configured',
          canExecute: false,
        }),
      ]),
    );
    expect(report.providers.map((provider) => provider.providerId)).toEqual([
      'codex',
      'chatgpt',
      'grok',
      'google',
      'antigravity',
      'fal',
      'neon',
      'openai',
      'replicate',
      'comfy',
      'dry_run',
    ]);
    expect(report.providers.find((item) => item.providerId === 'neon')?.canExecute).toBe(true);
    expect(JSON.stringify(report)).not.toContain('test-neon-value');
    expect(JSON.stringify(report)).not.toContain('secret-google-key');
  });

  it('marks Comfy executable only when endpoint and workflow template are configured', () => {
    const report = readProviderCapabilities(
      { defaultProviderId: 'comfy' },
      {
        env: {
          COMFY_API_URL: 'http://127.0.0.1:8188',
          COMFY_WORKFLOW_TEMPLATE_PATH: 'D:/comfy/workflows/studio.json',
        },
        grokRuntime: READY_GROK_RUNTIME,
      },
    );

    expect(report.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: 'comfy',
          isDefault: true,
          status: 'active',
          canExecute: true,
        }),
      ]),
    );
    expect(JSON.stringify(report)).not.toContain('D:/comfy/workflows/studio.json');
  });

  it('blocks planned or unknown providers from job execution', () => {
    const report = readProviderCapabilities(
      { defaultProviderId: 'google' },
      {
        env: {
          GOOGLE_API_KEY: 'secret-google-key',
          FAL_KEY: 'secret-fal-key',
        },
        grokRuntime: READY_GROK_RUNTIME,
      },
    );

    expect(getProviderExecutionBlocker(report, 'codex')).toBeNull();
    expect(getProviderExecutionBlocker(report, 'dry_run')).toBeNull();
    expect(getProviderExecutionBlocker(report, 'fal')).toBeNull();
    expect(getProviderExecutionBlocker(report, 'google')).toBeNull();
    expect(getProviderExecutionBlocker(report, 'local-experiment')).toEqual(
      expect.objectContaining({
        error: 'Provider is not registered.',
        providerId: 'local-experiment',
        status: 'unknown',
      }),
    );
  });

  it('blocks Codex provider execution when runtime preflight fails', () => {
    const report = readProviderCapabilities(
      { defaultProviderId: 'codex' },
      {
        env: {},
        codexRuntime: { canRunJobs: false },
        grokRuntime: READY_GROK_RUNTIME,
        subscriptionReady: { codexHttpReady: false, grokHttpReady: false },
      },
    );

    expect(report.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: 'codex',
          status: 'not_configured',
          canExecute: false,
        }),
      ]),
    );
    expect(getProviderExecutionBlocker(report, 'codex')).toEqual(
      expect.objectContaining({
        error: 'Provider cannot execute jobs yet.',
        providerId: 'codex',
      }),
    );
  });

  it('enables Grok from local CLI readiness without a Provider Secret', () => {
    const ready = readProviderCapabilities(
      { defaultProviderId: 'grok' },
      {
        env: {},
        grokRuntime: READY_GROK_RUNTIME,
        subscriptionReady: { grokHttpReady: false, codexHttpReady: false },
      },
    );
    expect(ready.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: 'grok',
          isDefault: true,
          secretState: 'not_required',
          canExecute: true,
        }),
      ]),
    );
  });

  it('enables Grok from XAI_API_KEY when the local CLI is missing', () => {
    const report = readProviderCapabilities(
      { defaultProviderId: 'grok' },
      {
        env: { XAI_API_KEY: 'xai-secret' },
        codexRuntime: { canRunJobs: false },
        grokRuntime: {
          ...READY_GROK_RUNTIME,
          canRunJobs: false,
          status: 'blocked',
          issues: [
            {
              code: 'grok_cli_unavailable',
              message: 'Grok Build is missing.',
              action: 'Install Grok Build.',
            },
          ],
        },
      },
    );
    expect(report.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          providerId: 'grok',
          runtimeKind: 'subscription_http',
          canExecute: true,
        }),
      ]),
    );
    expect(JSON.stringify(report)).not.toContain('xai-secret');
  });
});
