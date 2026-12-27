import { missingEditMessage } from '../../../../../packages/shared/src/jobBatches';
import { DEFAULT_FAL_IMAGE_MODEL } from '../../../../../packages/shared/src/providerImageInputs';
import { resolveCodexHttpImageSize } from '../../../../../packages/shared/src/codexExecutionContract';
import { serverText, withServerText } from '../../../../../packages/shared/src/serverMessages';
import { Effect } from 'effect';
import {
  providerOperation,
  providerBody,
  providerTimeout,
  type ProviderEffect,
  type ProviderSleep,
} from '../providerEffect';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { GenerationTaskKind } from '../../../../../packages/shared/src';
import type { TurnResult } from '../../codex/turn';
import { resolveLibraryPath } from '../../library';
import { PROVIDER_API_KEY_SLOT } from '../../../../../packages/shared/src/providerSecrets';
import { missingProviderSecretMessage, resolveProviderSecret } from '../secretStore';
import type {
  ExternalProviderExecutionContext,
  ExternalProviderExecutor,
} from '../externalProvider';
import { createFalAssetRequestFields, type FalAssetUploadLocalFile } from './falAssetInputs';
import type { HostedImageApiCompiledPayload } from '../externalProviderInputs';
import {
  cancelPendingRequest,
  lostSubmission,
  fetchExternalProviderWithRetry,
  findFirstHostedImageUrl,
  isRecord,
  responseSnippet,
  storeHostedImageResult,
  type ExternalProviderFetch,
} from '../externalProviderResults';
import { createFalLocalAssetUploader } from './falStorageUpload';
/** Model used when neither the job nor `FAL_MODEL` names one. */
export { DEFAULT_FAL_IMAGE_MODEL };

export interface FalImageExecutorDependencies {
  env?: Record<string, string | undefined>;
  fetch?: ExternalProviderFetch;
  resolveLibraryPath?: typeof resolveLibraryPath;
  mkdir?: typeof mkdirSync;
  writeFile?: typeof writeFileSync;
  now?: () => number;
  sleep?: ProviderSleep;
  maxAttempts?: number;
  retryDelayMs?: number;
  uploadLocalAsset?: FalAssetUploadLocalFile;
}

const DEFAULT_FAL_API_BASE = 'https://fal.run';
const FAL_QUEUE = 'https://queue.fal.run';
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 750;

function asFalPayload(value: unknown): HostedImageApiCompiledPayload {
  if (!isRecord(value) || value.apiFamily !== 'fal_image' || typeof value.prompt !== 'string') {
    throw new Error('Compiled fal.ai Provider Input payload is invalid.');
  }

  return value as unknown as HostedImageApiCompiledPayload;
}

export const FAL_KEY_ENV_NAMES = ['FAL_KEY', 'FAL_API_KEY'] as const;

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, '');
}

function createFalRequestBody(
  payload: HostedImageApiCompiledPayload,
  model: string,
  dependencies: { uploadLocalAsset?: FalAssetUploadLocalFile } = {},
) {
  return providerOperation(
    Effect.gen(function* () {
      const body: Record<string, unknown> = {
        prompt: payload.prompt,
      };

      if (payload.negativePrompt) {
        // FLUX Schnell accepts a single prompt, unlike models with a negative_prompt field.
        if (model === DEFAULT_FAL_IMAGE_MODEL)
          body.prompt = `${payload.prompt}\n\nAvoid: ${payload.negativePrompt}`;
        else body.negative_prompt = payload.negativePrompt;
      }
      if (payload.output.imageSize || payload.output.aspectRatio) {
        const raw = payload.output.imageSize;
        const [width, height] = (
          raw?.includes('x') && raw !== '512px' ? raw : resolveCodexHttpImageSize(payload.output)
        )
          .split('x')
          .map(Number);
        body.image_size = { width, height };
      }
      if (payload.output.count > 1) body.num_images = payload.output.count;

      return {
        ...body,
        ...(yield* createFalAssetRequestFields(payload.assets, dependencies)),
      };
    }),
  );
}

function assertFalRequestBodySupportsTask(
  task: GenerationTaskKind,
  requestBody: Record<string, unknown>,
) {
  if (task === 'image_edit' && typeof requestBody.image_url !== 'string') {
    throw new Error(missingEditMessage('fal.ai'));
  }
}

function createFalTranscriptDiagnostics(
  payload: HostedImageApiCompiledPayload,
  requestBody: Record<string, unknown>,
) {
  return {
    assetCount: payload.assets.length,
    assetRoles: payload.assets.map((asset) => asset.role).sort(),
    requestFieldNames: Object.keys(requestBody).sort(),
    usesInputImage: typeof requestBody.image_url === 'string',
    usesMask: typeof requestBody.mask_url === 'string',
    referenceImageCount: Array.isArray(requestBody.reference_image_urls)
      ? requestBody.reference_image_urls.length
      : 0,
  };
}

export function createFalImageExecutor({
  env = process.env,
  fetch: fetchFn = fetch,
  resolveLibraryPath: resolveLibrary = resolveLibraryPath,
  mkdir = mkdirSync,
  writeFile = writeFileSync,
  now = () => Date.now(),
  sleep = (durationMs) => Effect.sleep(durationMs),
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  uploadLocalAsset,
}: FalImageExecutorDependencies = {}): ExternalProviderExecutor {
  return function executeFalImageJob({
    providerId,
    job,
    compiledInput,
  }: ExternalProviderExecutionContext): ProviderEffect<TurnResult> {
    return providerOperation(
      Effect.gen(function* () {
        if (providerId !== 'fal' || compiledInput.providerId !== 'fal') {
          throw new Error(`Fal executor received provider "${providerId}".`);
        }
        if (compiledInput.payloadKind !== 'api_request') {
          throw new Error(`Fal executor cannot run payload "${compiledInput.payloadKind}".`);
        }

        const saved = job.remoteExecution;
        if (saved && (saved.providerId !== 'fal' || saved.phase !== 'accepted'))
          return yield* Effect.fail(lostSubmission(new Error('Unexpected fal receipt')));
        const startedAt = saved?.startedAt ?? now();
        const payload = asFalPayload(compiledInput.payload);
        const apiKey = resolveProviderSecret(
          'fal',
          PROVIDER_API_KEY_SLOT,
          FAL_KEY_ENV_NAMES,
          env,
        )?.value;
        if (!apiKey)
          throw withServerText(
            new Error(missingProviderSecretMessage(FAL_KEY_ENV_NAMES)),
            serverText('provider.secretMissingEnv', { names: FAL_KEY_ENV_NAMES.join(', ') }),
          );
        const model = (
          payload.model?.trim() ||
          env.FAL_MODEL?.trim() ||
          DEFAULT_FAL_IMAGE_MODEL
        ).replace(/^\/+/, '');
        if (model === DEFAULT_FAL_IMAGE_MODEL && payload.assets.length)
          throw withServerText(
            new Error('Choose an image editing model or remove the images.'),
            serverText('job.replicateText'),
          );
        const apiBase = trimTrailingSlash(env.FAL_API_BASE?.trim() || DEFAULT_FAL_API_BASE);
        const queued = apiBase === DEFAULT_FAL_API_BASE || apiBase === FAL_QUEUE;
        if (saved && !queued)
          return yield* Effect.fail(lostSubmission(new Error('fal host changed')));
        const headers = { Accept: 'application/json', Authorization: `Key ${apiKey}` };
        const endpoint = `${queued ? FAL_QUEUE : apiBase}/${model}`;
        let requestBody: Record<string, unknown> = {};
        let requestAttempts = 0;
        let json: unknown;
        if (!saved) {
          requestBody = yield* createFalRequestBody(payload, model, {
            uploadLocalAsset:
              uploadLocalAsset ?? createFalLocalAssetUploader({ apiKey, apiBase, fetch: fetchFn }),
          });
          assertFalRequestBodySupportsTask(compiledInput.task, requestBody);
          const { response, attempts } = yield* fetchExternalProviderWithRetry({
            submissionJobId: job.id,
            unbilledServerErrors: true,
            label: 'fal.ai request',
            fetch: fetchFn,
            input: endpoint,
            init: {
              method: 'POST',
              headers: {
                ...headers,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(requestBody),
              signal: job.signal,
            },
            maxAttempts,
            retryDelayMs,
            sleep,
          });

          requestAttempts = attempts;
          if (!response.ok) {
            const body = yield* providerBody(() => response.text().catch(() => ''));
            const assetUrls = Object.values(requestBody)
              .flat()
              .filter(
                (value): value is string =>
                  typeof value === 'string' && /^https?:\/\//i.test(value),
              );
            const prefix = `fal.ai request failed after ${requestAttempts} attempt(s): `;
            throw withServerText(
              new Error(
                `${prefix}${response.status} ${response.statusText}${body ? ` ${responseSnippet(body, [apiKey, ...assetUrls])}` : ''}`,
              ),
              serverText('job.request', {
                provider: 'fal.ai',
                attempts: requestAttempts,
                detailStart: prefix.length,
              }),
            );
          }

          json = yield* providerBody(() => response.json()).pipe(
            Effect.mapError((error) => (queued ? lostSubmission(error) : error)),
          );
        }
        if (queued) {
          // Endpoint subpaths belong only on submit. Reads use [namespace/]owner/app and the request id.
          const depth = /^(workflows|comfy)\//.test(model) ? 3 : 2;
          const app = saved?.app ?? model.split('/').slice(0, depth).join('/');
          const requestId = saved?.requestId ?? (isRecord(json) ? json.request_id : null);
          if (
            typeof requestId !== 'string' ||
            !/^[a-zA-Z0-9_-]+$/.test(requestId) ||
            !/^[\w-]+(\/[\w-]+)?\/[\w.-]+$/.test(app) ||
            app.endsWith('/..') ||
            app.endsWith('/.')
          )
            return yield* Effect.fail(lostSubmission(new Error('Missing fal receipt')));
          const receipt = { providerId: 'fal' as const, startedAt, app, requestId };
          const url = `${FAL_QUEUE}/${app}/requests/${requestId}`;
          if (!saved) job.checkpointRemoteExecution?.({ ...receipt, phase: 'accepted' });
          const read = (suffix: string) =>
            Effect.scoped(
              Effect.gen(function* () {
                const { response } = yield* fetchExternalProviderWithRetry({
                  label: 'fal.ai result',
                  fetch: fetchFn,
                  input: url + suffix,
                  init: { headers, signal: job.signal, redirect: 'error' },
                  maxAttempts,
                  retryDelayMs,
                  sleep,
                });
                if (!response.ok) return yield* Effect.fail(new Error('fal result unavailable'));
                return yield* providerBody(() => response.json());
              }),
            );
          const status = yield* Effect.gen(function* () {
            while (true) {
              const state: unknown = yield* read('/status');
              if (!isRecord(state) || (state.request_id && state.request_id !== requestId))
                return yield* Effect.fail(new Error('Unexpected fal receipt'));
              if (state.status === 'COMPLETED') return state;
              if (state.status !== 'IN_QUEUE' && state.status !== 'IN_PROGRESS')
                return yield* Effect.fail(new Error('Unknown fal status'));
              yield* sleep(2000);
            }
          }).pipe(
            providerTimeout(30 * 60_000),
            Effect.mapError(lostSubmission),
            Effect.ensuring(
              cancelPendingRequest(
                job.signal,
                () => job.checkpointRemoteExecution?.({ ...receipt, phase: 'cancelled' }),
                fetchFn,
                url + '/cancel',
                'PUT',
                headers,
              ),
            ),
          );
          if (status.error || status.error_type) {
            job.checkpointRemoteExecution?.({ ...receipt, phase: 'failed' });
            throw withServerText(new Error('fal.ai request failed.'), serverText('job.falImage'));
          }
          json = yield* read('').pipe(Effect.mapError(lostSubmission));
        }
        const imageUrl = findFirstHostedImageUrl(json);
        if (!imageUrl) {
          if (queued) return yield* Effect.fail(lostSubmission(new Error('Missing fal image')));
          throw withServerText(
            new Error('fal.ai response did not include an image URL.'),
            serverText('job.falImage'),
          );
        }

        const urls =
          isRecord(json) && Array.isArray(json.images)
            ? json.images
                .map((image) => (isRecord(image) ? image.url : null))
                .filter((url): url is string => typeof url === 'string')
            : [];
        const results = yield* Effect.forEach(
          urls.length ? urls.slice(0, Math.max(1, payload.output.count)) : [imageUrl],
          (url, index) =>
            storeHostedImageResult({
              providerId: 'fal',
              providerSlug: index ? `fal-${index + 1}` : 'fal',
              model,
              endpointBase: apiBase,
              job,
              compiledInput,
              responseJson: json,
              imageUrl: url,
              requestAttempts,
              startedAt,
              diagnostics: createFalTranscriptDiagnostics(payload, requestBody),
              fetch: fetchFn,
              files: {
                resolveLibraryPath: resolveLibrary,
                mkdir,
                writeFile,
                now,
              },
              maxAttempts,
              retryDelayMs,
              sleep,
            }),
        );
        return { ...results[0]!, assets: results.flatMap((result) => result.assets) };
      }),
    );
  };
}
