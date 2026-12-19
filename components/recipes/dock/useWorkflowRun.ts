import { readableJobError } from '../../../lib/studioJobRetry';
// Follows the images of one press of the main button: how many are done, what failed and how to
// stop the rest. The normal job pipeline does the work; this only reads the batch.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useGenerationRun } from '../../../contexts/GenerationContext';
import { confirmJobCancel } from '../../../lib/jobCancelConfirmation';
import type { Job } from '../../../packages/shared/src/types';
import {
  cancelStudioJob,
  getStudioJobBatch,
  getStudioJobBatchSummary,
} from '../../../services/studio-api/jobs';

const POLL_MS = 700;

export interface WorkflowRun {
  phase: 'running' | 'stopping' | 'done' | 'failed' | 'review' | 'stopped';
  total: number;
  done: number;
  failed: number;
  /** The provider may have made and charged these, so they are never asked for again on their own. */
  review: number;
  /** Why it failed, in the provider's words. */
  message: string | null;
}

interface TrackedRun extends WorkflowRun {
  batchId: string | null;
  jobs: string[];
  // Character Lab submits one independent batch per action.
  batches: Map<string, string | undefined>;
  failedActions: string[];
}

const isActive = (run: WorkflowRun | null) => run?.phase === 'running' || run?.phase === 'stopping';

export function useWorkflowRun(title: string) {
  const { isGenerating, generationFailure } = useGenerationRun();
  const [run, setRun] = useState<TrackedRun | null>(null);
  const batches = run?.batches;
  const hasJobs = Boolean(batches?.size);
  const total = run?.total ?? 0;
  const active = isActive(run);

  const begin = useCallback((total: number) => {
    setRun({
      phase: 'running',
      total,
      done: 0,
      failed: 0,
      review: 0,
      message: null,
      batchId: null,
      jobs: [],
      batches: new Map(),
      failedActions: [],
    });
  }, []);
  const onJobCreated = useCallback((job: Job, actionId?: string) => {
    setRun((current) => {
      if (!current || !job.batchId) return current;
      const next = new Map(current.batches);
      next.set(job.batchId, actionId);
      return { ...current, batches: next, batchId: job.batchId, jobs: [...current.jobs, job.id] };
    });
  }, []);

  useEffect(() => {
    if (!batches?.size || !active) return;
    let closed = false;
    let timer = 0;
    const read = async () => {
      try {
        const summaries = await Promise.all(
          [...batches.keys()].map(async (id) => ({
            ...(await getStudioJobBatchSummary(id)),
            id,
          })),
        );
        if (closed) return;
        const failedBatches = summaries.filter(({ counts }) => counts.failed);
        const failedId = failedBatches[0]?.id;
        const failedActions = failedBatches.flatMap(({ id }) => batches.get(id) ?? []);
        const done = summaries.reduce((n, s) => n + s.counts.completed, 0);
        const failed = summaries.reduce((n, s) => n + s.counts.failed, 0);
        const review = summaries.reduce((n, s) => n + s.counts.needs_review, 0);
        const cancelled = summaries.reduce((n, s) => n + s.counts.cancelled, 0);
        // An early batch may finish before a later action has a job ID.
        const finished =
          summaries.every(({ status }) => status !== 'queued' && status !== 'running') &&
          (!isGenerating || done + failed + review + cancelled >= total);
        const failedJob =
          finished && failedId
            ? (await getStudioJobBatch(failedId)).jobs.find(
                (job) => job.status === 'failed' && job.error,
              )
            : null;
        if (closed) return;
        setRun((current) =>
          current?.batches === batches
            ? {
                ...current,
                done,
                failed,
                review,
                failedActions,
                batchId: failedId ?? current.batchId,
                message: failedJob ? readableJobError(failedJob) : null,
                phase: !finished
                  ? current.phase
                  : failed
                    ? 'failed'
                    : review
                      ? 'review'
                      : cancelled || done < total
                        ? 'stopped'
                        : 'done',
              }
            : current,
        );
        if (!finished) timer = window.setTimeout(() => void read(), POLL_MS);
      } catch {
        // The server may restart during a run; the pipeline reports a lost job on its own.
        if (!closed) timer = window.setTimeout(() => void read(), POLL_MS * 2);
      }
    };
    void read();
    return () => {
      closed = true;
      window.clearTimeout(timer);
    };
  }, [active, batches, total, isGenerating]);

  // A run that ends before it has jobs was refused or the person said no to its cost.
  const wasGenerating = useRef(false);
  useEffect(() => {
    if (wasGenerating.current && !isGenerating && active && !hasJobs) {
      setRun((current) =>
        current && generationFailure
          ? {
              ...current,
              phase: 'failed',
              failed: current.total,
              message: generationFailure.message,
            }
          : null,
      );
    }
    wasGenerating.current = isGenerating;
  }, [active, hasJobs, generationFailure, isGenerating]);

  const jobs = run?.jobs;
  const stop = useCallback(async () => {
    if (!batches?.size || !jobs) return;
    const summaries = await Promise.all(
      [...batches.keys()].map((id) => getStudioJobBatchSummary(id)),
    );
    // A provider may already be working on a running job, so ask first, like Activity does.
    if (summaries.some((s) => s.counts.running) && !(await confirmJobCancel({ prompt: title })))
      return;
    setRun((current) => (current ? { ...current, phase: 'stopping' } : current));
    // A finished job refuses the cancel and keeps its image.
    await Promise.allSettled(jobs.map((id) => cancelStudioJob(id)));
  }, [batches, jobs, title]);

  // A request that was refused at once never starts the pipeline.
  const running = active && (isGenerating || hasJobs);
  return {
    run: active && !running ? null : run,
    running,
    /** Another run of the pipeline, started elsewhere. */
    busyElsewhere: isGenerating && !running,
    canStop:
      hasJobs &&
      (!run?.batchId || !batches?.get(run.batchId) || batches.size === total) &&
      run?.phase === 'running',
    begin,
    onJobCreated,
    stop,
    clear: useCallback(() => setRun((current) => (isActive(current) ? current : null)), []),
  };
}
