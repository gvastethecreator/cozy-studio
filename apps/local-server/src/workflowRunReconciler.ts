import type {
  GenerationTaskSpec,
  Job,
  StudioEvent,
  UnknownStudioEvent,
  WorkflowRunUpdatedEventPayload,
} from '../../../packages/shared/src';
import type { publishEvent } from './events';
import type { log } from './logger';
import { ownerOf } from './extensions/host/workflowRuns';

export interface WorkflowRunDispatchIssue {
  code: string;
  message: string;
}

export interface WorkflowRunParticipant {
  recipeId: string;
  /** Rejects a job before it is committed. Null accepts it. */
  validateDispatch?(
    spec: GenerationTaskSpec,
    workspaceId?: string,
  ): WorkflowRunDispatchIssue | null | Promise<WorkflowRunDispatchIssue | null>;
  /** Records accepted jobs on their runs before the worker can start them. */
  recordDispatch(jobs: Job[]): Promise<void>;
  /** Folds a settled or requeued job into its run. True when the run changed. */
  settle(job: Job): Promise<boolean>;
  /** Repairs runs at startup. Receives this lane's queued and running jobs. */
  recover(jobs: Job[]): Promise<void>;
}

export interface WorkflowRunReconcilerDependencies {
  /** Only for jobs with a host-issued extension run binding. */
  extension: Pick<WorkflowRunParticipant, 'recordDispatch' | 'settle' | 'recover'>;
  getJob: (jobId: string) => Job | null;
  logger: typeof log;
  publishEvent: typeof publishEvent;
}

export interface WorkflowRunReconciler {
  jobsAccepted(jobs: Job[]): Promise<void>;
  /** Event listener. It never throws and defers all work. */
  onStudioEvent: (event: StudioEvent | UnknownStudioEvent) => void;
  recover(recoverableJobs: Job[]): Promise<void>;
  /** Resolves once no reconciliation work is in flight. */
  drain(): Promise<void>;
}

const SETTLED_JOB_EVENT_TYPES = new Set([
  'job.progress',
  'job.completed',
  'job.failed',
  'job.cancelled',
]);
const SETTLED_JOB_STATUSES = new Set<Job['status']>([
  'completed',
  'failed',
  'cancelled',
  'needs_review',
]);

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function readEventJob(event: StudioEvent | UnknownStudioEvent): Job | null {
  if (!SETTLED_JOB_EVENT_TYPES.has(event.type)) return null;
  const job = event.payload as Job | null;
  if (!job || typeof job !== 'object' || typeof job.id !== 'string') return null;
  return SETTLED_JOB_STATUSES.has(job.status) ? job : null;
}

export function createWorkflowRunReconciler({
  extension,
  getJob,
  logger,
  publishEvent,
}: WorkflowRunReconcilerDependencies): WorkflowRunReconciler {
  const inFlight = new Set<Promise<void>>();

  function warn(message: string, jobId?: string) {
    try {
      logger('warn', 'workflow', message, jobId);
    } catch {
      // Logging must not turn a reconciliation failure into a crash.
    }
  }

  function track(work: Promise<void>) {
    const tracked = work.catch((error) => {
      warn(`Workflow run reconciliation failed: ${errorMessage(error)}`);
    });
    inFlight.add(tracked);
    void tracked.finally(() => inFlight.delete(tracked));
    return tracked;
  }

  const lanes = new Map<string, Promise<void>>();

  /**
   * Orders dispatch before settle for one run without letting a slow cold start block every
   * unrelated run of the same participant. A multi-run dispatch takes all of its lanes once.
   */
  function enqueueLanes<T>(jobs: Job[], work: () => Promise<T>) {
    const keys = new Set(jobs.map((job) => JSON.stringify(ownerOf(job))));
    const result = Promise.all([...keys].map((key) => lanes.get(key) ?? Promise.resolve())).then(
      work,
    );
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    for (const key of keys) lanes.set(key, tail);
    void tail.then(() => {
      for (const key of keys) if (lanes.get(key) === tail) lanes.delete(key);
    });
    return result;
  }

  async function settle(eventJob: Job) {
    // Read the stored job: the event may be older than the latest write.
    const job = getJob(eventJob.id);
    if (!job || !SETTLED_JOB_STATUSES.has(job.status)) return;
    const owner = ownerOf(job);
    if (!owner) return;
    let changed: boolean;
    try {
      changed = await enqueueLanes([job], () => extension.settle(job));
    } catch (error) {
      warn(`${owner.recipeId} run could not settle job: ${errorMessage(error)}`, job.id);
      return;
    }
    if (!changed) return;
    const payload: WorkflowRunUpdatedEventPayload = {
      recipeId: owner.recipeId,
      runId: owner.runId,
    };
    publishEvent('workflow-run.updated', payload);
  }

  return {
    jobsAccepted(jobs) {
      const bound = jobs.filter(ownerOf);
      if (!bound.length) return Promise.resolve();
      return track(enqueueLanes(bound, () => extension.recordDispatch(bound)));
    },

    onStudioEvent(event) {
      try {
        const job = readEventJob(event);
        if (!job) return;
        // A compact event may omit the run binding. Only the stored job can name its extension.
        if (job.sourceSpec && !job.sourceSpec.recipeParams?.runId) return;
        // Listeners run inside the publisher's write; settle in a later microtask.
        void track(Promise.resolve().then(() => settle(job)));
      } catch {
        // A malformed event must never reach the publisher.
      }
    },

    recover(recoverableJobs) {
      return track(extension.recover(recoverableJobs.filter(ownerOf)));
    },

    async drain() {
      while (inFlight.size > 0) await Promise.allSettled(inFlight);
    },
  };
}
