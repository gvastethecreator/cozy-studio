import { Button } from '@/components/ui/button';
import type { StudioOnboardingController } from '../../../hooks/useStudioOnboarding';
import { useT } from '../../../lib/i18n';
import { ONBOARDING_SETUP_STEP_IDS } from '../../../packages/shared/src/onboardingContracts';
import { CozyMascot } from '../../CozyMascot';
import { StepBadge, StepFrame, summaryText } from '../ui';

export function DoneStep({
  controller,
  onOpenStudioView,
}: {
  controller: StudioOnboardingController;
  onOpenStudioView: (view: 'recipes' | 'studio') => void;
}) {
  const { t } = useT();
  const complete = controller.model.leftCount === 0;
  const finish = (view: 'recipes' | 'studio') => {
    onOpenStudioView(view);
    controller.finish();
  };

  return (
    <StepFrame
      controller={controller}
      title={complete ? t('onboarding.done.title') : t('onboarding.done.partial')}
      lede={complete ? t('onboarding.done.lede') : t('onboarding.done.ledePartial')}
      secondary={{ label: t('onboarding.done.library'), onClick: () => finish('studio') }}
      primary={{ label: t('onboarding.done.start'), onClick: () => finish('recipes') }}
    >
      <div className="ob-welcome-art">
        <CozyMascot size={120} state="success" />
      </div>
      <ul className="ob-summary">
        {ONBOARDING_SETUP_STEP_IDS.map((id, index) => {
          const step = controller.model.steps[id];
          return (
            <li key={id}>
              <StepBadge index={index + 1} state={step.state} />
              <span className="ob-title">{t(`onboarding.step.${id}`)}</span>
              <span className="ob-sub ob-grow">{summaryText(step.summary)}</span>
              {step.state === 'done' ? null : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label={`${t('onboarding.done.fix')}: ${t(`onboarding.step.${id}`)}`}
                  onClick={() => controller.goTo(id)}
                >
                  {t('onboarding.done.fix')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </StepFrame>
  );
}
