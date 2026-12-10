import { describe, expect, it } from 'vitest';
import type { ChatgptUsageStatus } from '../../../../../packages/shared/src/chatgptUsage';
import { createChatgptCreditMeter } from './chatgptCreditMeter';
import type { ChatgptCreditChargeInput } from '../../db/chatgptCredits';

function setup(readings: Array<[ChatgptUsageStatus['state'], number]>) {
  let clock = 0;
  let settle: (() => void) | null = null;
  const rows: Array<ChatgptCreditChargeInput & { id: number }> = [];
  const meter = createChatgptCreditMeter({
    readUsage: async () => {
      const [state, creditBalance] = readings.shift()!;
      return {
        state,
        windowPercentLeft: null,
        windowLabel: null,
        resetsAt: null,
        creditBalance,
        creditsUnlimited: false,
      };
    },
    record: (charge) => rows.push({ ...charge, id: rows.length + 1 }),
    update: (id, credits, attribution) => Object.assign(rows[id - 1], { credits, attribution }),
    now: () => (clock += 1000),
    schedule: (run) => {
      settle = run;
      return () => (settle = null);
    },
  });
  return { meter, rows, settle: () => settle?.() };
}

const view = ({ jobId, credits, attribution, delivered }: ChatgptCreditChargeInput) => ({
  jobId,
  credits,
  attribution,
  delivered,
});

describe('ChatGPT credit meter', () => {
  it('charges a lone job its balance drop, including a late drop read after it ends', async () => {
    const { meter, rows, settle } = setup([
      ['credits', 100],
      ['credits', 98.8],
      ['credits', 98.6],
    ]);
    meter.begin({ jobId: 'a', imageModel: 'gpt-image-2' }).end(true);
    await meter.idle();
    settle();
    await meter.idle();
    expect(rows.map(view)).toEqual([
      { jobId: 'a', credits: 1.4, attribution: 'exact', delivered: true },
    ]);
  });

  it('splits a drop across overlapping credit jobs and skips window jobs', async () => {
    const { meter, rows } = setup([
      ['credits', 100],
      ['credits', 98.8],
      ['credits', 97.6],
      ['window', 97.6],
      ['window', 97.6],
    ]);
    const a = meter.begin({ jobId: 'a', imageModel: 'gpt-image-2' });
    const b = meter.begin({ jobId: 'b', imageModel: 'gpt-image-2' });
    a.end(true);
    await meter.idle();
    b.end(false);
    await meter.idle();
    meter.begin({ jobId: 'w', imageModel: 'gpt-image-2' }).end(true);
    await meter.idle();
    // Both jobs ran during the first drop; only b ran during the second.
    expect(rows.map(view)).toEqual([
      { jobId: 'a', credits: 0.6, attribution: 'shared', delivered: true },
      { jobId: 'b', credits: 1.8, attribution: 'shared', delivered: false },
    ]);
  });
});
