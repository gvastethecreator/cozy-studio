import { WILDCARD_COMBINATION_JOB_LIMIT } from '../packages/shared/src/wildcards/limits';
import { t } from '../lib/i18n';
import { StudioApiError } from './studio-api/http';

export interface WildcardCombinationRequest {
  jobs: number;
  providerId: string;
  model?: string;
  cost?: { perImage: number; currency: string };
}

/** Asks the user whether an every-combination batch may make `jobs` jobs; resolves true to run. */
export type WildcardCombinationConfirmer = (
  request: WildcardCombinationRequest,
) => Promise<boolean>;

let confirmer: WildcardCombinationConfirmer | null = null;

/** The UI registers its dialog here; services call it when Studio asks for the job count. */
export function registerWildcardCombinationConfirmer(next: WildcardCombinationConfirmer) {
  confirmer = next;
  return () => {
    if (confirmer === next) confirmer = null;
  };
}

export class WildcardCombinationsDeclinedError extends Error {
  constructor() {
    super(t('wildcards.combinations.declined'));
    this.name = 'WildcardCombinationsDeclinedError';
  }
}

// One dialog at a time, in the order the batches asked. Concurrent callers used to overwrite the
// open dialog and silently cancel every earlier one.
let confirmationQueue: Promise<unknown> = Promise.resolve();

function enqueueConfirmation(plan: WildcardCombinationRequest): Promise<boolean> {
  const ask = confirmationQueue.then(() => (confirmer ? confirmer(plan) : false));
  confirmationQueue = ask.then(
    () => undefined,
    () => false,
  );
  return ask;
}

/** A list can change while the dialog is open. Ask again before sending a resized batch. */
export async function withWildcardConfirmation<T>(
  plan: WildcardCombinationRequest,
  send: (jobs: number) => Promise<T>,
): Promise<T> {
  if (!confirmer || !(await enqueueConfirmation(plan)))
    throw new WildcardCombinationsDeclinedError();
  try {
    return await send(plan.jobs);
  } catch (error) {
    const jobs = error instanceof StudioApiError ? error.payload?.combinations : undefined;
    if (
      !(error instanceof StudioApiError) ||
      error.code !== 'wildcard_combinations' ||
      typeof jobs !== 'number' ||
      !Number.isInteger(jobs) ||
      jobs === plan.jobs ||
      jobs < 1 ||
      jobs > WILDCARD_COMBINATION_JOB_LIMIT
    )
      throw error;
    if (!confirmer || !(await enqueueConfirmation({ ...plan, jobs })))
      throw new WildcardCombinationsDeclinedError();
    return send(jobs);
  }
}
