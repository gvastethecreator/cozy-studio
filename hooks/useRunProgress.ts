import { useMemo, useState } from 'react';
import { requestFailureReason } from '../components/activity/activityRequests';
import { t } from '../lib/i18n';
import type { ShellActivityJob } from '../lib/shellActivityJob';
import type { ImageGenerationConfig } from '../types';
import type { ActiveGenerationRun } from './useGenerationPipeline';

type JobStatus = ShellActivityJob['status'];

/** The newest run of Create, one place for each image. */
export interface RunProgress {
  id: number;
  batchId: string | null;
  workspaceId: string;
  jobIds: readonly string[];
  /** One for each image that was asked for, in the order of `jobIds`. */
  statuses: readonly JobStatus[];
  /** Images that are made. */
  done: number;
  failed: number;
  /** Every reason why images failed, or null when nobody gave one. */
  failureReason: string | null;
  /** An image still waits or runs, also after a retry of what failed. */
  isActive: boolean;
  aspectRatio: ImageGenerationConfig['aspectRatio'];
}

/** Follows the newest run through its jobs. After it ends it stays, so a retry shows up again. */
export function useRunProgress(
  activeRun: ActiveGenerationRun | null,
  jobs: readonly ShellActivityJob[],
): RunProgress | null {
  const [run, setRun] = useState(activeRun);
  if (activeRun && activeRun !== run) setRun(activeRun);
  const ended = !activeRun;
  const statuses = run?.jobIds
    .map((id) => jobs.find((job) => job.id === id)?.status ?? (ended ? 'completed' : 'queued'))
    .join();
  const failureReason =
    requestFailureReason(
      jobs.filter((job) => job.status === 'failed' && run?.jobIds.includes(job.id)),
    )?.full ?? null;
  return useMemo(() => {
    // A run that ended without jobs was refused, or the user said no to its cost.
    if (!run || (ended && !run.jobIds.length)) return null;
    const list = statuses
      ? (statuses.split(',') as JobStatus[])
      : Array.from({ length: run.config.batchCount || 1 }, (): JobStatus => 'queued');
    return {
      id: run.id,
      batchId: run.batchId,
      workspaceId: run.workspaceId,
      jobIds: run.jobIds,
      statuses: list,
      done: list.filter((status) => status === 'completed').length,
      failed: list.filter((status) => status === 'failed').length,
      failureReason,
      isActive: !ended || list.some((status) => status === 'queued' || status === 'running'),
      aspectRatio: run.config.aspectRatio,
    };
  }, [run, ended, statuses, failureReason]);
}

/** One line for Create: how many images of the run are made. */
export function runProgressText({ statuses, done }: RunProgress) {
  if (done === 0 && !statuses.includes('running')) return t('create.run.waiting');
  if (statuses.length === 1) return t('create.run.one');
  return t('create.run.progress', { done, count: statuses.length });
}
