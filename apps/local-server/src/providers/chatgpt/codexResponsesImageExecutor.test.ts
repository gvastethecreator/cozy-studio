import { Effect } from 'effect';
import { describe, expect, it, vi } from 'vitest';

import { createGenerationTaskSpec } from '../../../../../packages/shared/src/index';
import { createChatgptResponsesImageExecutor } from './chatgptResponsesImageExecutor';
import {
  CODEX_HTTP_EXECUTION_DEFAULTS,
  CODEX_HTTP_IMAGE_MODEL,
  CODEX_HTTP_IMAGE_MODELS,
  type JobExecutionOptions,
  type JobRemoteExecution,
  resolveCodexExecutionPolicy,
} from '../../../../../packages/shared/src/index';
import { SubscriptionHttpError } from '../subscriptionHttpError';

const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function httpExecution(size = '1024x1024'): JobExecutionOptions {
  return {
    ...CODEX_HTTP_EXECUTION_DEFAULTS,
    providerOptions: {
      codex: {
        transport: 'subscription_http',
        image: { model: CODEX_HTTP_IMAGE_MODEL, size, quality: 'medium' },
      },
    },
  };
}

describe('ChatGPT responses image executor and captured Codex HTTP jobs', () => {
  it.each(['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'] as const)(
    'sends %s and keeps the returned tool model separate',
    async (requestedModel) => {
      const writes: Array<{ filePath: string; content: unknown }> = [];
      const checkpoint = vi.fn();
      const reportedModel =
        requestedModel === 'gpt-image-2.6-sunburst' ? 'provider-item-model' : 'gpt-image-2-codex';
      let payload: Record<string, unknown> | undefined;
      const executor = createChatgptResponsesImageExecutor({
        readFile: () => Buffer.from(PNG_B64, 'base64'),
        getAccessToken: async () => 'codex-secret',
        fetch: async (_url, init) => {
          payload = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<
            string,
            unknown
          >;
          const raw = [
            `data: ${JSON.stringify({
              type: 'response.created',
              response: {
                model: 'gpt-6-sol',
                tools: [{ type: 'image_generation', model: 'gpt-image-2-codex' }],
              },
            })}`,
            '',
            'event: response.output_item.done',
            `data: ${JSON.stringify({
              type: 'image_generation_call',
              ...(requestedModel === 'gpt-image-2.6-sunburst' ? { model: reportedModel } : {}),
              partial_image_b64: 'partial',
              result: PNG_B64,
            })}`,
            '',
            `data: ${JSON.stringify({
              type: 'response.completed',
              response: {
                model: 'gpt-6-sol',
                tools: [
                  {
                    type: 'image_generation',
                    ...(requestedModel === 'gpt-image-2.6-sunburst'
                      ? { model: 'gpt-image-2-codex' }
                      : {}),
                  },
                ],
              },
            })}`,
            '',
            'data: [DONE]',
            '',
          ].join('\n');
          return new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                const bytes = new TextEncoder().encode(raw);
                controller.enqueue(bytes.slice(0, 23));
                controller.enqueue(bytes.slice(23, 57));
                controller.enqueue(bytes.slice(57));
                controller.close();
              },
            }),
            { headers: { 'content-type': 'text/event-stream' } },
          );
        },
        resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
        mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
        writeFile: ((filePath, content) => {
          writes.push({ filePath: String(filePath), content });
        }) as typeof import('node:fs').writeFileSync,
        now: () => 1,
      });
      const result = await Effect.runPromise(
        Effect.scoped(
          executor({
            id: 'job-chatgpt',
            providerId: 'chatgpt',
            workspaceId: 'workspace-1',
            prompt: 'stone keep',
            checkpointRemoteExecution: checkpoint,
            execution: {
              ...CODEX_HTTP_EXECUTION_DEFAULTS,
              providerOptions: {
                chatgpt: {
                  image: {
                    model: requestedModel,
                    size: '1536x864',
                    quality: 'medium',
                    background: 'transparent',
                  },
                },
              },
            },
            sourceSpec: createGenerationTaskSpec({
              id: 'spec-wide',
              task: 'image_generate',
              providerId: 'chatgpt',
              prompt: 'stone keep',
              assets: [
                { role: 'reference', name: 'ref.png', localPath: 'D:/studio-library/ref.png' },
              ],
              output: { aspectRatio: '16:9', imageSize: '1536x864', background: 'transparent' },
            }),
          }),
        ),
      );
      expect(result.assets).toHaveLength(1);
      expect(result).toMatchObject({ threadId: null, turnId: null });
      expect(payload).toMatchObject({
        input: [
          {
            content: [
              expect.objectContaining({ type: 'input_text' }),
              { type: 'input_image', image_url: `data:image/png;base64,${PNG_B64}` },
            ],
          },
        ],
      });
      expect(payload).toMatchObject({
        model: 'gpt-6-sol',
        tools: [
          {
            type: 'image_generation',
            model: requestedModel,
            size: '1536x864',
            quality: 'medium',
            background: 'transparent',
          },
        ],
      });
      expect(payload).not.toHaveProperty('reasoning');
      expect(payload).not.toHaveProperty('service_tier');
      expect(JSON.stringify(payload?.input)).toContain(
        'requested 16:9 aspect ratio and 1536x864 size',
      );
      expect(JSON.stringify(payload?.input)).toContain(
        'takes precedence over reference dimensions',
      );
      const transcript = writes.find((write) => String(write.filePath).includes('transcripts'));
      expect(String(transcript?.content)).not.toContain('codex-secret');
      const reportedSource =
        requestedModel === 'gpt-image-2.6-sunburst' ? 'image_generation_call' : 'response.tools';
      expect(checkpoint).toHaveBeenLastCalledWith({
        providerId: 'chatgpt',
        phase: 'completed',
        startedAt: 1,
        reportedImageModel: reportedModel,
        reportedImageModelSource: reportedSource,
      });
      expect(JSON.parse(String(transcript?.content))).toMatchObject({
        model: requestedModel,
        diagnostics: {
          requestedImageModel: requestedModel,
          reportedImageModel: reportedModel,
          reportedImageModelSource: reportedSource,
        },
      });
    },
  );

  it('sends a 4K image size and lets the local save outlive the HTTP timeout', async () => {
    let writes = 0;
    let payload: Record<string, unknown> | undefined;
    const checkpoint = vi.fn();
    const executor = createChatgptResponsesImageExecutor({
      requestTimeoutMs: 500,
      getAccessToken: async () => 'codex-secret',
      fetch: async (_url, init) => {
        payload = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<
          string,
          unknown
        >;
        return new Response(
          [
            'event: response.output_item.done',
            `data: {"type":"image_generation_call","result":"${PNG_B64}"}`,
            '',
            'data: [DONE]',
            '',
          ].join('\n'),
          { headers: { 'content-type': 'text/event-stream' } },
        );
      },
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: ((file) => {
        if (String(file).endsWith('.png') && ++writes === 1)
          throw Object.assign(new Error('full'), { code: 'ENOSPC' });
      }) as typeof import('node:fs').writeFileSync,
      now: () => 1,
    });
    await Effect.runPromise(
      Effect.scoped(
        executor({
          id: 'job-4k',
          workspaceId: 'workspace-1',
          prompt: 'stone keep',
          checkpointRemoteExecution: checkpoint,
          execution: httpExecution('3840x2160'),
          sourceSpec: createGenerationTaskSpec({
            id: 'spec-4k',
            task: 'image_generate',
            providerId: 'codex',
            prompt: 'stone keep',
            output: { aspectRatio: '16:9', imageSize: '3840x2160' },
          }),
        }),
      ),
    );
    expect(writes).toBe(2);
    expect(payload).toMatchObject({
      tools: [{ type: 'image_generation', size: '3840x2160' }],
    });
    expect(checkpoint).toHaveBeenLastCalledWith({
      providerId: 'codex',
      phase: 'completed',
      startedAt: 1,
    });
  });

  it('accepts each available GPT Image contract without changing the selected model', () => {
    for (const imageModel of CODEX_HTTP_IMAGE_MODELS) {
      const policy = resolveCodexExecutionPolicy(
        {
          ...CODEX_HTTP_EXECUTION_DEFAULTS,
          providerOptions: {
            codex: { transport: 'subscription_http', imageModel: imageModel.id },
          },
        },
        { output: { aspectRatio: '1:1' }, assets: [] },
        'subscription_http',
      );
      expect(policy.image?.model).toBe(imageModel.id);
    }
  });

  it.each([
    {
      name: 'a completed response without an image fails with the model reply',
      events: [
        {
          type: 'response.output_item.done',
          item: {
            type: 'message',
            content: [{ type: 'output_text', text: "I can't help create that image." }],
          },
        },
        { type: 'response.completed', response: { output: [] } },
      ],
      expected: {
        name: 'SubscriptionHttpError',
        code: 'empty_response',
        message: expect.stringContaining("I can't help create that image."),
      },
      lastPhase: 'failed',
    },
    {
      name: 'a completed response whose image call failed fails',
      events: [
        {
          type: 'response.output_item.done',
          item: { type: 'image_generation_call', status: 'failed' },
        },
        { type: 'response.completed', response: { output: [] } },
      ],
      expected: {
        name: 'SubscriptionHttpError',
        code: 'empty_response',
        message: expect.stringContaining('image call ended as failed'),
      },
      lastPhase: 'failed',
    },
    {
      name: 'a stream that ends before the response completes stays uncertain',
      events: [{ type: 'response.created', response: { output: [] } }],
      expected: { code: 'execution_uncertain' },
      lastPhase: 'submitting',
    },
  ])('$name', async ({ events, expected, lastPhase }) => {
    const checkpoint = vi.fn();
    const executor = createChatgptResponsesImageExecutor({
      getAccessToken: async () => 'codex-secret',
      fetch: async () =>
        new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), {
          headers: { 'content-type': 'text/event-stream' },
        }),
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
    });
    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor({
            id: 'job-empty',
            workspaceId: 'workspace-1',
            prompt: 'stone keep',
            checkpointRemoteExecution: checkpoint,
            execution: httpExecution(),
          }),
        ),
      ),
    ).rejects.toMatchObject(expected);
    expect(checkpoint).toHaveBeenLastCalledWith(expect.objectContaining({ phase: lastPhase }));
  });

  it('reports ChatGPT 403 as entitlement without switching transports', async () => {
    const executor = createChatgptResponsesImageExecutor({
      getAccessToken: async () => 'codex-secret',
      fetch: async () =>
        new Response(JSON.stringify({ error: { message: 'forbidden' } }), { status: 403 }),
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
    });
    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor({
            id: 'job-forbidden',
            workspaceId: 'workspace-1',
            prompt: 'stone keep',
            checkpointRemoteExecution: vi.fn(),
            execution: httpExecution(),
          }),
        ),
      ),
    ).rejects.toMatchObject({
      code: 'entitlement_denied',
      fallbackAllowed: false,
      httpStatus: 403,
    } satisfies Partial<SubscriptionHttpError>);
  });

  it.each([
    {
      status: 429,
      error: { code: 'insufficient_quota', message: 'Usage exhausted' },
      expected: 'source_limit',
    },
    {
      status: 429,
      error: { code: 'rate_limit_exceeded', message: 'The usage limit has been reached' },
      expected: 'rate_limit',
    },
    { status: 429, error: { message: 'Too many requests' }, expected: 'rate_limit' },
    {
      status: 429,
      error: { message: 'The usage limit has been reached' },
      expected: 'source_limit',
    },
    {
      status: 400,
      error: { code: 'access_denied', message: 'Rate limit' },
      expected: 'entitlement_denied',
    },
  ])(
    'classifies HTTP $status/$expected from structured codes before text',
    async ({ status, error, expected }) => {
      const executor = createChatgptResponsesImageExecutor({
        getAccessToken: async () => 'codex-secret',
        fetch: async () =>
          new Response(JSON.stringify({ error }), { status, headers: { 'Retry-After': '30' } }),
      });
      await expect(
        Effect.runPromise(
          Effect.scoped(
            executor({
              id: 'job-http-limit',
              workspaceId: 'workspace-1',
              prompt: 'stone keep',
              checkpointRemoteExecution: vi.fn(),
              execution: httpExecution(),
            }),
          ),
        ),
      ).rejects.toMatchObject({ code: expected, fallbackAllowed: false, retryAfterSeconds: 30 });
    },
  );

  it.each([
    {
      event: {
        type: 'response.failed',
        response: { error: { code: 'rate_limit_exceeded', message: 'quota exhausted' } },
      },
      code: 'rate_limit',
      message: expect.stringContaining('temporarily limited'),
    },
    {
      event: {
        type: 'response.failed',
        response: { error: { code: 'insufficient_quota', message: 'retry later' } },
      },
      code: 'source_limit',
      message: expect.stringContaining('reported a usage limit'),
    },
    {
      event: {
        type: 'response.failed',
        error: { message: 'safety system rejected codex-secret\u0000' },
      },
      code: 'moderation',
      message: 'safety system rejected [redacted]',
    },
    {
      event: {
        type: 'response.failed',
        response: {
          status: 'failed',
          error: { message: 'safety system rejected codex-secret\u0000' },
        },
      },
      code: 'moderation',
      message: 'safety system rejected [redacted]',
    },
    {
      event: {
        type: 'response.failed',
        response: { status: 'failed', error: { message: 'The usage limit has been reached' } },
      },
      code: 'source_limit',
      // The executor reads the usage state after a limit error and names its next step.
      usage: {
        state: 'exhausted' as const,
        windowPercentLeft: 0,
        windowLabel: 'Weekly',
        resetsAt: null,
        creditBalance: 0,
        creditsUnlimited: false,
      },
      message: expect.stringContaining('usage and credits are used up'),
    },
    {
      event: {
        type: 'response.incomplete',
        response: { status: 'incomplete', incomplete_details: { reason: 'content_filter' } },
      },
      code: 'moderation',
      message: expect.stringContaining('content_filter'),
    },
  ])(
    'reports terminal SSE failure details: $event.type $code',
    async ({ event, code, message, usage }) => {
      const checkpoint = vi.fn();
      const executor = createChatgptResponsesImageExecutor({
        ...(usage && { readUsageStatus: async () => usage }),
        getAccessToken: async () => 'codex-secret',
        fetch: async () =>
          new Response([`event: ${event.type}`, `data: ${JSON.stringify(event)}`, ''].join('\n'), {
            headers: { 'content-type': 'text/event-stream' },
          }),
        resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
        mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
        writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
      });
      await expect(
        Effect.runPromise(
          Effect.scoped(
            executor({
              id: 'job-moderation',
              workspaceId: 'workspace-1',
              prompt: 'stone keep',
              checkpointRemoteExecution: checkpoint,
              execution: httpExecution(),
            }),
          ),
        ),
      ).rejects.toMatchObject({
        code,
        fallbackAllowed: false,
        message,
      });
      expect(checkpoint).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'failed' }));
    },
  );

  it('invalidates rejected credentials and redacts the access token from the error', async () => {
    const invalidations: string[] = [];
    const executor = createChatgptResponsesImageExecutor({
      getAccessToken: async () => 'codex-secret',
      invalidateAccessToken: (message) => invalidations.push(message),
      fetch: async () =>
        new Response(JSON.stringify({ error: { message: 'rejected codex-secret' } }), {
          status: 401,
        }),
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
    });

    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor({
            id: 'job-unauthorized',
            workspaceId: 'workspace-1',
            prompt: 'stone keep',
            checkpointRemoteExecution: vi.fn(),
            execution: httpExecution(),
          }),
        ),
      ),
    ).rejects.toMatchObject({
      code: 'invalid_grant',
      message: expect.stringContaining('rejected [redacted]'),
    });
    expect(invalidations).toEqual([expect.stringContaining('rejected [redacted]')]);
  });

  it('rejects source images beyond the HTTP limit before reading credentials', async () => {
    const assets = Array.from({ length: 17 }, (_, index) => ({
      role: 'input' as const,
      name: `source-${index}.png`,
      localPath: `D:/inputs/source-${index}.png`,
    }));
    const executor = createChatgptResponsesImageExecutor({
      getAccessToken: async () => {
        throw new Error('must not load credentials');
      },
      fetch: async () => {
        throw new Error('must not fetch');
      },
      readFile: () => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    });
    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor({
            id: 'job-too-many-sources',
            workspaceId: 'workspace-1',
            prompt: 'combine sources',
            checkpointRemoteExecution: vi.fn(),
            execution: httpExecution(),
            sourceSpec: createGenerationTaskSpec({
              id: 'spec-too-many-sources',
              task: 'image_edit',
              providerId: 'codex',
              prompt: 'combine sources',
              assets,
            }),
          }),
        ),
      ),
    ).rejects.toThrow('at most 16 input images');
  });
  it('rejects unsupported execution settings before credentials or submission', async () => {
    const getAccessToken = vi.fn();
    const fetch = vi.fn();
    const executor = createChatgptResponsesImageExecutor({ getAccessToken, fetch });
    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor({
            id: 'invalid',
            workspaceId: 'a',
            prompt: 'prompt',
            checkpointRemoteExecution: vi.fn(),
            execution: {
              ...httpExecution(),
              model: 'gpt-5.4',
              reasoningEffort: 'high',
              serviceTier: 'fast',
            },
          }),
        ),
      ),
    ).rejects.toThrow('Apply the HTTP settings');
    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor({
            id: 'unsupported-gif',
            providerId: 'chatgpt',
            workspaceId: 'a',
            prompt: 'a blinking loop',
            sourceSpec: createGenerationTaskSpec({
              id: 'unsupported-gif-spec',
              providerId: 'chatgpt',
              task: 'image_generate',
              prompt: 'a blinking loop',
              output: { mimeType: 'image/gif' },
            }),
          }),
        ),
      ),
    ).rejects.toThrow('requires the OpenAI Images API provider');
    expect(getAccessToken).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('records submission before POST and prevents resending after restart or lost acknowledgement', async () => {
    let stored: JobRemoteExecution | null = null;
    const checkpointRemoteExecution = (value: JobRemoteExecution) => {
      // react-doctor-disable-next-line react-doctor/no-json-parse-stringify-clone -- Model the durable JSON checkpoint after a restart, not an in-memory clone.
      stored = JSON.parse(JSON.stringify(value)) as JobRemoteExecution;
    };
    const fetch = vi.fn(async () => {
      expect(stored).toMatchObject({ providerId: 'chatgpt', phase: 'submitting' });
      throw new Error('socket closed codex-secret');
    });
    const executor = createChatgptResponsesImageExecutor({
      getAccessToken: async () => 'codex-secret',
      fetch,
    });
    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor({
            id: 'lost',
            providerId: 'chatgpt',
            workspaceId: 'a',
            prompt: 'prompt',
            execution: {
              ...CODEX_HTTP_EXECUTION_DEFAULTS,
              providerOptions: {
                chatgpt: {
                  image: { model: CODEX_HTTP_IMAGE_MODEL, size: '1024x1024', quality: 'medium' },
                },
              },
            },
            checkpointRemoteExecution,
          }),
        ),
      ),
    ).rejects.toMatchObject({
      code: 'execution_uncertain',
      message: expect.not.stringContaining('codex-secret'),
    });
    const restarted = createChatgptResponsesImageExecutor({
      getAccessToken: async () => 'codex-secret',
      fetch,
    });
    await expect(
      Effect.runPromise(
        Effect.scoped(
          restarted({
            id: 'lost',
            providerId: 'chatgpt',
            workspaceId: 'a',
            prompt: 'prompt',
            execution: {
              ...CODEX_HTTP_EXECUTION_DEFAULTS,
              providerOptions: {
                chatgpt: {
                  image: { model: CODEX_HTTP_IMAGE_MODEL, size: '1024x1024', quality: 'medium' },
                },
              },
            },
            remoteExecution: stored,
            checkpointRemoteExecution,
          }),
        ),
      ),
    ).rejects.toMatchObject({ code: 'execution_uncertain' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps one POST and records quota evidence without inventing a reset', async () => {
    const fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: {
              code: 'usage_limit_reached',
              message: 'The usage limit has been reached PRIVATE_PROMPT_SENTINEL',
              resets_at: 'not-a-reset',
            },
            unrelated: { resets_at: '2026-09-26T01:00:00.000Z' },
          }),
          {
            status: 429,
            headers: {
              'Retry-After': '30',
              Authorization: 'Bearer PRIVATE_AUTH_SENTINEL',
            },
          },
        ),
    );
    const executor = createChatgptResponsesImageExecutor({
      getAccessToken: async () => 'codex-secret',
      fetch,
      now: () => Date.parse('2026-09-25T22:00:00.000Z'),
    });
    const error = await Effect.runPromise(
      Effect.scoped(
        executor({
          id: 'job-quota',
          providerId: 'chatgpt',
          workspaceId: 'workspace-1',
          prompt: 'stone keep',
          checkpointRemoteExecution: vi.fn(),
          execution: {
            ...CODEX_HTTP_EXECUTION_DEFAULTS,
            providerOptions: {
              chatgpt: {
                image: { model: CODEX_HTTP_IMAGE_MODEL, size: '1024x1024', quality: 'medium' },
              },
            },
          },
        }),
      ),
    ).catch((caught: unknown) => caught);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(error).toMatchObject({
      code: 'source_limit',
      fallbackAllowed: false,
      httpStatus: 429,
      retryAfterSeconds: 30,
      diagnostic: {
        provider: 'chatgpt',
        transport: 'subscription_http',
        channel: 'http_json',
        httpStatus: 429,
        classification: {
          category: 'source_limit',
          basis: 'structured_code',
          providerCode: 'usage_limit_reached',
        },
        retryAfter: { status: 'parsed', seconds: 30 },
        reset: { status: 'unknown', atUtc: null, appliesTo: 'unknown', recoveryGuaranteed: false },
        policy: { automaticRetry: false, automaticFallback: false },
      },
    });
    expect(JSON.stringify((error as SubscriptionHttpError).diagnostic)).not.toContain('PRIVATE_');
    expect((error as SubscriptionHttpError).diagnostic?.warnings).toEqual(
      expect.arrayContaining(['retry_after_is_not_quota_reset', 'invalid_reset_candidate']),
    );
  });

  it('keeps SSE transport status 200 separate from the classified HTTP status', async () => {
    const executor = createChatgptResponsesImageExecutor({
      getAccessToken: async () => 'codex-secret',
      fetch: async () =>
        new Response(
          [
            'event: response.failed',
            `data: ${JSON.stringify({
              type: 'response.failed',
              response: {
                status: 'failed',
                error: { message: 'The usage limit has been reached' },
              },
            })}`,
            '',
          ].join('\n'),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        ),
      now: () => Date.parse('2026-09-25T22:00:00.000Z'),
    });
    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor({
            id: 'job-sse-quota',
            providerId: 'chatgpt',
            workspaceId: 'workspace-1',
            prompt: 'stone keep',
            checkpointRemoteExecution: vi.fn(),
            execution: {
              ...CODEX_HTTP_EXECUTION_DEFAULTS,
              providerOptions: {
                chatgpt: {
                  image: { model: CODEX_HTTP_IMAGE_MODEL, size: '1024x1024', quality: 'medium' },
                },
              },
            },
          }),
        ),
      ),
    ).rejects.toMatchObject({
      code: 'source_limit',
      httpStatus: null,
      fallbackAllowed: false,
      diagnostic: {
        httpStatus: 200,
        channel: 'sse_event',
        classification: { category: 'source_limit', terminalSseFailure: true, confidence: 'low' },
        reset: { atUtc: null },
      },
    });
  });

  it('preserves a 503 diagnostic on the uncertain cause without a second POST', async () => {
    const fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { code: 'server_error', message: 'PRIVATE_PROMPT_SENTINEL' } }),
          {
            status: 503,
          },
        ),
    );
    const executor = createChatgptResponsesImageExecutor({
      getAccessToken: async () => 'codex-secret',
      fetch,
      now: () => Date.parse('2026-09-25T22:00:00.000Z'),
    });
    const error = await Effect.runPromise(
      Effect.scoped(
        executor({
          id: 'job-503',
          providerId: 'chatgpt',
          workspaceId: 'workspace-1',
          prompt: 'stone keep',
          checkpointRemoteExecution: vi.fn(),
          execution: {
            ...CODEX_HTTP_EXECUTION_DEFAULTS,
            providerOptions: {
              chatgpt: {
                image: { model: CODEX_HTTP_IMAGE_MODEL, size: '1024x1024', quality: 'medium' },
              },
            },
          },
        }),
      ),
    ).catch((caught: unknown) => caught);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(error).toMatchObject({
      code: 'execution_uncertain',
      cause: {
        code: 'http_error',
        fallbackAllowed: false,
        diagnostic: {
          httpStatus: 503,
          policy: { preserveNeedsReview: true, automaticRetry: false, automaticFallback: false },
        },
      },
    });
    expect(
      JSON.stringify((error as { cause?: SubscriptionHttpError }).cause?.diagnostic),
    ).not.toContain('PRIVATE_PROMPT_SENTINEL');
  });

  it('names an HTML error page instead of storing its markup as the job error', async () => {
    const page = '<!DOCTYPE html><html><head><style>@keyframes enlarge-appear {}</style></head>';
    const executor = createChatgptResponsesImageExecutor({
      getAccessToken: async () => 'codex-secret',
      fetch: vi.fn(async () => new Response(page, { status: 520 })),
      now: () => Date.parse('2026-09-25T22:00:00.000Z'),
    });
    const error = await Effect.runPromise(
      Effect.scoped(
        executor({
          id: 'job-520',
          providerId: 'chatgpt',
          workspaceId: 'workspace-1',
          prompt: 'stone keep',
          checkpointRemoteExecution: vi.fn(),
          execution: {
            ...CODEX_HTTP_EXECUTION_DEFAULTS,
            providerOptions: {
              chatgpt: {
                image: { model: CODEX_HTTP_IMAGE_MODEL, size: '1024x1024', quality: 'medium' },
              },
            },
          },
        }),
      ),
    ).catch((caught: unknown) => caught);
    expect((error as Error).message).toBe(
      "ChatGPT HTTP returned 520 after submission. Review this job before sending another request. ChatGPT's service returned an error page (HTTP 520). This is usually temporary.",
    );
  });
});
