import { resolveStudioApiBase } from '../studioRuntime';
import { t } from '../../lib/i18n';
import { localizedServerText } from '../../lib/serverText';
import { LIBRARY_WAITING_CODE } from '../../packages/shared/src/libraryLocation';
import { type ServerText } from '../../packages/shared/src/serverMessages';

export class StudioApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly reason: string | null;
  /** The JSON error body, for callers that need more than the message. */
  readonly payload: Record<string, unknown> | null;

  constructor(
    message: string,
    options: {
      status: number;
      code?: string | null;
      reason?: string | null;
      payload?: Record<string, unknown> | null;
    },
  ) {
    super(message);
    this.name = 'StudioApiError';
    this.status = options.status;
    this.code = options.code ?? null;
    this.reason = options.reason ?? null;
    this.payload = options.payload ?? null;
  }
}

let reloadForLibraryWait = false;
const LIBRARY_RELOAD_KEY = 'studio-library-wait-reload';

/**
 * A page that was already open reloads once into the data folder question, or its progress, when a
 * restarted server refuses a call because of it.
 */
export function reloadWhenLibraryWaits() {
  reloadForLibraryWait = true;
}

function reloadForLibrary() {
  if (!reloadForLibraryWait) return;
  reloadForLibraryWait = false;
  const last = Number(window.sessionStorage.getItem(LIBRARY_RELOAD_KEY) ?? 0);
  if (Date.now() - last < 30_000) return;
  window.sessionStorage.setItem(LIBRARY_RELOAD_KEY, String(Date.now()));
  window.location.reload();
}

/** The code `request()` uses when Studio's local server does not answer at all. */
export const STUDIO_OFFLINE = 'studio_offline';
/** A function so it follows the UI language; compare against its current answer. */
export const studioOfflineMessage = () => t('api.offline');

export function isStudioOfflineError(error: unknown) {
  return error instanceof StudioApiError && error.code === STUDIO_OFFLINE;
}

function decodeLocalStudioError(text: string, status: number) {
  const trimmed = text.trim();
  let message = trimmed || t('api.requestFailed', { status: String(status) });
  let code: string | null = null;
  let reason: string | null = null;
  let body: Record<string, unknown> | null = null;
  try {
    const value: unknown = JSON.parse(trimmed);
    if (value && typeof value === 'object') {
      const payload = value as Record<string, unknown>;
      body = payload;
      if (typeof payload.error === 'string' && payload.error.trim()) message = payload.error.trim();
      else if (typeof payload.message === 'string' && payload.message.trim())
        message = payload.message.trim();
      message = localizedServerText(payload.errorText as ServerText | undefined, message);
      code = typeof payload.code === 'string' ? payload.code : null;
      reason = typeof payload.reason === 'string' ? payload.reason : null;
    } else if (value === null) {
      message = t('api.requestFailed', { status: String(status) });
    }
  } catch {
    /* Plain-text errors retain the backend message. */
  }
  return { message, code, reason, payload: body };
}

export function readLocalStudioErrorMessage(text: string, status: number) {
  return decodeLocalStudioError(text, status).message;
}

/**
 * Execute a JSON request against the local studio backend.
 */
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const apiBase = resolveStudioApiBase();
  const headers = new Headers(init?.headers);
  // The browser writes a form's own type, with its boundary.
  if (init?.body != null && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, { ...init, headers });
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    // A network failure means the local server is down, not that the request was wrong.
    throw new StudioApiError(studioOfflineMessage(), { status: 0, code: STUDIO_OFFLINE });
  }

  if (!response.ok) {
    const { message, code, reason, payload } = decodeLocalStudioError(
      await response.text(),
      response.status,
    );
    if (code === LIBRARY_WAITING_CODE) reloadForLibrary();
    throw new StudioApiError(message, { status: response.status, code, reason, payload });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export function getStudioApiBase() {
  return resolveStudioApiBase();
}

export function readAttachmentFilename(response: Response, fallback: string) {
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const encodedName = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  let filename = /filename="([^"]+)"/i.exec(disposition)?.[1] ?? fallback;
  if (encodedName) {
    try {
      filename = decodeURIComponent(encodedName);
    } catch {
      /* Keep the plain filename when the encoding is invalid. */
    }
  }
  return filename.split(/[\\/]/).pop() || fallback;
}
