import { once } from 'node:events';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import type { VisualAnalysisRequest } from '../../domain/analysis/contracts';
import { createAnalysisOutputSchema } from '../../domain/analysis/schema';
import { providerReadyForAnalysis, providerStatusLabel } from '../../domain/analysis/providers';
import {
  buildOllamaChatRequest,
  executeOllamaAnalysis,
  inspectOllama,
  OLLAMA_CONTEXT_TOKENS,
} from './ollamaVisual';
import { listVisualProviders } from './providers';
import { validateVisualRequest } from './requestValidation';

const model = 'local-vision:latest';
const digest = 'a'.repeat(64);
const modelRef = `sha256-${digest}:local`;
const tag = { name: model, model, digest };
const request: VisualAnalysisRequest = {
  schemaVersion: 2,
  providerId: 'ollama',
  scope: 'full',
  options: { generateTechnicalReport: true, generateGeneralPrompts: true },
  model,
  image: { mimeType: 'image/png', base64: 'AAAA' },
  systemInstruction: 'Describe the composition.',
  outputSchema: { type: 'object' },
};

const servers: ReturnType<typeof createServer>[] = [];
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        }),
    ),
  );
});

async function fakeOllama({
  version = '0.40.19',
  tags = [tag],
  tagsAfterShow = tags,
  show = { capabilities: ['vision'] } as Record<string, unknown>,
}: {
  version?: string;
  tags?: readonly (typeof tag)[];
  tagsAfterShow?: readonly (typeof tag)[];
  show?: Record<string, unknown>;
} = {}) {
  const calls: { path: string; body: unknown }[] = [];
  let showed = false;
  const server = createServer(async (incoming, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk);
    const path = incoming.url ?? '';
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
    calls.push({ path, body });
    let result: unknown;
    switch (path) {
      case '/api/version':
        result = { version };
        break;
      case '/api/tags':
        result = { models: showed ? tagsAfterShow : tags };
        break;
      case '/api/show':
        showed = true;
        result = show;
        break;
      case '/api/chat':
        result = { done: true, message: { content: '{"ok":true}' } };
        break;
      default:
        response.statusCode = 404;
        result = { error: 'Fixture route not found' };
    }
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(result));
  });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Loopback fixture did not bind');
  return { baseUrl: `http://127.0.0.1:${address.port}`, calls };
}

it('proves the installed model by digest and uses that same local-only reference to send the image', async () => {
  const { baseUrl, calls } = await fakeOllama();
  await expect(executeOllamaAnalysis(request, { baseUrl, timeoutMs: 5_000 })).resolves.toEqual({
    ok: true,
  });

  expect(calls.map(({ path }) => path)).toEqual([
    '/api/version',
    '/api/tags',
    '/api/show',
    '/api/tags',
    '/api/chat',
  ]);
  expect(calls[2].body).toEqual({ model: modelRef });
  expect(calls[4].body).toMatchObject({
    model: modelRef,
    options: { num_ctx: OLLAMA_CONTEXT_TOKENS },
    messages: [{ images: ['AAAA'] }],
  });
  expect(calls[4].body).not.toHaveProperty('think');
  // Qwen skips its reasoning pass for the schema-bound report.
  expect(buildOllamaChatRequest({ ...request, model: 'qwen3.8:27b' })).toMatchObject({
    think: false,
  });
});

it.each([
  ['remote model metadata', { show: { capabilities: ['vision'], remote_model: 'elsewhere' } }],
  [
    'remote host metadata',
    { show: { capabilities: ['vision'], remote_host: 'https://example.invalid' } },
  ],
  ['missing vision capability', { show: { details: { families: ['clip'] } } }],
  ['different installed tag', { tags: [{ ...tag, name: 'another:latest' }] }],
  ['changed manifest', { tagsAfterShow: [{ ...tag, digest: 'b'.repeat(64) }] }],
  ['older daemon', { version: '0.40.18' }],
] as const)('blocks %s without sending an image', async (_reason, options) => {
  const { baseUrl, calls } = await fakeOllama(options);
  await expect(executeOllamaAnalysis(request, { baseUrl, timeoutMs: 5_000 })).rejects.toMatchObject(
    {
      code: 'LOCAL_MODEL_MISSING',
    },
  );
  expect(calls.some(({ path }) => path === '/api/chat')).toBe(false);
});

it('omits cloud tags from the picker and rejects explicit cloud syntax before making a request', async () => {
  const cloud = 'visual:large-cloud';
  const { baseUrl, calls } = await fakeOllama({
    tags: [tag, { ...tag, name: cloud, model: cloud }],
  });
  await expect(
    inspectOllama(
      {
        id: 'ollama',
        label: 'Ollama',
        transport: 'local-http',
        automaticAnalysis: true,
        manualTransfer: false,
        availability: 'not-checked',
        authentication: 'not-checked',
        image: 'not-checked',
        text: 'not-checked',
        structuredReport: 'not-checked',
        protocol: 'not-checked',
        runtimeVerification: 'not-run',
        structuredOutput: 'native-schema',
        detail: '',
      },
      { baseUrl },
    ),
  ).resolves.toMatchObject({ models: [model] });
  expect(calls.filter(({ path }) => path === '/api/show')).toEqual([
    { path: '/api/show', body: { model: modelRef } },
  ]);
  const count = calls.length;
  await expect(
    executeOllamaAnalysis({ ...request, model: cloud }, { baseUrl, timeoutMs: 5_000 }),
  ).rejects.toMatchObject({ code: 'LOCAL_MODEL_MISSING' });
  expect(calls).toHaveLength(count);
});

it('requires an installed model name for Ollama at the HTTP boundary and rejects one for other clients', () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0, 0, 0, 0, 0]).toString(
    'base64',
  );
  const input = {
    ...request,
    image: { mimeType: 'image/png' as const, base64: png },
    systemInstruction: 'Analyze only the image supplied by the user. Return the entire report.',
    outputSchema: createAnalysisOutputSchema(),
  };
  expect(validateVisualRequest(input).model).toBe(model);
  expect(() => validateVisualRequest({ ...input, model: undefined })).toThrow(/model/);
  expect(() => validateVisualRequest({ ...input, model: '../etc' })).toThrow(/model/);
  expect(() => validateVisualRequest({ ...input, providerId: 'claude-code' })).toThrow(/model/);
});

it('tells ready, no vision model, not installed and not running apart, without pulling or chatting', async () => {
  const descriptor = listVisualProviders().find((item) => item.id === 'ollama')!;
  const { baseUrl, calls } = await fakeOllama();
  const ready = await inspectOllama(descriptor, { baseUrl });
  expect(providerReadyForAnalysis('ollama', [ready])).toBe(true);
  expect(calls.map(({ path }) => path)).not.toContain('/api/pull');
  expect(calls.map(({ path }) => path)).not.toContain('/api/chat');

  const text = await fakeOllama({ show: { capabilities: ['completion'] } });
  const noVision = await inspectOllama(descriptor, { baseUrl: text.baseUrl });
  expect(providerReadyForAnalysis('ollama', [noVision])).toBe(false);

  const missing = await inspectOllama(descriptor, {
    baseUrl: 'http://127.0.0.1:9',
    executable: path.join(tmpdir(), 'missing-ollama-fixture.exe'),
  });
  const key = (name: string) => name;
  expect(providerStatusLabel(missing, key)).toBe('promptWizard.settings.status.ollamaMissing');
  // Node answers --version, standing in for an installed but stopped Ollama.
  const stopped = await inspectOllama(descriptor, {
    baseUrl: 'http://127.0.0.1:9',
    executable: process.execPath,
  });
  expect(providerStatusLabel(stopped, key)).toBe('promptWizard.settings.status.ollamaStopped');
});
