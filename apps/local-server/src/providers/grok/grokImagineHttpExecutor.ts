import { protectImageRequest } from '../../imageSaveWait';
import { serverText, withServerText } from '../../../../../packages/shared/src/serverMessages';
import { Effect, Result } from 'effect';
import { providerOperation, providerPromise, providerFetch } from '../providerEffect';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import {
  DEFAULT_GROK_IMAGINE_HTTP_MODEL,
  GROK_IMAGINE_ASPECT_RATIOS,
  GROK_IMAGINE_HTTP_MODELS,
  MAX_GROK_IMAGINE_HTTP_SOURCE_IMAGES,
} from '../../../../../packages/shared/src/grokImagineContract';
import { resolveLibraryPath } from '../../library';
import { ProviderExecutionUncertainError } from '../../workerErrors';
import { XAI_API_BASE_URL, studioUserAgent } from '../../auth/constants';
import {
  getUsableAccessToken,
  invalidateStoredAccessToken,
  readXaiApiKey,
} from '../../auth/tokens';
import type {
  ExternalProviderExecutionContext,
  ExternalProviderExecutor,
} from '../externalProvider';
import type { GrokImagineCompiledPayload } from './grokImagineInput';
import {
  isRecord,
  ExternalProviderImageError,
  readResponseTextLimited,
  responseSnippet,
  storeHostedImageResult,
  storeInlineImageResult,
  type ExternalProviderFetch,
} from '../externalProviderResults';
import { SubscriptionHttpError, isAbortError } from '../subscriptionHttpError';
type ReadLocalFile = (path: string) => Uint8Array;
export interface GrokImagineHttpExecutorDependencies {
  env?: Record<string, string | undefined>;
  fetch?: ExternalProviderFetch;
  resolveLibraryPath?: typeof resolveLibraryPath;
  mkdir?: typeof mkdirSync;
  writeFile?: typeof writeFileSync;
  readFile?: ReadLocalFile;
  now?: () => number;
  getAccessToken?: () => Promise<string>;
  invalidateAccessToken?: (message: string) => void;
  requestTimeoutMs?: number;
}
const MIME_BY_EXTENSION: Record<string, string> = {
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};
function asGrokPayload(value: unknown): GrokImagineCompiledPayload {
  if (!isRecord(value) || typeof value.prompt !== 'string') {
    throw new Error('Compiled Grok Provider Input payload is invalid.');
  }
  return value as unknown as GrokImagineCompiledPayload;
}
function inferMimeType(filePath: string) {
  return MIME_BY_EXTENSION[extname(filePath).toLowerCase()] ?? 'image/png';
}
export function resolveGrokImagineHttpModel(
  requested: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
) {
  const override = env.GROK_IMAGE_MODEL?.trim();
  const candidate = requested?.trim() || override || DEFAULT_GROK_IMAGINE_HTTP_MODEL;
  if (candidate.startsWith('grok-imagine-')) return candidate;
  if (override?.startsWith('grok-imagine-')) return override;
  return DEFAULT_GROK_IMAGINE_HTTP_MODEL;
}
export function resolveXaiApiEndpointBase(env: Record<string, string | undefined> = process.env) {
  const configured = env.XAI_BASE_URL?.trim();
  if (!configured || !readXaiApiKey(env)) return XAI_API_BASE_URL;
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new SubscriptionHttpError('XAI_BASE_URL is not a valid URL.', {
      code: 'invalid_request',
      fallbackAllowed: false,
    });
  }
  const isLoopback =
    url.hostname === 'localhost' ||
    url.hostname === '127.0.0.1' ||
    url.hostname === '[::1]' ||
    url.hostname === '::1';
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new SubscriptionHttpError(
      'XAI_BASE_URL must use HTTPS, or HTTP on loopback, without credentials, query, or fragment.',
      { code: 'invalid_request', fallbackAllowed: false },
    );
  }
  const pathname = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${pathname === '/' ? '' : pathname}`;
}
export function resolveGrokImagineHttpAspectRatio(payload: GrokImagineCompiledPayload) {
  const aspect = payload.output.aspectRatio?.trim();
  if (aspect && GROK_IMAGINE_ASPECT_RATIOS.has(aspect) && aspect !== 'auto') return aspect;
  const size = payload.output.imageSize?.trim() ?? '';
  const [width, height] = size.split('x').map((part) => Number.parseInt(part, 10));
  if (Number.isFinite(width) && Number.isFinite(height)) {
    if (width > height) return '16:9';
    if (height > width) return '9:16';
  }
  return '1:1';
}
function resolveResolution(payload: GrokImagineCompiledPayload) {
  const size = payload.output.imageSize?.toLowerCase() ?? '';
  if (/\b2k\b/.test(size) || size.includes('2048')) return '2k';
  return '1k';
}
function toImageUrlPart(filePath: string, readFile: ReadLocalFile) {
  return { url: toDataUri(filePath, readFile), type: 'image_url' as const };
}
function toDataUri(filePath: string, readFile: ReadLocalFile) {
  const mime = inferMimeType(filePath);
  const data = Buffer.from(readFile(filePath)).toString('base64');
  return `data:${mime};base64,${data}`;
}
export function isAllowedXaiImageUrl(value: string) {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      (hostname === 'x.ai' || hostname.endsWith('.x.ai'))
    );
  } catch {
    return false;
  }
}
function uncertainGrokExecution(
  message: string,
  code: SubscriptionHttpError['code'],
  httpStatus?: number,
) {
  return new ProviderExecutionUncertainError(message, {
    cause: new SubscriptionHttpError(message, { code, fallbackAllowed: false, httpStatus }),
  });
}

function classifyGrokHttpFailure(status: number, payload: unknown, secrets: string[]) {
  if (status >= 500) {
    return withServerText(
      uncertainGrokExecution(`xAI image generation failed (${status}).`, 'http_error', status),
      serverText('job.xaiFailed', { status }),
    );
  }
  const error = isRecord(payload) ? payload.error : null;
  const code =
    isRecord(error) && typeof error.code === 'string' ? error.code.trim().toLowerCase() : '';
  const rawMessage =
    typeof error === 'string'
      ? error
      : isRecord(error) && typeof error.message === 'string'
        ? error.message
        : '';
  const message = responseSnippet(
    rawMessage.replace(/https?:\/\/\S+/gi, '[redacted URL]'),
    secrets,
  );
  const details = `${code} ${message.toLowerCase()}`;

  if (
    status === 401 ||
    /(?:invalid|expired|missing)[_ -]+(?:api[_ -]+key|access[_ -]+token|token|credentials?)\b|\b(?:invalid_grant|token_expired)\b/.test(
      details,
    )
  ) {
    const failure = new SubscriptionHttpError(message || 'xAI credentials were rejected.', {
      code: 'invalid_grant',
      fallbackAllowed: false,
      httpStatus: status,
    });
    return message ? failure : withServerText(failure, serverText('job.xaiRejected'));
  }
  if (/moderat|safety|content[_ -](?:filter|policy)/.test(details)) {
    const failure = new SubscriptionHttpError(
      message || 'xAI blocked image generation under its safety policy.',
      { code: 'moderation', fallbackAllowed: false, httpStatus: status },
    );
    return message ? failure : withServerText(failure, serverText('job.xaiPolicy'));
  }
  if (
    status === 403 &&
    (code === 'entitlement_denied' ||
      /\b(?:tier|plan|subscription) does not (?:include|allow|support) (?:api )?image generation\b/i.test(
        message,
      ))
  ) {
    return withServerText(
      new SubscriptionHttpError(
        'This xAI account is not authorized for API image generation. Grok Build CLI can still run if it is signed in.',
        { code: 'entitlement_denied', fallbackAllowed: true, httpStatus: status },
      ),
      serverText('job.xaiDenied'),
    );
  }
  const failure = new SubscriptionHttpError(message || `xAI image generation failed (${status}).`, {
    code: status === 429 ? 'rate_limit' : 'invalid_request',
    fallbackAllowed: false,
    httpStatus: status,
  });
  return message ? failure : withServerText(failure, serverText('job.xaiFailed', { status }));
}
export function createGrokImagineHttpExecutor({
  env = process.env,
  fetch: fetchImpl = fetch,
  resolveLibraryPath: resolveLibraryPathFn = resolveLibraryPath,
  mkdir = mkdirSync,
  writeFile = writeFileSync,
  readFile = (filePath) => readFileSync(filePath),
  now = Date.now,
  getAccessToken = () => getUsableAccessToken('xai', { env, fetch: fetchImpl as typeof fetch }),
  invalidateAccessToken = (message) => invalidateStoredAccessToken('xai', message),
  requestTimeoutMs = 120_000,
}: GrokImagineHttpExecutorDependencies = {}): ExternalProviderExecutor {
  return (context: ExternalProviderExecutionContext) =>
    providerOperation(
      Effect.gen(function* () {
        const startedAt = now();
        const payload = asGrokPayload(context.compiledInput.payload);
        const sources = payload.assets.filter((asset) => asset.localPath);
        if (sources.length > MAX_GROK_IMAGINE_HTTP_SOURCE_IMAGES) {
          throw withServerText(
            new SubscriptionHttpError(
              `xAI HTTP image edits accept at most ${MAX_GROK_IMAGINE_HTTP_SOURCE_IMAGES} source images. Grok Build CLI can take more.`,
              { code: 'source_limit', fallbackAllowed: true },
            ),
            serverText('job.xaiSources', { limit: MAX_GROK_IMAGINE_HTTP_SOURCE_IMAGES }),
          );
        }
        const isEdit = payload.operation === 'image_edit' || sources.length > 0;
        const model = resolveGrokImagineHttpModel(payload.model, env);
        const token = Result.getOrThrowWith(
          yield* Effect.result(providerPromise(() => getAccessToken())),
          (error) => error,
        );
        const secrets = [token, readXaiApiKey(env) ?? ''];
        const endpointBase = resolveXaiApiEndpointBase(env);
        const endpoint = isEdit
          ? `${endpointBase}/images/edits`
          : `${endpointBase}/images/generations`;
        const body: Record<string, unknown> = {
          model,
          prompt: payload.prompt,
          response_format: 'b64_json',
        };
        if (isEdit) {
          const images = sources.map((asset) => toImageUrlPart(asset.localPath!, readFile));
          if (images.length === 0) {
            throw withServerText(
              new SubscriptionHttpError(
                'Grok Imagine image editing requires a Studio Library source image.',
                {
                  code: 'invalid_request',
                  fallbackAllowed: false,
                },
              ),
              serverText('job.xaiSource'),
            );
          }
          if (images.length === 1) body.image = images[0];
          else body.images = images;
        } else {
          body.aspect_ratio = resolveGrokImagineHttpAspectRatio(payload);
          body.resolution = resolveResolution(payload);
        }
        protectImageRequest(context.job.id);
        const { response, rawText } = yield* Effect.scoped(
          providerOperation(
            Effect.gen(function* () {
              let response: Awaited<ReturnType<ExternalProviderFetch>>;
              try {
                response = Result.getOrThrowWith(
                  yield* Effect.result(
                    providerFetch(fetchImpl, endpoint, {
                      method: 'POST',
                      headers: {
                        Authorization: `Bearer ${token}`,
                        'Content-Type': 'application/json',
                        'User-Agent': studioUserAgent(),
                      },
                      body: JSON.stringify(body),
                      redirect: 'error',
                      signal: context.job.signal,
                    }),
                  ),
                  (error) => error,
                );
              } catch (error) {
                if (isAbortError(error)) throw error;
                throw withServerText(
                  uncertainGrokExecution('xAI image generation request failed.', 'http_error'),
                  serverText('job.xaiRequest'),
                );
              }
              let rawText = '';
              try {
                rawText = Result.getOrThrowWith(
                  yield* Effect.result(readResponseTextLimited(response, 2 * 1024 * 1024)),
                  (error) => error,
                );
              } catch (error) {
                if (isAbortError(error)) throw error;
                throw withServerText(
                  uncertainGrokExecution(
                    'xAI image generation response could not be read.',
                    'http_error',
                    response.status,
                  ),
                  serverText('job.xaiRead'),
                );
              }
              return { response, rawText };
            }),
          ),
        ).pipe(
          Effect.timeoutOrElse({
            duration: requestTimeoutMs,
            orElse: () =>
              Effect.fail(
                withServerText(
                  uncertainGrokExecution('xAI image generation request timed out.', 'timeout'),
                  serverText('job.xaiTimeout'),
                ),
              ),
          }),
        );
        let json: unknown = {};
        try {
          json = rawText ? JSON.parse(rawText) : {};
        } catch {
          json = { error: rawText };
        }
        if (!response.ok) {
          const failure = classifyGrokHttpFailure(response.status, json, secrets);
          if (response.status === 401 && !readXaiApiKey(env))
            invalidateAccessToken(failure.message);
          throw failure;
        }
        const data = isRecord(json) && Array.isArray(json.data) ? json.data : [];
        const first = isRecord(data[0]) ? data[0] : null;
        const b64 = typeof first?.b64_json === 'string' ? first.b64_json : null;
        const url = typeof first?.url === 'string' ? first.url : null;
        const files = { resolveLibraryPath: resolveLibraryPathFn, mkdir, writeFile, now };
        if (b64) {
          try {
            return Result.getOrThrowWith(
              yield* Effect.result(
                storeInlineImageResult({
                  providerId: 'grok',
                  providerSlug: 'grok-http',
                  model,
                  endpointBase,
                  job: context.job,
                  compiledInput: context.compiledInput,
                  responseJson: { keys: isRecord(json) ? Object.keys(json) : [] },
                  image: { data: b64, mimeType: null },
                  requestAttempts: 1,
                  startedAt,
                  diagnostics: {
                    runtime: 'subscription_http',
                    models: [...GROK_IMAGINE_HTTP_MODELS],
                  },
                  files,
                }),
              ),
              (error) => error,
            );
          } catch (error) {
            if (!(error instanceof ExternalProviderImageError)) throw error;
            throw withServerText(
              uncertainGrokExecution(
                'xAI returned invalid inline image data.',
                'empty_response',
                response.status,
              ),
              serverText('job.xaiInvalid'),
            );
          }
        }
        if (url) {
          if (!isAllowedXaiImageUrl(url)) {
            throw withServerText(
              uncertainGrokExecution(
                'xAI returned an untrusted image URL.',
                'invalid_request',
                response.status,
              ),
              serverText('job.xaiAddress'),
            );
          }
          try {
            return Result.getOrThrowWith(
              yield* Effect.result(
                storeHostedImageResult({
                  providerId: 'grok',
                  providerSlug: 'grok-http',
                  model,
                  endpointBase,
                  job: { id: context.job.id, signal: context.job.signal },
                  compiledInput: context.compiledInput,
                  responseJson: { keys: isRecord(json) ? Object.keys(json) : [] },
                  imageUrl: url,
                  requestAttempts: 1,
                  startedAt,
                  diagnostics: { runtime: 'subscription_http' },
                  fetch: fetchImpl,
                  files,
                  maxAttempts: 3,
                  retryDelayMs: 400,
                  sleep: (ms) => Effect.sleep(ms),
                }),
              ),
              (error) => error,
            );
          } catch (error) {
            if (isAbortError(error)) throw error;
            if (!(error instanceof ExternalProviderImageError)) throw error;
            throw withServerText(
              uncertainGrokExecution('xAI image download failed.', 'http_error'),
              serverText('job.xaiDownload'),
            );
          }
        }
        throw withServerText(
          uncertainGrokExecution('xAI returned no image data.', 'empty_response', response.status),
          serverText('job.xaiEmpty'),
        );
      }),
    );
}
