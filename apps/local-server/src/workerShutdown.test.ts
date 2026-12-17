import { Cause, Effect, Exit } from 'effect';
import { providerPromise, providerSync } from './providers/providerEffect';
import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import type { Job } from '../../../packages/shared/src';
import { BUILT_IN_GENERATION_PROVIDERS } from '../../../packages/shared/src/generationContracts';
import { validateWorkerLimits } from '../../../packages/shared/src/workerContracts';
import type { GenerationProvider } from './providers/types';
import { ProviderExecutionUncertainError } from './workerErrors';
import { SubscriptionHttpError } from './providers/subscriptionHttpError';
import { createJobRoutes } from './jobRoutes';
import { createChatgptResponsesImageExecutor } from './providers/chatgpt/chatgptResponsesImageExecutor';
import {
  CODEX_HTTP_EXECUTION_DEFAULTS,
  resolveCodexExecutionPolicy,
} from '../../../packages/shared/src/codexExecutionContract';

const emptyJobPage = {
  open: [],
  history: [],
  nextCursor: null,
  globalOpenCount: 0,
  workspaces: [],
  counts: {
    queued: 0,
    running: 0,
    needs_review: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
    open: 0,
    history: 0,
    total: 0,
  },
};

vi.mock('./db/outputGenerations', () => ({ getOutputGeneration: () => 1 }));

vi.mock('./catalog', () => ({
  getCatalogImageByJobId: vi.fn(() => null),
  registerCatalogImage: vi.fn(() => null),
  updateCatalogImageFileSize: vi.fn(() => null),
}));

vi.mock('./db/assets', () => ({
  addAsset: vi.fn(() => null),
  getAssetByJobId: vi.fn(() => null),
}));

vi.mock('./db/events', () => ({
  addJobEvent: vi.fn(),
}));

vi.mock('./db/jobs', () => ({
  getJob: vi.fn(() => null),
  updateJobFinalization: vi.fn(() => null),
  updateJobStatus: vi.fn(() => null),
  updateJobRemoteExecution: vi.fn(),
  returnRejectedJobToQueue: vi.fn(() => null),
}));

vi.mock('./db/settings', () => ({
  getSettingValue: vi.fn(() => null),
  setSettingValue: vi.fn(),
}));

vi.mock('./db/codexTurns', () => ({
  upsertCodexTurn: vi.fn(() => 'turn-record-default'),
}));

import { createWorkerController } from './worker';

function createJob(id: string): Job {
  return {
    id,
    workspaceId: 'default',
    kind: 'image_generate',
    providerId: null,
    sourceSpec: null,
    status: 'queued',
    execution: null,
    originalPrompt: 'prompt',
    expandedPrompt: null,
    finalPromptUsed: 'prompt',
    error: null,
    createdAt: '2026-07-14T00:00:00.000Z',
    updatedAt: '2026-07-14T00:00:00.000Z',
    completedAt: null,
  };
}

function createDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function createWorkerHarness(jobList: Job[], run?: GenerationProvider['run'], concurrency = 1) {
  const jobs = new Map(jobList.map((job) => [job.id, job]));
  const providerStarted = createDeferred();
  const provider: GenerationProvider = {
    id: 'codex',
    run:
      run ??
      (({ signal }) =>
        providerPromise(
          () =>
            new Promise<never>((_, reject) => {
              providerStarted.resolve();
              const rejectAsAborted = () => {
                const error = new Error('worker interrupted');
                error.name = 'AbortError';
                reject(error);
              };
              if (signal?.aborted) rejectAsAborted();
              else signal?.addEventListener('abort', rejectAsAborted, { once: true });
            }),
        )),
  };
  const addJobEvent = vi.fn();
  const publishEvent = vi.fn();
  const updateJobStatus = vi.fn((id: string, status: Job['status'], error?: string | null) => {
    const current = jobs.get(id);
    if (!current) return null;
    const updated = { ...current, status, error: error ?? null };
    jobs.set(id, updated);
    return updated;
  });
  const upsertCodexTurn = vi.fn(() => 'turn-record-1');
  const controller = createWorkerController({
    createGenerationProvider: () => provider,
    createExternalProvider: () => provider,
    getSettings: () =>
      ({
        workerLimits: {
          global: concurrency,
          providers: Object.fromEntries(
            BUILT_IN_GENERATION_PROVIDERS.map((provider) => [provider, 1]),
          ),
        },
      }) as never,
    addJobEvent,
    getJob: (id) => jobs.get(id) ?? null,
    updateJobStatus,
    returnRejectedJobToQueue: (id) => updateJobStatus(id, 'queued'),
    updateJobRemoteExecution: (id, checkpoint) => {
      jobs.set(id, { ...jobs.get(id)!, remoteExecution: structuredClone(checkpoint) });
    },
    upsertCodexTurn,
    publishEvent,
    logger: vi.fn(),
  });

  return { addJobEvent, controller, jobs, providerStarted, publishEvent, upsertCodexTurn };
}

describe('worker shutdown', () => {
  it('holds provider capacity until cancellation cleanup finishes', async () => {
    const started = createDeferred();
    const cleaning = createDeferred();
    const releaseCleanup = createDeferred();
    const nextStarted = createDeferred();
    const first = createJob('cleanup-first');
    const next = createJob('cleanup-next');
    const harness = createWorkerHarness([first, next], ({ id }) =>
      Effect.gen(function* () {
        if (id === first.id) {
          yield* Effect.addFinalizer(() =>
            providerPromise(async () => {
              cleaning.resolve();
              await releaseCleanup.promise;
            }).pipe(Effect.orDie),
          );
          started.resolve();
          return yield* Effect.never;
        }
        nextStarted.resolve();
        return { assets: [], transcript: '', threadId: null, turnId: null, durationMs: 0 };
      }),
    );
    harness.controller.enqueueJob(first);
    harness.controller.enqueueJob(next);
    await started.promise;
    harness.controller.cancelQueuedOrRunningJob(first.id);
    await cleaning.promise;
    expect(harness.jobs.get(next.id)?.status).toBe('queued');
    expect(harness.controller.getWorkerStatus().activeWorkerCount).toBe(1);
    releaseCleanup.resolve();
    await nextStarted.promise;
    expect(harness.jobs.get(first.id)?.status).toBe('cancelled');
    expect(harness.upsertCodexTurn).toHaveBeenCalledWith({
      id: 'turn-record-1',
      jobId: first.id,
      status: 'cancelled',
    });
    expect(harness.addJobEvent.mock.calls.map((call) => call[1])).toContain('job.cancelled');
    expect(harness.addJobEvent.mock.calls.map((call) => call[1])).not.toContain('job.failed');
    await harness.controller.shutdown();
  });
  it.each([true, false])(
    'holds Comfy capacity until remote cancellation settles: confirmed=%s',
    async (confirmed) => {
      const started = createDeferred();
      const cleaning = createDeferred();
      const releaseCleanup = createDeferred();
      const nextStarted = createDeferred();
      const first = { ...createJob('remote-cleanup-first'), providerId: 'comfy' as const };
      const next = { ...createJob('remote-cleanup-next'), providerId: 'comfy' as const };
      const checkpoint = {
        providerId: 'comfy' as const,
        runtimeIdentity: 'runtime-a',
        promptId: 'remote-id',
        phase: 'accepted' as const,
        startedAt: 1,
      };
      let interrupted = false;
      let cleanupFailed = false;
      const harness = createWorkerHarness([first, next], ({ id, checkpointRemoteExecution }) =>
        Effect.gen(function* () {
          if (id !== first.id) {
            nextStarted.resolve();
            return { assets: [], transcript: '', threadId: null, turnId: null, durationMs: 0 };
          }
          checkpointRemoteExecution!(checkpoint);
          return yield* Effect.uninterruptibleMask((restore) =>
            Effect.gen(function* () {
              started.resolve();
              const exit = yield* Effect.exit(restore(Effect.never));
              interrupted = Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause);
              yield* providerPromise(async () => {
                cleaning.resolve();
                await releaseCleanup.promise;
              });
              if (!confirmed) {
                cleanupFailed = true;
                return yield* Effect.fail(
                  new ProviderExecutionUncertainError('Comfy cancellation was not confirmed.'),
                );
              }
              checkpointRemoteExecution!({ ...checkpoint, phase: 'cancelled' });
              return yield* exit;
            }),
          );
        }),
      );
      harness.controller.enqueueJob(first);
      harness.controller.enqueueJob(next);
      await started.promise;
      harness.controller.cancelQueuedOrRunningJob(first.id);
      await cleaning.promise;
      expect(interrupted).toBe(true);
      expect(harness.jobs.get(first.id)?.status).toBe('running');
      expect(harness.jobs.get(next.id)?.status).toBe('queued');
      expect(harness.controller.getWorkerStatus().activeByProvider).toEqual({ comfy: 1 });
      releaseCleanup.resolve();
      await nextStarted.promise;
      expect(cleanupFailed).toBe(!confirmed);
      expect(harness.jobs.get(first.id)).toMatchObject({
        status: confirmed ? 'cancelled' : 'needs_review',
        remoteExecution: { ...checkpoint, phase: confirmed ? 'cancelled' : 'accepted' },
      });
      const firstEvents = harness.addJobEvent.mock.calls
        .filter(([id]) => id === first.id)
        .map((call) => call[1]);
      expect(firstEvents).toContain(confirmed ? 'job.cancelled' : 'job.needs_review');
      expect(firstEvents).not.toContain(confirmed ? 'job.needs_review' : 'job.cancelled');
      if (!confirmed) {
        expect(harness.jobs.get(first.id)?.error).toContain('Remote cancellation is not confirmed');
      }
      await harness.controller.shutdown();
    },
  );
  it('rejects invalid resource limits and cancels reserved work before a provider starts', async () => {
    for (const global of [0, -1, 1.5, Infinity, 17]) {
      expect(() => validateWorkerLimits({ global, providers: {} })).toThrow('global capacity');
    }
    for (const limit of [0, -1, 1.5, Infinity, 3]) {
      expect(() => validateWorkerLimits({ global: 2, providers: { comfy: limit } })).toThrow(
        'comfy',
      );
    }
    const cancelled = { ...createJob('reserved'), providerId: 'comfy' as const };
    const next = { ...createJob('next'), providerId: 'codex' as const };
    const run = vi.fn(() =>
      providerSync(() => ({
        assets: [],
        transcript: '',
        threadId: null,
        turnId: null,
        durationMs: 1,
      })),
    );
    const harness = createWorkerHarness([cancelled, next], run);
    harness.controller.enqueueJob(cancelled);
    harness.controller.enqueueJob(next);
    queueMicrotask(() => harness.controller.cancelQueuedOrRunningJob(cancelled.id));
    await vi.waitFor(() => expect(harness.controller.getWorkerStatus().trackedJobs).toBe(0));
    expect(harness.jobs.get(cancelled.id)?.status).toBe('cancelled');
    expect(run.mock.calls).toHaveLength(1);
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ id: next.id }));
    expect(harness.controller.getWorkerStatus().activeByProvider).toEqual({});
    await harness.controller.shutdown();
  });
  it('records the fixed mixed-provider scheduling workload without real provider calls', async () => {
    const workload = [
      ...Array.from({ length: 4 }, (_, index) => ({
        id: `slow-${index}`,
        providerId: 'comfy' as const,
        durationMs: 100,
      })),
      ...(['codex', 'grok', 'google', 'antigravity', 'fal'] as const).map((providerId) => ({
        id: `fast-${providerId}`,
        providerId,
        durationMs: 5,
      })),
    ];
    const jobList = workload.map(({ id, providerId }) => ({ ...createJob(id), providerId }));
    // Provider durations run on a virtual clock. The Effect scheduler hops through setImmediate, so
    // faking it too keeps every hop ordered against the provider timers whatever the CPU load is.
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'clearImmediate', 'performance'],
    });
    const sequence: Array<{
      event: string;
      id: string;
      providerId: string;
      atMs: number;
      active: number;
    }> = [];
    const startedAt = performance.now();
    let active = 0;
    let maximumActive = 0;
    const harness = createWorkerHarness(
      jobList,
      ({ id }) =>
        providerPromise(async () => {
          const item = workload.find((candidate) => candidate.id === id)!;
          active += 1;
          maximumActive = Math.max(maximumActive, active);
          sequence.push({
            event: 'start',
            id,
            providerId: item.providerId,
            atMs: performance.now() - startedAt,
            active,
          });
          await new Promise((resolve) => setTimeout(resolve, item.durationMs));
          sequence.push({
            event: 'provider-complete',
            id,
            providerId: item.providerId,
            atMs: performance.now() - startedAt,
            active,
          });
          active -= 1;
          return {
            assets: [],
            transcript: '',
            threadId: null,
            turnId: null,
            durationMs: item.durationMs,
          };
        }),
      2,
    );
    try {
      jobList.forEach((job) => harness.controller.enqueueJob(job));
      harness.controller.enqueueJob(jobList[0]!);
      await new Promise<void>((resolve) => queueMicrotask(resolve));
      expect(harness.controller.getWorkerStatus().waiting).toContainEqual({
        jobId: 'slow-1',
        providerId: 'comfy',
        reason: 'provider_capacity',
      });
      expect(harness.controller.getWorkerStatus().waiting).toContainEqual({
        jobId: 'fast-grok',
        providerId: 'grok',
        reason: 'global_capacity',
      });
      await vi.runAllTimersAsync();
      expect(harness.controller.getWorkerStatus().trackedJobs).toBe(0);
      // Comfy runs one job at a time while the other providers share the second global slot, so
      // every fast job finishes before the first slow job releases Comfy capacity.
      expect(
        sequence.filter((entry) => entry.event === 'start').map(({ id, atMs }) => ({ id, atMs })),
      ).toEqual([
        { id: 'slow-0', atMs: 0 },
        { id: 'fast-codex', atMs: 0 },
        { id: 'fast-grok', atMs: 5 },
        { id: 'fast-google', atMs: 10 },
        { id: 'fast-antigravity', atMs: 15 },
        { id: 'fast-fal', atMs: 20 },
        { id: 'slow-1', atMs: 100 },
        { id: 'slow-2', atMs: 200 },
        { id: 'slow-3', atMs: 300 },
      ]);
      expect(maximumActive).toBe(2);
      let activeComfy = 0;
      for (const entry of sequence.filter((entry) => entry.providerId === 'comfy')) {
        activeComfy += entry.event === 'start' ? 1 : -1;
        expect(activeComfy).toBeLessThanOrEqual(1);
      }
      const output = process.env.WORKFLOW_SCHEDULER_OUTPUT;
      if (output) {
        mkdirSync(path.dirname(output), { recursive: true });
        writeFileSync(
          output,
          JSON.stringify(
            {
              protocol: 'mixed-provider-v1',
              recordedAt: new Date().toISOString(),
              runtime: process.version,
              device: { os: `${os.platform()} ${os.release()}`, cpu: os.cpus()[0]?.model },
              samples: 1,
              globalLimit: 2,
              providerLimits: harness.controller.getWorkerStatus().providerLimits,
              workload,
              sequence,
              maximumActive,
              elapsedMs: sequence.at(-1)!.atMs,
              scope:
                'Fake provider execution through the real worker on a virtual clock. No assets or import I/O; empty results settle as needs_review. Times are virtual; ordering and capacity are deterministic assertions.',
            },
            null,
            2,
          ),
        );
      }
    } finally {
      try {
        const stopped = harness.controller.shutdown();
        await vi.runAllTimersAsync();
        await stopped;
      } finally {
        // Real timers come back even when shutdown fails, so later tests are not left on fake ones.
        vi.useRealTimers();
      }
    }
  });
  it('persists an HTTP marker before POST and does not resend recovered running work', async () => {
    const job = createJob('http-restart');
    job.execution = {
      ...CODEX_HTTP_EXECUTION_DEFAULTS,
      providerOptions: {
        codex: resolveCodexExecutionPolicy(
          CODEX_HTTP_EXECUTION_DEFAULTS,
          null,
          'subscription_http',
        ),
      },
    };
    const fetch = vi.fn(async () => {
      expect(first.jobs.get(job.id)?.remoteExecution).toMatchObject({
        providerId: 'codex',
        phase: 'submitting',
      });
      throw new Error('connection lost');
    });
    const run = createChatgptResponsesImageExecutor({
      fetch,
      getAccessToken: async () => 'test-token',
    });
    const first = createWorkerHarness([job], run);
    first.controller.enqueueJob(job);
    await vi.waitFor(() => expect(first.jobs.get(job.id)?.status).toBe('needs_review'));
    await first.controller.shutdown();
    const recovered = { ...structuredClone(first.jobs.get(job.id)!), status: 'queued' as const };
    const restarted = createWorkerHarness([recovered], run);
    restarted.controller.enqueueJob(recovered);
    await vi.waitFor(() => expect(restarted.jobs.get(job.id)?.status).toBe('needs_review'));
    expect(fetch).toHaveBeenCalledTimes(1);
    await restarted.controller.shutdown();
  });
  it('cancels a running ChatGPT HTTP job when the user asks, and lets a retry send again', async () => {
    const job = { ...createJob('http-user-cancel'), providerId: 'chatgpt' as const };
    job.execution = {
      ...CODEX_HTTP_EXECUTION_DEFAULTS,
      providerOptions: {
        chatgpt: resolveCodexExecutionPolicy(
          CODEX_HTTP_EXECUTION_DEFAULTS,
          null,
          'subscription_http',
        ),
      },
    };
    const sent = createDeferred();
    const run = createChatgptResponsesImageExecutor({
      fetch: (_url, init) => {
        sent.resolve();
        return new Promise<never>((_, reject) =>
          init?.signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
          ),
        );
      },
      getAccessToken: async () => 'test-token',
    });
    const { addJobEvent, controller, jobs } = createWorkerHarness([job], run);
    controller.enqueueJob(job);
    await sent.promise;
    controller.cancelQueuedOrRunningJob(job.id);
    await vi.waitFor(() => expect(jobs.get(job.id)?.status).toBe('cancelled'));
    expect(jobs.get(job.id)?.remoteExecution).toMatchObject({
      providerId: 'chatgpt',
      phase: 'failed',
    });
    expect(addJobEvent.mock.calls.map((call) => call[1])).not.toContain('job.needs_review');
    await controller.shutdown();
  });
  it('does not confirm cancellation of a recovered remote execution waiting for local capacity', async () => {
    const active = createJob('active');
    const remote = {
      ...createJob('remote'),
      providerId: 'comfy' as const,
      remoteExecution: {
        providerId: 'comfy' as const,
        runtimeIdentity: 'runtime-a',
        promptId: 'remote-id',
        phase: 'accepted' as const,
        startedAt: 1,
      },
    };
    const { controller, jobs, providerStarted } = createWorkerHarness([active, remote]);
    controller.enqueueJob(active);
    await providerStarted.promise;
    controller.enqueueJob(remote);
    expect(controller.cancelQueuedOrRunningJob(remote.id)).toMatchObject({
      status: 'needs_review',
      remoteExecution: remote.remoteExecution,
    });
    expect(jobs.get(remote.id)?.error).toContain('may still be running');
    await controller.shutdown();
  });
  it('persists uncertain provider acceptance as review and blocks duplicate retry or false cancellation after reload', async () => {
    const job = { ...createJob('job-uncertain'), providerId: 'comfy' as const };
    const run = vi.fn(() =>
      providerSync(() => {
        throw new ProviderExecutionUncertainError('Provider acceptance unknown');
      }),
    );
    const { controller, jobs, publishEvent } = createWorkerHarness([job], run);
    controller.enqueueJob(job);
    await vi.waitFor(() => expect(jobs.get(job.id)?.status).toBe('needs_review'));
    expect(publishEvent).toHaveBeenCalledWith(
      'job.progress',
      expect.objectContaining({ status: 'needs_review', error: 'Provider acceptance unknown' }),
    );
    const retry = vi.fn(() => jobs.get(job.id)!);
    const cancel = vi.fn(() => jobs.get(job.id)!);
    const routes = createJobRoutes({
      listJobs: () => emptyJobPage,
      getJob: (id) => jobs.get(id) ?? null,
      getJobDetail: async () => null,
      requeueJob: retry,
      cancelQueuedOrRunningJob: cancel,
      createJobId: () => 'unused',
      createJob: () => job,
      updateJobFinalPrompt: () => null,
      processReferences: async () => ({ augmentedPrompt: 'prompt', persistedRefs: [] }),
      hydrateSourceSpecAssetPaths: (spec) => spec,

      readLibraryDir: () => 'unused',
      resolveProviderExecutionBlocker: () => null,
      isReferenceProcessingError: (
        _error,
      ): _error is { message: string; referenceName: string | null; reason: string } => false,
      publishEvent: (type, payload) => ({ type, payload, createdAt: new Date().toISOString() }),
      logJobCreated: () => {},
      enqueueJob: (next) => controller.enqueueJob(next),
    });
    const snapshot = await routes.request(`/${job.id}/status`);
    expect(await snapshot.json()).toEqual({
      id: job.id,
      status: 'needs_review',
      error: 'Provider acceptance unknown',
      updatedAt: job.updatedAt,
    });
    expect((await routes.request(`/${job.id}/retry`, { method: 'POST' })).status).toBe(409);
    expect((await routes.request(`/${job.id}/cancel`, { method: 'POST' })).status).toBe(409);
    expect(retry).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(1);
    await controller.shutdown();
  });
  it('requeues active work and leaves queued work recoverable for the next startup', async () => {
    const first = createJob('job-active');
    const second = createJob('job-queued');
    const { addJobEvent, controller, jobs, providerStarted } = createWorkerHarness([first, second]);

    controller.enqueueJob(first);
    controller.enqueueJob(second);
    await providerStarted.promise;

    await Promise.all([controller.shutdown(), controller.shutdown()]);

    expect(jobs.get(first.id)?.status).toBe('queued');
    expect(jobs.get(second.id)?.status).toBe('queued');
    expect(addJobEvent).toHaveBeenCalledWith(
      first.id,
      'job.interrupted',
      'Studio shutdown interrupted this job.',
      expect.objectContaining({ attempt: 1, executionId: expect.any(String) }),
    );
    expect(addJobEvent.mock.calls.map((call) => call[1])).not.toContain('job.cancelled');
    expect(controller.getWorkerStatus()).toEqual({
      maxConcurrentJobs: 1,
      activeWorkerCount: 0,
      queuedJobs: 0,
      trackedJobs: 0,
      providerLimits: Object.fromEntries(
        BUILT_IN_GENERATION_PROVIDERS.map((provider) => [provider, 1]),
      ),
      activeByProvider: {},
      pausedProviders: {},
      waiting: [],
      stopping: true,
    });

    controller.enqueueJob(createJob('job-after-shutdown'));
    expect(controller.getWorkerStatus().trackedJobs).toBe(0);
  });

  it('preserves an explicit user cancellation when shutdown follows immediately', async () => {
    const job = createJob('job-user-cancelled');
    const { addJobEvent, controller, jobs, providerStarted } = createWorkerHarness([job]);

    controller.enqueueJob(job);
    await providerStarted.promise;
    controller.cancelQueuedOrRunningJob(job.id);
    await controller.shutdown();

    expect(jobs.get(job.id)?.status).toBe('cancelled');
    expect(addJobEvent).toHaveBeenCalledWith(
      job.id,
      'job.cancelled',
      'Job cancelled by user.',
      expect.objectContaining({ attempt: 1, executionId: expect.any(String) }),
    );
    expect(addJobEvent.mock.calls.map((call) => call[1])).not.toContain('job.interrupted');
  });

  it('cancels a running job that no worker picked up, such as one held at startup', () => {
    const job = { ...createJob('job-held'), status: 'running' as const };
    const { controller, jobs } = createWorkerHarness([job]);

    expect(controller.cancelQueuedOrRunningJob(job.id)?.status).toBe('cancelled');
    expect(jobs.get(job.id)?.status).toBe('cancelled');
  });

  it('requires review when cancelling held work with an unconfirmed remote execution', async () => {
    const job = {
      ...createJob('job-held-remote'),
      status: 'running' as const,
      remoteExecution: {
        providerId: 'comfy' as const,
        runtimeIdentity: 'runtime-a',
        promptId: 'remote-id',
        phase: 'accepted' as const,
        startedAt: 1,
      },
    };
    const { controller, jobs, publishEvent } = createWorkerHarness([job]);
    try {
      expect(controller.cancelQueuedOrRunningJob(job.id)?.status).toBe('needs_review');
      expect(jobs.get(job.id)?.error).toContain('remote cancellation is not confirmed');
      expect(publishEvent).toHaveBeenCalledWith(
        'job.progress',
        expect.objectContaining({ status: 'needs_review', remoteExecution: job.remoteExecution }),
      );
    } finally {
      await controller.shutdown();
    }
  });

  it('does not let a cancel during shutdown overwrite shutdown interruption and prevent restart requeue', async () => {
    const job = createJob('job-shutdown-vs-cancel');
    const started = createDeferred();
    const releaseAbort = createDeferred();
    const { addJobEvent, controller, jobs } = createWorkerHarness([job], ({ signal }) =>
      providerPromise(
        () =>
          new Promise<never>((_, reject) => {
            started.resolve();
            signal?.addEventListener(
              'abort',
              () => {
                void releaseAbort.promise.then(() => {
                  const error = new Error('worker interrupted');
                  error.name = 'AbortError';
                  reject(error);
                });
              },
              { once: true },
            );
          }),
      ),
    );

    controller.enqueueJob(job);
    await started.promise;

    const shutdownPromise = controller.shutdown();
    controller.cancelQueuedOrRunningJob(job.id);
    releaseAbort.resolve();
    await shutdownPromise;

    expect(jobs.get(job.id)?.status).toBe('queued');
    expect(addJobEvent.mock.calls.map((call) => call[1])).toContain('job.interrupted');
    expect(addJobEvent.mock.calls.map((call) => call[1])).not.toContain('job.cancelled');
  });

  it('blocks new enqueues and suppresses requeues while resetWorkerState awaits active fibers', async () => {
    const active = createJob('job-reset-active');
    const late = createJob('job-reset-late');
    const started = createDeferred();
    const cleaning = createDeferred();
    const releaseFinalize = createDeferred();
    const run = vi.fn(({ signal }: { signal?: AbortSignal }) =>
      Effect.gen(function* () {
        started.resolve();
        yield* Effect.addFinalizer(() =>
          Effect.promise(async () => {
            cleaning.resolve();
            await releaseFinalize.promise;
          }),
        );
        return yield* providerPromise(
          () =>
            new Promise<never>((_, reject) => {
              const rejectAsAborted = () => {
                const error = new Error('worker interrupted');
                error.name = 'AbortError';
                reject(error);
              };
              if (signal?.aborted) rejectAsAborted();
              else signal?.addEventListener('abort', rejectAsAborted, { once: true });
            }),
        );
      }),
    );
    const { controller, jobs } = createWorkerHarness([active, late], run);

    controller.enqueueJob(active);
    await started.promise;

    const resetting = controller.resetWorkerState();
    await cleaning.promise;
    controller.enqueueJob(late);
    expect(controller.getWorkerStatus().queuedJobs).toBe(0);

    releaseFinalize.resolve();
    await resetting;

    expect(jobs.get(active.id)?.status).toBe('cancelled');
    expect(run).toHaveBeenCalledTimes(1);

    // After reset finishes, worker returns to running and accepts new work.
    controller.enqueueJob(late);
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    await controller.shutdown();
  });

  it('cancels instead of requeuing when cancel arrives between pauseProviderAndRequeue and fiber cleanup', async () => {
    const job = { ...createJob('job-pause-cancel-race'), providerId: 'chatgpt' as const };
    const jobs = new Map([[job.id, job]]);
    const updateJobStatus = vi.fn((id: string, status: Job['status'], error?: string | null) => {
      const current = jobs.get(id);
      if (!current) return null;
      const updated = { ...current, status, error: error ?? null };
      jobs.set(id, updated);
      return updated;
    });
    let controller!: ReturnType<typeof createWorkerController>;
    const publishEvent = vi.fn((type: string) => {
      if (type === 'job.queued') {
        // Simulate cancel arriving right as pauseProviderAndRequeue settles before Effect.ensuring.
        controller.cancelQueuedOrRunningJob(job.id);
      }
      return undefined as never;
    });
    controller = createWorkerController({
      createGenerationProvider: () => ({
        id: 'codex',
        run: () =>
          providerSync(() => {
            throw new SubscriptionHttpError('Session rejected', {
              code: 'invalid_grant',
              fallbackAllowed: false,
              httpStatus: 401,
            });
          }),
      }),
      createExternalProvider: () => ({
        id: 'chatgpt',
        run: ({ checkpointRemoteExecution }) =>
          providerSync(() => {
            checkpointRemoteExecution!({
              providerId: 'chatgpt',
              phase: 'failed',
              startedAt: 1,
            });
            throw new SubscriptionHttpError('Session rejected', {
              code: 'invalid_grant',
              fallbackAllowed: false,
              httpStatus: 401,
            });
          }),
      }),
      getSettings: () =>
        ({
          workerLimits: {
            global: 1,
            providers: Object.fromEntries(
              BUILT_IN_GENERATION_PROVIDERS.map((provider) => [provider, 1]),
            ),
          },
        }) as never,
      addJobEvent: vi.fn(),
      getJob: (id) => jobs.get(id) ?? null,
      updateJobStatus,
      returnRejectedJobToQueue: (id) => {
        const current = jobs.get(id);
        if (!current) return null;
        const updated = { ...current, status: 'queued' as const, remoteExecution: null };
        jobs.set(id, updated);
        return updated;
      },
      updateJobRemoteExecution: (id, checkpoint) => {
        const current = jobs.get(id);
        if (current) jobs.set(id, { ...current, remoteExecution: structuredClone(checkpoint) });
      },
      upsertCodexTurn: vi.fn(() => 'turn-record-1'),
      publishEvent,
      logger: vi.fn(),
    });

    controller.enqueueJob(job);
    await vi.waitFor(() => expect(jobs.get(job.id)?.status).toBe('cancelled'));
    expect(controller.getWorkerStatus().queuedJobs).toBe(0);
    await controller.shutdown();
  });
});
