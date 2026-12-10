import { IconAlertTriangle as WarningIcon, IconX as CloseIcon } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import type { OnboardingReminder } from '../../hooks/useStudioOnboarding';
import { useT } from '../../lib/i18n';
import { ONBOARDING_SETUP_STEP_IDS } from '../../packages/shared/src/onboardingContracts';

export interface SetupReminderChipProps {
  reminder: OnboardingReminder;
  /** Without a step, the setup opens where the user left it. */
  onOpen: (step?: 'library' | 'providers') => void;
  onHide: () => void;
}

/** The status bar's quiet reminder: setup left to finish, or a problem the setup can fix. */
export function SetupReminderChip({ reminder, onOpen, onHide }: SetupReminderChipProps) {
  const { t } = useT();
  if (reminder.kind === 'attention') {
    return (
      <Button
        variant="ghost"
        type="button"
        className="studio-status-item font-medium text-[color:var(--wb-warning)]!"
        onClick={() => onOpen(reminder.step)}
      >
        <WarningIcon className="size-3.5" aria-hidden="true" />
        {reminder.step === 'providers'
          ? t('onboarding.statusBar.expired')
          : t('onboarding.statusBar.libraryError')}
      </Button>
    );
  }
  const done = ONBOARDING_SETUP_STEP_IDS.length - reminder.left;
  return (
    <span className="flex shrink-0 items-center">
      <Button
        variant="ghost"
        type="button"
        className="studio-status-item font-medium"
        onClick={() => onOpen()}
      >
        <svg viewBox="0 0 20 20" className="size-3.5 -rotate-90" aria-hidden="true">
          <circle cx="10" cy="10" r="8" fill="none" strokeWidth="3" stroke="var(--wb-line)" />
          <circle
            cx="10"
            cy="10"
            r="8"
            fill="none"
            strokeWidth="3"
            stroke="var(--wb-accent-fill)"
            pathLength={ONBOARDING_SETUP_STEP_IDS.length}
            strokeDasharray={`${done} ${ONBOARDING_SETUP_STEP_IDS.length}`}
          />
        </svg>
        {t('onboarding.statusBar.finish', { n: reminder.left })}
      </Button>
      <Button
        variant="ghost"
        type="button"
        className="studio-status-item px-1!"
        aria-label={t('onboarding.statusBar.hide')}
        data-tooltip={t('onboarding.statusBar.hide')}
        onClick={onHide}
      >
        <CloseIcon className="size-3" aria-hidden="true" />
      </Button>
    </span>
  );
}
