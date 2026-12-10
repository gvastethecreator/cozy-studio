import type {
  ChatgptCreditAttribution,
  ChatgptUsageStatus,
} from '../../../../../packages/shared/src/chatgptUsage';
import { roundCredits } from '../../../../../packages/shared/src/chatgptUsage';
import type { ChatgptCreditChargeInput } from '../../db/chatgptCredits';

/**
 * Measures the ChatGPT credits each job spends. ChatGPT reports no price per request, only the
 * account balance, so the meter reads the balance before and after every ChatGPT job and splits
 * each drop between two readings evenly across the credit jobs that ran in that interval. Jobs
 * that run on the usage window are not counted. When the last job ends, one more reading after a
 * short wait catches a charge that ChatGPT posts late; that drop goes to the jobs that just ended.
 * A balance that rises (a top-up) makes the jobs of that interval `unknown`. Spending outside
 * Studio while a job runs is counted on that job: the balance cannot tell the two apart.
 */
export interface ChatgptCreditMeterDependencies {
  /** A fresh usage read; null when Studio cannot read it. */
  readUsage: () => Promise<ChatgptUsageStatus | null>;
  record: (charge: ChatgptCreditChargeInput) => number;
  update: (id: number, credits: number | null, attribution: ChatgptCreditAttribution) => void;
  now?: () => number;
  settleMs?: number;
  schedule?: (run: () => void, ms: number) => () => void;
}

export interface ChatgptCreditMeterHandle {
  end(delivered: boolean): void;
}

export interface ChatgptCreditMeter {
  begin(job: { jobId: string; imageModel: string }): ChatgptCreditMeterHandle;
  /** Resolves once every requested reading is applied; for tests and shutdown. */
  idle(): Promise<void>;
}

interface TrackedJob {
  jobId: string;
  imageModel: string;
  startAt: number;
  endAt: number | null;
  /** From the start reading: true when the account was on credits, null when unknown. */
  metered: boolean | null;
  credits: number;
  intervals: number;
  shared: boolean;
  tainted: boolean;
  missedReading: boolean;
  delivered: boolean;
  rowId: number | null;
}

interface PendingReading {
  at: number;
  usage: Promise<ChatgptUsageStatus | null>;
}

const SETTLE_MS = 15_000;
/** Balance changes below this are rounding noise in the `/usage` decimals. */
const EPSILON = 1e-6;

function readableBalance(usage: ChatgptUsageStatus | null) {
  if (!usage || usage.creditsUnlimited || usage.creditBalance === null) return null;
  return Number.isFinite(usage.creditBalance) ? usage.creditBalance : null;
}

export function createChatgptCreditMeter({
  readUsage,
  record,
  update,
  now = Date.now,
  settleMs = SETTLE_MS,
  schedule = (run, ms) => {
    const timer = setTimeout(run, ms);
    timer.unref?.();
    return () => clearTimeout(timer);
  },
}: ChatgptCreditMeterDependencies): ChatgptCreditMeter {
  const jobs = new Set<TrackedJob>();
  let last: { at: number; balance: number } | null = null;
  let inflight: PendingReading | null = null;
  let chain = Promise.resolve();
  let cancelSettle: (() => void) | null = null;

  const attribution = (job: TrackedJob): ChatgptCreditAttribution =>
    job.tainted || job.intervals === 0
      ? 'unknown'
      : job.shared || job.missedReading
        ? 'shared'
        : 'exact';
  const credits = (job: TrackedJob) =>
    attribution(job) === 'unknown' ? null : roundCredits(job.credits);

  function split(participants: TrackedJob[], drop: number) {
    for (const job of participants) {
      job.intervals += 1;
      if (participants.length > 1) job.shared = true;
      if (drop < -EPSILON) job.tainted = true;
      else if (drop > EPSILON) job.credits += drop / participants.length;
    }
  }

  function apply(at: number, usage: ChatgptUsageStatus | null, settle: boolean) {
    const balance = readableBalance(usage);
    for (const job of jobs) {
      if (job.startAt === at && job.metered === null)
        job.metered = usage?.state === 'credits' ? true : usage?.state === 'window' ? false : null;
      if ((job.startAt === at || job.endAt === at) && balance === null) job.missedReading = true;
    }
    if (balance === null) return finish(at, usage);
    if (last && settle) {
      const tail = [...jobs].filter((job) => job.rowId !== null && job.endAt === last!.at);
      split(tail, last.balance - balance);
      for (const job of tail) update(job.rowId!, credits(job), attribution(job));
    } else if (last) {
      const from = last.at;
      split(
        [...jobs].filter(
          (job) =>
            job.metered !== false && job.startAt < at && (job.endAt === null || job.endAt > from),
        ),
        last.balance - balance,
      );
    }
    last = { at, balance };
    finish(at, usage);
  }

  /** Records the jobs whose end reading this was, and forgets jobs no interval can reach. */
  function finish(at: number, usage: ChatgptUsageStatus | null) {
    for (const job of [...jobs]) {
      if (job.endAt === at && job.rowId === null) {
        const metered = job.metered ?? usage?.state === 'credits';
        if (!metered) {
          jobs.delete(job);
          continue;
        }
        job.rowId = record({
          jobId: job.jobId,
          imageModel: job.imageModel,
          credits: credits(job),
          attribution: attribution(job),
          delivered: job.delivered,
        });
      } else if (job.endAt !== null && job.endAt < at) jobs.delete(job);
    }
  }

  /** A start reading may reuse one already in flight; an end reading must start after the job. */
  function requestReading(after: number | null, settle = false) {
    if (inflight && !settle && (after === null || inflight.at >= after)) return inflight.at;
    const reading: PendingReading = {
      at: now(),
      usage: readUsage().catch(() => null),
    };
    inflight = reading;
    void reading.usage.finally(() => {
      if (inflight === reading) inflight = null;
    });
    chain = chain.then(async () => {
      try {
        apply(reading.at, await reading.usage, settle);
      } catch {
        // A failed record must not stop later readings; the job keeps no measured cost.
      }
    });
    return reading.at;
  }

  function scheduleSettle() {
    cancelSettle?.();
    cancelSettle = schedule(() => {
      cancelSettle = null;
      if ([...jobs].every((job) => job.endAt !== null)) requestReading(null, true);
    }, settleMs);
  }

  return {
    begin({ jobId, imageModel }) {
      cancelSettle?.();
      cancelSettle = null;
      const job: TrackedJob = {
        jobId,
        imageModel,
        startAt: requestReading(null),
        endAt: null,
        metered: null,
        credits: 0,
        intervals: 0,
        shared: false,
        tainted: false,
        missedReading: false,
        delivered: false,
        rowId: null,
      };
      jobs.add(job);
      let ended = false;
      return {
        end(delivered) {
          if (ended) return;
          ended = true;
          job.delivered = delivered;
          job.endAt = requestReading(now());
          if ([...jobs].every((other) => other.endAt !== null)) scheduleSettle();
        },
      };
    },
    idle: () => chain,
  };
}
