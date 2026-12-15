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
  return parts.map((part) => t(`server.${part.code}`, part.params)).join(' ');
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
