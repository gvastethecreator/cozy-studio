import { isProviderBalanceExhausted } from '../packages/shared/src/providerBalance';
import type { ServerText } from '../packages/shared/src/serverMessages';
import { t } from './i18n';
import { en } from './i18n/en';
import { type GenerationProviderRuntimePreflight } from '../packages/shared/src/providerCapabilities';

const REQUEST_REASONS = {
  key: 'jobRequest.key',
  expired: 'jobRequest.expired',
  credits: 'jobRequest.credits',
  busy: 'jobRequest.busy',
  safety: 'jobRequest.safety',
  missing: 'jobRequest.missing',
  rejected: 'jobRequest.rejected',
  failed: 'jobRequest.failed',
} as const;

/**
 * Why a provider refused a request, from the HTTP status that opens `detail`. The status line and
 * the body stay in the job's error; this only picks the sentence to show. Null without a status.
 */
export function providerRequestReason(detail: string): keyof typeof REQUEST_REASONS | null {
  const status = Number(/^(\d{3})\b/.exec(detail)?.[1]);
  if (!status) return null;
  if (/moderation|safety|content.?policy/i.test(detail)) return 'safety';
  if (
    status === 402 ||
    isProviderBalanceExhausted(detail) ||
    (status !== 429 && /billing/i.test(detail))
  )
    return 'credits';
  if (status === 401 || status === 403) {
    if (/(?:session|token)[ _-](?:has )?expired|expired[ _-](?:session|token)/i.test(detail))
      return 'expired';
    return 'key';
  }
  if (status === 429) return 'busy';
  if (status === 404) return 'missing';
  return status >= 400 && status < 500 ? 'rejected' : 'failed';
}

/**
 * The server's text in the UI language. Falls back to the server's own English when it sent no
 * code, or a code this client does not know. Several parts are sentences of one message.
 */
export function localizedServerText(
  text: ServerText | readonly ServerText[] | null | undefined,
  fallback: string,
): string {
  const parts = text ? [text].flat() : [];
  if (parts.length === 0 || !parts.every((part) => Object.hasOwn(en, `server.${part.code}`)))
    return fallback;
  return parts
    .map(({ code, params }) => {
      // Slice external details from the original message. They never travel in params.
      const { detailStart, detailEnd, providerLength, reviewPrefixLength } = params ?? {};
      const original =
        typeof reviewPrefixLength === 'number' ? fallback.slice(reviewPrefixLength) : fallback;
      const reason =
        code === 'job.request' && typeof detailStart === 'number'
          ? providerRequestReason(original.slice(detailStart))
          : null;
      const message = t(
        reason === 'busy' && typeof params?.retryAfter === 'number'
          ? 'jobRequest.busyDelay'
          : reason
            ? REQUEST_REASONS[reason]
            : `server.${code}`,
        typeof detailStart === 'number'
          ? {
              ...params,
              ...(typeof providerLength === 'number' && {
                provider: original.slice(0, providerLength),
              }),
              detail: original.slice(
                detailStart,
                typeof detailEnd === 'number' ? detailEnd : undefined,
              ),
            }
          : params,
      );
      if (code === 'extension.runCopyPending' && params) {
        const { older, external, missing, invalid } = params;
        return [
          message,
          older && t('extensions.runCopyOlder', { runs: older }),
          external && t('extensions.runCopyExternal', { runs: external }),
          missing && t('extensions.runCopyMissing', { runs: missing }),
          invalid && t('extensions.runCopyInvalid', { runs: invalid }),
          !external && t('extensions.runCopyRetry'),
        ]
          .filter(Boolean)
          .join(' ');
      }
      return typeof reviewPrefixLength === 'number'
        ? t('server.job.reviewed', { detail: message })
        : message;
    })
    .join(' ');
}

/** A provider's preflight diagnostics in the UI language, without the line `except` repeats. */
export function localizedDiagnostics(
  preflight:
    | Pick<GenerationProviderRuntimePreflight, 'diagnostics' | 'diagnosticTexts'>
    | undefined,
  except?: string,
): string[] {
  return (preflight?.diagnostics ?? []).flatMap((line, index) =>
    line === except ? [] : [localizedServerText(preflight?.diagnosticTexts?.[index], line)],
  );
}
