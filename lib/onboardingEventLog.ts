import type { OnboardingStagePayload, SystemLog } from '../packages/shared/src';
import { localizedServerText } from './serverText';

export interface OnboardingLogLine {
  id: string;
  kind: 'stage' | 'log';
  text: string;
}

export function formatOnboardingStageLine(payload: OnboardingStagePayload) {
  return `${payload.stage}: ${localizedServerText(payload.messageText, payload.message)}`;
}

export function formatOnboardingSystemLog(entry: Pick<SystemLog, 'message' | 'messageText'>) {
  return localizedServerText(entry.messageText, entry.message);
}

export function appendOnboardingLogLine(
  lines: OnboardingLogLine[],
  line: OnboardingLogLine,
  max = 200,
) {
  return [...lines, line].slice(-Math.max(1, max));
}

export function onboardingLogLineFromStage(
  payload: OnboardingStagePayload,
  revision?: number,
): OnboardingLogLine {
  return {
    id: `stage:${revision ?? payload.stage}:${payload.message}`,
    kind: 'stage',
    text: formatOnboardingStageLine(payload),
  };
}

export function onboardingLogLineFromSystemLog(
  entry: SystemLog,
  revision?: number,
): OnboardingLogLine | null {
  if (entry.scope !== 'onboarding') return null;
  return {
    id: `log:${revision ?? entry.id}:${entry.createdAt}:${entry.message}`,
    kind: 'log',
    text: formatOnboardingSystemLog(entry),
  };
}
