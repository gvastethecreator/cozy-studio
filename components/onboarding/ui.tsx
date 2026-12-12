import {
  IconAlertTriangle as WarningIcon,
  IconCheck as CheckIcon,
  IconChevronLeft as BackIcon,
  IconCircleCheck as OkIcon,
  IconInfoCircle as InfoIcon,
} from '@tabler/icons-react';
import React, { useEffect, useRef } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { StudioOnboardingController } from '../../hooks/useStudioOnboarding';
import { t, useT } from '../../lib/i18n';
import type { OnboardingSummary } from '../../lib/onboardingSteps';
import {
  ONBOARDING_STEP_IDS,
  type OnboardingStepState,
} from '../../packages/shared/src/onboardingContracts';

export function summaryText(summary: OnboardingSummary) {
  return 'text' in summary ? summary.text : t(summary.key, summary.params);
}

export function stepStateLabel(state: OnboardingStepState) {
  switch (state) {
    case 'done':
      return t('onboarding.state.done');
    case 'running':
      return t('onboarding.state.running');
    case 'skipped':
      return t('onboarding.skipped');
    case 'attention':
      return t('onboarding.attention');
    default:
      return t('onboarding.todo');
  }
}

/** Number, check, "!" , dash or spinner; the label carries the same state in words. */
export function StepBadge({
  index,
  state,
  current = false,
}: {
  index: number;
  state: OnboardingStepState;
  current?: boolean;
}) {
  return (
    <span className="ob-badge" data-state={state} data-current={current || undefined}>
      <span aria-hidden="true">
        {state === 'done' ? (
          <CheckIcon className="size-3.5" />
        ) : state === 'attention' ? (
          '!'
        ) : state === 'skipped' ? (
          '–'
        ) : state === 'running' ? null : (
          index
        )}
      </span>
      <span className="sr-only">{stepStateLabel(state)}</span>
    </span>
  );
}

export type Tone = 'neutral' | 'ok' | 'warn' | 'bad' | 'info';

export function Pill({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <Badge
      className={cn('text-2xs text-foreground', {
        'bg-success-text/10': tone === 'ok',
        'bg-info-text/10': tone === 'info',
        'bg-warning-text/10': tone === 'warn',
        'bg-destructive-text/10': tone === 'bad',
      })}
    >
      {children}
    </Badge>
  );
}

export function Note({
  tone = 'neutral',
  children,
  role,
}: {
  tone?: Tone;
  children: React.ReactNode;
  role?: 'alert' | 'status';
}) {
  const Icon = tone === 'ok' ? OkIcon : tone === 'warn' || tone === 'bad' ? WarningIcon : InfoIcon;
  return (
    <div className="ob-note" data-tone={tone} role={role}>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <div className="ob-grow">{children}</div>
    </div>
  );
}

export function Spinner() {
  return <span className="ob-spinner" aria-hidden="true" />;
}

export function Disclosure({
  label,
  children,
  open,
}: {
  label: string;
  children: React.ReactNode;
  open?: boolean;
}) {
  return (
    <details className="ob-disclosure" open={open}>
      <summary>{label}</summary>
      <div className="ob-disclosure-body">{children}</div>
    </details>
  );
}

export interface StepAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

/**
 * One step: a scrolling body with the heading, and the footer with Back, a hint, Skip and the
 * primary action. The heading takes focus when the step appears.
 */
export function StepFrame({
  controller,
  title,
  lede,
  children,
  primary,
  secondary,
  hint,
  canSkip = false,
}: {
  controller: StudioOnboardingController;
  title: string;
  lede?: React.ReactNode;
  children: React.ReactNode;
  primary?: StepAction;
  secondary?: StepAction;
  hint?: string;
  canSkip?: boolean;
}) {
  const { t } = useT();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);
  const previous = ONBOARDING_STEP_IDS[ONBOARDING_STEP_IDS.indexOf(controller.step) - 1];
  return (
    <>
      <div className="ob-content">
        <h2 ref={heading} tabIndex={-1} className="ob-heading">
          {title}
        </h2>
        {lede ? <p className="ob-lede">{lede}</p> : null}
        {children}
      </div>
      <footer className="ob-footer">
        {previous ? (
          <Button
            type="button"
            variant="ghost"
            className="ob-back"
            onClick={() => controller.goTo(previous)}
          >
            <BackIcon aria-hidden="true" />
            <span>{t('onboarding.back')}</span>
          </Button>
        ) : null}
        <p className={cn('ob-hint', 'ob-grow')}>{hint}</p>
        {canSkip ? (
          <Button type="button" variant="ghost" onClick={() => controller.advance('skip')}>
            {t('onboarding.skip')}
          </Button>
        ) : null}
        {secondary ? (
          <Button
            type="button"
            variant="outline"
            disabled={secondary.disabled}
            onClick={secondary.onClick}
          >
            {secondary.label}
          </Button>
        ) : null}
        {primary ? (
          <Button
            type="button"
            className="ob-primary"
            disabled={primary.disabled}
            onClick={primary.onClick}
          >
            {primary.label}
          </Button>
        ) : null}
      </footer>
    </>
  );
}
