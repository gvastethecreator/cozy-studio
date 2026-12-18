import { describe, expect, it, vi } from 'vitest';

import { createGenerationTaskSpec, type Job } from '../../../packages/shared/src';
import { publishEvent as publishStudioEvent, subscribeEvents } from './events';
import { createWorkflowRunReconciler, type WorkflowRunParticipant } from './workflowRunReconciler';
import { createExtensionRuns } from './extensions/host/workflowRuns';
import type { ExtensionSupervisor } from './extensions/host/supervisor';

function createJob(
  overrides: Partial<Job> & { recipeId?: string | null; runId?: string } = {},
): Job {
  const { recipeId = 'sprite-atlas', runId = 'run-1', ...jobOverrides } = overrides;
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
    const sprite = createParticipant('sprite-atlas');
    const animation = createParticipant('animation-sequence');
    const { reconciler } = setup([sprite, animation]);
    const spriteJob = createJob({ id: 'sprite-job', status: 'queued' });
    const animationJob = createJob({
      id: 'animation-job',
      status: 'queued',
      recipeId: 'animation-sequence',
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
    const sprite = createParticipant('sprite-atlas', false);
    const stored = createJob({ id: 'job-1', status: 'failed', error: 'stored' });
    const { reconciler } = setup([sprite], [stored]);

    reconciler.onStudioEvent(jobEvent('job.running', createJob({ status: 'running' })));
    reconciler.onStudioEvent(jobEvent('job.progress', createJob({ status: 'running' })));
    reconciler.onStudioEvent(jobEvent('job.created', createJob({ status: 'queued' })));
    reconciler.onStudioEvent(jobEvent('job.completed', createJob({ recipeId: 'timeline' })));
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
    const changed = createParticipant('sprite-atlas', true);
    const unchanged = createParticipant('animation-sequence', false);
    const { reconciler, publishEvent } = setup([changed, unchanged]);

    reconciler.onStudioEvent(jobEvent('job.completed', createJob()));
    reconciler.onStudioEvent(
      jobEvent('job.completed', createJob({ id: 'job-2', recipeId: 'animation-sequence' })),
    );
    await reconciler.drain();

    expect(publishEvent).toHaveBeenCalledTimes(1);
    expect(publishEvent).toHaveBeenCalledWith('workflow-run.updated', {
      recipeId: 'sprite-atlas',
      runId: 'run-1',
    });
  });

  it('never throws into the publisher and logs failed participant work', async () => {
    const sprite = createParticipant('sprite-atlas');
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
    const sprite = createParticipant('sprite-atlas');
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
    const sprite = createParticipant('sprite-atlas');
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
    const sprite = createParticipant('sprite-atlas');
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
    const runs = createExtensionRuns(async () => ({
      ownerKey: 'owner-1',
      supervisor,
      isCurrent: () => true,
    }));
    const job = createJob({ status: 'completed' });
    job.sourceSpec!.metadata = {
      extensionRun: {
        extensionId: 'cozy.test',
        ownerKey: 'owner-1',
        runId: 'run-1',
        recipeId: 'sprite-atlas',
        workspaceId: 'default',
      },
    };

    await runs.participant.recordDispatch([job]);

    expect(setRunJobActive).not.toHaveBeenCalledWith(job.id, true);
    expect(runCallback).toHaveBeenCalledWith('sprite-atlas', {
      method: 'onJobsAccepted',
      input: [expect.objectContaining({ id: job.id, status: 'completed' })],
    });
  });

  it('asks only the participant of the recipe to validate a dispatch', async () => {
    const issue = { code: 'sprite_atlas_run_missing', message: 'Run not found.' };
    const sprite = { ...createParticipant('sprite-atlas'), validateDispatch: vi.fn(() => issue) };
    const { reconciler } = setup([sprite, createParticipant('animation-sequence')]);
    const spriteSpec = createJob().sourceSpec!;
    const animationSpec = createJob({ recipeId: 'animation-sequence' }).sourceSpec!;

    await expect(reconciler.validateDispatch(spriteSpec)).resolves.toEqual(issue);
    expect(sprite.validateDispatch).toHaveBeenCalledTimes(1);
  });
});
