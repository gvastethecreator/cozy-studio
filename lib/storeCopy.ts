import type { StoreErrorCode } from '../packages/shared/src/store';
import { StudioApiError } from '../services/studio-api/http';
import { t } from './i18n';

/** What went wrong with the store, in the words of the page and with what to do next. */
export const storeErrorText = (code: StoreErrorCode) => t(`store.error.${code}`);

export function storeErrorCode(reason: unknown): StoreErrorCode | null {
  return reason instanceof StudioApiError && reason.code && reason.payload?.code
    ? (reason.code as StoreErrorCode)
    : null;
}

/** The reason of a failed `/api/store` call; Studio's own server can be the one that is off. */
export function storeFailureText(reason: unknown) {
  const code = storeErrorCode(reason);
  if (code) return storeErrorText(code);
  return reason instanceof Error ? reason.message : String(reason);
}
