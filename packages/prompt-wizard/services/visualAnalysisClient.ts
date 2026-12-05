import {
  visualTransportIsAutomatic,
  type VisualAnalysisRequest,
} from '../domain/analysis/contracts';
import {
  analysisDeadlines,
  LIBRARY_REQUEST_MS,
  PROVIDER_INSPECTION_MS,
} from '../domain/analysis/limits';
import { t } from '../../../lib/i18n';
import { requestPromptWizard } from '../../../services/studio-api/promptWizard';
import {
  isStudioOfflineError,
  STUDIO_OFFLINE,
  StudioApiError,
} from '../../../services/studio-api/http';

/** The browser waits this long after the server's own deadline, so it receives the server's error. */
const CLIENT_MARGIN_MS = 5_000;
export const LIBRARY_CLIENT_MS = LIBRARY_REQUEST_MS + CLIENT_MARGIN_MS;

/**
 * One Prompt Wizard call through Cozy's `request()`, with a deadline. Errors stay
 * `StudioApiError` with the route's `code`; callers translate the code.
 */
export async function wizardRequest(
  path: string,
  { body, signal, timeoutMs }: { body?: unknown; signal?: AbortSignal; timeoutMs: number },
): Promise<Record<string, unknown>> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  combined.throwIfAborted();
  let result: unknown;
  try {
    result = await requestPromptWizard<unknown>(path, { body, signal: combined });
  } catch (error) {
    if (signal?.aborted) throw new DOMException(t('promptWizard.client.cancelled'), 'AbortError');
    if (timeout.aborted) {
      throw new StudioApiError(t('promptWizard.client.timeout'), {
        status: 0,
        code: 'client_timeout',
      });
    }
    if (isStudioOfflineError(error)) {
      throw new StudioApiError(t('promptWizard.client.offline'), {
        status: 0,
        code: STUDIO_OFFLINE,
      });
    }
    // Library errors keep the library's own text in `message` until they get keys.
    if (error instanceof StudioApiError && typeof error.payload?.message === 'string') {
      throw new StudioApiError(error.payload.message.slice(0, 500), {
        status: error.status,
        code: error.code,
        reason: error.reason,
        payload: error.payload,
      });
    }
    throw error;
  }
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new Error(t('promptWizard.client.invalid'));
  }
  return result as Record<string, unknown>;
}

export async function inspectVisualClients(
  signal?: AbortSignal,
): Promise<Record<string, unknown>[]> {
  const result = await wizardRequest('/v1/visual/providers', {
    signal,
    timeoutMs: PROVIDER_INSPECTION_MS + CLIENT_MARGIN_MS,
  });
  if (
    result.schemaVersion !== 1 ||
    !Array.isArray(result.providers) ||
    result.providers.length > 20 ||
    result.providers.some((item) => !item || typeof item !== 'object' || Array.isArray(item))
  ) {
    throw new Error(t('promptWizard.client.badProviders'));
  }
  return result.providers as Record<string, unknown>[];
}

export async function executeVisualAnalysis(
  request: VisualAnalysisRequest,
  signal?: AbortSignal,
): Promise<unknown> {
  if (!visualTransportIsAutomatic(request.providerId)) {
    throw new Error(t('promptWizard.client.manualTransport'));
  }
  const result = await wizardRequest('/v1/visual/analyze', {
    body: request,
    signal,
    timeoutMs: analysisDeadlines(request.providerId, request.timeoutMs).clientMs,
  });
  signal?.throwIfAborted();
  if (result.schemaVersion !== 1 || result.providerId !== request.providerId || !result.report) {
    throw new Error(t('promptWizard.client.wrongReport'));
  }
  return result.report;
}
