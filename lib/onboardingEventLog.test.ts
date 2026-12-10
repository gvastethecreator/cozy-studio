import { describe, expect, it } from 'vitest';
import {
  appendOnboardingLogLine,
  formatOnboardingStageLine,
  onboardingLogLineFromSystemLog,
} from './onboardingEventLog';

describe('onboarding event log', () => {
  it('formats stage lines and keeps a bounded log', () => {
    const first = appendOnboardingLogLine(
      [],
      {
        id: '1',
        kind: 'stage',
        text: formatOnboardingStageLine({
          action: 'setup',
          stage: 'setup_start',
          message: 'Starting Setup.',
        }),
      },
      2,
    );
    const next = appendOnboardingLogLine(
      first,
      { id: '2', kind: 'log', text: 'Wrote Bootstrap Configuration.' },
      2,
    );
    const clipped = appendOnboardingLogLine(next, { id: '3', kind: 'log', text: 'Done.' }, 2);
    expect(first[0]?.text).toBe('setup_start: Starting Setup.');
    expect(clipped.map((line) => line.id)).toEqual(['2', '3']);
  });

  it('ignores non-onboarding system logs', () => {
    expect(
      onboardingLogLineFromSystemLog({
        id: 9,
        level: 'info',
        scope: 'worker',
        message: 'job started',
        jobId: 'job-1',
        createdAt: '2026-08-26T00:00:00.000Z',
      }),
    ).toBeNull();
  });
});
