import { IconChevronDown as ChevronIcon, IconX as CloseIcon } from '@tabler/icons-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import type { StudioOnboardingController } from '../../hooks/useStudioOnboarding';
import { MotionDiv } from '../../lib/gsapMotion';
import { useT } from '../../lib/i18n';
import {
  ONBOARDING_SETUP_STEP_IDS,
  type OnboardingSetupStepId,
} from '../../packages/shared/src/onboardingContracts';
import { CozyMascot } from '../CozyMascot';
import { AgentsStep } from './steps/AgentsStep';
import { DoneStep } from './steps/DoneStep';
import { LibraryStep } from './steps/LibraryStep';
import { ProvidersStep } from './steps/ProvidersStep';
import { StylesStep } from './steps/StylesStep';
import { WelcomeStep } from './steps/WelcomeStep';
import { WorkflowsStep } from './steps/WorkflowsStep';
import { StepBadge, summaryText } from './ui';

function StepList({
  controller,
  onSelect,
}: {
  controller: StudioOnboardingController;
  onSelect: (step: OnboardingSetupStepId) => void;
}) {
  const { t } = useT();
  return (
    <ol className="ob-steps">
      {ONBOARDING_SETUP_STEP_IDS.map((id, index) => {
        const step = controller.model.steps[id];
        const current = controller.step === id;
        return (
          <li key={id}>
            <button
              type="button"
              className="ob-step"
              aria-current={current ? 'step' : undefined}
              disabled={controller.isOffline}
              onClick={() => onSelect(id)}
            >
              <StepBadge index={index + 1} state={step.state} current={current} />
              <span className="ob-step-text">
                <span className="ob-title">{t(`onboarding.step.${id}`)}</span>
                <span className="ob-step-summary">{summaryText(step.summary)}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function OnboardingWizard({
  controller,
  onOpenChangeComplete,
  onOpenSettings,
  onOpenStudioView,
}: {
  controller: StudioOnboardingController;
  onOpenChangeComplete: (open: boolean) => void;
  onOpenSettings: (section: 'providers' | 'styles') => void;
  onOpenStudioView: (view: 'recipes' | 'studio') => void;
}) {
  const { t } = useT();
  const [isMenuOpen, setMenuOpen] = useState(false);
  // Without the server only the welcome screen can say what is wrong.
  const step = controller.isOffline ? 'welcome' : controller.step;
  const index = (ONBOARDING_SETUP_STEP_IDS as readonly string[]).indexOf(step);
  const stepName =
    index >= 0 ? t(`onboarding.step.${ONBOARDING_SETUP_STEP_IDS[index]}`) : t('onboarding.title');
  const announcement =
    index >= 0
      ? t('onboarding.live', { n: index + 1, t: controller.stepCount, title: stepName })
      : '';
  const select = (next: OnboardingSetupStepId) => {
    setMenuOpen(false);
    controller.goTo(next);
  };

  return (
    <Dialog
      open={controller.isOpen}
      onOpenChange={(open) => {
        if (!open) controller.close();
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <DialogContent
        aria-label={t('onboarding.title')}
        showCloseButton={false}
        finalFocus='[aria-label^="Open runtime status:"]'
        className="studio-onboarding gap-0 overflow-hidden p-0"
      >
        <header className="ob-header">
          <CozyMascot compact size={30} />
          <p className="ob-brand ob-grow">{t('onboarding.title')}</p>
          <Button type="button" variant="ghost" size="sm" onClick={controller.close}>
            {t('onboarding.finishLater')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('onboarding.close')}
            onClick={controller.close}
          >
            <CloseIcon aria-hidden="true" />
          </Button>
        </header>

        <div
          className="ob-phone-nav"
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || !isMenuOpen) return;
            event.preventDefault();
            event.stopPropagation();
            setMenuOpen(false);
          }}
        >
          <div className="ob-segments-bar" aria-hidden="true">
            {ONBOARDING_SETUP_STEP_IDS.map((id) => (
              <i
                key={id}
                data-state={controller.model.steps[id].state}
                data-current={step === id || undefined}
              />
            ))}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={isMenuOpen}
            disabled={controller.isOffline}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {index >= 0
              ? `${t('onboarding.stepOf', { n: index + 1, t: controller.stepCount })} · ${stepName}`
              : t('onboarding.railHead')}
            <ChevronIcon aria-hidden="true" />
          </Button>
          {isMenuOpen ? <StepList controller={controller} onSelect={select} /> : null}
        </div>

        <div className="ob-body">
          <nav className="ob-rail" aria-label={t('onboarding.railHead')}>
            <p className="ob-rail-head">{t('onboarding.railHead')}</p>
            <StepList controller={controller} onSelect={select} />
            <div className="ob-rail-foot">
              <p>{t('onboarding.railFoot')}</p>
              <div className="ob-meter" aria-hidden="true">
                <i
                  style={{ width: `${(controller.model.doneCount / controller.stepCount) * 100}%` }}
                />
              </div>
            </div>
          </nav>
          <MotionDiv
            key={step}
            className="ob-main"
            initial={{ opacity: 0, x: 14 * controller.direction }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.2 }}
          >
            {step === 'welcome' ? (
              <WelcomeStep controller={controller} />
            ) : step === 'library' ? (
              <LibraryStep controller={controller} />
            ) : step === 'providers' ? (
              <ProvidersStep
                controller={controller}
                onOpenSettings={() => onOpenSettings('providers')}
              />
            ) : step === 'styles' ? (
              <StylesStep controller={controller} onOpenSettings={() => onOpenSettings('styles')} />
            ) : step === 'workflows' ? (
              <WorkflowsStep controller={controller} />
            ) : step === 'agents' ? (
              <AgentsStep controller={controller} />
            ) : (
              <DoneStep controller={controller} onOpenStudioView={onOpenStudioView} />
            )}
          </MotionDiv>
        </div>
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
      </DialogContent>
    </Dialog>
  );
}
