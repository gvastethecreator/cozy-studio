interface JobCancelRequest {
  prompt: string;
  /** How many jobs stop together; one by default. */
  count?: number;
}

/** Asks the user whether a running job may stop; resolves true to cancel it. */
export type JobCancelConfirmer = (request: JobCancelRequest) => Promise<boolean>;

let confirmer: JobCancelConfirmer | null = null;

/** The UI registers its dialog here; the cancel action asks it before stopping a running job. */
export function registerJobCancelConfirmer(next: JobCancelConfirmer) {
  confirmer = next;
  return () => {
    if (confirmer === next) confirmer = null;
  };
}

/** Without a registered dialog (tests, early startup) the cancel goes ahead as before. */
export function confirmJobCancel(request: JobCancelRequest): Promise<boolean> {
  return confirmer ? confirmer(request) : Promise.resolve(true);
}
