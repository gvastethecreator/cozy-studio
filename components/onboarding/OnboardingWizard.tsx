import { IconChevronDown as ChevronIcon, IconX as CloseIcon } from '@tabler/icons-react';
import { useId, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import type { StudioOnboardingController } from '../../hooks/useStudioOnboarding';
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
  id,
  label,
}: {
  controller: StudioOnboardingController;
  onSelect: (step: OnboardingSetupStepId) => void;
  id?: string;
  label?: string;
}) {
  const { t } = useT();
  return (
    <ol className="ob-steps" id={id} aria-label={label}>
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
              onKeyDown={(event) => {
                const offset = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
                if (!offset) return;
                event.preventDefault();
                const buttons = event.currentTarget.closest('ol')?.querySelectorAll('button');
                if (buttons) buttons[(index + offset + buttons.length) % buttons.length].focus();
              }}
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
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const progress = (controller.model.doneCount / controller.stepCount) * 100;
  const completed = t('onboarding.completed', {
    n: controller.model.doneCount,
    t: controller.stepCount,
  });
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
    if (step === next) menuTrigger.current?.focus();
    else controller.goTo(next);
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
        finalFocus="[data-runtime-status]"
        className="studio-onboarding gap-0 overflow-hidden p-0"
      >
        <header className="ob-header">
          <CozyMascot compact size={34} progress={progress} />
          <p className="ob-brand ob-grow">{t('onboarding.title')}</p>
          <span className="ob-count">{completed}</span>
          <Button type="button" variant="ghost" size="sm" onClick={controller.close}>
            {t('onboarding.finishLater')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('onboarding.close')}
            data-icon-action=""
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
            menuTrigger.current?.focus();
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
            ref={menuTrigger}
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={isMenuOpen}
            aria-controls={isMenuOpen ? menuId : undefined}
            disabled={controller.isOffline}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {index >= 0
              ? `${t('onboarding.stepOf', { n: index + 1, t: controller.stepCount })} · ${stepName}`
              : t('onboarding.railHead')}
            <ChevronIcon aria-hidden="true" />
          </Button>
          {isMenuOpen ? (
            <StepList
              controller={controller}
              onSelect={select}
              id={menuId}
              label={t('onboarding.railHead')}
            />
          ) : null}
        </div>

        <div className="ob-body">
          <nav className="ob-rail" aria-label={t('onboarding.railHead')}>
            <div className="ob-rail-head">
              <p>{t('onboarding.railHead')}</p>
              <div className="ob-meter" aria-hidden="true">
                <i style={{ transform: `scaleX(${progress / 100})` }} />
              </div>
            </div>
            <StepList controller={controller} onSelect={select} />
            <div className="ob-rail-foot">
              <p>{t('onboarding.railFoot')}</p>
            </div>
          </nav>
          <div key={step} className="ob-main">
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
          </div>
        </div>
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
      </DialogContent>
    </Dialog>
  );
}
