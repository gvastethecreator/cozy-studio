import { resolveCodexHttpImageSize } from '../../../../../packages/shared/src/codexExecutionContract';
import { editForm } from './editForm';

import { supportsOpenaiEdits } from '../../../../../packages/shared/src/providerImageInputs';
import { serverText, withServerText } from '../../../../../packages/shared/src/serverMessages';
import { Effect } from 'effect';
import {
  providerOperation,
  providerBody,
  type ProviderEffect,
  type ProviderSleep,
} from '../providerEffect';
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
  readFile?: (path: string) => Uint8Array;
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

function legacySize(ratio: string | null) {
  const [w, h] = (ratio ?? '1:1').split(':').map(Number);
  return w > h ? '1536x1024' : w < h ? '1024x1536' : '1024x1024';
}
function asOpenaiPayload(value: unknown): HostedImageApiCompiledPayload {
  if (!isRecord(value) || value.apiFamily !== 'openai_image' || typeof value.prompt !== 'string') {
    throw new Error('Compiled OpenAI Images Provider Input payload is invalid.');
  }
  return value as unknown as HostedImageApiCompiledPayload;
}

export function createOpenaiImagesExecutor({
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
        const editing = payload.assets.length > 0;
        if (editing && !supportsOpenaiEdits(model))
          throw withServerText(
            new Error('Choose a GPT Image model to edit images.'),
            serverText('job.openaiText'),
          );
        const endpoint = editing
          ? 'https://api.openai.com/v1/images/edits'
          : OPENAI_IMAGES_ENDPOINT;
        const size = gifOutput
          ? 'auto'
          : payload.output.aspectRatio || payload.output.imageSize
            ? model.startsWith('gpt-image-1')
              ? legacySize(payload.output.aspectRatio)
              : resolveCodexHttpImageSize(payload.output)
            : null;
        // GIFs require auto, and older models only accept three canvas shapes.
        const ratio = payload.output.aspectRatio;
        const describeRatio =
          ratio &&
          (gifOutput ||
            (model.startsWith('gpt-image-1') && !['1:1', '3:2', '2:3'].includes(ratio)));
        const requestBody = {
          model,
          prompt: describeRatio ? `${payload.prompt}\n\nAspect ratio: ${ratio}` : payload.prompt,
          ...(size ? { size } : {}),
          ...(gifOutput ? { output_format: 'gif', n: 1 } : {}),
        };
        const { response, attempts: requestAttempts } = yield* fetchExternalProviderWithRetry({
          submissionJobId: job.id,
          label: 'OpenAI Images request',
          fetch: fetchFn,
          input: endpoint,
          init: {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              Authorization: `Bearer ${apiKey}`,
              ...(!editing ? { 'Content-Type': 'application/json' } : {}),
            },
            body: editing
              ? yield* providerBody(() => editForm(payload.assets, requestBody, 16, readFile))
              : JSON.stringify(requestBody),
            signal: job.signal,
          },
          maxAttempts,
          retryDelayMs,
          sleep,
        });

        if (!response.ok) {
          const body = yield* providerBody(() => response.text().catch(() => ''));
          let failure: unknown;
          try {
            failure = JSON.parse(body);
          } catch {
            // Keep the normal HTTP diagnostic for non-JSON responses.
          }
          if (
            isRecord(failure) &&
            isRecord(failure.error) &&
            failure.error.code === 'moderation_blocked'
          )
            throw withServerText(
              new Error(
                'OpenAI declined the text. An artist’s name in the prompt is a common reason. Try the ChatGPT sign-in provider.',
              ),
              serverText('job.openaiModeration'),
            );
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
          endpointBase: endpoint,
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
