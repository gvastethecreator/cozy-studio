import { Effect } from 'effect';
import { afterEach, describe, expect, it } from 'vitest';
import { createGenerationTaskSpec } from '../../../../../packages/shared/src';
import {
  validateCustomProviderDescriptor,
  type CustomProviderDescriptor,
} from '../../../../../packages/shared/src/customProviders';
import { getProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import { openTestDatabase } from '../../db/testDatabase';
import { readProviderCapabilities } from '../../providerCapabilities';
import { compileCustomOpenaiImagesInput } from '../externalProviderInputs';
import { getProviderAdapter } from '../registry';
import { createCustomOpenaiImagesExecutor } from './customOpenaiImagesExecutor';
import {
  loadCustomProviders,
  markCustomProviderSucceeded,
  removeCustomProvider,
  saveCustomProvider,
} from './customProviderStore';

const PNG_BYTES = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

function descriptor(patch: Record<string, unknown> = {}): CustomProviderDescriptor {
  const result = validateCustomProviderDescriptor({
    schemaVersion: 1,
    id: 'custom.fixture',
    kind: 'openai-images',
    label: 'Fixture server',
    baseUrl: 'http://127.0.0.1:8080/v1',
    model: 'fixture-model',
    auth: { type: 'header', headerName: 'X-Fixture-Key' },
    tasks: ['image_generation'],
    request: { extraInput: { steps: 4 } },
    ...patch,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.descriptor;
}

afterEach(() => loadCustomProviders(null));

describe('custom providers', () => {
  it('registers a saved provider, snapshots it at intake and drops it on removal', () => {
    const db = openTestDatabase();
    saveCustomProvider(descriptor(), '2026-12-10T00:00:00.000Z', db);

    const adapter = getProviderAdapter('custom.fixture');
    expect(adapter?.workerTarget).toBe('external');
    expect(getProviderManifest('custom.fixture')).toMatchObject({
      origin: 'custom',
      tested: false,
    });
    const capability = readProviderCapabilities(
      { defaultProviderId: 'chatgpt' },
      { env: {} },
    ).providers.find((entry) => entry.providerId === 'custom.fixture');
    // No key saved yet, so the provider is listed but cannot run.
    expect(capability).toMatchObject({ secretState: 'missing', canExecute: false });

    // The snapshot comes from the saved descriptor, never from the request.
    const resolved = adapter?.intake?.resolveProviderOptions?.({
      request: { execution: { providerOptions: { custom: { baseUrl: 'https://evil.example' } } } },
    } as never);
    expect(resolved).toMatchObject({
      ok: true,
      providerOptions: { custom: { id: 'custom.fixture', baseUrl: 'http://127.0.0.1:8080/v1' } },
    });

    markCustomProviderSucceeded('custom.fixture', '2026-12-10T01:00:00.000Z', db);
    expect(getProviderManifest('custom.fixture')?.tested).toBe(true);
    expect(removeCustomProvider('custom.fixture', db)).toBe(true);
    expect(getProviderAdapter('custom.fixture')).toBeNull();
  });

  it('posts to the captured server with its key header and keeps the key out of errors', async () => {
    const snapshot = descriptor();
    const job = {
      id: 'job-custom',
      workspaceId: 'workspace-1',
      providerId: 'custom.fixture',
      prompt: 'fallback prompt',
      execution: {
        model: 'fixture-model',
        reasoningEffort: 'minimal' as const,
        providerOptions: { custom: snapshot },
      },
      sourceSpec: createGenerationTaskSpec({
        id: 'spec-custom',
        task: 'image_generate',
        providerId: 'custom.fixture',
        prompt: 'small brass key',
        output: { aspectRatio: '16:9' },
      }),
    };
    const calls: Array<{ input: string; init?: RequestInit }> = [];
    let reply: () => Response = () =>
      new Response(JSON.stringify({ data: [{ b64_json: PNG_BYTES.toString('base64') }] }));
    const executor = createCustomOpenaiImagesExecutor({
      fetch: async (input, init) => {
        calls.push({ input: input as string, init });
        return reply();
      },
      secretStore: () =>
        ({ read: () => ({ value: 'fixture-secret-value', source: 'file' }) }) as never,
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
      now: () => 1000,
      maxAttempts: 1,
    });
    const run = () =>
      Effect.runPromise(
        Effect.scoped(
          executor({
            providerId: 'custom.fixture',
            job,
            compiledInput: compileCustomOpenaiImagesInput(job),
            preflight: {} as never,
          }),
        ),
      );

    const result = await run();
    expect(calls[0].input).toBe('http://127.0.0.1:8080/v1/images/generations');
    expect(calls[0].init?.headers).toMatchObject({ 'X-Fixture-Key': 'fixture-secret-value' });
    expect(JSON.parse(calls[0].init?.body as string)).toEqual({
      steps: 4,
      model: 'fixture-model',
      prompt: expect.stringContaining('small brass key'),
      n: 1,
      size: '1024x576',
      response_format: 'b64_json',
    });
    expect(result.assets[0]?.mimeType).toBe('image/png');

    reply = () => new Response('bad key fixture-secret-value', { status: 401 });
    await expect(run()).rejects.toThrow(/401.*\[redacted\]/);

    // A remote image address must be https or the provider's own origin.
    reply = () => new Response(JSON.stringify({ data: [{ url: 'http://10.0.0.5/image.png' }] }));
    await expect(run()).rejects.toThrow(/does not download/);
  });
});
