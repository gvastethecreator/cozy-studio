import { Effect } from 'effect';
import { providerSync } from './providerEffect';
import { describe, expect, it } from 'vitest';

import {
  ExternalProviderImageError,
  fetchExternalProviderWithRetry,
  findFirstHostedImageUrl,
  findFirstInlineImageData,
  responseSnippet,
  storeHostedImageResult,
  storeInlineImageResult,
  storeInlineImageResults,
} from './externalProviderResults';

const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function inputToUrl(input: string | URL | Request) {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

describe('external provider results', () => {
  it('validates an entire ordered image group before saving distinct raster assets', () => {
    const writes: string[] = [];
    const input = {
      providerId: 'google',
      providerSlug: 'google',
      model: 'gemini-nano-banana-3',
      endpointBase: 'https://provider.example',
      job: { id: 'job-layers' },
      compiledInput: { sourceSpecId: 'spec-1', task: 'image_edit' as const },
      responseJson: {},
      requestAttempts: 1,
      startedAt: 0,
      files: {
        resolveLibraryPath: (...segments: string[]) => `D:/studio-library/${segments.join('/')}`,
        mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
        writeFile: ((filePath) =>
          writes.push(String(filePath))) as typeof import('node:fs').writeFileSync,
        now: () => 1,
      },
    };
    const png = { data: PNG_B64, mimeType: 'image/png' };
    expect(() =>
      Effect.runSync(
        Effect.scoped(
          storeInlineImageResults({
            ...input,
            images: [png, { data: 'AQID', mimeType: 'image/png' }],
          }),
        ),
      ),
    ).toThrow(ExternalProviderImageError);
    expect(writes).toEqual([]);
    const result = Effect.runSync(
      Effect.scoped(storeInlineImageResults({ ...input, images: [png, png] })),
    );
    expect(result.assets.map((asset) => asset.sourcePath)).toEqual([
      'D:/studio-library/assets/job-layers-google-1-1.png',
      'D:/studio-library/assets/job-layers-google-1-2.png',
    ]);
    expect(writes).toHaveLength(3);
  });
  it('finds hosted image URLs across common provider response shapes', () => {
    expect(findFirstHostedImageUrl({ images: [{ url: 'https://cdn.example/a.png' }] })).toBe(
      'https://cdn.example/a.png',
    );
    expect(
      findFirstHostedImageUrl({ data: { images: [{ url: 'https://cdn.example/b.png' }] } }),
    ).toBe('https://cdn.example/b.png');
    expect(
      findFirstHostedImageUrl({ output: { image: { url: 'https://cdn.example/c.png' } } }),
    ).toBe('https://cdn.example/c.png');
    expect(findFirstHostedImageUrl({ images: [{ notUrl: true }] })).toBeNull();
  });

  it('finds inline image data across Gemini response shapes', () => {
    expect(
      findFirstInlineImageData({
        output_image: { mime_type: 'image/png', data: 'AQID' },
      }),
    ).toEqual({ data: 'AQID', mimeType: 'image/png' });
    expect(
      findFirstInlineImageData({
        steps: [
          {
            type: 'model_output',
            content: [
              { type: 'image', thought: true, data: 'draft' },
              { type: 'image', mime_type: 'image/webp', data: 'BwgJ' },
            ],
          },
        ],
      }),
    ).toEqual({ data: 'BwgJ', mimeType: 'image/webp' });
    expect(
      findFirstInlineImageData({
        candidates: [
          {
            content: {
              parts: [{ text: 'ok' }, { inlineData: { mimeType: 'image/png', data: 'AQID' } }],
            },
          },
        ],
      }),
    ).toEqual({ data: 'AQID', mimeType: 'image/png' });
    expect(
      findFirstInlineImageData({
        parts: [
          { thought: true, inlineData: { data: 'draft' } },
          { inline_data: { data: 'BAUG' } },
        ],
      }),
    ).toEqual({
      data: 'BAUG',
      mimeType: null,
    });
    expect(
      findFirstInlineImageData({ outputs: [{ type: 'image', thought: true, data: 'draft' }] }),
    ).toBeNull();
    expect(
      findFirstInlineImageData({ candidates: [{ content: { parts: [{ text: 'no' }] } }] }),
    ).toBeNull();
  });

  it('redacts secrets in response snippets', () => {
    expect(responseSnippet('failure\u0000 secret-value with    whitespace', ['secret-value'])).toBe(
      'failure [redacted] with whitespace',
    );
  });

  it('retries transient responses and stores hosted image results', async () => {
    const calls: string[] = [];
    const sleeps: number[] = [];
    const writes: Array<{ filePath: string; content: unknown; encoding?: unknown }> = [];
    const fetch = async (input: string | URL | Request) => {
      calls.push(inputToUrl(input));
      if (calls.length === 1) {
        return new Response('temporary image failure', {
          status: 502,
          statusText: 'Bad Gateway',
        });
      }
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), {
        headers: { 'content-type': 'image/jpeg' },
      });
    };

    let transcriptFull = false;
    const store = () =>
      Effect.runPromise(
        Effect.scoped(
          storeHostedImageResult({
            providerId: 'test-provider',
            providerSlug: 'test',
            model: 'model-a',
            endpointBase: 'https://provider.example',
            job: { id: 'job/unsafe' },
            compiledInput: { sourceSpecId: 'spec-1', task: 'image_generate' },
            responseJson: { data: { images: [{ url: 'https://cdn.example/out.jpg' }] } },
            imageUrl: 'https://cdn.example/out.jpg',
            requestAttempts: 2,
            startedAt: 1000,
            fetch,
            files: {
              resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
              mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
              writeFile: ((filePath, content, encoding) => {
                if (transcriptFull && String(filePath).includes('transcripts'))
                  throw new Error('ENOSPC');
                writes.push({ filePath: String(filePath), content, encoding });
              }) as typeof import('node:fs').writeFileSync,
              now: () => 1200,
            },
            maxAttempts: 3,
            retryDelayMs: 25,
            sleep: (durationMs) =>
              providerSync(() => {
                sleeps.push(durationMs);
              }),
          }),
        ),
      );

    const result = await store();
    const normalizedTranscript = result.transcript.replaceAll('\\', '/');
    const transcriptWrite = writes.find((write) =>
      write.filePath.replaceAll('\\', '/').endsWith('/transcripts/job-unsafe/test.json'),
    );
    const transcript = JSON.parse(String(transcriptWrite?.content));

    expect(result).toMatchObject({
      assets: [
        {
          type: 'file',
          sourcePath: 'D:/studio-library/assets/job-unsafe-test-1200.jpg',
          mimeType: 'image/jpeg',
        },
      ],
      durationMs: 200,
    });
    expect(normalizedTranscript).toBe('D:/studio-library/transcripts/job-unsafe/test.json');
    expect(calls).toEqual(['https://cdn.example/out.jpg', 'https://cdn.example/out.jpg']);
    expect(sleeps).toEqual([25]);
    expect(transcript).toMatchObject({
      providerId: 'test-provider',
      model: 'model-a',
      requestAttempts: 2,
      imageAttempts: 2,
      responseShape: ['data'],
    });

    transcriptFull = true;
    expect((await store()).assets).toEqual(result.assets);
  });

  it('rejects an oversized hosted image before reading its body', async () => {
    let readBody = false;
    await expect(
      Effect.runPromise(
        Effect.scoped(
          storeHostedImageResult({
            providerId: 'test-provider',
            providerSlug: 'test',
            model: 'model-a',
            endpointBase: 'provider',
            job: { id: 'job-large' },
            compiledInput: { sourceSpecId: 'spec-1', task: 'image_generate' },
            responseJson: {},
            imageUrl: 'provider-image',
            requestAttempts: 1,
            startedAt: 0,
            fetch: async () => ({
              ok: true,
              status: 200,
              statusText: 'OK',
              headers: new Headers({
                'content-type': 'image/png',
                'content-length': String(26 * 1024 * 1024),
              }),
              json: async () => ({}),
              text: async () => '',
              arrayBuffer: async () => {
                readBody = true;
                return new ArrayBuffer(0);
              },
            }),
            files: {
              resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
              mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
              writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
              now: () => 1,
            },
            maxAttempts: 1,
            retryDelayMs: 1,
            sleep: () => providerSync(() => undefined),
          }),
        ),
      ),
    ).rejects.toThrow('25 MB limit');
    expect(readBody).toBe(false);
  });

  it('stores inline image results without a provider image download', () => {
    const writes: Array<{ filePath: string; content: unknown; encoding?: unknown }> = [];

    const result = Effect.runSync(
      Effect.scoped(
        storeInlineImageResult({
          providerId: 'google',
          providerSlug: 'google',
          model: 'gemini-3.1-flash-image',
          endpointBase: 'https://generativelanguage.googleapis.com/v1beta',
          job: { id: 'job-inline' },
          compiledInput: { sourceSpecId: 'spec-1', task: 'image_generate' },
          responseJson: { candidates: [] },
          image: { data: PNG_B64, mimeType: 'image/png' },
          requestAttempts: 1,
          startedAt: 1000,
          diagnostics: { requestFieldNames: ['contents'] },
          files: {
            resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
            mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
            writeFile: ((filePath, content, encoding) => {
              writes.push({ filePath: String(filePath), content, encoding });
            }) as typeof import('node:fs').writeFileSync,
            now: () => 1200,
          },
        }),
      ),
    );

    const assetWrite = writes.find((write) =>
      write.filePath.replaceAll('\\', '/').endsWith('/assets/job-inline-google-1200.png'),
    );
    const transcriptWrite = writes.find((write) =>
      write.filePath.replaceAll('\\', '/').endsWith('/transcripts/job-inline/google.json'),
    );
    const transcript = JSON.parse(String(transcriptWrite?.content));

    expect(result.assets[0]).toEqual({
      type: 'file',
      sourcePath: 'D:/studio-library/assets/job-inline-google-1200.png',
      mimeType: 'image/png',
    });
    expect(Buffer.isBuffer(assetWrite?.content)).toBe(true);
    const assetBuffer = assetWrite?.content as Buffer;
    expect(assetBuffer.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(transcript).toMatchObject({
      providerId: 'google',
      requestAttempts: 1,
      imageAttempts: 0,
      diagnostics: { requestFieldNames: ['contents'] },
    });
  });

  it('retries a local write after disk full and keeps the image if the transcript fails', async () => {
    let writes = 0;
    const result = await Effect.runPromise(
      Effect.scoped(
        storeInlineImageResult({
          providerId: 'chatgpt',
          providerSlug: 'chatgpt-http',
          model: 'gpt-image-2',
          endpointBase: 'https://chatgpt.com/backend-api/codex',
          job: { id: 'job-transcript' },
          compiledInput: { sourceSpecId: 'spec-1', task: 'image_edit' },
          responseJson: {},
          image: { data: PNG_B64, mimeType: 'image/png' },
          requestAttempts: 1,
          startedAt: 1000,
          files: {
            resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
            mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
            writeFile: ((filePath) => {
              if (String(filePath).includes('transcripts')) throw new Error('EBUSY');
              if (++writes === 1) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
            }) as typeof import('node:fs').writeFileSync,
            now: () => 1200,
          },
        }),
      ),
    );
    expect(writes).toBe(2);
    expect(result.assets[0]?.sourcePath).toBe(
      'D:/studio-library/assets/job-transcript-chatgpt-http-1200.png',
    );
  });

  it('rejects malformed inline image bytes before writing files', () => {
    expect(() =>
      Effect.runSync(
        Effect.scoped(
          storeInlineImageResult({
            providerId: 'google',
            providerSlug: 'google',
            model: 'model',
            endpointBase: 'https://provider.example',
            job: { id: 'job-invalid' },
            compiledInput: { sourceSpecId: 'spec-1', task: 'image_generate' },
            responseJson: {},
            image: { data: 'AQID', mimeType: 'image/png' },
            requestAttempts: 1,
            startedAt: 0,
            files: {
              resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
              mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
              writeFile: (() => {
                throw new Error('must not write');
              }) as typeof import('node:fs').writeFileSync,
              now: () => 1,
            },
          }),
        ),
      ),
    ).toThrow(ExternalProviderImageError);
  });

  it('returns final retryable failure after max attempts', async () => {
    const response = await Effect.runPromise(
      Effect.scoped(
        fetchExternalProviderWithRetry({
          label: 'test request',
          fetch: async () =>
            new Response('still down', { status: 503, statusText: 'Service Unavailable' }),
          input: 'https://provider.example',
          maxAttempts: 2,
          retryDelayMs: 1,
          sleep: () => providerSync(() => undefined),
        }),
      ),
    );

    expect(response.attempts).toBe(2);
    expect(response.response.ok).toBe(false);
    expect(response.response.status).toBe(503);

    for (const [body, expected] of [
      ['{"error":{"code":"insufficient_quota"}}', 1],
      ['Insufficient balance', 1],
      ['Quota exhausted per minute. See billing limits.', 2],
      ['', 2],
    ] as const) {
      let sends = 0;
      const result = await Effect.runPromise(
        Effect.scoped(
          fetchExternalProviderWithRetry({
            label: 'generation',
            input: 'https://provider.example',
            fetch: async () => {
              sends++;
              return new Response(body, {
                status: 429,
                headers: body ? { 'Retry-After': '1' } : {},
              });
            },
            maxAttempts: 2,
            retryDelayMs: 1,
            sleep: () => Effect.void,
          }).pipe(Effect.flatMap(({ response }) => Effect.promise(() => response.text()))),
        ),
      );
      expect(sends).toBe(expected);
      expect(result).toBe(body);
    }

    // A gateway timeout can hide a successful paid request even on a service
    // that does not bill its own failures.
    for (const status of [503, 504]) {
      let sends = 0;
      const submission = fetchExternalProviderWithRetry({
        label: 'generation',
        submissionJobId: 'job',
        unbilledServerErrors: status === 504,
        input: 'https://provider.example',
        init: { method: 'POST' },
        fetch: async () => {
          sends++;
          return new Response('', { status });
        },
        maxAttempts: 2,
        retryDelayMs: 1,
        sleep: () => Effect.void,
      });
      await expect(Effect.runPromise(Effect.scoped(submission))).rejects.toMatchObject({
        code: 'execution_uncertain',
      });
      expect(sends).toBe(1);
    }
  });

  it('interrupts a retry delay without sending another request', async () => {
    const controller = new AbortController();
    let delay = 0;
    let attempts = 0;
    const exit = await Effect.runPromiseExit(
      Effect.scoped(
        fetchExternalProviderWithRetry({
          label: 'cancelled request',
          fetch: async () => {
            attempts += 1;
            return new Response('', { status: 429, headers: { 'Retry-After': '12' } });
          },
          input: 'https://provider.example',
          maxAttempts: 3,
          retryDelayMs: 1000,
          sleep: (ms) =>
            Effect.sync(() => {
              delay = ms;
              controller.abort();
            }).pipe(Effect.andThen(Effect.never)),
        }),
      ),
      { signal: controller.signal },
    );
    expect(exit._tag).toBe('Failure');
    expect(attempts).toBe(1);
    expect(delay).toBe(12000);
  });
});
