import { serverText, withServerText } from '../../../../../packages/shared/src/serverMessages';
import { Effect } from 'effect';
import {
  providerOperation,
  providerBody,
  type ProviderEffect,
  type ProviderSleep,
} from '../providerEffect';
import { mkdirSync, writeFileSync } from 'node:fs';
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
  isRecord,
  responseSnippet,
  storeInlineImageResult,
  type ExternalProviderFetch,
} from '../externalProviderResults';
import {
  collectDirectGifJobIssues,
  DEFAULT_OPENAI_IMAGE_MODEL,
} from '../../../../../packages/shared/src/openaiImageContract';

export const OPENAI_KEY_ENV_NAMES = ['OPENAI_API_KEY'] as const;
export interface OpenaiImagesExecutorDependencies {
  env?: Record<string, string | undefined>;
  fetch?: ExternalProviderFetch;
  resolveLibraryPath?: typeof resolveLibraryPath;
  mkdir?: typeof mkdirSync;
  writeFile?: typeof writeFileSync;
  now?: () => number;
  sleep?: ProviderSleep;
  maxAttempts?: number;
  retryDelayMs?: number;
}

const OPENAI_IMAGES_ENDPOINT = 'https://api.openai.com/v1/images/generations';
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 750;

function asOpenaiPayload(value: unknown): HostedImageApiCompiledPayload {
  if (!isRecord(value) || value.apiFamily !== 'openai_image' || typeof value.prompt !== 'string') {
    throw new Error('Compiled OpenAI Images Provider Input payload is invalid.');
  }
  return value as unknown as HostedImageApiCompiledPayload;
}

/** GPT Image models accept three fixed sizes; pick the one matching the requested orientation. */
function openaiImageSize(aspectRatio: string | null) {
  const [width, height] = (aspectRatio ?? '').split(':').map(Number);
  if (!width || !height) return null;
  if (width > height) return '1536x1024';
  if (width < height) return '1024x1536';
  return '1024x1024';
}

export function createOpenaiImagesExecutor({
  env = process.env,
  fetch: fetchFn = fetch,
  resolveLibraryPath: resolveLibrary = resolveLibraryPath,
  mkdir = mkdirSync,
  writeFile = writeFileSync,
  now = () => Date.now(),
  sleep = (durationMs) => Effect.sleep(durationMs),
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
}: OpenaiImagesExecutorDependencies = {}): ExternalProviderExecutor {
  return function executeOpenaiImagesJob({
    providerId,
    job,
    compiledInput,
  }: ExternalProviderExecutionContext): ProviderEffect<TurnResult> {
    return providerOperation(
      Effect.gen(function* () {
        if (providerId !== 'openai' || compiledInput.providerId !== 'openai') {
          throw new Error(`OpenAI Images executor received provider "${providerId}".`);
        }
        const payload = asOpenaiPayload(compiledInput.payload);
        if (payload.assets.length > 0) {
          throw withServerText(
            new Error('The OpenAI Images adapter supports text-to-image only.'),
            serverText('job.openaiText'),
          );
        }
        const apiKey = resolveProviderSecret(
          'openai',
          PROVIDER_API_KEY_SLOT,
          OPENAI_KEY_ENV_NAMES,
          env,
        )?.value;
        if (!apiKey)
          throw withServerText(
            new Error(missingProviderSecretMessage(OPENAI_KEY_ENV_NAMES)),
            serverText('provider.secretMissingEnv', { names: OPENAI_KEY_ENV_NAMES.join(', ') }),
          );

        const startedAt = now();
        const model =
          payload.model?.trim() || env.OPENAI_IMAGE_MODEL?.trim() || DEFAULT_OPENAI_IMAGE_MODEL;
        const gifOutput = payload.output.mimeType === 'image/gif';
        const gifIssues = collectDirectGifJobIssues({
          providerId,
          imageModel: model,
          sourceSpec: { task: compiledInput.task, assets: payload.assets, output: payload.output },
        });
        if (gifIssues.length > 0) throw new Error(gifIssues[0]!.message);
        const size = gifOutput ? 'auto' : openaiImageSize(payload.output.aspectRatio);
        const requestBody = {
          model,
          prompt: payload.prompt,
          ...(size ? { size } : {}),
          ...(gifOutput ? { output_format: 'gif', n: 1 } : {}),
        };
        const { response, attempts: requestAttempts } = yield* fetchExternalProviderWithRetry({
          label: 'OpenAI Images request',
          fetch: fetchFn,
          input: OPENAI_IMAGES_ENDPOINT,
          init: {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              Authorization: `Bearer ${apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestBody),
            signal: job.signal,
          },
          maxAttempts,
          retryDelayMs,
          sleep,
        });

        if (!response.ok) {
          const body = yield* providerBody(() => response.text().catch(() => ''));
          const prefix = `OpenAI Images request failed after ${requestAttempts} attempt(s): `;
          throw withServerText(
            new Error(
              `${prefix}${response.status} ${response.statusText}${body ? ` ${responseSnippet(body, [apiKey])}` : ''}`,
            ),
            serverText('job.request', {
              provider: 'OpenAI Images',
              attempts: requestAttempts,
              detailStart: prefix.length,
            }),
          );
        }

        const json: unknown = yield* providerBody(() => response.json());
        const first = isRecord(json) && Array.isArray(json.data) ? json.data[0] : null;
        if (!isRecord(first) || typeof first.b64_json !== 'string') {
          throw withServerText(
            new Error('OpenAI Images response did not include image data.'),
            serverText('job.openaiImage'),
          );
        }

        return yield* storeInlineImageResult({
          providerId: 'openai',
          providerSlug: 'openai',
          model,
          endpointBase: OPENAI_IMAGES_ENDPOINT,
          job,
          compiledInput,
          responseJson: json,
          image: { data: first.b64_json, mimeType: gifOutput ? 'image/gif' : null },
          requireAnimation: gifOutput,
          requestAttempts,
          startedAt,
          diagnostics: { requestFieldNames: Object.keys(requestBody).sort() },
          files: { resolveLibraryPath: resolveLibrary, mkdir, writeFile, now },
        });
      }),
    );
  };
}
