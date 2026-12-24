import { useCallback, useState } from 'react';
import type { EditableStudioSettings } from '../packages/shared/src/studioSettings';

/** A change that asks first: it lets agents, or ChatGPT, spend what is the user's. */
export type SettingsConsent = 'fullControl' | 'credits';

type ConsentValues = Partial<Pick<EditableStudioSettings, 'mcpAccess' | 'chatgptCreditSpend'>>;

/** The question a change needs before it is saved, or null when it saves at once. */
export const consentFor = (values: ConsentValues): SettingsConsent | null =>
  values.mcpAccess === 'write'
    ? 'fullControl'
    : values.chatgptCreditSpend === 'use'
      ? 'credits'
      : null;

/**
 * Saves a change, or asks first when it needs consent. Every control that can set Agent access or
 * the credit policy saves through this and shows `SettingsConsentDialog`.
 */
export function useSettingsConsent<T extends ConsentValues>(save: (values: T) => void) {
  const [asked, setAsked] = useState<{ kind: SettingsConsent; values: T } | null>(null);
  const saveWithConsent = useCallback(
    (values: T) => {
      const kind = consentFor(values);
      if (kind) setAsked({ kind, values });
      else save(values);
    },
    [save],
  );
  return {
    /** The question that is open, if any. */
    consent: asked?.kind ?? null,
    saveWithConsent,
    answerConsent: (allowed: boolean) => {
      setAsked(null);
      if (allowed && asked) save(asked.values);
    },
  };
}
