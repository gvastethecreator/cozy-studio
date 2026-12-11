import { StudioApiError } from './studio-api/http';

/** Asks the user whether an every-combination batch may make `jobs` jobs; resolves true to run. */
export type WildcardCombinationConfirmer = (request: { jobs: number }) => Promise<boolean>;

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
    super('Cancelled: the combinations were not run.');
    this.name = 'WildcardCombinationsDeclinedError';
  }
}

/**
 * Sends an every-combination request once without a count. Studio answers `wildcard_unconfirmed`
 * with the job count; the user confirms that count and the request repeats with it.
 */
export async function withWildcardConfirmation<T>(
  send: (confirmJobs: number | undefined) => Promise<T>,
): Promise<T> {
  try {
    return await send(undefined);
  } catch (error) {
    const jobs = error instanceof StudioApiError ? error.payload?.jobs : undefined;
    if (
      !(error instanceof StudioApiError) ||
      error.code !== 'wildcard_unconfirmed' ||
      typeof jobs !== 'number' ||
      !confirmer
    )
      throw error;
    if (!(await confirmer({ jobs }))) throw new WildcardCombinationsDeclinedError();
    return send(jobs);
  }
}
