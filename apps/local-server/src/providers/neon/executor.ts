import { Effect } from 'effect';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { findNeonModel, neonModels } from '../../../../../packages/shared/src/providers/neon';
import { resolveLibraryPath } from '../../library';
import type { ExternalProviderExecutor } from '../externalProvider';
import type { HostedImageApiCompiledPayload } from '../externalProviderInputs';
import {
  findFirstInlineImageData,
  isRecord,
  readResponseTextLimited,
  storeInlineImageResult,
} from '../externalProviderResults';
import { createGeminiContentBody, createGooglePromptText } from '../google/googleExecutor';
import { providerFetch, providerOperation, providerFailure } from '../providerEffect';
import { consumeSseJson } from '../subscriptionSse';
import { neonConnection, neonError, neonIssue } from './connection';

export function validNeonOptions(
  id: string | null | undefined,
  output?: { imageSize: string | null; aspectRatio: string | null },
  assets: readonly { role: string }[] = [],
) {
  const model = findNeonModel(id);
  return (
    model &&
    model.sizes.some((size) => size === (output?.imageSize ?? '1K')) &&
    model.ratios.includes(output?.aspectRatio ?? '1:1') &&
    assets.length <= model.maxInputImages &&
    !assets.some((a) => a.role === 'mask')
  );
}

function responsesImage(body: ReadableStream<Uint8Array>) {
  return providerOperation(
    Effect.gen(function* () {
      let result = '',
        completed = false,
        failed = false;
      yield* consumeSseJson(body, (event) => {
        if (!isRecord(event)) return;
        if (['error', 'response.failed', 'response.incomplete'].includes(String(event.type)))
          failed = true;
        if (
          event.type === 'response.output_item.done' &&
          isRecord(event.item) &&
          event.item.type === 'image_generation_call' &&
          typeof event.item.result === 'string'
        )
          result = event.item.result;
        if (event.type === 'response.completed' && isRecord(event.response)) {
          completed = true;
          if (Array.isArray(event.response.output))
            for (const item of event.response.output) {
              if (
                isRecord(item) &&
                item.type === 'image_generation_call' &&
                typeof item.result === 'string'
              )
                result = item.result;
            }
        }
      });
      if (!completed || failed || !result) throw neonError('failed');
      return { data: result, mimeType: null };
    }),
  );
}

export function createNeonExecutor(
  env: Record<string, string | undefined> = process.env,
): ExternalProviderExecutor {
  return ({ providerId, job, compiledInput }) =>
    providerOperation(
      Effect.gen(function* () {
        const startedAt = Date.now();
        const payload = compiledInput.payload as HostedImageApiCompiledPayload;
        const model = payload.model ?? neonModels[0].id;
        if (
          providerId !== 'neon' ||
          compiledInput.providerId !== providerId ||
          payload.apiFamily !== 'neon_image' ||
          !validNeonOptions(model, payload.output, payload.assets)
        )
          throw neonError('options');
        const { origin, headers, echoesToken } = neonConnection(env);
        const responses = model === 'gpt-image-2';
        const path = responses
          ? '/openai/v1/responses'
          : `/gemini/v1beta/models/${model}:generateContent`;
        const size = payload.output.imageSize ?? '1K';
        const body = responses
          ? {
              model: 'gpt-6-luna',
              stream: true,
              input: createGooglePromptText(payload),
              tools: [{ type: 'image_generation', model, size: '1024x1024' }],
            }
          : createGeminiContentBody(
              payload,
              compiledInput.task,
              (path) => {
                const bytes = readFileSync(path);
                if (bytes.length > 20 * 1024 * 1024) throw neonError('large');
                return bytes;
              },
              size === '512px' ? '512' : size,
              ['TEXT', 'IMAGE'],
            );
        // A lost response may already have been billed. Never replay the POST automatically.
        const response = yield* providerFetch((input, init) => fetch(input, init), origin + path, {
          method: 'POST',
          redirect: 'error',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: job.signal,
        }).pipe(Effect.mapError(() => providerFailure(neonError('failed'))));
        if (!response.ok) {
          const detail = yield* readResponseTextLimited(response, 65536);
          throw neonError(neonIssue(response.status, detail));
        }
        let image;
        if (responses) {
          if (!response.body) throw neonError('failed');
          image = yield* responsesImage(response.body);
        } else {
          const text = yield* readResponseTextLimited(response, 64 * 1024 * 1024);
          try {
            image = findFirstInlineImageData(JSON.parse(text));
          } catch {
            throw neonError('failed');
          }
        }
        if (!image || echoesToken(image.data) || echoesToken(image.mimeType))
          throw neonError('failed');
        job.signal?.throwIfAborted();
        return yield* storeInlineImageResult({
          providerId,
          providerSlug: providerId,
          model,
          endpointBase: 'Neon AI Gateway',
          job,
          compiledInput,
          responseJson: null,
          image,
          requestAttempts: 1,
          startedAt,
          files: { resolveLibraryPath, mkdir: mkdirSync, writeFile: writeFileSync, now: Date.now },
        });
      }),
    );
}
