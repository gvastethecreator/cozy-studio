import { Effect } from 'effect';
import {
  ProviderOperationError,
  providerFetch,
  providerOperation,
  type ProviderSleep,
} from '../providerEffect';
import {
  isRecord,
  readResponseTextLimited,
  type ExternalProviderFetch,
} from '../externalProviderResults';
import { providerInputUpload } from '../providerInputUploads';
import { isAbortError } from '../subscriptionHttpError';

const MAX_FILE_METADATA_BYTES = 128 * 1024;
const FILE_STATUS_POLL_LIMIT = 30;
const FILE_STATUS_POLL_INTERVAL_MS = 2000;
const FILE_NAME = /^files\/[a-zA-Z0-9_-]{1,128}$/;

interface GoogleFilesContext {
  apiBase: string;
  authHeaders: Record<string, string>;
  fetch: ExternalProviderFetch;
  signal?: AbortSignal;
  sleep: ProviderSleep;
  onUnauthorized?: () => never;
}

function uploadEndpoint(apiBase: string) {
  const base = new URL(apiBase);
  if (!base.pathname.endsWith('/v1beta')) {
    throw new Error('Nano Banana 3 Files API requires a v1beta API base.');
  }
  base.pathname = `${base.pathname.slice(0, -'/v1beta'.length)}/upload/v1beta/files`;
  return base;
}

function uploadSessionUrl(value: string | null, endpoint: URL) {
  let url: URL;
  try {
    url = new URL(value ?? '');
  } catch {
    throw new Error('Google Files API did not return a valid upload session URL.');
  }
  if (
    url.origin !== endpoint.origin ||
    url.pathname !== endpoint.pathname ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new Error('Google Files API returned an unsafe upload session URL.');
  }
  return url;
}

function getFile(value: unknown, expectedMime: string, expectedName?: string) {
  if (
    !isRecord(value) ||
    typeof value.name !== 'string' ||
    !FILE_NAME.test(value.name) ||
    (expectedName && expectedName !== value.name) ||
    value.mimeType !== expectedMime
  ) {
    throw new Error('Google Files API returned unexpected file metadata.');
  }
  return value as Record<string, unknown> & { name: string };
}

function fileUri(file: Record<string, unknown> & { name: string }, apiBase: string) {
  if (typeof file.uri !== 'string') throw new Error('Google Files API did not return a file URI.');
  const expected = new URL(`${apiBase}/${file.name}`);
  let uri: URL;
  try {
    uri = new URL(file.uri);
  } catch {
    throw new Error('Google Files API returned an invalid file URI.');
  }
  if (uri.href !== expected.href)
    throw new Error('Google Files API returned an unsafe or mismatched file URI.');
  return uri.href;
}

function filesRequest(
  context: GoogleFilesContext,
  url: string | URL,
  init: RequestInit,
  stage: string,
  authenticated: boolean,
) {
  return providerOperation(
    Effect.gen(function* () {
      // Do not log a resumable session URI or follow provider redirects with media/auth.
      const response = yield* providerFetch(context.fetch, url, {
        ...init,
        redirect: 'error',
        signal: context.signal,
      }).pipe(
        Effect.mapError((error) =>
          isAbortError(error)
            ? error
            : new ProviderOperationError(
                new Error(`Google Files API ${stage} failed before receiving a response.`),
              ),
        ),
      );
      if (stage === 'metadata' && (response.status === 404 || response.status === 410))
        return response;
      if (!response.ok) {
        if (authenticated && response.status === 401) context.onUnauthorized?.();
        throw new Error(`Google Files API ${stage} failed (HTTP ${response.status}).`);
      }
      return response;
    }),
  );
}

const GOOGLE_FILE_LIFETIME_MS = 48 * 60 * 60 * 1000;
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;

function fileExpiry(file: Record<string, unknown>, upperBound: number) {
  if (file.expirationTime === undefined) return upperBound;
  const expiry = typeof file.expirationTime === 'string' ? Date.parse(file.expirationTime) : NaN;
  return Number.isFinite(expiry) ? Math.min(expiry, upperBound) : 0;
}

function readGoogleFile(context: GoogleFilesContext, name: string, mimeType: string) {
  return Effect.scoped(
    Effect.gen(function* () {
      const response = yield* filesRequest(
        context,
        `${context.apiBase}/${name}`,
        { method: 'GET', headers: context.authHeaders },
        'metadata',
        true,
      );
      if (!response.ok) return null;
      const metadata = JSON.parse(
        yield* readResponseTextLimited(response, MAX_FILE_METADATA_BYTES),
      ) as unknown;
      return getFile(metadata, mimeType, name);
    }),
  );
}

/** A cached file must still be ACTIVE on this account before a billable request. */
export function uploadGoogleInteractionFile(
  context: GoogleFilesContext,
  mimeType: string,
  bytes: Uint8Array,
) {
  const slot = providerInputUpload({
    providerId: 'google',
    endpoint: context.apiBase,
    credentials: [
      context.authHeaders['x-goog-api-key'],
      context.authHeaders.Authorization,
      context.authHeaders['x-goog-user-project'],
    ],
    mimeType,
    bytes,
  });
  return slot.lock.withPermits(1)(
    providerOperation(
      Effect.gen(function* () {
        const now = Date.now();
        const cached = slot.cached;
        if (cached && cached.expiresAt > now + EXPIRY_MARGIN_MS) {
          const file = yield* readGoogleFile(context, cached.ref, mimeType);
          if (
            file?.state === 'ACTIVE' &&
            fileExpiry(file, cached.expiresAt) > now + EXPIRY_MARGIN_MS
          )
            return fileUri(file, context.apiBase);
        }
        delete slot.cached;
        const file = yield* uploadFile(context, mimeType, bytes);
        const uri = fileUri(file, context.apiBase);
        const expiresAt = fileExpiry(file, now + GOOGLE_FILE_LIFETIME_MS);
        if (expiresAt > Date.now() + EXPIRY_MARGIN_MS) slot.cached = { ref: file.name, expiresAt };
        return uri;
      }),
    ),
  );
}

function uploadFile(context: GoogleFilesContext, mimeType: string, bytes: Uint8Array) {
  return providerOperation(
    Effect.gen(function* () {
      const endpoint = uploadEndpoint(context.apiBase);
      const session = yield* Effect.scoped(
        Effect.gen(function* () {
          const response = yield* filesRequest(
            context,
            endpoint,
            {
              method: 'POST',
              headers: {
                ...context.authHeaders,
                'Content-Type': 'application/json',
                'X-Goog-Upload-Protocol': 'resumable',
                'X-Goog-Upload-Command': 'start',
                'X-Goog-Upload-Header-Content-Length': String(bytes.byteLength),
                'X-Goog-Upload-Header-Content-Type': mimeType,
              },
              body: JSON.stringify({ file: { display_name: 'Cozy Studio image input' } }),
            },
            'upload start',
            true,
          );
          return uploadSessionUrl(response.headers.get('X-Goog-Upload-URL'), endpoint);
        }),
      );
      const upload = yield* Effect.scoped(
        Effect.gen(function* () {
          const response = yield* filesRequest(
            context,
            session,
            {
              method: 'POST',
              headers: {
                'Content-Length': String(bytes.byteLength),
                'Content-Type': mimeType,
                'X-Goog-Upload-Offset': '0',
                'X-Goog-Upload-Command': 'upload, finalize',
              },
              body: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeType }),
            },
            'upload finalize',
            false,
          );
          return JSON.parse(
            yield* readResponseTextLimited(response, MAX_FILE_METADATA_BYTES),
          ) as unknown;
        }),
      );
      let file = getFile(isRecord(upload) ? upload.file : null, mimeType);
      const name = file.name;
      // Images normally become ACTIVE immediately. When Google is still processing, poll the known file resource only.
      for (let poll = 0; file.state === 'PROCESSING' && poll < FILE_STATUS_POLL_LIMIT; poll++) {
        yield* context.sleep(FILE_STATUS_POLL_INTERVAL_MS);
        const metadata = yield* readGoogleFile(context, name, mimeType);
        if (!metadata)
          throw new Error('Google Files API lost the uploaded image during processing.');
        file = metadata;
      }
      if (file.state !== 'ACTIVE')
        throw new Error('Google Files API did not make the uploaded image ACTIVE.');
      return file;
    }),
  );
}
