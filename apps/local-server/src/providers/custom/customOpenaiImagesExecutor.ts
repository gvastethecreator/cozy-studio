import {
  errorServerText,
  serverText,
  withServerText,
} from '../../../../../packages/shared/src/serverMessages';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { editForm } from '../openai/editForm';
import { Effect } from 'effect';
import { ProviderExecutionUncertainError } from '../../workerErrors';
import type { TurnResult } from '../../codex/turn';
import { resolveLibraryPath } from '../../library';
import {
  customProviderPixelSize,
  type CustomProviderDescriptor,
} from '../../../../../packages/shared/src/customProviders';
import type { StudioImageSize } from '../../../../../packages/shared/src/providerCapabilities';
import { PROVIDER_API_KEY_SLOT } from '../../../../../packages/shared/src/providerSecrets';
import type {
  ExternalProviderExecutionContext,
  ExternalProviderExecutor,
} from '../externalProvider';
import type { HostedImageApiCompiledPayload } from '../externalProviderInputs';
import {
  fetchExternalProviderWithRetry,
  isRecord,
  responseSnippet,
  storeHostedImageResult,
  storeInlineImageResult,
  type ExternalProviderFetch,
} from '../externalProviderResults';
import {
  providerBody,
  providerOperation,
  type ProviderEffect,
  type ProviderSleep,
} from '../providerEffect';
import { getProviderSecretStore, type ProviderSecretStore } from '../secretStore';

export interface CustomOpenaiImagesExecutorDependencies {
  fetch?: ExternalProviderFetch;
  secretStore?: () => ProviderSecretStore;
  readFile?: (path: string) => Uint8Array;
  resolveLibraryPath?: typeof resolveLibraryPath;
  mkdir?: typeof mkdirSync;
  writeFile?: typeof writeFileSync;
  now?: () => number;
  sleep?: ProviderSleep;
  maxAttempts?: number;
  retryDelayMs?: number;
}

/** The descriptor captured at intake. Editing the provider later does not change this job. */
export function readCustomProviderSnapshot(
  providerId: string,
  providerOptions: unknown,
): CustomProviderDescriptor {
  const snapshot = isRecord(providerOptions) ? providerOptions.custom : null;
  if (!isRecord(snapshot) || snapshot.id !== providerId || typeof snapshot.baseUrl !== 'string') {
    throw new Error(`Job has no captured settings for custom provider "${providerId}".`);
  }
  return snapshot as unknown as CustomProviderDescriptor;
}

function asPayload(value: unknown): HostedImageApiCompiledPayload {
  if (!isRecord(value) || value.apiFamily !== 'openai_image' || typeof value.prompt !== 'string') {
    throw new Error('Compiled custom provider input payload is invalid.');
  }
  return value as unknown as HostedImageApiCompiledPayload;
}

/** Studio downloads a returned URL only over https or from the provider's own origin. */
function isAllowedResultUrl(raw: string, baseUrl: string) {
  try {
    const url = new URL(raw);
    if (url.username || url.password) return false;
    return url.protocol === 'https:' || url.origin === new URL(baseUrl).origin;
  } catch {
    return false;
  }
}

function retryDelaySeconds(response: Pick<Response, 'status' | 'headers'>) {
  const value = response.headers.get('Retry-After')?.trim();
  if (response.status !== 429 || !value) return null;
  const date = new Date(value);
  const seconds = /^\d+$/.test(value)
    ? Number(value)
    : date.toUTCString() === value
      ? Math.ceil((date.getTime() - Date.now()) / 1000)
      : null;
  return seconds && Number.isSafeInteger(seconds) && seconds > 0 ? seconds : null;
}

/** Runs a custom `openai-images` provider (ADR 0017, level 2). */
export function createCustomOpenaiImagesExecutor({
  fetch: fetchFn = fetch,
  secretStore = getProviderSecretStore,
  readFile = readFileSync,
  resolveLibraryPath: resolveLibrary = resolveLibraryPath,
  mkdir = mkdirSync,
  writeFile = writeFileSync,
  now = () => Date.now(),
  sleep = (durationMs) => Effect.sleep(durationMs),
  maxAttempts = 2,
  retryDelayMs = 750,
}: CustomOpenaiImagesExecutorDependencies = {}): ExternalProviderExecutor {
  return function executeCustomOpenaiImagesJob({
    providerId,
    job,
    compiledInput,
  }: ExternalProviderExecutionContext): ProviderEffect<TurnResult> {
    return providerOperation(
      Effect.gen(function* () {
        if (compiledInput.providerId !== providerId) {
          throw new Error(`Custom provider executor received provider "${providerId}".`);
        }
        const descriptor = readCustomProviderSnapshot(providerId, job.execution?.providerOptions);
        if (descriptor.kind !== 'openai-images')
          throw new Error(`${descriptor.label} is not an OpenAI Images provider.`);
        if (job.remoteExecution && job.remoteExecution.phase !== 'failed')
          throw withServerText(
            new ProviderExecutionUncertainError(
              'Provider execution was recorded, but local completion could not be confirmed. Review this job before creating another request.',
            ),
            serverText('job.reviewRemote'),
          );
        const checkpoint = job.checkpointRemoteExecution;
        if (!checkpoint)
          throw new Error('Custom image requests require durable submission storage.');
        const payload = asPayload(compiledInput.payload);
        const editing = payload.assets.length > 0;
        if (editing && !descriptor.tasks.includes('image_edit')) {
          throw withServerText(
            new Error(`${descriptor.label} does not accept input images.`),
            serverText('job.customInputs', { detailStart: 0, detailEnd: descriptor.label.length }),
          );
        }

        // A provider reads only its own key, at run time, so a rotated key applies to queued jobs.
        let apiKey: string | null = null;
        if (descriptor.auth.type !== 'none') {
          apiKey = secretStore().read(providerId, PROVIDER_API_KEY_SLOT)?.value ?? null;
          if (!apiKey) {
            const prefix = 'Missing Provider Secret: add an API key for ';
            throw withServerText(
              new Error(`${prefix}${descriptor.label} in Studio Settings.`),
              serverText('job.customKey', {
                detailStart: prefix.length,
                detailEnd: prefix.length + descriptor.label.length,
              }),
            );
          }
        }

        const startedAt = now();
        const model = payload.model?.trim() || descriptor.model;
        const size =
          descriptor.request.sizeMode === 'pixels'
            ? customProviderPixelSize(
                payload.output.aspectRatio,
                payload.output.imageSize as StudioImageSize | null,
              )
            : null;
        const fields: Record<string, string | number | boolean> = {
          ...descriptor.request.extraInput,
          model,
          prompt: payload.prompt,
          n: 1,
          ...(size ? { size } : {}),
          ...(descriptor.capabilities.transparentBackground &&
            payload.output.background === 'transparent' && { background: 'transparent' }),
          response_format: descriptor.request.responseFormat,
        };
        // Secret headers go last, so nothing in the descriptor can replace them.
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (apiKey && descriptor.auth.type === 'bearer') headers.Authorization = `Bearer ${apiKey}`;
        if (apiKey && descriptor.auth.type === 'header')
          headers[descriptor.auth.headerName] = apiKey;

        let body: string | FormData;
        if (editing) {
          body = yield* providerBody(() =>
            editForm(
              payload.assets,
              fields,
              descriptor.capabilities.maxInputImages,
              readFile,
              true,
            ),
          );
        } else {
          headers['Content-Type'] = 'application/json';
          body = JSON.stringify(fields);
        }

        const endpoint = `${descriptor.baseUrl}/images/${editing ? 'edits' : 'generations'}`;
        const timeout = AbortSignal.timeout(descriptor.limits.timeoutSeconds * 1000);
        const signal = job.signal ? AbortSignal.any([job.signal, timeout]) : timeout;
        // The provider has no lookup API. Only a deliberate retry can repeat an uncertain POST.
        const submission = { providerId: providerId as `custom.${string}`, startedAt };
        signal.throwIfAborted();
        checkpoint({ ...submission, phase: 'submitting' });
        const { response, attempts: requestAttempts } = yield* fetchExternalProviderWithRetry({
          label: `${descriptor.label} request`,
          fetch: fetchFn,
          input: endpoint,
          init: { method: 'POST', headers, body, signal, redirect: 'error' },
          maxAttempts: 1,
          retryDelayMs,
          sleep,
        }).pipe(
          Effect.tapError((error) =>
            Effect.sync(() => {
              if (errorServerText(error)?.code === 'job.unreachable')
                checkpoint({ ...submission, phase: 'failed' });
            }),
          ),
        );
        const secrets = apiKey ? [apiKey] : [];
        if (!response.ok) {
          if ([400, 401, 402, 403, 404, 413, 415, 422, 429].includes(response.status))
            checkpoint({ ...submission, phase: 'failed' });
          const retryAfter = retryDelaySeconds(response);
          const text = yield* providerBody(() => response.text().catch(() => ''));
          const prefix = `${descriptor.label} request failed after ${requestAttempts} attempt(s): `;
          throw withServerText(
            new Error(
              `${prefix}${response.status} ${response.statusText}${text ? ` ${responseSnippet(text, secrets)}` : ''}`,
            ),
            serverText('job.request', {
              providerLength: descriptor.label.length,
              attempts: requestAttempts,
              ...(retryAfter && { retryAfter }),
              detailStart: prefix.length,
            }),
          );
        }

        const json: unknown = yield* providerBody(async () => {
          const text = await response.text();
          return text.trim() ? JSON.parse(text) : null;
        });
        const first = isRecord(json) && Array.isArray(json.data) ? json.data[0] : null;
        const files = { resolveLibraryPath: resolveLibrary, mkdir, writeFile, now };
        const common = {
          providerId,
          providerSlug: providerId.replace(/[^a-z0-9-]/g, '-'),
          model,
          endpointBase: descriptor.baseUrl,
          job,
          compiledInput,
          responseJson: json,
          requestAttempts,
          startedAt,
          diagnostics: { requestFieldNames: Object.keys(fields).sort(), editing },
          files,
        };
        if (isRecord(first) && typeof first.b64_json === 'string') {
          const result = yield* storeInlineImageResult({
            ...common,
            image: { data: first.b64_json, mimeType: null },
          });
          checkpoint({ ...submission, phase: 'completed' });
          return result;
        }
        if (isRecord(first) && typeof first.url === 'string') {
          if (!isAllowedResultUrl(first.url, descriptor.baseUrl)) {
            throw withServerText(
              new Error(
                `${descriptor.label} returned an image address Studio does not download: use https or the provider's own server.`,
              ),
              serverText('job.customAddress', {
                detailStart: 0,
                detailEnd: descriptor.label.length,
              }),
            );
          }
          const result = yield* storeHostedImageResult({
            ...common,
            imageUrl: first.url,
            fetch: fetchFn,
            maxAttempts,
            retryDelayMs,
            sleep,
          });
          checkpoint({ ...submission, phase: 'completed' });
          return result;
        }
        throw withServerText(
          new Error(`${descriptor.label} response did not include image data.`),
          serverText('job.customImage', { detailStart: 0, detailEnd: descriptor.label.length }),
        );
      }),
    );
  };
}
