import type { ServerText } from '../packages/shared/src/serverMessages';
import { t } from './i18n';
import { en } from './i18n/en';
import { type GenerationProviderRuntimePreflight } from '../packages/shared/src/providerCapabilities';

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
      const message = t(
        `server.${code}`,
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
