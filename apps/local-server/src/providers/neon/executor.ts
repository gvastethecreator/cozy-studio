import { protectImageRequest } from '../../imageSaveWait';
import { Effect } from 'effect';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readNeonCatalog } from './catalog';
import { CODEX_HTTP_IMAGE_QUALITY } from '../../../../../packages/shared/src/codexExecutionContract';
import {
  neonImageFacts,
  neonModels,
  neonPixelSize,
} from '../../../../../packages/shared/src/providers/neon';
import { resolveLibraryPath } from '../../library';
import type { ExternalProviderExecutor } from '../externalProvider';
import type { HostedImageApiCompiledPayload } from '../externalProviderInputs';
import {
  findFirstInlineImageData,
  isRecord,
  readResponseTextLimited,
  storeInlineImageResult,
  storeInlineImageResults,
  type InlineImageData,
} from '../externalProviderResults';
import { createGeminiContentBody, createGooglePromptText } from '../google/googleExecutor';
import {
  providerPromise,
  providerFetch,
  providerOperation,
  providerFailure,
} from '../providerEffect';
import { consumeSseJson } from '../subscriptionSse';
import { neonConnection, neonError, neonIssue, type NeonIssue } from './connection';

// https://neon.com/docs/ai-gateway/chat-completions#error-handling
const MAX_REQUEST_BYTES = 32 * 1024 * 1024;

export function validNeonOptions(
  id: string | null | undefined,
  output?: { imageSize: string | null; aspectRatio: string | null },
  assets: readonly { role: string }[] = [],
) {
  const model = id && neonImageFacts(id);
  return (
    model &&
    model.sizes.some((size) => size === (output?.imageSize ?? '1K')) &&
    model.ratios.includes(output?.aspectRatio ?? '1:1') &&
    assets.length <= model.maxInputImages &&
    !assets.some((a) => a.role === 'mask')
  );
}

// Chat completions returns only inline data URLs. Never fetch a URL supplied by a model.
function chatImage(json: unknown) {
  if (!isRecord(json) || !Array.isArray(json.choices)) return null;
  const parts = json.choices[0]?.message?.content;
  if (!Array.isArray(parts)) return null;
  for (const part of parts) {
    if (
      part?.type !== 'image_url' ||
      part.thought === true ||
      typeof part.image_url?.url !== 'string'
    )
      continue;
    const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(part.image_url.url);
    if (match) return { data: match[2], mimeType: match[1] };
  }
  return null;
}
/** Image tokens of the image tool. The host model's own `usage` does not include them. */
function toolImageTokens(response: Record<string, unknown>) {
  const tool = isRecord(response.tool_usage) ? response.tool_usage.image_gen : undefined;
  const details = isRecord(tool) ? tool.output_tokens_details : undefined;
  return isRecord(details) ? details.image_tokens : undefined;
}
function readResponseImages(body: ReadableStream<Uint8Array>, editing: boolean) {
  return providerOperation(
    Effect.gen(function* () {
      let tokens: unknown;
      let completed = false;
      let editRefused = false;
      let failure: NeonIssue | undefined;
      // The completed response normally repeats each streamed tool result.
      const images = new Map<string | number, InlineImageData>();
      const collect = (item: unknown, index: unknown) => {
        if (!isRecord(item)) return;
        if (
          editing &&
          item.type === 'message' &&
          Array.isArray(item.content) &&
          item.content.some((part) => isRecord(part) && part.type === 'refusal')
        )
          editRefused = true;
        if (
          item.type !== 'image_generation_call' ||
          typeof item.result !== 'string' ||
          !item.result
        )
          return;
        const key =
          typeof item.id === 'string' ? item.id : typeof index === 'number' ? index : images.size;
        images.set(key, { data: item.result, mimeType: null });
        // Bound streamed items at the same group limit as storeInlineImageResults.
        if (images.size > 14) throw neonError('large');
      };
      yield* consumeSseJson(body, (event) => {
        if (!isRecord(event)) return;
        if (['error', 'response.failed', 'response.incomplete'].includes(String(event.type))) {
          const source = isRecord(event.response) ? event.response : event;
          const { message } = isRecord(source.error) ? source.error : source;
          if (!failure || failure === 'failed')
            failure =
              typeof message === 'string' ? neonIssue('stream', message, editing) : 'failed';
        }
        if (event.type === 'response.output_item.done') collect(event.item, event.output_index);
        if (event.type === 'response.completed' && isRecord(event.response)) {
          completed = true;
          tokens = toolImageTokens(event.response);
          if (Array.isArray(event.response.output)) event.response.output.forEach(collect);
        }
      });
      if (failure) throw neonError(failure);
      if (!completed || !images.size) throw neonError(editRefused ? 'editRefused' : 'failed');
      return { images: [...images.values()], tokens };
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
        const { catalog } = yield* providerPromise(() => readNeonCatalog(env));
        const chosen = catalog.images.find((m) => m.id === model);
        if (!chosen || chosen.locked) throw neonError('model');
        const responses = model === 'gpt-image-2';
        if (responses && !chosen.host) throw neonError('host');
        const chat = chosen.conservative && !model.startsWith('gemini-');
        const path = responses
          ? '/openai/v1/responses'
          : chat
            ? '/v1/chat/completions'
            : `/gemini/v1beta/models/${model}:generateContent`;
        const size = payload.output.imageSize ?? '1K';
        const editing = compiledInput.task === 'image_edit';
        const contentBody = () =>
          createGeminiContentBody(
            payload,
            compiledInput.task,
            (path) => {
              const bytes = readFileSync(path);
              if (bytes.length > 20 * 1024 * 1024) throw neonError('large');
              return bytes;
            },
            size === '512px' ? '512' : size,
            ['TEXT', 'IMAGE'],
            'Neon',
            { bytes: MAX_REQUEST_BYTES, error: () => neonError('large') },
          );
        const body = responses
          ? {
              model: chosen.host,
              stream: true,
              input:
                editing || payload.assets.length
                  ? [
                      {
                        role: 'user',
                        content: contentBody().contents[0].parts.map((part) =>
                          'inlineData' in part
                            ? {
                                type: 'input_image',
                                image_url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`,
                              }
                            : { type: 'input_text', text: part.text },
                        ),
                      },
                    ]
                  : createGooglePromptText(payload),
              tools: [
                {
                  type: 'image_generation',
                  model,
                  size: neonPixelSize(model, size, payload.output.aspectRatio ?? '1:1'),
                  // Without it the tool can choose low.
                  quality: CODEX_HTTP_IMAGE_QUALITY,
                  ...(editing && { action: 'edit' }),
                },
              ],
            }
          : chat
            ? { model, messages: [{ role: 'user', content: createGooglePromptText(payload) }] }
            : contentBody();
        const requestBody = JSON.stringify(body);
        if (Buffer.byteLength(requestBody) > MAX_REQUEST_BYTES) throw neonError('large');
        // A lost response may already have been billed. Never replay the POST automatically.
        protectImageRequest(job.id);
        const response = yield* providerFetch((input, init) => fetch(input, init), origin + path, {
          method: 'POST',
          redirect: 'error',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: requestBody,
          signal: job.signal,
        }).pipe(Effect.mapError(() => providerFailure(neonError('failed'))));
        if (!response.ok) {
          const detail = yield* readResponseTextLimited(response, 65536);
          throw neonError(neonIssue(response.status, detail, editing));
        }
        let images: InlineImageData[];
        let tokens: unknown;
        if (responses) {
          if (!response.body) throw neonError('failed');
          ({ images, tokens } = yield* readResponseImages(response.body, editing));
        } else {
          const text = yield* readResponseTextLimited(response, 64 * 1024 * 1024);
          try {
            const json = JSON.parse(text);
            const details = json?.usageMetadata?.candidatesTokensDetails;
            tokens = chat
              ? json?.usage?.image_output_tokens
              : Array.isArray(details)
                ? details.find((d) => d?.modality === 'IMAGE')?.tokenCount
                : undefined;
            const image = chat ? chatImage(json) : findFirstInlineImageData(json);
            if (!image) throw neonError('failed');
            images = [image];
          } catch {
            throw neonError('failed');
          }
        }
        if (images.some((image) => echoesToken(image.data) || echoesToken(image.mimeType)))
          throw neonError('failed');
        job.signal?.throwIfAborted();
        const storage = {
          providerId,
          providerSlug: providerId,
          model,
          endpointBase: 'Neon AI Gateway',
          job,
          compiledInput,
          responseJson: null,
          requestAttempts: 1,
          startedAt,
          files: { resolveLibraryPath, mkdir: mkdirSync, writeFile: writeFileSync, now: Date.now },
        };
        if (images.length > 1) {
          // Usage covers all calls. Preserve every output and leave individual prices unknown.
          const group = yield* storeInlineImageResults({ ...storage, images });
          return { ...group, imageOutputCost: {} };
        }
        const asset = yield* storeInlineImageResult({ ...storage, image: images[0]! });
        const usdPerToken = chosen.usdPerToken;
        const usd = chosen.usd[chosen.sizes.find((s) => s === size) ?? '1K'];
        const imageOutputCost =
          typeof tokens === 'number' &&
          Number.isSafeInteger(tokens) &&
          tokens > 0 &&
          usdPerToken !== undefined
            ? { tokens, usdPerToken, usd: Number((tokens * usdPerToken).toPrecision(10)) }
            : usd === undefined
              ? {}
              : { usd };
        return { ...asset, imageOutputCost };
      }),
    );
}
