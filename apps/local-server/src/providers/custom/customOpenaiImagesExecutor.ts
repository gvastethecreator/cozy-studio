import { serverText, withServerText } from '../../../../../packages/shared/src/serverMessages';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { Effect } from 'effect';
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

const MIME_BY_EXTENSION: Record<string, string> = {
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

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
          response_format: descriptor.request.responseFormat,
        };
        // Secret headers go last, so nothing in the descriptor can replace them.
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (apiKey && descriptor.auth.type === 'bearer') headers.Authorization = `Bearer ${apiKey}`;
        if (apiKey && descriptor.auth.type === 'header')
          headers[descriptor.auth.headerName] = apiKey;

        let body: string | FormData;
        if (editing) {
          const form = new FormData();
          for (const [key, value] of Object.entries(fields)) form.append(key, String(value));
          for (const asset of payload.assets.slice(0, descriptor.capabilities.maxInputImages)) {
            if (!asset.localPath)
              throw new Error(`Input image "${asset.name}" is not a local file.`);
            const type = MIME_BY_EXTENSION[extname(asset.localPath).toLowerCase()] ?? 'image/png';
            const bytes = readFile(asset.localPath);
            form.append(
              'image[]',
              new File([new Uint8Array(bytes)], asset.name || basename(asset.localPath), { type }),
            );
          }
          body = form;
        } else {
          headers['Content-Type'] = 'application/json';
          body = JSON.stringify(fields);
        }

        const endpoint = `${descriptor.baseUrl}/images/${editing ? 'edits' : 'generations'}`;
        const timeout = AbortSignal.timeout(descriptor.limits.timeoutSeconds * 1000);
        const signal = job.signal ? AbortSignal.any([job.signal, timeout]) : timeout;
        const { response, attempts: requestAttempts } = yield* fetchExternalProviderWithRetry({
          label: `${descriptor.label} request`,
          fetch: fetchFn,
          input: endpoint,
          init: { method: 'POST', headers, body, signal, redirect: 'error' },
          maxAttempts,
          retryDelayMs,
          sleep,
        });
        const secrets = apiKey ? [apiKey] : [];
        if (!response.ok) {
          const text = yield* providerBody(() => response.text().catch(() => ''));
          const prefix = `${descriptor.label} request failed after ${requestAttempts} attempt(s): `;
          throw withServerText(
            new Error(
              `${prefix}${response.status} ${response.statusText}${text ? ` ${responseSnippet(text, secrets)}` : ''}`,
            ),
            serverText('job.request', {
              providerLength: descriptor.label.length,
              attempts: requestAttempts,
              detailStart: prefix.length,
            }),
          );
        }

        const json: unknown = yield* providerBody(() => response.json());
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
          return yield* storeInlineImageResult({
            ...common,
            image: { data: first.b64_json, mimeType: null },
          });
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
          return yield* storeHostedImageResult({
            ...common,
            imageUrl: first.url,
            fetch: fetchFn,
            maxAttempts,
            retryDelayMs,
            sleep,
          });
        }
        throw withServerText(
          new Error(`${descriptor.label} response did not include image data.`),
          serverText('job.customImage', { detailStart: 0, detailEnd: descriptor.label.length }),
        );
      }),
    );
  };
}
