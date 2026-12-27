import { isRecord } from '../../../../packages/shared/src/types';
import { StoreError } from './errors';
import type { StoreErrorCode } from '../../../../packages/shared/src/store';

const JSON_LIMIT = 8 * 1024 * 1024;
const TIMEOUT_MS = 20_000;

const STATUS_CODES: Record<number, StoreErrorCode> = {
  400: 'invalid',
  401: 'expired',
  403: 'denied',
  404: 'missing',
  409: 'changed',
  410: 'changed',
  416: 'changed',
  429: 'limited',
};

export function storeStatusError(status: number) {
  return new StoreError(STATUS_CODES[status] ?? 'unavailable', `The store answered ${status}.`);
}

const NOT_SENT = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ConnectionRefused',
  'FailedToOpenSocket',
]);

export interface StoreRequest {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: Record<string, string>;
  /** Access token; only the session passes one. */
  access?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/**
 * Talks to one store origin and no other: a path that leaves it, or any redirect, is an error. An
 * access token therefore never reaches a second host.
 */
export interface StoreClient {
  readonly origin: string;
  send(path: string, request?: StoreRequest): Promise<Response>;
  json(path: string, request?: StoreRequest): Promise<unknown>;
}

export async function readLimited(response: Response, limit: number) {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > limit) throw new StoreError('unavailable', 'The answer is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The answer as JSON, or the reason of a refusal. The size limit applies before the parser runs. */
export async function readStoreJson(response: Response): Promise<unknown> {
  if (!response.ok) {
    if (response.status === 409) {
      const reason: unknown = await readLimited(response, 4096)
        .then((bytes) => JSON.parse(bytes.toString('utf8')))
        .catch(() => null);
      if (isRecord(reason) && reason.reason === 'sealed')
        throw new StoreError(
          'sealed',
          'Only the person can open this pack in their store collection first.',
        );
    } else await response.body?.cancel().catch(() => undefined);
    throw storeStatusError(response.status);
  }
  try {
    return JSON.parse((await readLimited(response, JSON_LIMIT)).toString('utf8')) as unknown;
  } catch (error) {
    if (error instanceof StoreError) throw error;
    throw new StoreError('unavailable', 'The store sent an answer Studio cannot read.');
  }
}

export function createStoreClient(origin: string, fetchImpl: typeof fetch = fetch): StoreClient {
  async function send(path: string, request: StoreRequest = {}) {
    const url = new URL(`/v1${path}`, origin);
    if (url.origin !== origin || !url.pathname.startsWith('/v1/'))
      throw new StoreError('invalid', 'The address is outside the store.');
    const { method = 'GET', body, access, headers, signal } = request;
    try {
      return await fetchImpl(url, {
        method,
        redirect: 'error',
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }),
          ...(access ? { Authorization: `Bearer ${access}` } : {}),
          ...headers,
        },
        ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
        signal: signal ?? AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      if (signal?.aborted) throw new StoreError('cancelled', 'Cancelled.');
      // No cause: a fetch error can repeat the address or a header.
      throw new StoreError(
        'offline',
        `The store did not answer (${(error as Error).name}).`,
        NOT_SENT.has(String((error as { code?: unknown }).code)),
      );
    }
  }
  return {
    origin,
    send,
    json: async (path, request) => readStoreJson(await send(path, request)),
  };
}
