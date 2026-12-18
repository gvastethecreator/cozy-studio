import {
  errorServerText,
  serverText,
  withServerText,
} from '../../../../../packages/shared/src/serverMessages';
import { Effect, Exit, Result } from 'effect';
import { providerOperation, providerSync, providerPromise, providerFetch } from '../providerEffect';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname } from 'node:path';
import { resolveLibraryPath } from '../../library';
import {
  CODEX_RESPONSES_BASE_URL,
  studioCodexOriginator,
  studioUserAgent,
} from '../../auth/constants';
import { readChatgptAccountId } from '../../auth/jwt';
import { getUsableAccessToken, invalidateStoredAccessToken } from '../../auth/tokens';
import {
  compileChatgptImageInput,
  compileCodexImagegenInput,
  type CodexImagegenInputItem,
} from '../openaiImageInput';
import type { GenerationProviderJob } from '../types';
import {
  isRecord,
  readResponseTextLimited,
  responseSnippet,
  storeInlineImageResult,
  type ExternalProviderFetch,
} from '../externalProviderResults';
import { SubscriptionHttpError } from '../subscriptionHttpError';
import { extractSubscriptionHttpDiagnostic } from '../subscriptionHttpDiagnostic';
import type { SubscriptionHttpDiagnostic } from '../../../../../packages/shared/src/subscriptionHttpDiagnostic';
import { ProviderExecutionUncertainError } from '../../workerErrors';
import { resolveCodexExecutionPolicy } from '../../../../../packages/shared/src/codexExecutionContract';
import { consumeSseJson } from '../subscriptionSse';
import type { SubscriptionHttpSubmission } from '../../../../../packages/shared/src/index';
import {
  formatChatgptCreditBalance,
  formatChatgptUsageReset,
  type ChatgptUsageStatus,
} from '../../../../../packages/shared/src/chatgptUsage';
import type { ChatgptCreditMeter, ChatgptCreditMeterHandle } from './chatgptCreditMeter';

type ReadLocalFile = (path: string) => Uint8Array;

export interface ChatgptResponsesImageExecutorDependencies {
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
  /** Reads the usage state after a limit error, so the error names the right next step. */
  readUsageStatus?: () => Promise<ChatgptUsageStatus>;
  /** Measures the credits each ChatGPT job spends from balance readings around it. */
  creditMeter?: ChatgptCreditMeter;
}

const CODEX_INSTRUCTIONS =
  'You are an assistant that must fulfill image generation and image editing requests by using the image_generation tool when provided.';

const MIME_BY_EXTENSION: Record<string, string> = {
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function inferMimeType(filePath: string) {
  return MIME_BY_EXTENSION[extname(filePath).toLowerCase()] ?? 'image/png';
}

function toInputImagePart(item: CodexImagegenInputItem, readFile: ReadLocalFile) {
  if (item.type === 'image') {
    return { type: 'input_image', image_url: item.url };
  }
  const mime = inferMimeType(item.path);
  const data = Buffer.from(readFile(item.path)).toString('base64');
  return { type: 'input_image', image_url: `data:${mime};base64,${data}` };
}

type ReportedImageModel = {
  reportedImageModel: string;
  reportedImageModelSource: NonNullable<SubscriptionHttpSubmission['reportedImageModelSource']>;
};

function readReturnedModel(value: unknown): string | null {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,199}$/.test(value)
    ? value
    : null;
}

function extractImageCandidates(value: unknown): {
  final: string | null;
  partial: string | null;
  reportedModel: ReportedImageModel | null;
  replies: string[];
  imageCallStatus: string | null;
} {
  let finalB64: string | null = null;
  let partialB64: string | null = null;
  let reportedModel: ReportedImageModel | null = null;
  const replies: string[] = [];
  let imageCallStatus: string | null = null;
  const response = isRecord(value) && isRecord(value.response) ? value.response : null;
  if (Array.isArray(response?.tools)) {
    for (const tool of response.tools) {
      if (!isRecord(tool) || tool.type !== 'image_generation') continue;
      const model = readReturnedModel(tool.model);
      if (model)
        reportedModel = { reportedImageModel: model, reportedImageModelSource: 'response.tools' };
    }
  }
  const walk = (node: unknown) => {
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    if (!isRecord(node)) return;
    if (node.type === 'output_text' && typeof node.text === 'string' && node.text.trim()) {
      replies.push(node.text.trim());
    }
    if (node.type === 'image_generation_call') {
      if (typeof node.status === 'string') imageCallStatus = node.status;
      const model = readReturnedModel(node.model);
      if (model)
        reportedModel = {
          reportedImageModel: model,
          reportedImageModelSource: 'image_generation_call',
        };
    }
    if (node.type === 'image_generation_call' && typeof node.result === 'string' && node.result) {
      if (node.status == null || node.status === 'completed') {
        finalB64 = node.result;
      }
    }
    if (typeof node.partial_image_b64 === 'string' && node.partial_image_b64) {
      partialB64 = node.partial_image_b64;
    }
    for (const child of Object.values(node)) walk(child);
  };
  walk(value);
  return { final: finalB64, partial: partialB64, reportedModel, replies, imageCallStatus };
}

/** A finished response without an image: the provider decided, so a retry is the user's call. */
function noImageFailure(
  replies: ReadonlySet<string>,
  imageCallStatus: string | null,
  secrets: readonly string[],
) {
  const reply = [...replies].join(' ');
  const prefix = 'ChatGPT finished the request without an image.';
  const detail = reply
    ? ` It replied: "${responseSnippet(reply, secrets)}"`
    : imageCallStatus && imageCallStatus !== 'completed'
      ? ` Its image call ended as ${responseSnippet(imageCallStatus, secrets)}.`
      : '';
  const failure = new SubscriptionHttpError(
    `${prefix}${detail} It may have declined the prompt or the reference images. Change the request before you retry it.`,
    { code: 'empty_response', fallbackAllowed: false },
  );
  if (!detail) return withServerText(failure, serverText('job.noImage'));
  return withServerText(
    failure,
    serverText(reply ? 'job.reply' : 'job.call', {
      detailStart: prefix.length + (reply ? ' It replied: "' : ' Its image call ended as ').length,
      detailEnd: prefix.length + detail.length - 1,
    }),
  );
}

function sseFailureMessage(event: Record<string, unknown>, secrets: readonly string[]) {
  const response = isRecord(event.response) ? event.response : event;
  const error = response.error ?? event.error;
  if (typeof error === 'string' && error.trim()) return responseSnippet(error, secrets);
  if (isRecord(error) && typeof error.message === 'string' && error.message.trim()) {
    return responseSnippet(error.message, secrets);
  }
  if (typeof event.message === 'string' && event.message.trim()) {
    return responseSnippet(event.message, secrets);
  }
  if (
    isRecord(response.incomplete_details) &&
    typeof response.incomplete_details.reason === 'string'
  ) {
    return `ChatGPT HTTP response incomplete: ${responseSnippet(response.incomplete_details.reason, secrets)}`;
  }
  return 'ChatGPT HTTP rejected the image request.';
}

interface SubscriptionHttpObservation {
  provider: 'chatgpt' | 'codex';
  headersReceivedAtMs: number;
  retryAfterHeader: string | null;
  dateHeader: string | null;
  ageHeader: string | null;
  primaryUsedPercentHeader: string | null;
  transportHttpStatus: number;
}

function observedDiagnostic(
  observation: SubscriptionHttpObservation,
  channel: 'http_json' | 'sse_event',
  payload: unknown,
): SubscriptionHttpDiagnostic | null {
  try {
    return extractSubscriptionHttpDiagnostic({
      schemaVersion: 1,
      receivedAt: new Date(observation.headersReceivedAtMs).toISOString(),
      provider: observation.provider,
      transport: 'subscription_http',
      channel,
      httpStatus: observation.transportHttpStatus,
      headers: {
        'retry-after': observation.retryAfterHeader,
        date: observation.dateHeader,
        age: observation.ageHeader,
        'x-codex-primary-used-percent': observation.primaryUsedPercentHeader,
      },
      payload,
      submissionRecorded: true,
    });
  } catch {
    return null;
  }
}

/** The next step for a ChatGPT usage limit error, by the usage state read after it. */
export function sourceLimitDetail(usage: ChatgptUsageStatus | null, now = Date.now()) {
  const reset = usage ? formatChatgptUsageReset(usage.resetsAt, now) : null;
  switch (usage?.state) {
    case 'exhausted':
      return `ChatGPT usage and credits are used up.${reset ? ` The window resets in ${reset}.` : ''} Wait for the reset or add ChatGPT credits, then retry this job.`;
    case 'credits': {
      const balance = formatChatgptCreditBalance(usage);
      return `ChatGPT reported a usage limit although the account shows credits${balance ? ` (balance ${balance})` : ''}. Check the account's credits in ChatGPT, then retry this job.`;
    }
    case 'window':
      return `ChatGPT reported a usage limit although ${Math.round(usage.windowPercentLeft ?? 0)}% of the usage window is left. Wait a few minutes, then retry this job.`;
    default:
      return 'ChatGPT reported a usage limit. Check ChatGPT usage in Studio, then wait for the reset or add ChatGPT credits and retry this job.';
  }
}

/** Replaces the generic limit step with the one for the current usage state. */
export function withUsageNextStep(failure: SubscriptionHttpError, usage: ChatgptUsageStatus) {
  if (failure.code !== 'source_limit') return failure;
  const generic = sourceLimitDetail(null);
  if (!failure.message.startsWith(generic)) return failure;
  const now = Date.now();
  const prefix = sourceLimitDetail(usage, now);
  const updated = new SubscriptionHttpError(
    prefix + failure.message.slice(generic.length),
    failure,
  );
  const detailStart = prefix.length + 1;
  switch (usage.state) {
    case 'exhausted': {
      const reset = formatChatgptUsageReset(usage.resetsAt, now);
      return withServerText(
        updated,
        reset
          ? serverText('job.reset', { reset, detailStart })
          : serverText('job.exhausted', { detailStart }),
      );
    }
    case 'credits': {
      const balance = formatChatgptCreditBalance(usage);
      return withServerText(
        updated,
        balance
          ? serverText('job.balance', { balance, detailStart })
          : serverText('job.creditLimit', { detailStart }),
      );
    }
    case 'window':
      return withServerText(
        updated,
        serverText('job.window', {
          percent: Math.round(usage.windowPercentLeft ?? 0),
          detailStart,
        }),
      );
    default:
      return withServerText(updated, serverText('job.limit', { detailStart }));
  }
}

function classifyProviderFailure(
  payload: unknown,
  message: string,
  httpStatus: number | null,
  secrets: readonly string[],
  retryAfterSeconds: number | null = null,
  diagnostic: SubscriptionHttpDiagnostic | null = null,
) {
  const response = isRecord(payload) && isRecord(payload.response) ? payload.response : payload;
  const error = isRecord(response) && isRecord(response.error) ? response.error : response;
  const rawCode = isRecord(error) ? (error.code ?? error.type) : null;
  const providerCode = typeof rawCode === 'string' ? responseSnippet(rawCode, secrets) : null;
  const code = providerCode?.toLowerCase() ?? '';
  const lower = message.toLowerCase();
  let category: SubscriptionHttpError['code'] = 'invalid_request';
  let detail = message || 'ChatGPT rejected the image request.';
  const quotaCodes = [
    'usage_limit_reached',
    'usage_limit_exceeded',
    'insufficient_quota',
    'quota_exceeded',
    'usagelimitexceeded',
  ];
  const rateCodes = ['rate_limit', 'rate_limit_exceeded', 'rate_limit_error', 'too_many_requests'];
  // An explicit provider code takes precedence over status and message heuristics.
  if (['invalid_grant', 'invalid_token', 'token_expired'].includes(code))
    category = 'invalid_grant';
  else if (quotaCodes.includes(code)) category = 'source_limit';
  else if (rateCodes.includes(code)) category = 'rate_limit';
  else if (
    [
      'permission_denied',
      'access_denied',
      'insufficient_permissions',
      'entitlement_denied',
    ].includes(code)
  )
    category = 'entitlement_denied';
  else if (/moderat|safety|content_filter/.test(code)) category = 'moderation';
  else if (['server_error', 'internal_error', 'service_unavailable'].includes(code))
    category = 'http_error';
  else if (httpStatus === 401) category = 'invalid_grant';
  else if (httpStatus === 403) category = 'entitlement_denied';
  else if (httpStatus !== null && httpStatus >= 500) category = 'http_error';
  else if (
    !providerCode &&
    /(?:hit|reached|exceeded|exhausted) (?:your |the )?(?:usage limit|quota)|(?:usage limit|quota) (?:has been |is )?(?:reached|exceeded|exhausted)|no available usage/i.test(
      message,
    )
  )
    category = 'source_limit';
  else if (
    httpStatus === 429 ||
    (!providerCode && /rate[ _-]?limit|too many requests/i.test(message))
  )
    category = 'rate_limit';
  else if (!providerCode && /moderat|safety|content_filter/.test(lower)) category = 'moderation';
  if (category === 'invalid_grant')
    detail = 'ChatGPT session expired or was rejected. Sign in again in Studio Settings.';
  else if (category === 'source_limit') detail = sourceLimitDetail(null);
  else if (category === 'rate_limit')
    detail =
      'ChatGPT temporarily limited requests.' +
      (retryAfterSeconds === null
        ? ' Wait before retrying.'
        : ` Try again in ${retryAfterSeconds} seconds.`);
  else if (category === 'entitlement_denied')
    detail =
      'This account cannot access HTTP image generation. Check the accepted ChatGPT account.';
  else if (category === 'http_error' && !(httpStatus && message === errorPageSummary(httpStatus)))
    detail = 'ChatGPT reported a service failure.';
  const detailStart = detail.length + 1;
  // Keep bounded vendor detail for diagnosis; never include credentials.
  if (message && detail !== message) detail += ` ${message}`;
  const failure = new SubscriptionHttpError(detail, {
    code: category,
    fallbackAllowed: false,
    httpStatus,
    providerCode,
    retryAfterSeconds,
    diagnostic,
  });
  switch (category) {
    case 'invalid_grant':
      return withServerText(failure, serverText('job.session', { detailStart }));
    case 'source_limit':
      return withServerText(failure, serverText('job.limit', { detailStart }));
    case 'rate_limit':
      return withServerText(
        failure,
        retryAfterSeconds === null
          ? serverText('job.rate', { detailStart })
          : serverText('job.rateSeconds', { detailStart, seconds: retryAfterSeconds }),
      );
    case 'entitlement_denied':
      return withServerText(failure, serverText('job.account', { detailStart }));
    case 'http_error':
      if (detail !== message)
        return withServerText(failure, serverText('job.service', { detailStart }));
  }
  return failure;
}

function classifySseFailure(
  event: Record<string, unknown>,
  secrets: readonly string[],
  retryAfterSeconds: number | null,
  observation: SubscriptionHttpObservation,
) {
  return classifyProviderFailure(
    event,
    sseFailureMessage(event, secrets),
    null,
    secrets,
    retryAfterSeconds,
    observedDiagnostic(observation, 'sse_event', event),
  );
}

function readRetryAfter(value: string | null, now: number): number | null {
  if (!value?.trim()) return null;
  const seconds = /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : (Date.parse(value) - now) / 1000;
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : null;
}

function isFailedSseEvent(event: unknown): event is Record<string, unknown> {
  if (!isRecord(event)) return false;
  const response = isRecord(event.response) ? event.response : event;
  return (
    event.type === 'response.failed' ||
    event.type === 'response.incomplete' ||
    event.type === 'error' ||
    response.status === 'failed' ||
    response.status === 'incomplete'
  );
}

/** A proxy such as Cloudflare answers some failures with an HTML page instead of JSON. */
function isHtmlErrorPage(body: string) {
  return /^\s*(?:<!doctype html|<html)/i.test(body);
}

function errorPageSummary(status: number) {
  return `ChatGPT's service returned an error page (HTTP ${status}). This is usually temporary.`;
}

function summarizeCodexError(body: string, status: number, secrets: readonly string[]) {
  if (isHtmlErrorPage(body)) return errorPageSummary(status);
  try {
    const payload = JSON.parse(body) as unknown;
    if (isRecord(payload) && isRecord(payload.error) && typeof payload.error.message === 'string') {
      return responseSnippet(payload.error.message.trim(), secrets);
    }
  } catch {
    // Fall through to a bounded raw snippet.
  }
  return responseSnippet(body, secrets);
}

function classifyCodexHttpFailure(
  status: number,
  body: string,
  secrets: readonly string[],
  retryAfterSeconds: number | null,
  observation: SubscriptionHttpObservation,
) {
  let payload: unknown = null;
  try {
    payload = JSON.parse(body);
  } catch {
    /* Preserve a bounded non-JSON error. */
  }
  return classifyProviderFailure(
    payload,
    summarizeCodexError(body, status, secrets),
    status,
    secrets,
    retryAfterSeconds,
    observedDiagnostic(observation, 'http_json', payload),
  );
}

export function createChatgptResponsesImageExecutor({
  env = process.env,
  fetch: fetchImpl = fetch,
  resolveLibraryPath: resolveLibraryPathFn = resolveLibraryPath,
  mkdir = mkdirSync,
  writeFile = writeFileSync,
  readFile = (filePath) => readFileSync(filePath),
  now = Date.now,
  getAccessToken = () => getUsableAccessToken('codex', { env, fetch: fetchImpl as typeof fetch }),
  invalidateAccessToken = (message) => invalidateStoredAccessToken('codex', message),
  // Four concurrent image streams can legitimately take longer than two minutes.
  // Keep the response observable before classifying an accepted submission as uncertain.
  requestTimeoutMs = 300_000,
  readUsageStatus,
  creditMeter,
}: ChatgptResponsesImageExecutorDependencies = {}) {
  const explainLimit = (failure: SubscriptionHttpError) =>
    failure.code === 'source_limit' && readUsageStatus
      ? Effect.promise(() =>
          readUsageStatus().then(
            (usage) => withUsageNextStep(failure, usage),
            () => failure,
          ),
        )
      : Effect.succeed(failure);
  return (job: GenerationProviderJob) =>
    providerOperation(
      Effect.gen(function* () {
        const providerId = job.providerId === 'chatgpt' ? 'chatgpt' : 'codex';
        if (job.sourceSpec?.output.mimeType === 'image/gif') {
          throw withServerText(
            new Error('Animated GIF output requires the OpenAI Images API provider.'),
            serverText('job.gif'),
          );
        }
        if (job.remoteExecution) {
          if (
            job.remoteExecution.providerId === providerId &&
            job.remoteExecution.phase === 'failed'
          ) {
            throw withServerText(
              new Error(
                'The previous HTTP attempt was rejected. Retry this failed job after restoring access.',
              ),
              serverText('job.rejected'),
            );
          }
          throw withServerText(
            new ProviderExecutionUncertainError(
              'An HTTP submission is already recorded for this job. Review the existing result; Studio will not send it again.',
            ),
            serverText('job.recorded'),
          );
        }
        if (!job.checkpointRemoteExecution)
          throw new Error('HTTP execution requires durable submission storage.');
        const compiled =
          providerId === 'chatgpt' ? compileChatgptImageInput(job) : compileCodexImagegenInput(job);
        const startedAt = now();
        const policy =
          providerId === 'chatgpt'
            ? { ...job.execution?.providerOptions?.chatgpt, transport: 'subscription_http' }
            : job.execution?.providerOptions?.codex;
        if (!job.execution || policy?.transport !== 'subscription_http' || !policy.image) {
          throw withServerText(
            new ProviderExecutionUncertainError(
              'This job has no captured HTTP execution contract. Review it before creating another request.',
            ),
            serverText('job.contract'),
          );
        }
        const expected = resolveCodexExecutionPolicy(
          job.execution,
          job.sourceSpec,
          'subscription_http',
        );
        if (
          policy.image.model !== expected.image?.model ||
          policy.image.size !== expected.image?.size ||
          policy.image.quality !== expected.image?.quality ||
          (policy.image.background ?? 'opaque') !== expected.image?.background
        ) {
          throw new Error('The saved HTTP execution contract does not match this job.');
        }
        const { quality, size, model: imageModel } = policy.image;
        const inputImages = compiled.payload.imageInputs.map((item) =>
          toInputImagePart(item, readFile),
        );
        const token = Result.getOrThrowWith(
          yield* Effect.result(providerPromise(() => getAccessToken())),
          (error) => error,
        );
        const payload = {
          model: job.execution.model,
          store: false,
          instructions: CODEX_INSTRUCTIONS,
          input: [
            {
              type: 'message',
              role: 'user',
              content: [{ type: 'input_text', text: compiled.payload.text }, ...inputImages],
            },
          ],
          tools: [
            {
              type: 'image_generation',
              model: imageModel,
              size,
              quality,
              output_format: 'png',
              background: policy.image?.background ?? 'opaque',
              partial_images: 0,
            },
          ],
          stream: true,
        };
        const headers: Record<string, string> = {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': studioUserAgent(),
          originator: studioCodexOriginator(env),
        };
        const accountId = readChatgptAccountId(token);
        if (accountId) headers['ChatGPT-Account-ID'] = accountId;
        let metered: ChatgptCreditMeterHandle | null = null;

        return yield* Effect.scoped(
          providerOperation(
            Effect.gen(function* () {
              let response: Awaited<ReturnType<ExternalProviderFetch>>;
              let reportedModel: ReportedImageModel | null = null;
              const checkpoint = (phase: SubscriptionHttpSubmission['phase']) =>
                job.checkpointRemoteExecution!({
                  providerId,
                  phase,
                  startedAt,
                  ...(reportedModel ?? {}),
                });
              job.signal?.throwIfAborted();
              if (providerId === 'chatgpt')
                metered = creditMeter?.begin({ jobId: job.id, imageModel }) ?? null;
              checkpoint('submitting');
              try {
                response = Result.getOrThrowWith(
                  yield* Effect.result(
                    providerFetch(fetchImpl, `${CODEX_RESPONSES_BASE_URL}/responses`, {
                      method: 'POST',
                      headers,
                      body: JSON.stringify(payload),
                      redirect: 'error',
                      signal: job.signal,
                    }),
                  ),
                  (error) => error,
                );
              } catch (error) {
                const prefix = `ChatGPT HTTP submission could not be confirmed. Review this job before sending another request. `;
                throw withServerText(
                  new ProviderExecutionUncertainError(
                    `${prefix}${responseSnippet(error instanceof Error ? error.message : '', [token])}`,
                  ),
                  serverText('job.submission', { detailStart: prefix.length }),
                );
              }

              const headersReceivedAtMs = now();
              const observation: SubscriptionHttpObservation = {
                provider: providerId,
                headersReceivedAtMs,
                retryAfterHeader: response.headers.get('retry-after'),
                dateHeader: response.headers.get('date'),
                ageHeader: response.headers.get('age'),
                primaryUsedPercentHeader: response.headers.get('x-codex-primary-used-percent'),
                transportHttpStatus: response.status,
              };
              const retryAfterSeconds = readRetryAfter(
                observation.retryAfterHeader,
                headersReceivedAtMs,
              );
              if (!response.ok) {
                let raw: string;
                try {
                  raw = Result.getOrThrowWith(
                    yield* Effect.result(readResponseTextLimited(response, 32 * 1024 * 1024)),
                    (error) => error,
                  );
                } catch {
                  throw withServerText(
                    new ProviderExecutionUncertainError(
                      'ChatGPT HTTP response was interrupted. The provider may still have generated an image. Review this job before sending another request.',
                    ),
                    serverText('job.interrupted'),
                  );
                }
                if (job.signal?.aborted) {
                  throw withServerText(
                    new ProviderExecutionUncertainError(
                      'Local observation stopped after HTTP submission. Remote cancellation is not confirmed.',
                    ),
                    serverText('job.stopped'),
                  );
                }
                const failure = classifyCodexHttpFailure(
                  response.status,
                  raw,
                  [token],
                  retryAfterSeconds,
                  observation,
                );
                if (response.status >= 500) {
                  const prefix = `ChatGPT HTTP returned ${response.status} after submission. Review this job before sending another request. `;
                  const causeText = errorServerText(failure);
                  const status = response.status;
                  const text =
                    failure.message === errorPageSummary(status)
                      ? serverText('job.httpPage', { status })
                      : causeText?.code === 'job.service'
                        ? serverText('job.httpService', {
                            status,
                            detailStart: prefix.length + Number(causeText.params?.detailStart),
                          })
                        : serverText('job.http', { status, detailStart: prefix.length });
                  throw withServerText(
                    new ProviderExecutionUncertainError(`${prefix}${failure.message}`, {
                      cause: failure,
                    }),
                    text,
                  );
                }
                if (response.status === 401) invalidateAccessToken(failure.message);
                checkpoint('failed');
                throw yield* explainLimit(failure);
              }

              let finalB64: string | null = null;
              let failedEvent: Record<string, unknown> | null = null;
              let responseCompleted = false;
              const replies = new Set<string>();
              let imageCallStatus: string | null = null;
              try {
                if (!response.body) throw new Error('ChatGPT HTTP response has no event stream.');
                Result.getOrThrowWith(
                  yield* Effect.result(
                    consumeSseJson(response.body, (event) => {
                      if (isFailedSseEvent(event)) {
                        failedEvent = event;
                        return;
                      }
                      if (failedEvent) return;
                      if (isRecord(event) && event.type === 'response.completed') {
                        responseCompleted = true;
                      }
                      const found = extractImageCandidates(event);
                      if (found.final) finalB64 = found.final;
                      for (const reply of found.replies) replies.add(reply);
                      if (found.imageCallStatus) imageCallStatus = found.imageCallStatus;
                      const candidate = found.reportedModel;
                      if (
                        candidate &&
                        (candidate.reportedImageModelSource === 'image_generation_call' ||
                          reportedModel?.reportedImageModelSource !== 'image_generation_call') &&
                        (candidate.reportedImageModel !== reportedModel?.reportedImageModel ||
                          candidate.reportedImageModelSource !==
                            reportedModel?.reportedImageModelSource)
                      ) {
                        reportedModel = candidate;
                        checkpoint('submitting');
                      }
                    }),
                  ),
                  (error) => error,
                );
              } catch {
                if (!failedEvent) {
                  throw withServerText(
                    new ProviderExecutionUncertainError(
                      'ChatGPT HTTP response was interrupted. The provider may still have generated an image. Review this job before sending another request.',
                    ),
                    serverText('job.interrupted'),
                  );
                }
              }
              if (job.signal?.aborted && !failedEvent) {
                throw withServerText(
                  new ProviderExecutionUncertainError(
                    'Local observation stopped after HTTP submission. Remote cancellation is not confirmed.',
                  ),
                  serverText('job.stopped'),
                );
              }
              if (failedEvent) {
                checkpoint('failed');
                const failure = classifySseFailure(
                  failedEvent,
                  [token],
                  retryAfterSeconds,
                  observation,
                );
                if (failure.code === 'invalid_grant') invalidateAccessToken(failure.message);
                throw yield* explainLimit(failure);
              }
              if (!finalB64) {
                if (!responseCompleted) {
                  throw withServerText(
                    new ProviderExecutionUncertainError(
                      'ChatGPT HTTP response was interrupted. The provider may still have generated an image. Review this job before sending another request.',
                    ),
                    serverText('job.interrupted'),
                  );
                }
                checkpoint('failed');
                throw noImageFailure(replies, imageCallStatus, [token]);
              }

              try {
                const result = Result.getOrThrowWith(
                  yield* Effect.result(
                    storeInlineImageResult({
                      providerId,
                      providerSlug: providerId === 'chatgpt' ? 'chatgpt-http' : 'codex-http',
                      model: imageModel,
                      endpointBase: CODEX_RESPONSES_BASE_URL,
                      job: { id: job.id },
                      compiledInput: compiled,
                      responseJson: { quality, size },
                      image: { data: finalB64, mimeType: 'image/png' },
                      requestAttempts: 1,
                      startedAt,
                      diagnostics: {
                        runtime: 'subscription_http',
                        quality,
                        size,
                        requestedImageModel: imageModel,
                        ...(reportedModel ?? {}),
                      },
                      files: { resolveLibraryPath: resolveLibraryPathFn, mkdir, writeFile, now },
                    }).pipe(
                      Effect.tap(() =>
                        providerSync(() => {
                          checkpoint('completed');
                        }),
                      ),
                      Effect.uninterruptible,
                    ),
                  ),
                  (error) => error,
                );
                return result;
              } catch (error) {
                const prefix = `ChatGPT HTTP returned a result, but Studio could not save it. Review the result before creating another job. `;
                throw withServerText(
                  new ProviderExecutionUncertainError(
                    `${prefix}${responseSnippet(error instanceof Error ? error.message : '', [token])}`.trim(),
                    { cause: error },
                  ),
                  serverText('job.save', { detailStart: prefix.length }),
                );
              }
            }),
          ),
        ).pipe(
          Effect.timeoutOrElse({
            duration: requestTimeoutMs,
            orElse: () =>
              Effect.fail(
                withServerText(
                  new ProviderExecutionUncertainError(
                    'ChatGPT HTTP response was interrupted. The provider may still have generated an image. Review this job before sending another request.',
                  ),
                  serverText('job.interrupted'),
                ),
              ),
          }),
          // Every exit after submission ends the measurement, a saved image or not.
          Effect.onExit((exit) => Effect.sync(() => metered?.end(Exit.isSuccess(exit)))),
        );
      }),
    );
}
