import { useState } from 'react';
import type { SettingsConsent } from '../../hooks/useSettingsConsent';
import { useT } from '../../lib/i18n';
import { ConfirmationModal } from '../ConfirmationModal';

/** The question of `useSettingsConsent`: Full control for agents, or spending ChatGPT credits. */
export function SettingsConsentDialog({
  consent,
  onAnswer,
}: {
  consent: SettingsConsent | null;
  onAnswer: (allowed: boolean) => void;
}) {
  const { t } = useT();
  // The text stays while the dialog leaves.
  const [shown, setShown] = useState<SettingsConsent>('fullControl');
  if (consent && consent !== shown) setShown(consent);
  return (
    <ConfirmationModal
      isOpen={consent !== null}
      title={t(`settings.consent.${shown}.title`)}
      description={t(`settings.consent.${shown}.body`)}
      confirmLabel={t(
        shown === 'credits'
          ? 'settings.providers.creditPolicy.use'
          : 'settings.consent.fullControl.confirm',
      )}
      tone="warning"
      onClose={() => onAnswer(false)}
      onConfirm={() => onAnswer(true)}
    />
  );
}
