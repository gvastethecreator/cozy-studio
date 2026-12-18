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
}

const isActive = (run: WorkflowRun | null) => run?.phase === 'running' || run?.phase === 'stopping';

export function useWorkflowRun(title: string) {
  const { isGenerating, generationFailure } = useGenerationRun();
  const [run, setRun] = useState<TrackedRun | null>(null);
  const batchId = run?.batchId ?? null;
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
    });
  }, []);
  const onJobCreated = useCallback((job: Job) => {
    setRun((current) =>
      current
        ? { ...current, batchId: job.batchId ?? current.batchId, jobs: [...current.jobs, job.id] }
        : current,
    );
  }, []);

  useEffect(() => {
    if (!batchId || !active) return;
    let closed = false;
    let timer = 0;
    const read = async () => {
      try {
        const { counts, status } = await getStudioJobBatchSummary(batchId);
        if (closed) return;
        const { failed, needs_review: review } = counts;
        const finished = status !== 'queued' && status !== 'running';
        const failedJob =
          finished && failed
            ? (await getStudioJobBatch(batchId)).jobs.find(
                (job) => job.status === 'failed' && job.error,
              )
            : null;
        const message = failedJob ? readableJobError(failedJob) : null;
        if (closed) return;
        setRun((current) =>
          current?.batchId === batchId
            ? {
                ...current,
                done: counts.completed,
                failed,
                review,
                message,
                phase: !finished
                  ? current.phase
                  : failed
                    ? 'failed'
                    : review
                      ? 'review'
                      : counts.cancelled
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
  }, [active, batchId]);

  // A run that ends before it has jobs was refused or the person said no to its cost.
  const wasGenerating = useRef(false);
  useEffect(() => {
    if (wasGenerating.current && !isGenerating && active && !batchId) {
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
  }, [active, batchId, generationFailure, isGenerating]);

  const jobs = run?.jobs;
  const stop = useCallback(async () => {
    if (!batchId || !jobs) return;
    const { counts } = await getStudioJobBatchSummary(batchId);
    // A provider may already be working on a running job, so ask first, like Activity does.
    if (counts.running && !(await confirmJobCancel({ prompt: title }))) return;
    setRun((current) => (current ? { ...current, phase: 'stopping' } : current));
    // A finished job refuses the cancel and keeps its image.
    await Promise.allSettled(jobs.map((id) => cancelStudioJob(id)));
  }, [batchId, jobs, title]);

  // A request that was refused at once never starts the pipeline.
  const running = active && (isGenerating || Boolean(batchId));
  return {
    run: active && !running ? null : run,
    running,
    /** Another run of the pipeline, started elsewhere. */
    busyElsewhere: isGenerating && !running,
    canStop: Boolean(batchId) && run?.phase === 'running',
    begin,
    onJobCreated,
    stop,
    clear: useCallback(() => setRun((current) => (isActive(current) ? current : null)), []),
  };
}
