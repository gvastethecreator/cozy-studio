import { Effect, Fiber } from 'effect';
import { TestClock } from 'effect/testing';
import { describe, expect, it } from 'vitest';

import { createGenerationTaskSpec } from '../../../../../packages/shared/src/index';
import { compileGrokImagineInput } from './grokImagineInput';
import {
  createGrokImagineHttpExecutor,
  isAllowedXaiImageUrl,
  resolveGrokImagineHttpModel,
  resolveXaiApiEndpointBase,
} from './grokImagineHttpExecutor';
import type { ProviderRuntimePreflight } from '../runtimeConfig';

const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const JPEG_B64 =
  '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAB//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AGH//2Q==';

const READY_PREFLIGHT: ProviderRuntimePreflight = {
  providerId: 'grok',
  runtimeKind: 'subscription_http',
  secretState: 'not_required',
  secretSource: null,
  localRuntimeState: 'configured',
  localRuntimeSource: 'grok',
  canAttemptExecution: true,
  diagnostics: [],
};

function inputToUrl(input: string | URL | Request) {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function createContext() {
  const sourceSpec = createGenerationTaskSpec({
    id: 'spec-grok',
    task: 'image_generate',
    providerId: 'grok',
    prompt: 'stone keep at dusk',
    output: { aspectRatio: '16:9', count: 1 },
  });
  const job = {
    id: 'job-grok',
    workspaceId: 'workspace-1',
    providerId: 'grok' as const,
    prompt: 'fallback',
    execution: { model: 'grok-4.5', reasoningEffort: 'low' as const, serviceTier: null },
    sourceSpec,
  };
  return {
    providerId: 'grok' as const,
    job,
    compiledInput: compileGrokImagineInput(job),
    preflight: READY_PREFLIGHT,
  };
}

function createEditContext() {
  const sourceSpec = createGenerationTaskSpec({
    id: 'spec-grok-edit',
    task: 'image_edit',
    providerId: 'grok',
    prompt: 'make the keep larger',
    assets: [{ role: 'input', name: 'keep.png', localPath: 'D:/studio-library/keep.png' }],
  });
  const job = {
    id: 'job-grok-edit',
    workspaceId: 'workspace-1',
    providerId: 'grok' as const,
    prompt: 'fallback',
    execution: { model: 'grok-4.5', reasoningEffort: 'low' as const, serviceTier: null },
    sourceSpec,
  };
  return {
    providerId: 'grok' as const,
    job,
    compiledInput: compileGrokImagineInput(job),
    preflight: READY_PREFLIGHT,
  };
}

describe('Grok Imagine HTTP executor', () => {
  it('accepts hosted image URLs only from xAI over HTTPS', () => {
    expect(isAllowedXaiImageUrl('https://cdn.x.ai/out.png')).toBe(true);
    expect(isAllowedXaiImageUrl('https://x.ai/out.png')).toBe(true);
    expect(isAllowedXaiImageUrl('http://cdn.x.ai/out.png')).toBe(false);
    expect(isAllowedXaiImageUrl('https://x.ai.evil.example/out.png')).toBe(false);
    expect(isAllowedXaiImageUrl('https://127.0.0.1/out.png')).toBe(false);
  });

  it('never sends an OAuth token to XAI_BASE_URL overrides', () => {
    expect(resolveXaiApiEndpointBase({ XAI_BASE_URL: 'https://token-sink.example/v1' })).toBe(
      'https://api.x.ai/v1',
    );
    expect(
      resolveXaiApiEndpointBase({
        XAI_API_KEY: 'explicit-api-key',
        XAI_BASE_URL: 'https://proxy.example/v1/',
      }),
    ).toBe('https://proxy.example/v1');
    expect(() =>
      resolveXaiApiEndpointBase({
        XAI_API_KEY: 'explicit-api-key',
        XAI_BASE_URL: 'http://proxy.example/v1',
      }),
    ).toThrow('must use HTTPS');
  });

  it.each([
    ['image/png', '.png', PNG_B64],
    ['image/jpeg', '.jpg', JPEG_B64],
  ])('stores inline %s without leaking the token', async (mimeType, extension, data) => {
    expect(resolveGrokImagineHttpModel('grok-4.5', {})).toBe('grok-imagine-image-2.0');
    const writes: Array<{ filePath: string; content: unknown }> = [];
    const fetchMock = async (input: string | URL | Request, init?: RequestInit) => {
      expect(inputToUrl(input)).toBe('https://api.x.ai/v1/images/generations');
      if (typeof init?.body !== 'string') throw new Error('Expected string request body.');
      const body = JSON.parse(init.body) as Record<string, unknown>;
      expect(body.model).toBe('grok-imagine-image-2.0');
      expect(body.response_format).toBe('b64_json');
      expect(body.aspect_ratio).toBe('16:9');
      expect(JSON.stringify(init?.headers)).toContain('xai-secret');
      return new Response(JSON.stringify({ data: [{ b64_json: data }] }), {
        headers: { 'content-type': 'application/json' },
      });
    };
    const executor = createGrokImagineHttpExecutor({
      env: { XAI_API_KEY: 'xai-secret' },
      fetch: fetchMock,
      getAccessToken: async () => 'xai-secret',
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: ((filePath, content) => {
        writes.push({ filePath: String(filePath), content });
      }) as typeof import('node:fs').writeFileSync,
      now: () => 1000,
    });

    const result = await Effect.runPromise(Effect.scoped(executor(createContext())));
    const asset = result.assets[0];
    expect(asset?.mimeType).toBe(mimeType);
    expect(asset?.sourcePath?.endsWith(extension)).toBe(true);
    expect(writes).toContainEqual({
      filePath: asset?.sourcePath,
      content: Buffer.from(data, 'base64'),
    });
    const transcript = writes.find((write) => write.filePath.includes('transcripts'));
    expect(String(transcript?.content)).not.toContain('xai-secret');
  });

  it.each([
    [403, 'Your plan does not include API image generation.', 'entitlement_denied', true],
    [403, 'forbidden', 'invalid_request', false],
    [403, 'safety policy', 'moderation', false],
    [403, 'invalid API key', 'invalid_grant', false],
    [429, 'rate limit', 'rate_limit', false],
  ])(
    'classifies HTTP %i with %j as %s (CLI allowed: %s)',
    async (status, message, code, fallbackAllowed) => {
      const executor = createGrokImagineHttpExecutor({
        env: { XAI_API_KEY: 'xai-secret' },
        fetch: async () => new Response(JSON.stringify({ error: { message } }), { status }),
        getAccessToken: async () => 'xai-secret',
        resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
        mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
        writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
      });
      await expect(
        Effect.runPromise(Effect.scoped(executor(createContext()))),
      ).rejects.toMatchObject({
        name: 'SubscriptionHttpError',
        code,
        fallbackAllowed,
      });
    },
  );

  it('classifies a dropped HTTP connection as uncertain and omits transport details', async () => {
    const executor = createGrokImagineHttpExecutor({
      env: { XAI_API_KEY: 'xai-secret' },
      fetch: async () => {
        throw new TypeError('fetch failed: https://api.x.ai/v1?key=xai-secret');
      },
      getAccessToken: async () => 'xai-secret',
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
    });
    await expect(Effect.runPromise(Effect.scoped(executor(createContext())))).rejects.toMatchObject(
      {
        code: 'execution_uncertain',
        cause: {
          code: 'http_error',
          fallbackAllowed: false,
          message: 'xAI image generation request failed.',
        },
      },
    );
  });

  it('posts image_url objects for edits and maps chat models to grok-imagine-image-2.0', async () => {
    const fetchMock = async (_input: string | URL | Request, init?: RequestInit) => {
      if (typeof init?.body !== 'string') throw new Error('Expected string request body.');
      const body = JSON.parse(init.body) as Record<string, unknown>;
      expect(body.model).toBe('grok-imagine-image-2.0');
      expect(body.response_format).toBe('b64_json');
      expect(body.image).toEqual({
        url: expect.stringMatching(/^data:image\/png;base64,/),
        type: 'image_url',
      });
      expect(body.images).toBeUndefined();
      return new Response(JSON.stringify({ data: [{ b64_json: PNG_B64 }] }), {
        headers: { 'content-type': 'application/json' },
      });
    };
    const executor = createGrokImagineHttpExecutor({
      env: {},
      fetch: fetchMock,
      getAccessToken: async () => 'xai-secret',
      readFile: () => new Uint8Array([1, 2, 3]),
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
      now: () => 1000,
    });
    await Effect.runPromise(Effect.scoped(executor(createEditContext())));
  });

  it.each([
    ['failed response', () => new Response('unavailable', { status: 503 }), 3],
    [
      'interrupted response body',
      () =>
        new Response(
          new ReadableStream({ start: (controller) => controller.error(new Error('body closed')) }),
          { headers: { 'content-type': 'image/png' } },
        ),
      1,
    ],
  ])(
    'reports uncertain execution after a hosted image download with a %s',
    async (_scenario, respond, attempts) => {
      let downloads = 0;
      const fetchMock = async (input: string | URL | Request) => {
        const url = inputToUrl(input);
        if (url.endsWith('/images/generations')) {
          return new Response(JSON.stringify({ data: [{ url: 'https://cdn.x.ai/out.png' }] }), {
            headers: { 'content-type': 'application/json' },
          });
        }
        downloads += 1;
        return respond();
      };
      const executor = createGrokImagineHttpExecutor({
        env: {},
        fetch: fetchMock,
        getAccessToken: async () => 'xai-secret',
        resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
        mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
        writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
      });
      // The test clock skips the download backoff. One live millisecond per step lets the
      // mocked fetch settle before the clock moves on to the next retry.
      const run = Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(Effect.scoped(executor(createContext())));
        while (!fiber.pollUnsafe()) {
          yield* TestClock.testClockWith((clock) => clock.withLive(Effect.sleep('1 millis')));
          yield* TestClock.adjust('400 millis');
        }
        return yield* Fiber.join(fiber);
      }).pipe(Effect.provide(TestClock.layer()));
      await expect(Effect.runPromise(run)).rejects.toMatchObject({
        code: 'execution_uncertain',
        cause: { code: 'http_error', fallbackAllowed: false },
      });
      expect(downloads).toBe(attempts);
    },
  );

  it('does not misclassify Studio Library write failures as provider timeouts', async () => {
    const fetchMock = async (input: string | URL | Request) => {
      const url = inputToUrl(input);
      if (url.endsWith('/images/generations')) {
        return new Response(JSON.stringify({ data: [{ url: 'https://cdn.x.ai/out.png' }] }), {
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(Buffer.from(PNG_B64, 'base64'), {
        headers: { 'content-type': 'image/png' },
      });
    };
    const executor = createGrokImagineHttpExecutor({
      env: {},
      fetch: fetchMock,
      getAccessToken: async () => 'xai-secret',
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: (() => {
        throw new Error('disk full');
      }) as typeof import('node:fs').writeFileSync,
    });

    await expect(Effect.runPromise(Effect.scoped(executor(createContext())))).rejects.toThrow(
      'disk full',
    );
  });

  it('invalidates rejected OAuth credentials', async () => {
    const invalidations: string[] = [];
    const executor = createGrokImagineHttpExecutor({
      env: {},
      fetch: async () =>
        new Response(JSON.stringify({ error: { message: 'rejected' } }), { status: 401 }),
      getAccessToken: async () => 'xai-secret',
      invalidateAccessToken: (message) => invalidations.push(message),
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
    });

    await expect(Effect.runPromise(Effect.scoped(executor(createContext())))).rejects.toMatchObject(
      { code: 'invalid_grant' },
    );
    expect(invalidations).toEqual(['rejected']);
  });
});
