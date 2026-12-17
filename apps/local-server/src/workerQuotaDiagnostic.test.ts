import { providerSync } from './providers/providerEffect';
import { describe, expect, it, vi } from 'vitest';

import type { Job } from '../../../packages/shared/src';
import { BUILT_IN_GENERATION_PROVIDERS } from '../../../packages/shared/src/generationContracts';
import type { GenerationProvider } from './providers/types';
import { ProviderExecutionUncertainError } from './workerErrors';
import { SubscriptionHttpError } from './providers/subscriptionHttpError';
import { extractSubscriptionHttpDiagnostic } from './providers/subscriptionHttpDiagnostic';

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

function createJob(id: string, providerId: Job['providerId'] = 'chatgpt'): Job {
  return {
    id,
    workspaceId: 'default',
    kind: 'image_generate',
    providerId,
    sourceSpec: null,
    status: 'queued',
    execution: null,
    originalPrompt: 'PRIVATE_PROMPT_SENTINEL',
    expandedPrompt: null,
    finalPromptUsed: 'PRIVATE_PROMPT_SENTINEL',
    error: null,
    createdAt: '2026-09-25T22:00:00.000Z',
    updatedAt: '2026-09-25T22:00:00.000Z',
    completedAt: null,
  };
}

function createHarness(run: GenerationProvider['run']) {
  const jobs = new Map<string, Job>();
  const eventListeners: Array<
    (event: { type: string; payload: unknown; createdAt: string }) => void
  > = [];
  const addJobEvent = vi.fn();
  const updateJobStatus = vi.fn((id: string, status: Job['status'], error?: string | null) => {
    const current = jobs.get(id);
    if (!current) return null;
    const updated = { ...current, status, error: error ?? null };
    jobs.set(id, updated);
    return updated;
  });
  const publishEvent = vi.fn();
  const controller = createWorkerController({
    createGenerationProvider: () => ({ id: 'codex', run }),
    createExternalProvider: () => ({ id: 'chatgpt', run }),
    getSettings: () =>
      ({
        workerLimits: {
          global: 1,
          providers: Object.fromEntries(
            BUILT_IN_GENERATION_PROVIDERS.map((provider) => [provider, 1]),
          ),
        },
      }) as never,
    addJobEvent,
    getJob: (id) => jobs.get(id) ?? null,
    updateJobStatus,
    updateJobRemoteExecution: vi.fn(),
    returnRejectedJobToQueue: (id) => updateJobStatus(id, 'queued'),
    upsertCodexTurn: vi.fn(() => 'turn-record-1'),
    publishEvent,
    subscribeEvents: (listener) => {
      eventListeners.push(listener);
      return () => true;
    },
    logger: vi.fn(),
  });
  const emit = (type: string, payload: unknown) =>
    eventListeners.forEach((listener) => listener({ type, payload, createdAt: '' }));
  return { addJobEvent, controller, emit, jobs, publishEvent };
}

function quotaDiagnostic() {
  return extractSubscriptionHttpDiagnostic({
    schemaVersion: 1,
    receivedAt: '2026-09-25T22:00:00.000Z',
    provider: 'chatgpt',
    transport: 'subscription_http',
    channel: 'http_json',
    httpStatus: 429,
    headers: { 'Retry-After': '30' },
    payload: {
      error: {
        code: 'usage_limit_reached',
        message: 'PRIVATE_PROMPT_SENTINEL',
      },
    },
    synthetic: true,
  });
}

describe('worker quota diagnostic metadata', () => {
  it('projects the allowlisted diagnostic onto job.failed', async () => {
    const diagnostic = quotaDiagnostic();
    const job = createJob('failed-quota');
    const harness = createHarness(() =>
      providerSync(() => {
        throw new SubscriptionHttpError(
          'ChatGPT reported an exhausted usage limit. PRIVATE_PROMPT_SENTINEL',
          {
            code: 'source_limit',
            fallbackAllowed: false,
            httpStatus: 429,
            providerCode: 'usage_limit_reached',
            retryAfterSeconds: 30,
            diagnostic,
          },
        );
      }),
    );
    harness.jobs.set(job.id, job);
    harness.controller.enqueueJob(job);
    await vi.waitFor(() => expect(harness.jobs.get(job.id)?.status).toBe('failed'));
    const failed = harness.addJobEvent.mock.calls.find((call) => call[1] === 'job.failed');
    expect(failed?.[3]).toMatchObject({
      code: 'source_limit',
      providerCode: 'usage_limit_reached',
      httpStatus: 429,
      retryAfterSeconds: 30,
      transport: 'chatgpt',
      diagnostic: {
        transport: 'subscription_http',
        classification: { category: 'source_limit' },
        reset: { atUtc: null },
      },
    });
    expect(JSON.stringify(failed?.[3].diagnostic)).not.toContain('PRIVATE_PROMPT_SENTINEL');
    expect(failed?.[3].diagnostic).not.toHaveProperty('prompt');
    await harness.controller.shutdown();
  });

  it('projects the cause diagnostic onto job.needs_review', async () => {
    const diagnostic = quotaDiagnostic();
    const job = createJob('review-quota');
    const harness = createHarness(() =>
      providerSync(() => {
        throw new ProviderExecutionUncertainError(
          'Review this job before sending another request.',
          {
            cause: new SubscriptionHttpError('service failure', {
              code: 'http_error',
              fallbackAllowed: false,
              httpStatus: 503,
              diagnostic,
            }),
          },
        );
      }),
    );
    harness.jobs.set(job.id, job);
    harness.controller.enqueueJob(job);
    await vi.waitFor(() => expect(harness.jobs.get(job.id)?.status).toBe('needs_review'));
    const review = harness.addJobEvent.mock.calls.find((call) => call[1] === 'job.needs_review');
    expect(review?.[3]).toMatchObject({
      code: 'http_error',
      httpStatus: 503,
      diagnostic: { schemaVersion: 1 },
    });
    expect(JSON.stringify(review?.[3].diagnostic)).not.toContain('PRIVATE_PROMPT_SENTINEL');
    await harness.controller.shutdown();
  });

  it('still fails the job when the attached diagnostic is not exportable', async () => {
    const job = createJob('invalid-diagnostic');
    const harness = createHarness(() =>
      providerSync(() => {
        throw new SubscriptionHttpError('limit', {
          code: 'source_limit',
          fallbackAllowed: false,
          diagnostic: { schemaVersion: 9, prompt: 'PRIVATE_PROMPT_SENTINEL' } as never,
        });
      }),
    );
    harness.jobs.set(job.id, job);
    harness.controller.enqueueJob(job);
    await vi.waitFor(() => expect(harness.jobs.get(job.id)?.status).toBe('failed'));
    const failed = harness.addJobEvent.mock.calls.find((call) => call[1] === 'job.failed');
    expect(failed?.[3]).toMatchObject({ code: 'source_limit' });
    expect(failed?.[3].diagnostic).toBeUndefined();
    expect(JSON.stringify(failed?.[3])).not.toContain('PRIVATE_PROMPT_SENTINEL');
    await harness.controller.shutdown();
  });

  it('pauses the provider queue on a rejected session and resumes it after sign-in', async () => {
    let signedIn = false;
    const run = vi.fn(() =>
      providerSync(() => {
        if (!signedIn)
          throw new SubscriptionHttpError('ChatGPT session expired or was rejected.', {
            code: 'invalid_grant',
            fallbackAllowed: false,
            httpStatus: 401,
          });
        throw new Error('ran after sign-in');
      }),
    );
    const harness = createHarness(run);
    const jobs = [createJob('session-a'), createJob('session-b')];
    for (const job of jobs) {
      harness.jobs.set(job.id, job);
      harness.controller.enqueueJob(job);
    }
    await vi.waitFor(() =>
      expect(harness.controller.getWorkerStatus().pausedProviders?.chatgpt).toBeDefined(),
    );
    await vi.waitFor(() => expect(harness.controller.getWorkerStatus().queuedJobs).toBe(2));
    expect(run).toHaveBeenCalledTimes(1);
    expect(jobs.map((job) => harness.jobs.get(job.id)?.status)).toEqual(['queued', 'queued']);
    expect(harness.controller.getWorkerStatus().waiting.map((wait) => wait.reason)).toEqual([
      'provider_paused',
      'provider_paused',
    ]);
    expect(harness.addJobEvent.mock.calls.map((call) => call[1])).not.toContain('job.failed');

    signedIn = true;
    harness.emit('auth.updated', { providerId: 'codex', status: 'logged_in', accountLabel: null });
    await vi.waitFor(() =>
      expect(jobs.map((job) => harness.jobs.get(job.id)?.status)).toEqual(['failed', 'failed']),
    );
    expect(run).toHaveBeenCalledTimes(3);
    expect(harness.controller.getWorkerStatus().pausedProviders).toEqual({});
    await harness.controller.shutdown();
  });

  it('resumes a paused provider when usable credentials are saved, not on incomplete saves', async () => {
    let hasApiKey = false;
    const run = vi.fn(() =>
      providerSync(() => {
        if (!hasApiKey) {
          throw new SubscriptionHttpError('Google rejected the stored access token.', {
            code: 'invalid_grant',
            fallbackAllowed: false,
            httpStatus: 401,
          });
        }
        throw new Error('ran after api key');
      }),
    );
    const harness = createHarness(run);
    const googleJob = createJob('google-session', 'google');
    harness.jobs.set(googleJob.id, googleJob);
    harness.controller.enqueueJob(googleJob);

    await vi.waitFor(() =>
      expect(harness.controller.getWorkerStatus().pausedProviders?.google).toBeDefined(),
    );

    // Saving an unrelated provider or incomplete credentials keeps google paused.
    harness.emit('provider.credentials_updated', { providerId: 'grok', ready: true });
    harness.emit('provider.credentials_updated', { providerId: 'google', ready: false });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(harness.controller.getWorkerStatus().pausedProviders?.google).toBeDefined();
    expect(run).toHaveBeenCalledTimes(1);

    // Saving a usable Google API key resumes the paused google queue.
    hasApiKey = true;
    harness.emit('provider.credentials_updated', { providerId: 'google', ready: true });
    await vi.waitFor(() => expect(harness.jobs.get(googleJob.id)?.status).toBe('failed'));
    expect(run).toHaveBeenCalledTimes(2);
    expect(harness.controller.getWorkerStatus().pausedProviders).toEqual({});
    await harness.controller.shutdown();
  });

  it('publishes worker.provider_resumed when resetWorkerState clears paused providers', async () => {
    const run = vi.fn(() =>
      providerSync(() => {
        throw new SubscriptionHttpError('Google rejected the stored access token.', {
          code: 'invalid_grant',
          fallbackAllowed: false,
          httpStatus: 401,
        });
      }),
    );
    const harness = createHarness(run);
    const googleJob = createJob('google-reset', 'google');
    harness.jobs.set(googleJob.id, googleJob);
    harness.controller.enqueueJob(googleJob);

    await vi.waitFor(() =>
      expect(harness.controller.getWorkerStatus().pausedProviders?.google).toBeDefined(),
    );
    await harness.controller.resetWorkerState();
    expect(harness.publishEvent).toHaveBeenCalledWith('worker.provider_resumed', {
      providerId: 'google',
    });
    expect(harness.controller.getWorkerStatus().pausedProviders).toEqual({});
    await harness.controller.shutdown();
  });

  it('allows one silent refresh resume per pause streak and requires user sign-in after a second rejection', async () => {
    let userSignedIn = false;
    const run = vi.fn(() =>
      providerSync(() => {
        if (!userSignedIn) {
          throw new SubscriptionHttpError('ChatGPT rejected the stored access token.', {
            code: 'invalid_grant',
            fallbackAllowed: false,
            httpStatus: 401,
          });
        }
        throw new Error('ran third attempt');
      }),
    );
    const harness = createHarness(run);
    const job = createJob('refresh-loop-guard', 'chatgpt');
    harness.jobs.set(job.id, job);
    harness.controller.enqueueJob(job);

    // Rejection #1 pauses the provider.
    await vi.waitFor(() =>
      expect(harness.controller.getWorkerStatus().pausedProviders?.chatgpt).toBeDefined(),
    );
    await vi.waitFor(() => expect(harness.jobs.get(job.id)?.status).toBe('queued'));
    expect(run).toHaveBeenCalledTimes(1);

    // Silent refresh #1 resumes once -> submission #2 still gets 401 and pauses again.
    harness.emit('auth.updated', {
      providerId: 'codex',
      status: 'logged_in',
      accountLabel: null,
      source: 'refresh',
    });
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(harness.controller.getWorkerStatus().pausedProviders?.chatgpt).toBeDefined(),
    );
    const pauseEvents = harness.publishEvent.mock.calls.filter(
      (call) => call[0] === 'worker.provider_paused',
    );
    expect(pauseEvents).toHaveLength(2);
    expect(pauseEvents[1]?.[1]).toMatchObject({
      providerId: 'chatgpt',
      message: expect.stringMatching(/sign in/i),
    });

    // Silent refresh #2 must NOT resume again; provider stays paused at 2 submissions.
    harness.emit('auth.updated', {
      providerId: 'codex',
      status: 'logged_in',
      accountLabel: null,
      source: 'refresh',
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(run).toHaveBeenCalledTimes(2);
    expect(harness.controller.getWorkerStatus().pausedProviders?.chatgpt).toBeDefined();

    // Explicit user sign-in resumes and clears the lock, allowing submission #3.
    userSignedIn = true;
    harness.emit('auth.updated', {
      providerId: 'codex',
      status: 'logged_in',
      accountLabel: null,
      source: 'sign_in',
    });
    await vi.waitFor(() => expect(harness.jobs.get(job.id)?.status).toBe('failed'));
    expect(run).toHaveBeenCalledTimes(3);
    expect(harness.controller.getWorkerStatus().pausedProviders).toEqual({});
    await harness.controller.shutdown();
  });
});
