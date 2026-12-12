import type { Job, SpriteAtlasRun } from '../../../packages/shared/src';
import { getCatalogImageByJobId } from './catalog';
import { getJob } from './db/jobs';
import type { SpriteAtlasJobLookup, SpriteAtlasService } from './spriteAtlasService';
import type { WorkflowRunParticipant } from './workflowRunReconciler';

export const defaultSpriteAtlasJobLookup: SpriteAtlasJobLookup = {
  getJob: (jobId) => getJob(jobId),
  getCatalogImageByJobId: (jobId) => getCatalogImageByJobId(jobId),
};

export interface SpriteAtlasRunParticipant extends WorkflowRunParticipant {
  /** Settles one run from stored job state. Used at startup and by manual Sync. */
  reconcileRun(runId: string): Promise<SpriteAtlasRun | null>;
}

function readRowTarget(params: Record<string, unknown> | null | undefined) {
  const runId = params?.runId;
  const rowId = params?.rowId;
  return typeof runId === 'string' && runId && typeof rowId === 'string' && rowId
    ? { runId, rowId }
    : null;
}

function groupByRow(jobs: Job[]) {
  const groups = new Map<
    string,
    { runId: string; rowId: string; workspaceId: string; jobs: Job[] }
  >();
  for (const job of jobs) {
    if (Object.hasOwn(job.sourceSpec?.metadata ?? {}, 'extensionRun')) continue;
    const target = readRowTarget(job.sourceSpec?.recipeParams);
    if (!target) continue;
    const key = JSON.stringify([target.runId, target.rowId, job.workspaceId]);
    const group = groups.get(key) ?? { ...target, workspaceId: job.workspaceId, jobs: [] };
    group.jobs.push(job);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Sprite Atlas lane of the workflow run reconciler. */
export function createSpriteAtlasRunParticipant(
  service: SpriteAtlasService,
  lookup: SpriteAtlasJobLookup = defaultSpriteAtlasJobLookup,
  guard: () => Promise<() => boolean> = async () => () => true,
): SpriteAtlasRunParticipant {
  async function reconcileRun(runId: string) {
    return (await service.reconcileRun(runId, lookup))?.run ?? null;
  }

  return {
    recipeId: 'sprite-atlas',

    async validateDispatch(spec, workspaceId) {
      if (!(await guard())())
        return {
          code: 'workflow_in_use',
          message: 'Sprite Atlas has changed owners. Reload the workflow.',
        };
      if (spec.recipeParams?.runItemId !== undefined || spec.recipeParams?.dispatchId !== undefined)
        return {
          code: 'workflow_unavailable',
          message: 'This dispatch belongs to a workflow extension. Reopen the workflow.',
        };
      const target = readRowTarget(spec.recipeParams);
      return target ? service.validateRowDispatch(target.runId, target.rowId, workspaceId) : null;
    },

    async recordDispatch(jobs) {
      if (!(await guard())()) return;
      for (const group of groupByRow(jobs)) {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Rows can share a run file; preserve write and failure order.
        await service.recordRowDispatch(
          group.runId,
          group.rowId,
          group.jobs.map((job) => job.id),
          group.workspaceId,
        );
      }
    },

    async settle(job) {
      if (!(await guard())()) return false;
      const target = readRowTarget(job.sourceSpec?.recipeParams);
      if (!target) return false;
      return service.settleRowJob(target.runId, target.rowId, job, lookup);
    },

    async recover(jobs) {
      if (!(await guard())()) return;
      // A job accepted just before a restart may be missing from its row.
      for (const group of groupByRow(jobs)) {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Read after the previous row write because groups can share a run.
        const run = await service.getRun(group.runId);
        const dispatch = run?.rows.find((row) => row.id === group.rowId)?.dispatch;
        const dispatchedIds = new Set(dispatch?.jobIds);
        const missing = group.jobs.filter(
          (job) =>
            !dispatch || (!dispatchedIds.has(job.id) && job.createdAt > dispatch.dispatchedAt),
        );
        if (missing.length > 0) {
          await service.recordRowDispatch(
            group.runId,
            group.rowId,
            missing.map((job) => job.id),
            group.workspaceId,
          );
        }
      }
      for (const run of await service.listRuns()) {
        const awaiting = run.rows.some(
          (row) => row.dispatch && (row.status === 'generating' || row.status === 'blocked'),
        );
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Import row images one run at a time to bound native decoding memory.
        if (awaiting) await reconcileRun(run.id);
      }
    },

    reconcileRun,
  };
}
