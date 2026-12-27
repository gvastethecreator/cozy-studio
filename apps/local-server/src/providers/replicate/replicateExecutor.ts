import { DEFAULT_REPLICATE_IMAGE_MODEL } from '../../../../../packages/shared/src/providerImageInputs';
import { serverText, withServerText } from '../../../../../packages/shared/src/serverMessages';
import { Effect } from 'effect';
import {
  providerOperation,
  providerBody,
  providerTimeout,
  type ProviderEffect,
  type ProviderSleep,
} from '../providerEffect';
import { localImage } from '../openai/editForm';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import type { TurnResult } from '../../codex/turn';
import { resolveLibraryPath } from '../../library';
import { PROVIDER_API_KEY_SLOT } from '../../../../../packages/shared/src/providerSecrets';
import { missingProviderSecretMessage, resolveProviderSecret } from '../secretStore';
import type {
  ExternalProviderExecutionContext,
  ExternalProviderExecutor,
} from '../externalProvider';
import type { HostedImageApiCompiledPayload } from '../externalProviderInputs';
import {
  fetchExternalProviderWithRetry,
  lostSubmission,
  isRecord,
  responseSnippet,
  storeHostedImageResult,
  type ExternalProviderFetch,
} from '../externalProviderResults';
export const REPLICATE_KEY_ENV_NAMES = ['REPLICATE_API_TOKEN'] as const;

export { DEFAULT_REPLICATE_IMAGE_MODEL };

export interface ReplicateImageExecutorDependencies {
  env?: Record<string, string | undefined>;
  fetch?: ExternalProviderFetch;
  resolveLibraryPath?: typeof resolveLibraryPath;
  readFile?: (path: string) => Uint8Array;
  mkdir?: typeof mkdirSync;
  writeFile?: typeof writeFileSync;
  now?: () => number;
  sleep?: ProviderSleep;
  maxAttempts?: number;
  retryDelayMs?: number;
}

const REPLICATE_API_BASE = 'https://api.replicate.com/v1';
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 750;

function asReplicatePayload(value: unknown): HostedImageApiCompiledPayload {
  if (
    !isRecord(value) ||
    value.apiFamily !== 'replicate_image' ||
    typeof value.prompt !== 'string'
  ) {
    throw new Error('Compiled Replicate Provider Input payload is invalid.');
  }
  return value as unknown as HostedImageApiCompiledPayload;
}

function at(value: unknown, ...keys: string[]): unknown {
  for (const key of keys) value = isRecord(value) ? value[key] : undefined;
  return value;
}

function replicateFields(
  properties: Record<string, unknown>,
  payload: HostedImageApiCompiledPayload,
) {
  const keys = Object.keys(properties);
  const primary = new Set(['image', 'input_image', 'image_input', 'input_images', 'images']);
  const images = keys.filter((key) => {
    const field = properties[key];
    if (!isRecord(field) || /(mask|control)/i.test(key)) return false;
    // Some schemas call the URI "source" and only name the media in the description.
    const media = field.type === 'array' ? field.items : field;
    const described =
      at(media, 'format') === 'uri' &&
      typeof field.description === 'string' &&
      /\b(images?|photos?)\b/i.test(field.description);
    return described || /(^|_)images?(_?(urls?|input|\d+))?$/i.test(key);
  });
  images.sort((a, b) => Number(!primary.has(a)) - Number(!primary.has(b)));
  const used = new Map<string, number>();
  return [...payload.assets]
    .sort((a, b) => Number(a.role === 'reference') - Number(b.role === 'reference'))
    .map((asset) => {
      const candidates =
        asset.role === 'mask'
          ? keys.filter((k) => /^(mask|mask_image|image_mask|mask_url)$/.test(k))
          : asset.role === 'control'
            ? keys.filter((k) => /^control_image(_url)?$/.test(k))
            : images;
      for (const key of candidates) {
        const field = properties[key];
        if (
          !isRecord(field) ||
          (field.type !== undefined && field.type !== 'string' && field.type !== 'array')
        )
          continue;
        const array = field.type === 'array';
        const limit =
          array && typeof field.maxItems === 'number' ? field.maxItems : array ? Infinity : 1;
        const count = used.get(key) ?? 0;
        if (count >= limit) continue;
        used.set(key, count + 1);
        return { key, asset, array };
      }
      if (!images.length && asset.role !== 'mask' && asset.role !== 'control')
        throw withServerText(
          new Error(
            'This Replicate model has no image input. Choose an edit model or remove the images.',
          ),
          serverText('job.replicateText'),
        );
      throw withServerText(
        new Error(
          'Remove extra images or unsupported masks and controls, or choose another model.',
        ),
        serverText('job.replicateFields'),
      );
    });
}

export function createReplicateImageExecutor({
  env = process.env,
  fetch: fetchFn = fetch,
  resolveLibraryPath: resolveLibrary = resolveLibraryPath,
  readFile = readFileSync,
  mkdir = mkdirSync,
  writeFile = writeFileSync,
  now = () => Date.now(),
  sleep = (durationMs) => Effect.sleep(durationMs),
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
}: ReplicateImageExecutorDependencies = {}): ExternalProviderExecutor {
  return function executeReplicateImageJob({
    providerId,
    job,
    compiledInput,
  }: ExternalProviderExecutionContext): ProviderEffect<TurnResult> {
    return providerOperation(
      Effect.gen(function* () {
        if (providerId !== 'replicate' || compiledInput.providerId !== 'replicate') {
          throw new Error(`Replicate executor received provider "${providerId}".`);
        }
        const payload = asReplicatePayload(compiledInput.payload);
        const token = resolveProviderSecret(
          'replicate',
          PROVIDER_API_KEY_SLOT,
          REPLICATE_KEY_ENV_NAMES,
          env,
        )?.value;
        if (!token)
          throw withServerText(
            new Error(missingProviderSecretMessage(REPLICATE_KEY_ENV_NAMES)),
            serverText('provider.secretMissingEnv', { names: REPLICATE_KEY_ENV_NAMES.join(', ') }),
          );

        const saved = job.remoteExecution;
        if (saved && (saved.providerId !== 'replicate' || saved.phase !== 'accepted'))
          return yield* Effect.fail(lostSubmission(new Error('Unexpected prediction checkpoint')));
        const startedAt = saved?.startedAt ?? now();
        const model =
          payload.model?.trim() || env.REPLICATE_MODEL?.trim() || DEFAULT_REPLICATE_IMAGE_MODEL;
        if (
          !/^[\w.-]+\/[\w.-]+$/.test(model) ||
          model.split('/').some((part) => part === '.' || part === '..')
        )
          throw new Error('Choose a Replicate model as owner/name.');
        const modelUrl = `${REPLICATE_API_BASE}/models/${model}`;
        const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` };
        const input: Record<string, unknown> = {};
        let first: unknown;
        let requestAttempts = 0;
        if (!saved) {
          let prompt: string | undefined = payload.prompt;
          let separateNegative = false;
          let endpoint = `${modelUrl}/predictions`;
          let version: string | undefined;
          const ratio = payload.output.aspectRatio;
          // Private models are billed for active time even when a run fails.
          let publicModel = model === DEFAULT_REPLICATE_IMAGE_MODEL;
          if (publicModel && !payload.assets.length) {
            if (ratio) input.aspect_ratio = ratio;
          } else {
            const { response: modelResponse } = yield* fetchExternalProviderWithRetry({
              label: 'Replicate model',
              fetch: fetchFn,
              input: modelUrl,
              init: { headers, signal: job.signal, redirect: 'error' },
              maxAttempts,
              retryDelayMs,
              sleep,
            });
            if (!modelResponse.ok)
              throw new Error(
                `Cannot read Replicate model schema (HTTP ${modelResponse.status}). Check the model and token.`,
              );
            const schema: unknown = yield* providerBody(() => modelResponse.json());
            publicModel = isRecord(schema) && schema.visibility === 'public';
            const latest = isRecord(schema) ? schema.latest_version : null;
            const definitions = at(latest, 'openapi_schema', 'components', 'schemas');
            const properties = at(definitions, 'Input', 'properties');
            if (!isRecord(properties))
              throw new Error(
                'Replicate did not return an input schema. Check the selected version.',
              );
            if (isRecord(latest) && typeof latest.id === 'string' && latest.id) {
              endpoint = `${REPLICATE_API_BASE}/predictions`;
              version = latest.id;
            }
            const fields = replicateFields(properties, payload);
            separateNegative = Boolean(properties.negative_prompt);
            if (!properties.prompt) {
              if (payload.prompt.trim() || (payload.negativePrompt && !separateNegative))
                throw withServerText(
                  new Error(
                    'This Replicate model has no prompt field. Choose a model that accepts text.',
                  ),
                  serverText('job.replicatePrompt'),
                );
              prompt = undefined;
            }
            if (ratio && properties.aspect_ratio) {
              const spec = properties.aspect_ratio;
              const ref =
                at(spec, '$ref') ??
                (isRecord(spec) && Array.isArray(spec.allOf) ? at(spec.allOf[0], '$ref') : null);
              const choices =
                at(spec, 'enum') ??
                (typeof ref === 'string' ? at(definitions, ref.split('/').pop()!, 'enum') : null);
              if (Array.isArray(choices) && !choices.includes(ratio))
                throw withServerText(
                  new Error('Choose an aspect ratio supported by this model.'),
                  serverText('job.replicateRatio'),
                );
              input.aspect_ratio = ratio;
            } else if (ratio) {
              if (!properties.prompt)
                throw withServerText(
                  new Error('Choose an aspect ratio supported by this model.'),
                  serverText('job.replicateRatio'),
                );
              prompt = `${payload.prompt}\n\nAspect ratio: ${ratio}`;
            }
            for (const { asset, key, array } of fields) {
              const { bytes, type, ext } = localImage(asset, readFile);
              let uri: string;
              if (bytes.length < 1_000_000)
                uri = `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
              else {
                const form = new FormData();
                form.append('content', new File([new Uint8Array(bytes)], `image.${ext}`, { type }));
                const upload = yield* fetchExternalProviderWithRetry({
                  label: 'Replicate file',
                  fetch: fetchFn,
                  input: `${REPLICATE_API_BASE}/files`,
                  init: {
                    method: 'POST',
                    headers,
                    body: form,
                    signal: job.signal,
                    redirect: 'error',
                  },
                  maxAttempts: 1,
                  retryDelayMs,
                  sleep,
                });
                const url = upload.response.ok
                  ? at(yield* providerBody(() => upload.response.json()), 'urls', 'get')
                  : null;
                if (typeof url !== 'string' || !url.startsWith('https://'))
                  throw new Error('Replicate file upload failed. Check the image size.');
                uri = url;
              }
              if (array) input[key] = [...((input[key] as string[] | undefined) ?? []), uri];
              else input[key] = uri;
            }
          }
          if (payload.negativePrompt) {
            if (separateNegative) input.negative_prompt = payload.negativePrompt;
            else if (prompt !== undefined) prompt += `\n\nAvoid: ${payload.negativePrompt}`;
          }
          if (prompt !== undefined) input.prompt = prompt;
          const { response, attempts } = yield* fetchExternalProviderWithRetry({
            submissionJobId: job.id,
            unbilledServerErrors: publicModel,
            label: 'Replicate request',
            fetch: fetchFn,
            input: endpoint,
            init: {
              method: 'POST',
              headers: {
                Accept: 'application/json',
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
                Prefer: 'wait',
              },
              body: JSON.stringify({ version, input }),
              signal: job.signal,
            },
            maxAttempts,
            retryDelayMs,
            sleep,
          });

          requestAttempts = attempts;
          if (!response.ok) {
            const body = payload.assets.length
              ? ''
              : yield* providerBody(() => response.text().catch(() => ''));
            const prefix = `Replicate request failed after ${requestAttempts} attempt(s): `;
            throw withServerText(
              new Error(
                `${prefix}${response.status} ${response.statusText}${body ? ` ${responseSnippet(body, [token])}` : ''}`,
              ),
              serverText('job.request', {
                provider: 'Replicate',
                attempts: requestAttempts,
                detailStart: prefix.length,
              }),
            );
          }

          first = yield* providerBody(() => response.json()).pipe(Effect.mapError(lostSubmission));
        }
        // Keep only the prediction identity. Output URLs expire and may be signed.
        const id = saved ? saved.predictionId : isRecord(first) ? first.id : null;
        const predictionId = typeof id === 'string' && /^[a-z0-9_-]+$/i.test(id) ? id : null;
        if (saved && !predictionId)
          return yield* Effect.fail(lostSubmission(new Error('Invalid prediction id')));
        const receipt = predictionId
          ? { providerId: 'replicate' as const, predictionId, startedAt }
          : null;
        if (!saved && receipt) job.checkpointRemoteExecution?.({ ...receipt, phase: 'accepted' });
        const json = yield* Effect.gen(function* () {
          let result: unknown = saved ? { status: 'processing' } : first;
          while (
            isRecord(result) &&
            (result.status === 'starting' || result.status === 'processing')
          ) {
            if (
              typeof result.output === 'string' ||
              (Array.isArray(result.output) && result.output.length)
            )
              break;
            if (!predictionId || job.signal?.aborted)
              return yield* Effect.fail(new Error('Missing prediction'));
            yield* sleep(2000);
            result = yield* Effect.scoped(
              Effect.gen(function* () {
                const poll = yield* fetchExternalProviderWithRetry({
                  label: 'Replicate prediction',
                  fetch: fetchFn,
                  input: `${REPLICATE_API_BASE}/predictions/${id}`,
                  init: { headers, signal: job.signal, redirect: 'error' },
                  maxAttempts,
                  retryDelayMs,
                  sleep,
                });
                if (!poll.response.ok)
                  return yield* Effect.fail(new Error('Prediction unavailable'));
                return yield* providerBody(() => poll.response.json());
              }),
            );
            if (!isRecord(result) || result.id !== id)
              return yield* Effect.fail(new Error('Unexpected prediction'));
          }
          return result;
        }).pipe(
          providerTimeout(30 * 60_000),
          Effect.mapError(lostSubmission),
          Effect.ensuring(
            Effect.promise(async () => {
              if (!receipt || !job.signal?.aborted || job.signal.reason === 'studio_shutdown')
                return;
              // Local cancellation is final even if the service has already finished.
              job.checkpointRemoteExecution?.({ ...receipt, phase: 'cancelled' });
              try {
                const cancel = await fetchFn(
                  `${REPLICATE_API_BASE}/predictions/${receipt.predictionId}/cancel`,
                  {
                    method: 'POST',
                    headers,
                    signal: AbortSignal.timeout(5000),
                    redirect: 'error',
                  },
                );
                await cancel.body?.cancel();
              } catch {
                // Best effort. A cancelled prediction can still incur a charge.
              }
            }),
          ),
        );
        const output = isRecord(json) ? json.output : null;
        const imageUrl = Array.isArray(output) ? output[0] : output;
        if (typeof imageUrl !== 'string') {
          const status = isRecord(json) ? String(json.status) : 'unknown';
          if (receipt) {
            if (!['failed', 'canceled', 'aborted'].includes(status))
              return yield* Effect.fail(lostSubmission(new Error('Prediction output unavailable')));
            job.checkpointRemoteExecution?.({ ...receipt, phase: 'failed' });
          }
          const prefix = 'Replicate prediction returned no image (status ';
          throw withServerText(
            new Error(`${prefix}${status}).`),
            serverText('job.replicateStatus', {
              detailStart: prefix.length,
              detailEnd: prefix.length + status.length,
            }),
          );
        }

        return yield* storeHostedImageResult({
          providerId: 'replicate',
          providerSlug: 'replicate',
          model,
          endpointBase: REPLICATE_API_BASE,
          job,
          compiledInput,
          responseJson: json,
          imageUrl,
          requestAttempts,
          startedAt,
          diagnostics: { inputFieldNames: Object.keys(input).sort() },
          fetch: fetchFn,
          files: { resolveLibraryPath: resolveLibrary, mkdir, writeFile, now },
          maxAttempts,
          retryDelayMs,
          sleep,
        });
      }),
    );
  };
}
