import { Effect } from 'effect';
import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as library from './library';
import { createExtensionTrustStore } from './extensions/host/trustStore';
import { createExtensionProviderSecrets } from './extensions/host/providerSecrets';
import type { ExtensionHost } from './extensions/host/extensionHost';
import { UNKNOWN_CHATGPT_USAGE } from '../../../packages/shared/src/chatgptUsage';
import {
  type CodexRuntimeDoctorReport,
  createDefaultEditableStudioSettings,
  type GenerationProviderId,
} from '../../../packages/shared/src';
import { createGenerationTaskSpec } from '../../../packages/shared/src/generationContracts';
import { createProviderRoutes } from './providerRoutes';
import {
  createProviderRuntimeSnapshotReader,
  type ProviderRuntimeSources,
} from './providerRuntimeSnapshot';
import type { GrokRuntimeDoctorReport } from './providers/grok/grokRuntimeDoctor';
import type { AntigravityRuntimeDoctorReport } from './providers/antigravity/antigravityRuntimeDoctor';
import { neonProviderAdapter } from './providers/neon';
import { createNeonExecutor } from './providers/neon/executor';
import { getExternalProviderRuntimePreflight } from './providers/runtimeConfig';
import type { GenerationProviderJob } from './providers/types';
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

function createRoutes(sources: ProviderRuntimeSources, env?: Record<string, string>) {
  return createProviderRoutes({
    env,
    readProviderRuntimeSnapshot: createProviderRuntimeSnapshotReader(sources),
    readChatgptUsageStatus: async () => UNKNOWN_CHATGPT_USAGE,
    readChatgptCreditSpend: () => 'ask',
  });
}

describe('providerRoutes', () => {
  it('saves and removes a provider key without ever returning its value', async ({
    onTestFinished,
  }) => {
    const memory = (source: 'os_store' | 'file'): ProviderSecretBackend => {
      const entries = new Map<string, string>();
      return {
        source,
        get: async (name) => entries.get(name) ?? null,
        set: async (name, value) => void entries.set(name, value),
        delete: async (name) => void entries.delete(name),
      };
    };
    const dir = mkdtempSync(path.join(tmpdir(), 'provider-approval-'));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const trust = createExtensionTrustStore(path.join(dir, 'trust.json'));
    const os = memory('os_store'),
      file = memory('file');
    const providerId = 'example.vendor/image',
      slot = 'imageKey';
    const first = 'a'.repeat(64),
      second = 'b'.repeat(64);
    let approvalId = first;
    const host: Pick<ExtensionHost, 'listApprovedProviders'> = {
      listApprovedProviders: async () =>
        approvalId
          ? [
              {
                status: 'review',
                approvalId,
                providers: [
                  {
                    descriptor: {
                      id: providerId,
                      origin: 'extension',
                      label: 'Image',
                      shortLabel: 'Image',
                      compactLabel: 'Img',
                      facts: {
                        maxInputImages: 0,
                        maxOutputCount: 1,
                        supportsTransparentBackground: false,
                        imageSizes: ['1K'],
                        controls: [],
                        features: [],
                      },
                    },
                    credentials: [
                      {
                        slot,
                        labelKey: 'ext.fixture.key',
                        hosts: ['vendor.example'],
                        pathPrefixes: ['/v1/'],
                        methods: ['POST'],
                        inject: { header: 'Authorization', format: 'Bearer {secret}' },
                      },
                    ],
                  },
                ],
              },
            ]
          : [],
    };
    const open = async () => {
      const secretStore = createProviderSecretStore({ os, file });
      const extensionSecrets = createExtensionProviderSecrets(trust, host, secretStore);
      await extensionSecrets.load();
      return createProviderRoutes({
        readProviderRuntimeSnapshot: async () => {
          throw new Error('not used');
        },
        readChatgptUsageStatus: async () => UNKNOWN_CHATGPT_USAGE,
        readChatgptCreditSpend: () => 'ask',
        secretStore,
        extensionSecrets,
        env: { OPENAI_API_KEY: 'sk-env-abcdefghijklmnop' },
      });
    };
    let routes = await open();
    const put = (body: string, type = 'application/json') =>
      routes.request('/fal/secrets/api_key', {
        method: 'PUT',
        headers: { 'content-type': type },
        body,
      });

    expect((await put('value=x', 'application/x-www-form-urlencoded')).status).toBe(415);
    expect((await put(JSON.stringify({ value: 'has space' }))).status).toBe(400);
    expect((await routes.request('/codex/secrets/api_key', { method: 'DELETE' })).status).toBe(404);
    const address = (value: string) =>
      routes.request('/neon/secrets/base_url', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ value }),
      });
    const origin = 'https://br-demo-api.ai.c-2.us-east-2.aws.neon.tech';
    expect((await address(origin + '.example.org')).status).toBe(400);
    expect((await address(origin.replace('https:', 'http:'))).status).toBe(400);
    expect((await address(origin + '/v1/models?ignored=yes')).status).toBe(200);
    expect(await (await routes.request('/secrets')).json()).toMatchObject({
      secrets: expect.arrayContaining([
        expect.objectContaining({
          providerId: 'neon',
          address: expect.objectContaining({ hint: origin }),
        }),
      ]),
    });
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
    const change = (id: string, value?: string, retired = false) =>
      routes.request(
        '/' +
          encodeURIComponent(providerId) +
          '/secrets/' +
          slot +
          (retired ? '?retired=true' : ''),
        {
          method: value ? 'PUT' : 'DELETE',
          headers: {
            'content-type': 'application/json',
            ...(id && { 'If-Match': '"' + id + '"' }),
          },
          body: value ? JSON.stringify({ value }) : undefined,
        },
      );
    const statuses = async () => {
      const { secrets } = (await (await routes.request('/secrets')).json()) as typeof after;
      return secrets.filter((secret) => secret.providerId === providerId);
    };
    const value = 'fixture-synthetic-only';
    expect((await change('', value)).status).toBe(412);
    const savedExtension = await change(first, value);
    expect(savedExtension.status).toBe(200);
    expect(await savedExtension.text()).not.toContain(value);
    expect(JSON.stringify(trust.read())).not.toContain(value);
    vi.spyOn(os, 'set').mockRejectedValueOnce(new Error('Locked'));
    expect((await change(first, 'other-synthetic-value')).status).toBe(503);
    expect(await statuses()).toMatchObject([{ configured: false, receipt: true, hint: null }]);
    routes = await open();
    expect(await statuses()).toMatchObject([{ configured: true, hint: 'fixt…only' }]);
    approvalId = '';
    expect(await statuses()).toMatchObject([{ configured: true, retired: true, hint: null }]);
    expect((await change(first, value)).status).toBe(412);
    approvalId = first;
    expect((await change(first, undefined, true)).status).toBe(412);
    expect(await statuses()).toMatchObject([{ configured: true, retired: false }]);
    approvalId = second;
    expect((await change(first, value)).status).toBe(412);
    expect(await statuses()).toMatchObject([
      { approvalId: second, configured: false },
      { approvalId: first, configured: true, retired: true },
    ]);
    expect((await change(first)).status).toBe(412);
    vi.spyOn(os, 'delete').mockResolvedValueOnce();
    expect((await change(first, undefined, true)).status).toBe(503);
    expect(trust.read().providerSecrets).toHaveLength(1);
    expect((await statuses()).find((s) => s.retired)).toMatchObject({
      configured: false,
      receipt: true,
    });
    const removeFile = vi.spyOn(file, 'delete');
    expect((await change(first, undefined, true)).status).toBe(200);
    expect(removeFile).not.toHaveBeenCalled();
    expect(trust.read().providerSecrets).toHaveLength(0);
    expect(await statuses()).toMatchObject([{ approvalId: second, configured: false }]);

    // An unreadable approval file may still hold other providers' receipts.
    const trustPath = path.join(dir, 'trust.json');
    writeFileSync(trustPath, '{');
    expect(() =>
      trust.beginSecretChange({ approvalId: second, providerId, slot, source: 'file' }),
    ).toThrow(/read extension approvals/);
    expect(readFileSync(trustPath, 'utf8')).toBe('{');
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

  it('returns runtime preflight providers snapshot', async ({ onTestFinished }) => {
    const image = { input_modalities: ['text', 'image'], output_modalities: ['text', 'image'] };
    const vision = { ...image, output_modalities: ['text'] };
    const locked = {
      id: 'gemini-3-pro-image',
      enabled: false,
      unavailable_reason: 'account_verification_required',
    };
    const list = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        data: [
          { id: 'gemini-nano-banana-3', enabled: true, architecture: image },
          locked,
          { id: 'gemini-new-image', enabled: true, architecture: image },
          { id: 'gpt-6-luna', enabled: true, architecture: vision },
          { id: 'gpt-6-2-sol', enabled: true, architecture: image },
          { id: 'gpt-6-1-terra', enabled: true, architecture: image },
          { id: 'text-model', enabled: true, architecture: vision },
          { id: 'embedding', enabled: true, architecture: { output_modalities: ['embedding'] } },
        ],
      }),
    );
    onTestFinished(() => {
      list.mockRestore();
    });
    const routes = createRoutes(
      {
        readSettings: () => createDefaultEditableStudioSettings(),
        readCodexRuntime: () => createCodexRuntimeReport(),
        readGrokRuntime: () => createGrokRuntimeReport(),
        readAntigravityRuntime: () => createAntigravityRuntimeReport(),
      },
      {
        NEON_AI_GATEWAY_TOKEN: 'fixture-token',
        NEON_AI_GATEWAY_BASE_URL: 'http://127.0.0.1:19463',
      },
    );

    const response = await routes.request('/preflight');
    expect(response.status).toBe(200);

    const payload = (await response.json()) as {
      providers?: Array<{ providerId: string; canAttemptExecution: boolean }>;
    };
    const neon = payload.providers?.find((p) => p.providerId === 'neon');
    expect(neon).toMatchObject({
      neonCatalog: {
        source: 'branch',
        images: expect.arrayContaining([
          expect.objectContaining({
            id: 'gemini-nano-banana-3',
            sizes: ['1K', '2K', '4K', '8K'],
            usd: { '1K': 0.034, '2K': 0.05, '4K': 0.113, '8K': 0.34 },
          }),
          expect.objectContaining({
            id: 'gemini-new-image',
            conservative: true,
            sizes: ['1K'],
            maxInputImages: 0,
          }),
          expect.objectContaining({ id: 'gpt-image-2', host: 'gpt-6-luna' }),
          expect.objectContaining({ id: locked.id, locked: { code: 'neon.verify' } }),
        ]),
      },
    });
    expect(neon).toHaveProperty(
      'availableModels',
      expect.arrayContaining(['gemini-new-image', 'gpt-image-2']),
    );
    expect(JSON.stringify(neon)).not.toMatch(/fixture-token|text-model|embedding/);
    await routes.request('/preflight');
    expect(list).toHaveBeenCalledTimes(1);
    // GPT Image 2 gets the exact portrait size, and a refused size is never sent again.
    const refusal = "Invalid size '1152x1536'. Requested resolution is below the current minimum.";
    const env = {
      NEON_AI_GATEWAY_TOKEN: 'fixture-token',
      NEON_AI_GATEWAY_BASE_URL: 'http://127.0.0.1:19463',
    };
    const job = {
      id: 'neon-portrait',
      prompt: 'A lighthouse',
      execution: { model: 'gpt-image-2', reasoningEffort: 'minimal', serviceTier: null },
      sourceSpec: createGenerationTaskSpec({
        id: 'neon-portrait',
        task: 'image_generate',
        providerId: 'neon',
        prompt: 'A lighthouse',
        output: { aspectRatio: '3:4', imageSize: '1K' },
      }),
    } as GenerationProviderJob;
    const execute = (response: Response, request = job) => {
      list.mockClear().mockResolvedValueOnce(response);
      return Effect.runPromise(
        Effect.scoped(
          createNeonExecutor(env)({
            providerId: 'neon',
            job: request,
            compiledInput: neonProviderAdapter.compile(request),
            preflight: getExternalProviderRuntimePreflight('neon', env)!,
          }),
        ),
      );
    };
    const stream = (...events: unknown[]) =>
      new Response(events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join(''));
    for (const refused of [
      Response.json({ error_code: 'BAD_REQUEST', message: refusal }, { status: 400 }),
      stream({ type: 'response.failed', response: { error: { message: refusal } } }),
    ]) {
      await expect(execute(refused)).rejects.toThrow('Neon refused this image size.');
      expect(list).toHaveBeenCalledTimes(1);
      expect(JSON.parse(list.mock.calls[0][1]?.body as string).tools).toEqual([
        { type: 'image_generation', model: 'gpt-image-2', size: '1152x1536', quality: 'medium' },
      ]);
    }
    const dir = mkdtempSync(path.join(tmpdir(), 'neon-images-'));
    const resolve = vi
      .spyOn(library, 'resolveLibraryPath')
      .mockImplementation((...parts) => path.join(dir, ...parts));
    onTestFinished(() => {
      resolve.mockRestore();
      rmSync(dir, { recursive: true, force: true });
    });
    const localPath = path.join(dir, 'input.jpg');
    writeFileSync(localPath, Buffer.from('/9j/4A==', 'base64'));
    const edit = {
      ...job,
      sourceSpec: createGenerationTaskSpec({
        id: job.id,
        providerId: 'neon',
        task: 'image_edit',
        prompt: job.prompt,
        assets: [{ role: 'input', name: 'input.jpg', localPath }],
        output: { aspectRatio: '3:4', imageSize: '1K' },
      }),
    };
    const message = 'Image edits are not supported. Private detail.';
    for (const refused of [
      Response.json({ message }, { status: 400 }),
      stream({ type: 'response.failed', response: { error: { message } } }),
      stream({
        type: 'response.completed',
        response: {
          output: [{ type: 'message', content: [{ type: 'refusal', refusal: message }] }],
        },
      }),
    ]) {
      await expect(execute(refused, edit)).rejects.toThrow(
        /^Neon refused this edit\. Try a different image or a model that supports the edit\.$/,
      );
      expect(list).toHaveBeenCalledTimes(1);
    }

    // The final event repeats a streamed call and includes another paid image.
    const first = { type: 'image_generation_call', id: 'first', result: '/9j/4A==' };
    const second = { ...first, id: 'second', result: '/9j/4Q==' };
    const responseGroup = {
      output: [first, second],
      tool_usage: { image_gen: { output_tokens_details: { image_tokens: 2000 } } },
    };
    const result = await execute(
      stream(
        { type: 'response.output_item.done', item: first },
        { type: 'response.completed', response: responseGroup },
      ),
    );
    expect(result.assets.map((asset) => readFileSync(asset.sourcePath, 'base64'))).toEqual([
      first.result,
      second.result,
    ]);
    expect(result.imageOutputCost).toEqual({});
    expect(list).toHaveBeenCalledTimes(1);

    const textOnly = [
      {
        id: 'open-text',
        enabled: true,
        architecture: { input_modalities: ['text'], output_modalities: ['text'] },
      },
      { id: 'open-vision', enabled: true, architecture: vision, structured_output: true },
    ];
    const testConnection = async (data: unknown[]) => {
      list.mockResolvedValueOnce(Response.json({ data }));
      return (await routes.request('/neon/test', { method: 'POST' })).json();
    };
    expect(
      await testConnection([
        ...textOnly,
        locked,
        { id: 'gemini-nano-banana-3', enabled: true, architecture: image },
      ]),
    ).toMatchObject({ ok: true, message: { code: 'neon.ok', params: { count: 1 } } });
    expect(await testConnection(textOnly)).toMatchObject({
      ok: false,
      message: { code: 'neon.absent' },
    });
    expect(
      await testConnection([
        ...textOnly,
        ...['gemini-3-pro-image', 'gemini-nano-banana-3'].map((id) => ({
          id,
          enabled: false,
          architecture: image,
          unavailable_reason: 'billing_country_required',
        })),
      ]),
    ).toMatchObject({ ok: false, message: { code: 'neon.country' } });
    const blocked = await (await routes.request('/preflight')).json();
    expect(
      blocked.providers.find((p: { providerId: string }) => p.providerId === 'neon'),
    ).toMatchObject({ canAttemptExecution: false, availableModels: [] });
    const check = (reason: string) => testConnection([{ ...locked, unavailable_reason: reason }]);
    expect(await check('paid_plan_required')).toMatchObject({
      ok: false,
      message: { code: 'neon.plan' },
    });
    expect(await check('daily_spend_limit_exceeded')).toMatchObject({
      ok: false,
      message: { code: 'neon.daily' },
    });
    expect(await check('policy_pending')).toMatchObject({
      message: { params: { reason: 'policy_pending' } },
    });
    expect(JSON.stringify(await check('https://invalid.example/fixture-token'))).not.toContain(
      'fixture-token',
    );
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

  it('publishes provider.credentials_updated only as ready when saving a usable key', async () => {
    const published: Array<{ type: string; payload: unknown }> = [];
    const entries = new Map<string, string>();
    const secretStore = createProviderSecretStore({
      os: null,
      file: {
        source: 'file',
        get: async (name) => entries.get(name) ?? null,
        set: async (name, value) => void entries.set(name, value),
        delete: async (name) => void entries.delete(name),
      },
    });
    const routes = createProviderRoutes({
      readProviderRuntimeSnapshot: async () => {
        throw new Error('not used');
      },
      readChatgptUsageStatus: async () => UNKNOWN_CHATGPT_USAGE,
      readChatgptCreditSpend: () => 'ask',
      secretStore,
      env: {},
      publish: (type, payload) => published.push({ type, payload }),
    });

    const saved = await routes.request('/grok/secrets/api_key', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ value: 'xai-secret-1234567890' }),
    });
    expect(saved.status).toBe(200);
    expect(published).toContainEqual({
      type: 'provider.credentials_updated',
      payload: { providerId: 'grok', ready: true },
    });

    published.length = 0;
    const removed = await routes.request('/grok/secrets/api_key', { method: 'DELETE' });
    expect(removed.status).toBe(200);
    expect(published).toContainEqual({
      type: 'provider.credentials_updated',
      payload: { providerId: 'grok', ready: false },
    });
  });
});
