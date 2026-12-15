import type {
  OnboardingProbe,
  OnboardingProgressEvent,
  OnboardingStageId,
  OnboardingStreamAction,
  SystemLog,
} from '../../../packages/shared/src';
import { publishEvent } from './events';
import { serverText, type ServerText } from '../../../packages/shared/src/serverMessages';

let onboardingLogSeq = 0;

export function publishOnboardingStage(
  action: OnboardingStreamAction,
  stage: OnboardingStageId,
  message: string,
  messageText?: ServerText,
) {
  return publishEvent('onboarding.stage', { action, stage, message, messageText });
}

export function publishOnboardingProbe(probe: OnboardingProbe) {
  return publishEvent('onboarding.probe', probe);
}

export function publishOnboardingLog(
  message: string,
  level: SystemLog['level'] = 'info',
  messageText?: ServerText,
) {
  const payload: SystemLog = {
    id: ++onboardingLogSeq,
    level,
    scope: 'onboarding',
    message,
    messageText,
    jobId: null,
    createdAt: new Date().toISOString(),
  };
  return publishEvent('log.created', payload);
}

export function reportOnboardingProgress(
  action: OnboardingStreamAction,
  event: OnboardingProgressEvent,
) {
  if (event.kind === 'stage') {
    publishOnboardingStage(action, event.stage, event.message, event.messageText);
    return;
  }
  publishOnboardingLog(event.message, event.level ?? 'info', event.messageText);
}

export function publishOnboardingActionFinished(
  action: OnboardingStreamAction,
  probe: OnboardingProbe,
) {
  publishOnboardingStage(
    action,
    'reprobe',
    'Refreshing the checklist.',
    serverText('setup.refreshing'),
  );
  publishOnboardingProbe(probe);
  publishOnboardingStage(action, 'complete', 'Action finished.', serverText('setup.finished'));
}
