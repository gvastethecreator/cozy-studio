import { once } from 'node:events';
import { createServer } from 'node:http';
import { afterEach, expect, it } from 'vitest';
import type { VisualAnalysisRequest } from '../../domain/analysis/contracts';
import { executeOllamaAnalysis, inspectOllama } from './ollamaVisual';

const model = 'local-vision:latest';
const digest = 'a'.repeat(64);
const modelRef = `sha256-${digest}:local`;
const tag = { name: model, model, digest };
const request: VisualAnalysisRequest = {
  schemaVersion: 1,
  providerId: 'ollama',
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
  await expect(executeOllamaAnalysis(request, { baseUrl })).resolves.toEqual({ ok: true });

  expect(calls.map(({ path }) => path)).toEqual([
    '/api/version',
    '/api/tags',
    '/api/show',
    '/api/tags',
    '/api/chat',
  ]);
  expect(calls[2].body).toEqual({ model: modelRef });
  expect(calls[4].body).toMatchObject({ model: modelRef, messages: [{ images: ['AAAA'] }] });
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
  await expect(executeOllamaAnalysis(request, { baseUrl })).rejects.toMatchObject({
    code: 'LOCAL_MODEL_MISSING',
  });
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
    executeOllamaAnalysis({ ...request, model: cloud }, { baseUrl }),
  ).rejects.toMatchObject({ code: 'LOCAL_MODEL_MISSING' });
  expect(calls).toHaveLength(count);
});
