import { describe, expect, it, vi } from 'vitest';

import { createGenerationTaskSpec, type Job } from '../../../packages/shared/src';
import { publishEvent as publishStudioEvent, subscribeEvents } from './events';
import { createWorkflowRunReconciler, type WorkflowRunParticipant } from './workflowRunReconciler';
import { createPersistentJobIntake } from './persistentJobIntake';
import { checkExtensionWorkflowIntake } from './extensions/host/workflowIntake';
import { createExtensionRuns } from './extensions/host/workflowRuns';
import type { ExtensionSupervisor } from './extensions/host/supervisor';

const POSTER = 'example.fixture-workflow/poster';
const SKETCH = 'example.fixture-workflow/sketch';

function createJob(
  overrides: Partial<Job> & { recipeId?: string | null; runId?: string; bound?: boolean } = {},
): Job {
  const { recipeId = POSTER, runId = 'run-1', bound = true, ...jobOverrides } = overrides;
  return {
    id: 'job-1',
    workspaceId: 'default',
    kind: 'image_generate',
    providerId: 'chatgpt',
    sourceSpec: createGenerationTaskSpec({
      id: 'spec-1',
      task: 'image_generate',
      prompt: 'draw',
      recipeId,
      recipeParams: { runId },
      metadata: bound
        ? {
            extensionRun: {
              extensionId: 'example.fixture-workflow',
              ownerKey: 'owner-1',
              runId,
              recipeId,
              workspaceId: 'default',
            },
          }
        : {},
    }),
    status: 'completed',
    execution: null,
    originalPrompt: 'draw',
    expandedPrompt: null,
    finalPromptUsed: 'draw',
    error: null,
    createdAt: '2026-10-02T00:00:00.000Z',
    updatedAt: '2026-10-02T00:00:00.000Z',
    completedAt: null,
    ...jobOverrides,
  };
}

function createParticipant() {
  return {
    recipeId: 'extension',
    recordDispatch: vi.fn(async (_jobs: Job[]) => {}),
    settle: vi.fn(async (_job: Job) => true),
    recover: vi.fn(async (_jobs: Job[]) => {}),
  } satisfies WorkflowRunParticipant;
}

function jobEvent(type: string, job: Job | null) {
  return { type, payload: job, createdAt: '2026-10-02T00:00:00.000Z' };
}

function setup(extension: WorkflowRunParticipant, storedJobs: Job[] = [createJob()]) {
  const publishEvent = vi.fn();
  const logger = vi.fn();
  const reconciler = createWorkflowRunReconciler({
    extension,
    getJob: (jobId) => storedJobs.find((job) => job.id === jobId) ?? null,
    logger,
    publishEvent,
  });
  return { reconciler, publishEvent, logger };
}

describe('workflowRunReconciler', () => {
  it('dispatches and recovers only jobs with matching installation bindings', async () => {
    const extension = createParticipant();
    const { reconciler } = setup(extension);
    const poster = createJob({ id: 'poster-job', status: 'queued' });
    const sketch = createJob({ id: 'sketch-job', status: 'queued', recipeId: SKETCH });
    const legacy = createJob({ id: 'old-job', status: 'queued', bound: false });
    const wrong = createJob({ id: 'wrong-job', workspaceId: 'other' });

    await reconciler.jobsAccepted([poster, legacy, sketch, wrong]);
    await reconciler.recover([sketch, legacy, wrong]);

    expect(extension.recordDispatch).toHaveBeenCalledWith([poster, sketch]);
    expect(extension.recover).toHaveBeenCalledWith([sketch]);
  });

  it('settles only bound terminal jobs, from their stored state', async () => {
    const extension = createParticipant();
    const stored = createJob({ id: 'job-1', status: 'failed', error: 'stored' });
    const statuses = ['completed', 'failed', 'cancelled', 'needs_review', 'queued'] as const;
    const jobs = statuses.map((status) => createJob({ id: `job-${status}`, status }));
    const legacy = createJob({ id: 'old', bound: false });
    const { reconciler } = setup(extension, [stored, legacy, ...jobs]);

    reconciler.onStudioEvent(jobEvent('job.running', createJob({ status: 'running' })));
    reconciler.onStudioEvent(jobEvent('job.progress', createJob({ status: 'running' })));
    reconciler.onStudioEvent(jobEvent('job.created', createJob({ status: 'queued' })));
    reconciler.onStudioEvent(jobEvent('job.completed', createJob({ id: 'missing' })));
    reconciler.onStudioEvent(jobEvent('job.completed', createJob({ id: legacy.id })));
    for (const job of jobs) reconciler.onStudioEvent(jobEvent('job.progress', job));
    reconciler.onStudioEvent(jobEvent('job.completed', createJob({ id: 'job-queued' })));
    reconciler.onStudioEvent(jobEvent('job.failed', createJob({ status: 'failed' })));
    expect(extension.settle).not.toHaveBeenCalled();
    await reconciler.drain();

    expect(extension.settle.mock.calls.map(([job]) => `${job.id}:${job.status}`)).toEqual([
      'job-completed:completed',
      'job-failed:failed',
      'job-cancelled:cancelled',
      'job-needs_review:needs_review',
      'job-1:failed',
    ]);
    expect(extension.settle).toHaveBeenLastCalledWith(stored);
  });

  it('publishes a run update only when settling changed the run', async () => {
    const extension = createParticipant();
    extension.settle.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const jobs = [createJob(), createJob({ id: 'job-2', recipeId: SKETCH })];
    const { reconciler, publishEvent } = setup(extension, jobs);
    for (const job of jobs) reconciler.onStudioEvent(jobEvent('job.completed', job));
    await reconciler.drain();

    expect(publishEvent).toHaveBeenCalledTimes(1);
    expect(publishEvent).toHaveBeenCalledWith('workflow-run.updated', {
      recipeId: POSTER,
      runId: 'run-1',
    });
  });

  it('never throws into the publisher and logs failed participant work', async () => {
    const extension = createParticipant();
    extension.settle.mockRejectedValueOnce(new Error('run file locked'));
    extension.recordDispatch.mockRejectedValueOnce(new Error('run file missing'));
    const { reconciler, logger } = setup(extension);
    const unsubscribe = subscribeEvents(reconciler.onStudioEvent);
    try {
      expect(() => publishStudioEvent('job.completed', createJob())).not.toThrow();
      expect(() => publishStudioEvent('job.failed', null)).not.toThrow();
      expect(() => publishStudioEvent('job.failed', { status: 'failed' })).not.toThrow();
      await expect(reconciler.jobsAccepted([createJob({ status: 'queued' })])).resolves.toBe(
        undefined,
      );
      await reconciler.drain();
    } finally {
      unsubscribe();
    }

    expect(extension.settle).toHaveBeenCalledTimes(1);
    expect(logger).toHaveBeenCalledWith(
      'warn',
      'workflow',
      expect.stringContaining('run file locked'),
      'job-1',
    );
    expect(logger).toHaveBeenCalledWith(
      'warn',
      'workflow',
      expect.stringContaining('run file missing'),
      undefined,
    );
  });

  it('drain waits for settles that start while it is waiting', async () => {
    let release!: () => void;
    const extension = createParticipant();
    extension.settle.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          release = () => resolve(false);
        }),
    );
    const { reconciler } = setup(extension, [
      createJob(),
      createJob({ id: 'job-2', status: 'failed' }),
    ]);
    let drained = false;

    reconciler.onStudioEvent(jobEvent('job.completed', createJob()));
    const drain = reconciler.drain().then(() => {
      drained = true;
    });
    await vi.waitFor(() => expect(extension.settle).toHaveBeenCalledTimes(1));
    reconciler.onStudioEvent(jobEvent('job.failed', createJob({ id: 'job-2', status: 'failed' })));
    release();
    await drain;

    expect(drained).toBe(true);
    expect(extension.settle).toHaveBeenCalledTimes(2);
  });

  it('serializes a settle behind recording participant dispatch', async () => {
    let release!: () => void;
    const extension = createParticipant();
    extension.recordDispatch.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const { reconciler } = setup(extension);
    const job = createJob({ status: 'queued' });

    const accepted = reconciler.jobsAccepted([job]);
    await vi.waitFor(() => expect(extension.recordDispatch).toHaveBeenCalledTimes(1));
    reconciler.onStudioEvent(jobEvent('job.completed', createJob({ status: 'completed' })));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(extension.settle).not.toHaveBeenCalled();
    release();
    await accepted;
    await reconciler.drain();
    expect(extension.settle).toHaveBeenCalledTimes(1);
  });

  it('does not block the settle of another run behind a slow dispatch', async () => {
    let release!: () => void;
    const extension = createParticipant();
    extension.recordDispatch.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const slow = createJob({ id: 'job-slow', runId: 'run-slow', status: 'queued' });
    const fast = createJob({ id: 'job-fast', runId: 'run-fast', status: 'completed' });

    const { reconciler } = setup(extension, [slow, fast]);
    const accepted = reconciler.jobsAccepted([slow]);
    await vi.waitFor(() => expect(extension.recordDispatch).toHaveBeenCalledTimes(1));
    reconciler.onStudioEvent(jobEvent('job.completed', fast));

    await vi.waitFor(() => expect(extension.settle).toHaveBeenCalledWith(fast));
    release();
    await accepted;
    await reconciler.drain();
  });

  it('does not keep an extension child awake for an already terminal job', async () => {
    const setRunJobActive = vi.fn();
    const runCallback = vi.fn(async () => true);
    const supervisor = {
      setRunJobActive,
      runCallback,
    } as unknown as ExtensionSupervisor;
    let enabled = true;
    const runs = createExtensionRuns(async () => ({
      ownerKey: 'owner-1',
      supervisor,
      isCurrent: () => enabled,
    }));
    const job = createJob({ status: 'completed' });
    const reconciler = createWorkflowRunReconciler({
      extension: runs.participant,
      getJob: () => job,
      logger: vi.fn(),
      publishEvent: vi.fn(),
    });
    await reconciler.jobsAccepted([job]);

    expect(setRunJobActive).not.toHaveBeenCalledWith(job.id, true);
    expect(runCallback).toHaveBeenCalledWith(POSTER, {
      method: 'onJobsAccepted',
      input: [expect.objectContaining({ id: job.id, status: 'completed' })],
    });

    const compact = jobEvent('job.completed', { ...job, sourceSpec: null });
    enabled = false;
    reconciler.onStudioEvent(compact);
    await reconciler.drain();
    expect(runCallback).toHaveBeenCalledTimes(1);
    enabled = true;
    reconciler.onStudioEvent(compact);
    await reconciler.drain();
    expect(runCallback).toHaveBeenLastCalledWith(POSTER, {
      method: 'onJobSettled',
      input: expect.objectContaining({ id: job.id, status: 'completed' }),
    });
  });

  it('rejects new jobs without an owner but keeps stored specs retryable outside runs', async () => {
    const host = { findWorkflow: async () => null, workflowSchema: async () => null };
    const job = createJob({ status: 'failed', bound: false });
    const spec = job.sourceSpec!;
    expect(await checkExtensionWorkflowIntake(host, spec)).toMatchObject({
      issue: { code: 'workflow_unavailable' },
    });
    expect(await checkExtensionWorkflowIntake(host, { ...spec, recipeId: null })).toBeNull();

    const intake = createPersistentJobIntake({
      createJobId: () => job.id,
      createJob: vi.fn(),
      updateJobFinalPrompt: vi.fn(),
      processReferences: vi.fn(),
      hydrateSourceSpecAssetPaths: vi.fn(),
      readLibraryDir: vi.fn(),
      resolveProviderExecutionBlocker: vi.fn(),
      isReferenceProcessingError: (_error): _error is never => false,
      publishEvent: vi.fn(),
      logJobCreated: vi.fn(),
      enqueueJob: vi.fn(),
    });
    expect(
      await intake.prepareJob({ kind: 'dry_run', prompt: spec.prompt, sourceSpec: spec }),
    ).toMatchObject({
      ok: false,
      error: { status: 400, body: { code: 'workflow_unavailable' } },
    });
    const standalone = { ...job, sourceSpec: { ...spec, recipeParams: {} } };
    expect((await intake.prepareRetry([standalone]))()).toBe(true);
    expect((await intake.prepareRetry([standalone, job]))()).toBe(false);
  });
});
