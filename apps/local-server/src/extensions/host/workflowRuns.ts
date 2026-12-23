import type { GenerationTaskSpec, Job } from '../../../../../packages/shared/src';
import type {
  ExtensionRunJob,
  ExtensionRunScope,
} from '../../../../../packages/shared/src/extensionApi/api';
import type { WorkflowRunParticipant } from '../../workflowRunReconciler';
import type { ExtensionSupervisor } from './supervisor';

/** Only Studio writes this binding, after the workflow accepts the dispatch. */
export interface RunOwner extends ExtensionRunScope {
  extensionId: string;
  ownerKey: string;
}

export type RunJobList = (
  owner: RunOwner,
  after?: string,
) => { jobs: ExtensionRunJob[]; next: string | null };

export interface RunApproval {
  singleDispatch?: true;
  owner: RunOwner;
  isCurrent: () => boolean;
}

type ActiveRun = {
  ownerKey: string;
  supervisor: ExtensionSupervisor;
  isCurrent: () => boolean;
};

export function validRunId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id);
}

/** Same bounded projection for live callbacks and a later recovery page. */
export function runHandoff(params?: Record<string, unknown> | null) {
  const { runItemId, dispatchId, correctionMode } = params ?? {};
  return {
    ...(validRunId(runItemId) && { runItemId }),
    ...(validRunId(dispatchId) && { dispatchId }),
    ...(typeof correctionMode === 'boolean' && { correctionMode }),
  };
}

/** A copied run folder is data only. Job authority requires the original installation binding. */
export function ownerOf(job: Job): RunOwner | null {
  const spec = job.sourceSpec;
  const value = spec?.metadata?.extensionRun;
  if (!value || typeof value !== 'object') return null;
  const owner = value as Partial<RunOwner>;
  if (
    !owner.extensionId ||
    typeof owner.extensionId !== 'string' ||
    !owner.ownerKey ||
    typeof owner.ownerKey !== 'string' ||
    !validRunId(owner.runId) ||
    owner.runId !== spec?.recipeParams?.runId ||
    !owner.recipeId ||
    owner.recipeId !== spec.recipeId ||
    owner.workspaceId !== job.workspaceId
  )
    return null;
  return {
    extensionId: owner.extensionId,
    ownerKey: owner.ownerKey,
    runId: owner.runId,
    recipeId: owner.recipeId,
    workspaceId: job.workspaceId,
  };
}

function project(job: Job, { workspaceId, recipeId, runId }: RunOwner): ExtensionRunJob {
  return {
    id: job.id,
    attempt: job.attempt ?? 1,
    error: job.error?.slice(0, 500) ?? null,
    workspaceId,
    recipeId,
    runId,
    status: job.status,
    providerId: job.providerId,
    catalogId: job.finalization?.catalogId ?? null,
    ...runHandoff(job.sourceSpec?.recipeParams),
  };
}

function keepsSupervisorAwake(status: Job['status']) {
  return status === 'queued' || status === 'running';
}

export function createExtensionRuns(
  resolve: (extensionId: string, recipeId: string) => Promise<ActiveRun | null>,
) {
  /** The child that each unfinished job keeps awake, also after its owner lost access. */
  const held = new Map<string, ExtensionSupervisor>();
  function hold(jobId: string, supervisor?: ExtensionSupervisor) {
    held.get(jobId)?.setRunJobActive(jobId, false);
    held.delete(jobId);
    if (!supervisor) return;
    held.set(jobId, supervisor);
    supervisor.setRunJobActive(jobId, true);
  }

  async function current(owner: RunOwner) {
    const active = await resolve(owner.extensionId, owner.recipeId);
    return active?.ownerKey === owner.ownerKey && active.isCurrent() ? active : null;
  }

  async function validate(extensionId: string, spec: GenerationTaskSpec, workspaceId: string) {
    const { recipeId, recipeParams: params } = spec;
    const runId = params?.runId;
    if (!recipeId || !workspaceId || !params || !validRunId(runId))
      return 'This workflow needs a valid run id.';
    const active = await resolve(extensionId, recipeId);
    if (!active?.isCurrent()) return 'The workflow is no longer enabled.';
    const scope = { recipeId, workspaceId, runId };
    const reply = await active.supervisor.runCallback(recipeId, {
      method: 'validateDispatch',
      input: { ...scope, task: spec.task, providerId: spec.providerId, params },
    });
    // A disable or reinstall can invalidate the binding while the child checks the dispatch.
    if (!active.isCurrent()) return 'The workflow is no longer enabled.';
    if (reply !== null)
      return typeof reply === 'string' && reply.trim() && reply.length <= 500
        ? reply
        : 'This workflow refused the dispatch.';
    const owner = { ...scope, extensionId, ownerKey: active.ownerKey };
    return { owner, isCurrent: active.isCurrent };
  }

  async function recordDispatch(jobs: Job[]) {
    const groups = new Map<string, { owner: RunOwner; jobs: ExtensionRunJob[] }>();
    for (const job of jobs) {
      const owner = ownerOf(job);
      if (!owner) continue;
      const key = JSON.stringify(owner);
      const group = groups.get(key) ?? { owner, jobs: [] };
      group.jobs.push(project(job, owner));
      groups.set(key, group);
    }
    // A disabled owner receives no callbacks. It can reconcile through jobs.list on its next start.
    await Promise.all(
      [...groups.values()].map(async ({ owner, jobs }) => {
        const active = await current(owner);
        if (!active) return;
        for (const job of jobs) {
          if (keepsSupervisorAwake(job.status)) hold(job.id, active.supervisor);
        }
        await active.supervisor.runCallback(owner.recipeId, {
          method: 'onJobsAccepted',
          input: jobs,
        });
      }),
    );
  }
  const participant: WorkflowRunParticipant = {
    recipeId: 'extension',
    recordDispatch,
    recover: recordDispatch,
    async settle(job) {
      const owner = ownerOf(job);
      if (!owner) return false;
      if (job.status !== 'queued') hold(job.id);
      const active = await current(owner);
      if (!active) return false;
      if (job.status === 'queued') hold(job.id, active.supervisor);
      const result = await active.supervisor.runCallback(owner.recipeId, {
        method: 'onJobSettled',
        input: project(job, owner),
      });
      return active.isCurrent() && result === true;
    },
  };
  return {
    validate,
    async operate(
      extensionId: string,
      recipeId: string,
      input: import('../../../../../packages/shared/src/extensionApi').RunOperation,
    ) {
      const active = await resolve(extensionId, recipeId);
      if (!active?.isCurrent()) throw new Error('Workflow unavailable.');
      const reply = await active.supervisor.runCallback(recipeId, { method: 'operate', input });
      if (!active.isCurrent()) throw new Error('Workflow changed. Plan again.');
      return reply;
    },
    participant,
    retryGuard: async (job: Job) => {
      const owner = ownerOf(job);
      return owner ? (await current(owner))?.isCurrent : undefined;
    },
  };
}
