import { isProviderBalanceExhausted } from '../../../../packages/shared/src/providerBalance';
import { holdImageWriter, protectImageRequest } from '../imageSaveWait';
import { serverText, withServerText } from '../../../../packages/shared/src/serverMessages';
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Effect } from 'effect';
import {
  ExternalProviderImageError,
  ProviderOperationError,
  providerFetch,
  providerBody,
  providerOperation,
  providerPromise,
  providerSync,
  type ProviderEffect,
  type ProviderFailure,
  type ProviderSleep,
} from './providerEffect';
export { ExternalProviderImageError } from './providerEffect';
import type { CompiledProviderInput } from '../../../../packages/shared/src';
import { ProviderExecutionUncertainError } from '../workerErrors';
import type { TurnResult } from '../codex/turn';
import { resolveLibraryPath } from '../library';
import { isAbortError } from './subscriptionHttpError';
import {
  getExternalProviderRetryDelayMs,
  isRetryableProviderStatus,
  normalizeExternalProviderRetryPolicy,
} from './externalProviderRetryPolicy';

export type ExternalProviderFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<
  Pick<Response, 'ok' | 'status' | 'statusText' | 'headers' | 'json' | 'text' | 'arrayBuffer'> & {
    body?: Response['body'];
  }
>;

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

export interface ExternalProviderRetryOptions {
  maxAttempts: number;
  retryDelayMs: number;
  sleep: ProviderSleep;
}

export interface ExternalProviderFileDependencies {
  resolveLibraryPath: typeof resolveLibraryPath;
  mkdir: typeof mkdirSync;
  writeFile: typeof writeFileSync;
  now: () => number;
}

// A provider may already have charged for these bytes. Only repeat the local write.
function saveReturnedImage(
  id: string,
  files: ExternalProviderFileDependencies,
  file: string,
  bytes: Buffer,
) {
  return Effect.gen(function* () {
    protectImageRequest(id);
    for (let attempt = 0; ; attempt++) {
      try {
        files.mkdir(path.dirname(file), { recursive: true });
        files.writeFile(file, bytes);
        return;
      } catch (cause) {
        const { code, syscall } = cause as NodeJS.ErrnoException;
        const full = code === 'ENOSPC' || code === 'EDQUOT';
        if (!full && code !== 'ENOENT' && code !== 'ENODEV' && code !== 'EIO') throw cause;
        // The name carries the job id, so a partial file here is always this image.
        if (syscall === 'write') {
          try {
            unlinkSync(file);
          } catch {
            // The drive may already be gone.
          }
        }
        const waiting = attempt >= 3;
        const tracked = holdImageWriter(id, waiting);
        if (waiting && !tracked) {
          throw withServerText(
            new ProviderExecutionUncertainError(
              full
                ? 'Image not saved. Free disk space and check the provider’s history before retrying.'
                : 'Image not saved. Reconnect the Library drive and check the provider’s history before retrying.',
              { cause },
            ),
            serverText(full ? 'job.reviewDiskFull' : 'job.reviewDrive'),
          );
        }
        yield* Effect.sleep(waiting ? 5000 : 1000 * 2 ** attempt);
      }
    }
  });
}

export interface StoreHostedImageResultInput extends ExternalProviderRetryOptions {
  providerId: string;
  providerSlug: string;
  model: string;
  endpointBase: string;
  job: { id: string; signal?: AbortSignal };
  compiledInput: Pick<CompiledProviderInput, 'sourceSpecId' | 'task'>;
  responseJson: unknown;
  imageUrl: string;
  fileTimestamp?: number;
  requestAttempts: number;
  startedAt: number;
  diagnostics?: Record<string, unknown>;
  fetch: ExternalProviderFetch;
  files: ExternalProviderFileDependencies;
}

export interface InlineImageData {
  data: string;
  mimeType: string | null;
}

export interface StoreInlineImageResultInput {
  providerId: string;
  providerSlug: string;
  model: string;
  endpointBase: string;
  job: { id: string };
  compiledInput: Pick<CompiledProviderInput, 'sourceSpecId' | 'task'>;
  responseJson: unknown;
  image: InlineImageData | Uint8Array;
  requireAnimation?: boolean;
  requestAttempts: number;
  startedAt: number;
  diagnostics?: Record<string, unknown>;
  files: ExternalProviderFileDependencies;
}

export interface StoreInlineImageResultsInput extends Omit<
  StoreInlineImageResultInput,
  'image' | 'requireAnimation'
> {
  images: InlineImageData[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function redactSecrets(value: string, secrets: readonly string[]) {
  return secrets.reduce(
    (result, secret) => (secret ? result.replaceAll(secret, '[redacted]') : result),
    value,
  );
}

export function responseSnippet(value: string, secrets: readonly string[] = []) {
  return redactSecrets(value, secrets)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

export function readBodyBytes(
  body: ReadableStream<Uint8Array>,
  maxBytes: number,
  tooLarge: () => Error,
) {
  return providerOperation(
    Effect.gen(function* () {
      const reader = yield* Effect.acquireRelease(
        providerSync(() => body.getReader()),
        (reader) =>
          Effect.promise(async () => {
            await reader.cancel().catch(() => undefined);
            reader.releaseLock();
          }),
      );
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = yield* providerPromise(
          () => reader.read(),
          () => reader.cancel(),
        );
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) throw tooLarge();
        chunks.push(value);
      }
      return Buffer.concat(chunks);
    }),
  );
}

export function readResponseTextLimited(
  response: Pick<Response, 'text'> & { body?: Response['body'] },
  maxBytes: number,
): ProviderEffect<string> {
  return providerOperation(
    Effect.gen(function* () {
      const tooLarge = () =>
        withServerText(
          new Error(`Provider response exceeded ${maxBytes} bytes.`),
          serverText('job.responseLimit', { limit: maxBytes }),
        );
      if (response.body) {
        const bytes = yield* readBodyBytes(response.body, maxBytes, tooLarge);
        return bytes.toString('utf8');
      }
      const text = yield* providerBody(() => response.text());
      if (Buffer.byteLength(text, 'utf8') > maxBytes) throw tooLarge();
      return text;
    }),
  );
}

const UNREACHABLE_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH']);

/** A server that is off or missing keeps its error and says so in the user's language. */
function nameUnreachable(failure: ProviderFailure) {
  const cause: unknown = failure.cause;
  return cause instanceof Error && UNREACHABLE_CODES.has((cause as { code?: string }).code ?? '')
    ? new ProviderOperationError(withServerText(cause, serverText('job.unreachable')))
    : failure;
}

export function retryDelaySeconds(response: Pick<Response, 'status' | 'headers'>) {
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

// A local cancellation is final even if the service has already finished.
// Shutdown leaves the receipt open for the next worker.
export function cancelPendingRequest(
  signal: AbortSignal | undefined,
  close: () => void,
  fetch: ExternalProviderFetch,
  url: string,
  method: 'POST' | 'PUT',
  headers: RequestInit['headers'],
) {
  return Effect.promise(async () => {
    if (!signal?.aborted || signal.reason === 'studio_shutdown') return;
    close();
    try {
      const response = await fetch(url, {
        method,
        headers,
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      });
      await response.body?.cancel();
    } catch {
      // Best effort. The service can still charge for work already done.
    }
  });
}

export function lostSubmission(cause: unknown, unavailable = false) {
  const message = unavailable
    ? 'Provider unavailable. Check its history before retrying.'
    : 'No confirmed reply. Check the provider’s history before retrying.';
  return withServerText(
    new ProviderExecutionUncertainError(message, { cause }),
    serverText(unavailable ? 'job.reviewUnavailable' : 'job.reviewReply'),
  );
}

export function fetchExternalProviderWithRetry({
  label,
  submissionJobId,
  unbilledServerErrors,
  fetch,
  input,
  init,
  maxAttempts,
  retryDelayMs,
  sleep,
}: {
  label: string;
  /** Paid POST without a durable provider checkpoint. A lost reply is not a refusal. */
  submissionJobId?: string;
  /** Only opt in when the service rules out billing a failed generation. */
  unbilledServerErrors?: boolean;
  fetch: ExternalProviderFetch;
  input: string | URL | Request;
  init?: RequestInit;
} & ExternalProviderRetryOptions) {
  return Effect.suspend(() => {
    const policy = normalizeExternalProviderRetryPolicy({ maxAttempts, retryDelayMs });
    let attempts = 0;
    let retryAfterMs = 0;
    const request = Effect.gen(function* () {
      attempts += 1;
      retryAfterMs = 0;
      if (submissionJobId) protectImageRequest(submissionJobId);
      const response = yield* providerFetch(fetch, input, init).pipe(
        Effect.mapError((error) => {
          const failure = nameUnreachable(error);
          if (!submissionJobId || failure !== error || isAbortError(error) || init?.signal?.aborted)
            return failure;
          return lostSubmission(error);
        }),
      );
      const { status } = response;
      if (status === 429) {
        const ms = Number(response.headers.get('retry-after-ms'));
        retryAfterMs = Math.max(
          Number.isFinite(ms) ? ms : 0,
          (retryDelaySeconds(response) ?? 0) * 1000,
        );
      }
      const uncertain =
        submissionJobId &&
        (status === 408 ||
          status === 502 ||
          status === 504 ||
          (status >= 520 && status <= 524) ||
          (!unbilledServerErrors && (status === 500 || status === 503)));
      if (
        !response.ok &&
        (uncertain ||
          (isRetryableProviderStatus(status) &&
            attempts < policy.maxAttempts &&
            response.headers.get('X-Fal-Needs-Retry') !== '0' &&
            retryAfterMs <= 60_000))
      ) {
        if (status === 429) {
          // Preserve the refusal for the adapter, including the body consumed here.
          const detail = yield* providerBody(() => response.text().catch(() => ''));
          if (isProviderBalanceExhausted(detail))
            return { response: new Response(detail, response), attempts };
        } else {
          yield* Effect.promise(async () => {
            await response.body?.cancel().catch(() => undefined);
          });
        }
        const error = new Error(`${label}: HTTP ${status}`);
        return yield* Effect.fail(
          uncertain ? lostSubmission(error, status === 503) : new ProviderOperationError(error),
        );
      }
      return { response, attempts };
    });
    return request.pipe(
      Effect.retry({
        while: (error) => {
          if (
            error instanceof ProviderExecutionUncertainError ||
            isAbortError(error) ||
            attempts >= policy.maxAttempts ||
            init?.signal?.aborted
          )
            return Effect.succeed(false);
          return sleep(
            Math.max(retryAfterMs, getExternalProviderRetryDelayMs(policy.retryDelayMs, attempts)),
          ).pipe(Effect.as(true));
        },
      }),
    );
  });
}

export function findFirstHostedImageUrl(value: unknown): string | null {
  if (!isRecord(value)) return null;

  const images = Array.isArray(value.images) ? value.images : null;
  const firstImage = images?.find(isRecord);
  if (firstImage && typeof firstImage.url === 'string') return firstImage.url;

  if (isRecord(value.image) && typeof value.image.url === 'string') return value.image.url;
  if (isRecord(value.output)) return findFirstHostedImageUrl(value.output);
  if (isRecord(value.data)) return findFirstHostedImageUrl(value.data);

  return null;
}

export function findFirstInlineImageData(value: unknown): InlineImageData | null {
  if (!isRecord(value) || value.thought === true || value.type === 'thought') return null;

  const outputImage = isRecord(value.output_image) ? value.output_image : null;
  if (outputImage && outputImage.thought !== true && typeof outputImage.data === 'string') {
    return {
      data: outputImage.data,
      mimeType: typeof outputImage.mime_type === 'string' ? outputImage.mime_type : null,
    };
  }

  if (isRecord(value.interaction)) {
    const image = findFirstInlineImageData(value.interaction);
    if (image) return image;
  }

  const inlineData = isRecord(value.inlineData) ? value.inlineData : null;
  if (inlineData && typeof inlineData.data === 'string') {
    return {
      data: inlineData.data,
      mimeType: typeof inlineData.mimeType === 'string' ? inlineData.mimeType : null,
    };
  }

  const inlineDataSnake = isRecord(value.inline_data) ? value.inline_data : null;
  if (inlineDataSnake && typeof inlineDataSnake.data === 'string') {
    return {
      data: inlineDataSnake.data,
      mimeType: typeof inlineDataSnake.mime_type === 'string' ? inlineDataSnake.mime_type : null,
    };
  }

  const candidates = Array.isArray(value.candidates) ? value.candidates : [];
  for (const candidate of candidates) {
    if (
      !isRecord(candidate) ||
      candidate.thought === true ||
      !isRecord(candidate.content) ||
      candidate.content.thought === true
    )
      continue;
    const parts = Array.isArray(candidate.content.parts) ? candidate.content.parts : [];
    for (const part of parts) {
      const image = findFirstInlineImageData(part);
      if (image) return image;
    }
  }

  const steps = Array.isArray(value.steps) ? value.steps : [];
  for (const step of steps) {
    if (!isRecord(step) || step.thought === true || step.type === 'thought') continue;
    const content = Array.isArray(step.content) ? step.content : [];
    for (const block of content) {
      if (
        isRecord(block) &&
        block.thought !== true &&
        block.type === 'image' &&
        typeof block.data === 'string'
      ) {
        return {
          data: block.data,
          mimeType: typeof block.mime_type === 'string' ? block.mime_type : null,
        };
      }
    }
  }

  const outputs = Array.isArray(value.outputs) ? value.outputs : [];
  for (const output of outputs) {
    if (
      isRecord(output) &&
      output.thought !== true &&
      output.type === 'image' &&
      typeof output.data === 'string'
    ) {
      return {
        data: output.data,
        mimeType: typeof output.mime_type === 'string' ? output.mime_type : null,
      };
    }
    const nested = findFirstInlineImageData(output);
    if (nested) return nested;
  }

  const parts = Array.isArray(value.parts) ? value.parts : [];
  for (const part of parts) {
    const image = findFirstInlineImageData(part);
    if (image) return image;
  }

  return null;
}

function sanitizeFilePart(value: string) {
  return value.replace(/[^a-zA-Z0-9_.-]+/g, '-').slice(0, 80) || 'job';
}

function extensionFromMime(mimeType: string | null) {
  if (mimeType === 'image/jpeg') return '.jpg';
  if (mimeType === 'image/webp') return '.webp';
  if (mimeType === 'image/gif') return '.gif';
  if (mimeType === 'image/png') return '.png';
  if (mimeType === 'image/svg+xml') return '.svg';
  return null;
}

function extensionFromUrl(url: string) {
  try {
    const ext = path.extname(new URL(url).pathname).toLowerCase();
    return ['.gif', '.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : null;
  } catch {
    return null;
  }
}

function imageMimeFromBytes(buffer: Buffer) {
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    return 'image/png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buffer.length >= 6) {
    const signature = buffer.subarray(0, 6).toString('ascii');
    if (signature === 'GIF87a' || signature === 'GIF89a') return 'image/gif';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function imageLimitError(maxBytes: number) {
  return withServerText(
    new ExternalProviderImageError(
      `Provider image exceeded the ${maxBytes / 1024 / 1024} MB limit.`,
    ),
    serverText('job.imageLimit', { limit: maxBytes / 1024 / 1024 }),
  );
}

function decodeInlineImageBytes(data: string, maxBytes = MAX_IMAGE_BYTES) {
  const normalized = data.replace(/\s+/g, '');
  if (!normalized || normalized.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) {
    throw withServerText(
      new ExternalProviderImageError('Provider returned invalid base64 image data.'),
      serverText('job.base64'),
    );
  }
  if (normalized.length > Math.ceil((maxBytes * 4) / 3) + 4) {
    throw imageLimitError(maxBytes);
  }
  const buffer = Buffer.from(normalized, 'base64');
  if (buffer.length > maxBytes) {
    throw imageLimitError(maxBytes);
  }
  return buffer;
}

function decodeAndValidateInlineImage(data: string, declaredMime: string | null) {
  return validateImageBuffer(decodeInlineImageBytes(data), declaredMime);
}

function validateImageBuffer(
  buffer: Buffer,
  declaredMime: string | null,
  maxBytes = MAX_IMAGE_BYTES,
) {
  if (buffer.length > maxBytes) {
    throw imageLimitError(maxBytes);
  }
  const detectedMime = imageMimeFromBytes(buffer);
  if (!detectedMime) {
    throw withServerText(
      new ExternalProviderImageError('Provider returned bytes that are not a supported image.'),
      serverText('job.imageBytes'),
    );
  }
  if (declaredMime?.startsWith('image/') && declaredMime !== detectedMime) {
    const prefix = 'Provider image type mismatch: declared ';
    throw withServerText(
      new ExternalProviderImageError(`${prefix}${declaredMime}, received ${detectedMime}.`),
      serverText('job.imageMime', {
        detailStart: prefix.length,
        detailEnd: prefix.length + declaredMime.length,
        detected: detectedMime,
      }),
    );
  }
  return { buffer, mimeType: detectedMime };
}

function readImageBytesLimited(
  response: Pick<Response, 'arrayBuffer' | 'headers'> & { body?: Response['body'] },
) {
  return providerOperation(
    Effect.gen(function* () {
      const tooLarge = () => imageLimitError(MAX_IMAGE_BYTES);
      const contentLength = Number(response.headers.get('content-length'));
      if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_BYTES) throw tooLarge();
      if (response.body) return yield* readBodyBytes(response.body, MAX_IMAGE_BYTES, tooLarge);
      const buffer = Buffer.from(yield* providerBody(() => response.arrayBuffer()));
      if (buffer.length > MAX_IMAGE_BYTES) throw tooLarge();
      return buffer;
    }),
  );
}

function writeImageTranscript(
  files: ExternalProviderFileDependencies,
  safeJobId: string,
  providerSlug: string,
  details: Record<string, unknown>,
) {
  const dir = files.resolveLibraryPath('transcripts', safeJobId);
  const transcriptPath = path.join(dir, `${providerSlug}.json`);
  try {
    files.mkdir(dir, { recursive: true });
    files.writeFile(transcriptPath, JSON.stringify(details, null, 2), 'utf8');
  } catch {
    // Job details can skip a missing diagnostic. Keep the images already saved.
  }
  return transcriptPath;
}

export function storeHostedImageResult({
  providerId,
  providerSlug,
  model,
  endpointBase,
  job,
  compiledInput,
  responseJson,
  imageUrl,
  fileTimestamp,
  requestAttempts,
  startedAt,
  diagnostics,
  fetch,
  files,
  maxAttempts,
  retryDelayMs,
  sleep,
}: StoreHostedImageResultInput): ProviderEffect<TurnResult> {
  return providerOperation(
    Effect.gen(function* () {
      const { response: imageResponse, attempts: imageAttempts } =
        yield* fetchExternalProviderWithRetry({
          label: `${providerId} image download`,
          fetch,
          input: imageUrl,
          init: { signal: job.signal, redirect: 'error' },
          maxAttempts,
          retryDelayMs,
          sleep,
        }).pipe(
          Effect.mapError((error) =>
            isAbortError(error) ? error : new ExternalProviderImageError(error.message),
          ),
        );
      if (!imageResponse.ok) {
        const prefix = `${providerId} image download failed after ${imageAttempts} attempt(s): `;
        throw withServerText(
          new ExternalProviderImageError(
            `${prefix}${imageResponse.status} ${imageResponse.statusText}`,
          ),
          serverText('job.download', {
            providerLength: providerId.length,
            attempts: imageAttempts,
            detailStart: prefix.length,
          }),
        );
      }

      const responseMime = imageResponse.headers.get('content-type')?.split(';')[0]?.trim() ?? null;
      if (!responseMime?.startsWith('image/')) {
        throw withServerText(
          new ExternalProviderImageError('Provider image download returned a non-image response.'),
          serverText('job.nonImage'),
        );
      }
      const validated = validateImageBuffer(
        yield* readImageBytesLimited(imageResponse).pipe(
          Effect.mapError((error) =>
            isAbortError(error) || error instanceof ExternalProviderImageError
              ? error
              : new ExternalProviderImageError(error.message),
          ),
        ),
        responseMime,
      );
      const ext = extensionFromMime(validated.mimeType) ?? extensionFromUrl(imageUrl) ?? '.png';
      const mimeType = validated.mimeType;
      const safeJobId = sanitizeFilePart(job.id);
      const outputPath = files.resolveLibraryPath(
        'assets',
        `${safeJobId}-${providerSlug}-${fileTimestamp ?? files.now()}${ext}`,
      );
      yield* saveReturnedImage(job.id, files, outputPath, validated.buffer);

      const transcriptPath = writeImageTranscript(files, safeJobId, providerSlug, {
        providerId,
        model,
        endpointBase,
        sourceSpecId: compiledInput.sourceSpecId,
        task: compiledInput.task,
        outputPath,
        requestAttempts,
        imageAttempts,
        ...(diagnostics ? { diagnostics } : {}),
        responseShape: isRecord(responseJson) ? Object.keys(responseJson).sort() : [],
      });

      return {
        assets: [{ type: 'file', sourcePath: outputPath, mimeType }],
        transcript: transcriptPath,
        turnId: null,
        threadId: null,
        durationMs: Math.max(0, files.now() - startedAt),
      };
    }),
  );
}

export function storeInlineImageResult({
  providerId,
  providerSlug,
  model,
  endpointBase,
  job,
  compiledInput,
  responseJson,
  image,
  requireAnimation = false,
  requestAttempts,
  startedAt,
  diagnostics,
  files,
}: StoreInlineImageResultInput): ProviderEffect<TurnResult> {
  return providerOperation(
    Effect.gen(function* () {
      const validated =
        image instanceof Uint8Array
          ? validateImageBuffer(Buffer.from(image.buffer, image.byteOffset, image.byteLength), null)
          : decodeAndValidateInlineImage(image.data, image.mimeType?.split(';')[0]?.trim() ?? null);
      if (requireAnimation) {
        const { pages } = yield* providerPromise(async () => {
          const { authoringSharp } = await import('../sharpAuthoringAdapter');
          return authoringSharp(validated.buffer).metadata();
        });
        if ((pages ?? 1) < 2) {
          throw withServerText(
            new ExternalProviderImageError(
              'Provider returned a single-frame GIF for an animation.',
            ),
            serverText('job.singleGif'),
          );
        }
      }
      const ext = extensionFromMime(validated.mimeType) ?? '.png';
      const mimeType = validated.mimeType;
      const safeJobId = sanitizeFilePart(job.id);
      const outputPath = files.resolveLibraryPath(
        'assets',
        `${safeJobId}-${providerSlug}-${files.now()}${ext}`,
      );
      yield* saveReturnedImage(job.id, files, outputPath, validated.buffer);

      const transcriptPath = writeImageTranscript(files, safeJobId, providerSlug, {
        providerId,
        model,
        endpointBase,
        sourceSpecId: compiledInput.sourceSpecId,
        task: compiledInput.task,
        outputPath,
        requestAttempts,
        imageAttempts: 0,
        ...(diagnostics ? { diagnostics } : {}),
        responseShape: isRecord(responseJson) ? Object.keys(responseJson).sort() : [],
      });

      return {
        assets: [{ type: 'file', sourcePath: outputPath, mimeType }],
        transcript: transcriptPath,
        turnId: null,
        threadId: null,
        durationMs: Math.max(0, files.now() - startedAt),
      };
    }),
  );
}

/** Nano Banana 3 can produce several ordered raster layers or a PNG and an editable SVG. */
export function storeInlineImageResults({
  providerId,
  providerSlug,
  model,
  endpointBase,
  job,
  compiledInput,
  responseJson,
  images,
  requestAttempts,
  startedAt,
  diagnostics,
  files,
}: StoreInlineImageResultsInput): ProviderEffect<TurnResult> {
  return providerOperation(
    Effect.gen(function* () {
      if (!images.length || images.length > 14) {
        throw withServerText(
          new ExternalProviderImageError(
            'Provider returned an unsupported number of image outputs.',
          ),
          serverText('job.outputCount'),
        );
      }
      // Large 8K PNGs can exceed the normal hosted-adapter limit. Bound the entire request's outputs.
      const maxBytes = 128 * 1024 * 1024;
      const maxTotalBytes = 256 * 1024 * 1024;
      let total = 0;
      const validated = [];
      for (const image of images) {
        const mime = image.mimeType?.split(';')[0]?.trim() ?? null;
        const buffer = decodeInlineImageBytes(image.data, maxBytes);
        total += buffer.byteLength;
        if (total > maxTotalBytes) {
          throw withServerText(
            new ExternalProviderImageError('Provider image group exceeded the 256 MB limit.'),
            serverText('job.groupLimit'),
          );
        }
        if (mime === 'image/svg+xml') {
          // Only accept SVG that the local image decoder recognizes. The library serves SVG with a sandbox CSP.
          const metadata = yield* providerPromise(async () => {
            const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
            if (/<!DOCTYPE|<!ENTITY/i.test(text))
              throw withServerText(
                new ExternalProviderImageError(
                  'Provider SVG contains an unsupported document declaration.',
                ),
                serverText('job.svgDeclaration'),
              );
            const { authoringSharp } = await import('../sharpAuthoringAdapter');
            return authoringSharp(buffer).metadata();
          });
          if (metadata.format !== 'svg' || !metadata.width || !metadata.height)
            throw withServerText(
              new ExternalProviderImageError('Provider returned invalid SVG image data.'),
              serverText('job.invalidSvg'),
            );
          validated.push({ buffer, mimeType: mime });
        } else {
          validated.push(validateImageBuffer(buffer, mime, maxBytes));
        }
      }
      // Validate every result before writing any output. Names encode the provider's stable output order.
      const safeJobId = sanitizeFilePart(job.id);
      const timestamp = files.now();
      const assets = [];
      for (const [index, image] of validated.entries()) {
        const ext = extensionFromMime(image.mimeType) ?? '.png';
        const sourcePath = files.resolveLibraryPath(
          'assets',
          `${safeJobId}-${providerSlug}-${timestamp}-${index + 1}${ext}`,
        );
        yield* saveReturnedImage(job.id, files, sourcePath, image.buffer);
        assets.push({ type: 'file' as const, sourcePath, mimeType: image.mimeType });
      }
      const transcriptPath = writeImageTranscript(files, safeJobId, providerSlug, {
        providerId,
        model,
        endpointBase,
        sourceSpecId: compiledInput.sourceSpecId,
        task: compiledInput.task,
        outputPaths: assets.map((asset) => asset.sourcePath),
        requestAttempts,
        imageAttempts: 0,
        ...(diagnostics ? { diagnostics } : {}),
        responseShape: isRecord(responseJson) ? Object.keys(responseJson).sort() : [],
      });

      return {
        assets,
        transcript: transcriptPath,
        turnId: null,
        threadId: null,
        durationMs: Math.max(0, files.now() - startedAt),
      };
    }),
  );
}
