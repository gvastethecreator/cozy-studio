import { t, type TranslationKey } from '../../lib/i18n';
import { StudioApiError } from '../../services/studio-api/http';

/** The two reasons the erase route can send; their texts are Cozy's, so they read with the module off. */
const ERASE_REASONS = new Set(['libraryDeleteFailed', 'backupWriteFailed']);

/** A failed erase in Cozy's language: the reason's own text, or the generic failure and the server's text. */
export function promptWizardEraseError(error: unknown): string {
  if (error instanceof StudioApiError && error.reason && ERASE_REASONS.has(error.reason)) {
    const params: Record<string, string> = {};
    const raw = error.payload?.params;
    if (raw && typeof raw === 'object') {
      for (const [name, value] of Object.entries(raw)) {
        if (typeof value === 'string') params[name] = value;
      }
    }
    return t(`promptWizard.library.error.${error.reason}` as TranslationKey, params);
  }
  const failed = t('promptWizard.settings.erase.failed');
  return error instanceof Error && error.message ? `${failed} ${error.message}` : failed;
}
