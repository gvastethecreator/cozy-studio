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
  overrides: Partial<Job> & { recipeId?: string | null; runId?: string } = {},
): Job {
  const { recipeId = POSTER, runId = 'run-1', ...jobOverrides } = overrides;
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

function createParticipant(recipeId: string, settled = true) {
  return {
    recipeId,
    recordDispatch: vi.fn(async (_jobs: Job[]) => {}),
    settle: vi.fn(async (_job: Job) => settled),
    recover: vi.fn(async (_jobs: Job[]) => {}),
  } satisfies WorkflowRunParticipant;
}

function jobEvent(type: string, job: Job | null) {
  return { type, payload: job, createdAt: '2026-10-02T00:00:00.000Z' };
}

function setup(participants: WorkflowRunParticipant[], storedJobs: Job[] = []) {
  const publishEvent = vi.fn();
  const logger = vi.fn();
  const reconciler = createWorkflowRunReconciler({
    participants,
    getJob: (jobId) => storedJobs.find((job) => job.id === jobId) ?? null,
    logger,
    publishEvent,
  });
  return { reconciler, publishEvent, logger };
}

describe('workflowRunReconciler', () => {
  it('routes jobs to the participant of their recipe and ignores other recipes', async () => {
    const sprite = createParticipant(POSTER);
    const animation = createParticipant(SKETCH);
    const { reconciler } = setup([sprite, animation]);
    const spriteJob = createJob({ id: 'sprite-job', status: 'queued' });
    const animationJob = createJob({
      id: 'animation-job',
      status: 'queued',
      recipeId: SKETCH,
    });
    const plainJob = createJob({ id: 'plain-job', status: 'queued', recipeId: null });

    await reconciler.jobsAccepted([spriteJob, animationJob, plainJob]);
    await reconciler.recover([animationJob, plainJob]);

    expect(sprite.recordDispatch).toHaveBeenCalledWith([spriteJob]);
    expect(animation.recordDispatch).toHaveBeenCalledWith([animationJob]);
    expect(sprite.recover).toHaveBeenCalledWith([]);
    expect(animation.recover).toHaveBeenCalledWith([animationJob]);
  });

  it('settles only terminal and requeued jobs, from their stored state', async () => {
    const sprite = createParticipant(POSTER, false);
    const stored = createJob({ id: 'job-1', status: 'failed', error: 'stored' });
    const { reconciler } = setup([sprite], [stored]);

    reconciler.onStudioEvent(jobEvent('job.running', createJob({ status: 'running' })));
    reconciler.onStudioEvent(jobEvent('job.progress', createJob({ status: 'running' })));
    reconciler.onStudioEvent(jobEvent('job.created', createJob({ status: 'queued' })));
    reconciler.onStudioEvent(
      jobEvent('job.completed', createJob({ recipeId: 'example.unrelated/plain' })),
    );
    for (const status of ['completed', 'failed', 'cancelled', 'needs_review', 'queued'] as const) {
      reconciler.onStudioEvent(
        jobEvent('job.progress', createJob({ id: `job-${status}`, status })),
      );
    }
    reconciler.onStudioEvent(jobEvent('job.failed', createJob({ status: 'failed' })));
    expect(sprite.settle).not.toHaveBeenCalled();
    await reconciler.drain();

    expect(sprite.settle.mock.calls.map(([job]) => `${job.id}:${job.status}`)).toEqual([
      'job-completed:completed',
      'job-failed:failed',
      'job-cancelled:cancelled',
      'job-needs_review:needs_review',
      'job-queued:queued',
      'job-1:failed',
    ]);
    expect(sprite.settle).toHaveBeenLastCalledWith(stored);
  });

  it('publishes a run update only when settling changed the run', async () => {
    const changed = createParticipant(POSTER, true);
    const unchanged = createParticipant(SKETCH, false);
    const { reconciler, publishEvent } = setup([changed, unchanged]);

    reconciler.onStudioEvent(jobEvent('job.completed', createJob()));
    reconciler.onStudioEvent(
      jobEvent('job.completed', createJob({ id: 'job-2', recipeId: SKETCH })),
    );
    await reconciler.drain();

    expect(publishEvent).toHaveBeenCalledTimes(1);
    expect(publishEvent).toHaveBeenCalledWith('workflow-run.updated', {
      recipeId: POSTER,
      runId: 'run-1',
    });
  });

  it('never throws into the publisher and logs failed participant work', async () => {
    const sprite = createParticipant(POSTER);
    sprite.settle.mockRejectedValueOnce(new Error('run file locked'));
    sprite.recordDispatch.mockRejectedValueOnce(new Error('run file missing'));
    const { reconciler, logger } = setup([sprite]);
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

    expect(sprite.settle).toHaveBeenCalledTimes(1);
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
    const sprite = createParticipant(POSTER);
    sprite.settle.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          release = () => resolve(false);
        }),
    );
    const { reconciler } = setup([sprite]);
    let drained = false;

    reconciler.onStudioEvent(jobEvent('job.completed', createJob()));
    const drain = reconciler.drain().then(() => {
      drained = true;
    });
    await vi.waitFor(() => expect(sprite.settle).toHaveBeenCalledTimes(1));
    reconciler.onStudioEvent(jobEvent('job.failed', createJob({ id: 'job-2', status: 'failed' })));
    release();
    await drain;

    expect(drained).toBe(true);
    expect(sprite.settle).toHaveBeenCalledTimes(2);
  });

  it('serializes a settle behind recording participant dispatch', async () => {
    let release!: () => void;
    const sprite = createParticipant(POSTER);
    sprite.recordDispatch.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const { reconciler } = setup([sprite]);
    const job = createJob({ status: 'queued' });

    const accepted = reconciler.jobsAccepted([job]);
    await vi.waitFor(() => expect(sprite.recordDispatch).toHaveBeenCalledTimes(1));
    reconciler.onStudioEvent(jobEvent('job.completed', createJob({ status: 'completed' })));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(sprite.settle).not.toHaveBeenCalled();
    release();
    await accepted;
    await reconciler.drain();
    expect(sprite.settle).toHaveBeenCalledTimes(1);
  });

  it('does not block the settle of another run behind a slow dispatch', async () => {
    let release!: () => void;
    const sprite = createParticipant(POSTER);
    sprite.recordDispatch.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const { reconciler } = setup([sprite]);
    const slow = createJob({ id: 'job-slow', runId: 'run-slow', status: 'queued' });
    const fast = createJob({ id: 'job-fast', runId: 'run-fast', status: 'completed' });

    const accepted = reconciler.jobsAccepted([slow]);
    await vi.waitFor(() => expect(sprite.recordDispatch).toHaveBeenCalledTimes(1));
    reconciler.onStudioEvent(jobEvent('job.completed', fast));

    await vi.waitFor(() => expect(sprite.settle).toHaveBeenCalledWith(fast));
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
    job.sourceSpec!.metadata = {
      extensionRun: {
        extensionId: 'example.fixture-workflow',
        ownerKey: 'owner-1',
        runId: 'run-1',
        recipeId: POSTER,
        workspaceId: 'default',
      },
    };

    const reconciler = createWorkflowRunReconciler({
      participants: [],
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
    const job = createJob({ status: 'failed' });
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
