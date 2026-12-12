import { IconChevronRight } from '@tabler/icons-react';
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
      artwork={
        <CozyMascot size="clamp(68px, 11vw, 100px)" state={complete ? 'success' : 'waiting'} />
      }
      secondary={{ label: t('onboarding.done.library'), onClick: () => finish('studio') }}
      primary={{ label: t('onboarding.done.start'), onClick: () => finish('recipes') }}
    >
      <ul className="ob-summary">
        {ONBOARDING_SETUP_STEP_IDS.map((id, index) => {
          const step = controller.model.steps[id];
          return (
            <li key={id}>
              <button type="button" onClick={() => controller.goTo(id)}>
                <StepBadge index={index + 1} state={step.state} />
                <span className="ob-step-text ob-grow">
                  <span className="ob-title">{t(`onboarding.step.${id}`)}</span>
                  <span className="ob-sub">{summaryText(step.summary)}</span>
                </span>
                {step.state !== 'done' ? (
                  <span className="ob-review">{t('onboarding.done.fix')}</span>
                ) : null}
                <IconChevronRight className="size-4" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </StepFrame>
  );
}
