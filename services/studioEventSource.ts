import type {
  Asset,
  CatalogBatchChangedEventPayload,
  CatalogImage,
  Job,
  JobStatusSnapshot,
  OnboardingProbe,
  OnboardingStagePayload,
  PromptWizardAnalysisProgressEventPayload,
  PromptWizardLibraryChangedEventPayload,
  StudioEvent,
  SystemLog,
  SubscriptionAuthUpdatedEventPayload,
  UnknownStudioEvent,
  WorkflowRunUpdatedEventPayload,
} from '../packages/shared/src';
import type {
  ProviderPausedEventPayload,
  ProviderResumedEventPayload,
} from '../packages/shared/src/workerContracts';
import { getStudioApiBase } from './studio-api/http';
import { getStudioJobStatus } from './studio-api/jobs';
import { t } from '../lib/i18n';

type Unsubscribe = () => void;
type Listener<T> = (payload: T) => void;

function notifyListener<T>(listener: Listener<T>, payload: T) {
  try {
    listener(payload);
  } catch (error) {
    // Report subscriber failures without interrupting other consumers of the shared stream.
    // eslint-disable-next-line no-console
    console.error('Studio event listener failed', error);
  }
}

export type StudioCatalogEventPayload =
  | {
      type: 'catalog.created' | 'catalog.updated';
      image: CatalogImage;
    }
  | {
      type: 'catalog.batch_changed';
      batch: CatalogBatchChangedEventPayload;
    };

const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled', 'needs_review']);

const RECONNECT_INITIAL_DELAY_MS = 1000;
const RECONNECT_MAX_DELAY_MS = 30_000;

export function isTerminalStudioJobStatus(status: Job['status']) {
  return TERMINAL_STATUSES.has(status);
}

export class JobObservationError extends Error {
  constructor(readonly jobId: string) {
    super(
      `Could not confirm job ${jobId}. Open Queue to reconnect and inspect its current status.`,
    );
    this.name = 'JobObservationError';
  }
}

export class JobWatchTimeoutError extends JobObservationError {
  constructor(jobId: string) {
    super(jobId);
    this.name = 'JobWatchTimeoutError';
  }
}

export class JobNeedsReviewError extends Error {
  constructor(
    readonly jobId: string,
    message?: string | null,
  ) {
    super(message || t('api.jobNeedsReview', { id: jobId }));
    this.name = 'JobNeedsReviewError';
  }
}

export class JobWatchCancelledError extends Error {
  constructor() {
    super('Operation cancelled by user');
    this.name = 'AbortError';
  }
}

export function createJobTerminalStatusError(job: JobStatusSnapshot) {
  if (job.status === 'needs_review') return new JobNeedsReviewError(job.id, job.error);
  if (job.status === 'cancelled') {
    return new JobWatchCancelledError();
  }
  return new Error(job.error || t('api.jobStatus', { status: job.status }));
}

export interface StudioEventStream {
  onJobUpdate(jobIdOrWildcard: string, callback: Listener<Job>): Unsubscribe;
  onAssetAdded(callback: Listener<Asset>): Unsubscribe;
  onCatalogChanged(callback: Listener<StudioCatalogEventPayload>): Unsubscribe;
  onLogAdded(callback: Listener<SystemLog>): Unsubscribe;
  onOnboardingStage(callback: Listener<OnboardingStagePayload>): Unsubscribe;
  onOnboardingProbe(callback: Listener<OnboardingProbe>): Unsubscribe;
  onAuthUpdated(callback: Listener<SubscriptionAuthUpdatedEventPayload>): Unsubscribe;
  onWorkflowRunUpdated(callback: Listener<WorkflowRunUpdatedEventPayload>): Unsubscribe;
  onConnectionChange(callback: Listener<boolean>): Unsubscribe;
  onRevisionGap?(callback: Listener<void>): Unsubscribe;
  onProviderPaused?(callback: Listener<ProviderPausedEventPayload>): Unsubscribe;
  onProviderResumed?(callback: Listener<ProviderResumedEventPayload>): Unsubscribe;
  onPromptWizardLibraryChanged?(
    callback: Listener<PromptWizardLibraryChangedEventPayload>,
  ): Unsubscribe;
  onPromptWizardAnalysisProgress?(
    callback: Listener<PromptWizardAnalysisProgressEventPayload>,
  ): Unsubscribe;
  onEvent?(callback: Listener<StudioEvent | UnknownStudioEvent>): Unsubscribe;
  close(): void;
}

type Connection =
  | { phase: 'connecting' | 'retrying' | 'open'; source: EventSource }
  | { phase: 'backoff'; timer: ReturnType<typeof setTimeout> }
  | { phase: 'closed' };

/**
 * Browser-backed SSE adapter shared by the UI so backend job, asset, and log
 * events reuse a single connection with reconnect semantics.
 */
class BrowserStudioEventStream implements StudioEventStream {
  private connection: Connection = { phase: 'closed' };
  private reconnectDelay = RECONNECT_INITIAL_DELAY_MS;
  private jobListeners = new Map<string, Set<Listener<Job>>>();
  private assetListeners = new Set<Listener<Asset>>();
  private catalogListeners = new Set<Listener<StudioCatalogEventPayload>>();
  private logListeners = new Set<Listener<SystemLog>>();
  private onboardingStageListeners = new Set<Listener<OnboardingStagePayload>>();
  private onboardingProbeListeners = new Set<Listener<OnboardingProbe>>();
  private authUpdatedListeners = new Set<Listener<SubscriptionAuthUpdatedEventPayload>>();
  private workflowRunUpdatedListeners = new Set<Listener<WorkflowRunUpdatedEventPayload>>();
  private connectionListeners = new Set<Listener<boolean>>();
  private revisionGapListeners = new Set<Listener<void>>();
  private providerPausedListeners = new Set<Listener<ProviderPausedEventPayload>>();
  private providerResumedListeners = new Set<Listener<ProviderResumedEventPayload>>();
  private wizardLibraryListeners = new Set<Listener<PromptWizardLibraryChangedEventPayload>>();
  private wizardProgressListeners = new Set<Listener<PromptWizardAnalysisProgressEventPayload>>();
  private eventListeners = new Set<Listener<StudioEvent | UnknownStudioEvent>>();
  private lastRevision: number | null = null;
  private bootId?: string;

  constructor(private readonly apiBase = getStudioApiBase()) {
    this.connect();
  }

  onJobUpdate(jobIdOrWildcard: string, callback: Listener<Job>) {
    const listeners = this.jobListeners.get(jobIdOrWildcard) ?? new Set<Listener<Job>>();
    listeners.add(callback);
    this.jobListeners.set(jobIdOrWildcard, listeners);
    return () => {
      listeners.delete(callback);
      if (listeners.size === 0) this.jobListeners.delete(jobIdOrWildcard);
    };
  }

  onAssetAdded(callback: Listener<Asset>) {
    this.assetListeners.add(callback);
    return () => this.assetListeners.delete(callback);
  }

  onCatalogChanged(callback: Listener<StudioCatalogEventPayload>) {
    this.catalogListeners.add(callback);
    return () => this.catalogListeners.delete(callback);
  }

  onLogAdded(callback: Listener<SystemLog>) {
    this.logListeners.add(callback);
    return () => this.logListeners.delete(callback);
  }

  onOnboardingStage(callback: Listener<OnboardingStagePayload>) {
    this.onboardingStageListeners.add(callback);
    return () => this.onboardingStageListeners.delete(callback);
  }

  onOnboardingProbe(callback: Listener<OnboardingProbe>) {
    this.onboardingProbeListeners.add(callback);
    return () => this.onboardingProbeListeners.delete(callback);
  }

  onAuthUpdated(callback: Listener<SubscriptionAuthUpdatedEventPayload>) {
    this.authUpdatedListeners.add(callback);
    return () => this.authUpdatedListeners.delete(callback);
  }

  onWorkflowRunUpdated(callback: Listener<WorkflowRunUpdatedEventPayload>) {
    this.workflowRunUpdatedListeners.add(callback);
    return () => this.workflowRunUpdatedListeners.delete(callback);
  }

  onConnectionChange(callback: Listener<boolean>) {
    this.connectionListeners.add(callback);
    const { phase } = this.connection;
    if (phase !== 'connecting' && phase !== 'closed') notifyListener(callback, phase === 'open');
    return () => this.connectionListeners.delete(callback);
  }

  onRevisionGap(callback: Listener<void>) {
    this.revisionGapListeners.add(callback);
    return () => this.revisionGapListeners.delete(callback);
  }

  onProviderPaused(callback: Listener<ProviderPausedEventPayload>) {
    this.providerPausedListeners.add(callback);
    return () => this.providerPausedListeners.delete(callback);
  }

  onProviderResumed(callback: Listener<ProviderResumedEventPayload>) {
    this.providerResumedListeners.add(callback);
    return () => this.providerResumedListeners.delete(callback);
  }

  onPromptWizardLibraryChanged(callback: Listener<PromptWizardLibraryChangedEventPayload>) {
    this.wizardLibraryListeners.add(callback);
    return () => this.wizardLibraryListeners.delete(callback);
  }

  onPromptWizardAnalysisProgress(callback: Listener<PromptWizardAnalysisProgressEventPayload>) {
    this.wizardProgressListeners.add(callback);
    return () => this.wizardProgressListeners.delete(callback);
  }

  onEvent(callback: Listener<StudioEvent | UnknownStudioEvent>) {
    this.eventListeners.add(callback);
    return () => this.eventListeners.delete(callback);
  }

  close() {
    const connection = this.connection;
    this.connection = { phase: 'closed' };
    if ('source' in connection) connection.source.close();
    if (connection.phase === 'backoff') globalThis.clearTimeout(connection.timer);
  }

  private connect() {
    if (typeof EventSource === 'undefined') return;
    const suffix = this.lastRevision !== null ? `?since=${this.lastRevision}` : '';
    const source = new EventSource(`${this.apiBase}/api/events${suffix}`);
    this.connection = {
      phase: this.connection.phase === 'backoff' ? 'retrying' : 'connecting',
      source,
    };
    const current = () => 'source' in this.connection && this.connection.source === source;
    source.onopen = () => {
      if (!current()) return;
      this.connection = { phase: 'open', source };
      this.reconnectDelay = RECONNECT_INITIAL_DELAY_MS;
      this.emitConnection(true);
    };
    source.onerror = () => {
      if (!current()) return;
      source.close();
      const timer = globalThis.setTimeout(() => {
        // close() clears the timer; this guard covers the callback already queued.
        if (this.connection.phase === 'backoff' && this.connection.timer === timer) this.connect();
      }, this.reconnectDelay);
      this.connection = { phase: 'backoff', timer };
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, RECONNECT_MAX_DELAY_MS);
      this.emitConnection(false);
    };
    source.onmessage = (event) => {
      if (!current()) return;
      try {
        this.dispatch(JSON.parse(event.data) as StudioEvent | UnknownStudioEvent);
      } catch {
        // Ignore malformed SSE frames; the reconnect path handles broken streams.
      }
    };
  }

  private emitConnection(connected: boolean) {
    for (const listener of this.connectionListeners) notifyListener(listener, connected);
  }

  private dispatch(event: StudioEvent | UnknownStudioEvent) {
    if (event.type === 'server.connected') {
      const connected = event as Extract<StudioEvent, { type: 'server.connected' }>;
      const serverRevision = connected.payload.revision ?? event.revision ?? 0;
      const { bootId, reconciled } = connected.payload;
      const restarted = bootId && this.bootId && bootId !== this.bootId;
      if (bootId) this.bootId = bootId;
      if (restarted || reconciled === false) {
        this.revisionGapListeners.forEach((listener) => notifyListener(listener, undefined));
      }
      // A backend restart begins a new in-memory revision epoch. The connected
      // frame is authoritative after reconciliation, even when it is lower.
      this.lastRevision = serverRevision;
      return;
    }

    if (typeof event.revision === 'number') {
      if (this.lastRevision !== null && event.revision <= this.lastRevision) return;
      if (this.lastRevision !== null && event.revision > this.lastRevision + 1) {
        this.revisionGapListeners.forEach((listener) => notifyListener(listener, undefined));
      }
      this.lastRevision = event.revision;
    }

    if (event.type.startsWith('job.')) {
      const job = event.payload as Job | null;
      if (!job) return;
      this.jobListeners.get('*')?.forEach((listener) => notifyListener(listener, job));
      this.jobListeners.get(job.id)?.forEach((listener) => notifyListener(listener, job));
    } else if (event.type === 'asset.created') {
      this.assetListeners.forEach((listener) => notifyListener(listener, event.payload as Asset));
    } else if (event.type === 'catalog.created' || event.type === 'catalog.updated') {
      const type = event.type;
      this.catalogListeners.forEach((listener) =>
        notifyListener(listener, { type, image: event.payload as CatalogImage }),
      );
    } else if (event.type === 'catalog.batch_changed') {
      this.catalogListeners.forEach((listener) =>
        notifyListener(listener, {
          type: 'catalog.batch_changed',
          batch: event.payload as CatalogBatchChangedEventPayload,
        }),
      );
    } else if (event.type === 'log.appended' || event.type === 'log.created') {
      this.logListeners.forEach((listener) => notifyListener(listener, event.payload as SystemLog));
    } else if (event.type === 'onboarding.stage') {
      this.onboardingStageListeners.forEach((listener) =>
        notifyListener(listener, event.payload as OnboardingStagePayload),
      );
    } else if (event.type === 'onboarding.probe') {
      this.onboardingProbeListeners.forEach((listener) =>
        notifyListener(listener, event.payload as OnboardingProbe),
      );
    } else if (event.type === 'auth.updated') {
      this.authUpdatedListeners.forEach((listener) =>
        notifyListener(listener, event.payload as SubscriptionAuthUpdatedEventPayload),
      );
    } else if (event.type === 'workflow-run.updated') {
      this.workflowRunUpdatedListeners.forEach((listener) =>
        notifyListener(listener, event.payload as WorkflowRunUpdatedEventPayload),
      );
    } else if (event.type === 'worker.provider_paused') {
      this.providerPausedListeners.forEach((listener) =>
        notifyListener(listener, event.payload as ProviderPausedEventPayload),
      );
    } else if (event.type === 'worker.provider_resumed') {
      this.providerResumedListeners.forEach((listener) =>
        notifyListener(listener, event.payload as ProviderResumedEventPayload),
      );
    } else if (event.type === 'prompt_wizard.library_changed') {
      this.wizardLibraryListeners.forEach((listener) =>
        notifyListener(listener, event.payload as PromptWizardLibraryChangedEventPayload),
      );
    } else if (event.type === 'prompt_wizard.analysis_progress') {
      this.wizardProgressListeners.forEach((listener) =>
        notifyListener(listener, event.payload as PromptWizardAnalysisProgressEventPayload),
      );
    }
    this.eventListeners.forEach((listener) => notifyListener(listener, event));
  }
}

class StudioEventStreamLease implements StudioEventStream {
  private closed = false;

  constructor(
    private readonly stream: StudioEventStream,
    private readonly release: () => void,
  ) {}

  onJobUpdate(jobIdOrWildcard: string, callback: Listener<Job>) {
    return this.closed ? () => {} : this.stream.onJobUpdate(jobIdOrWildcard, callback);
  }

  onAssetAdded(callback: Listener<Asset>) {
    return this.closed ? () => {} : this.stream.onAssetAdded(callback);
  }

  onCatalogChanged(callback: Listener<StudioCatalogEventPayload>) {
    return this.closed ? () => {} : this.stream.onCatalogChanged(callback);
  }

  onLogAdded(callback: Listener<SystemLog>) {
    return this.closed ? () => {} : this.stream.onLogAdded(callback);
  }

  onOnboardingStage(callback: Listener<OnboardingStagePayload>) {
    return this.closed ? () => {} : this.stream.onOnboardingStage(callback);
  }

  onOnboardingProbe(callback: Listener<OnboardingProbe>) {
    return this.closed ? () => {} : this.stream.onOnboardingProbe(callback);
  }

  onAuthUpdated(callback: Listener<SubscriptionAuthUpdatedEventPayload>) {
    return this.closed ? () => {} : this.stream.onAuthUpdated(callback);
  }

  onWorkflowRunUpdated(callback: Listener<WorkflowRunUpdatedEventPayload>) {
    return this.closed ? () => {} : this.stream.onWorkflowRunUpdated(callback);
  }

  onConnectionChange(callback: Listener<boolean>) {
    return this.closed ? () => {} : this.stream.onConnectionChange(callback);
  }

  onRevisionGap(callback: Listener<void>) {
    return this.closed ? () => {} : (this.stream.onRevisionGap?.(callback) ?? (() => {}));
  }

  onProviderPaused(callback: Listener<ProviderPausedEventPayload>) {
    return this.closed ? () => {} : (this.stream.onProviderPaused?.(callback) ?? (() => {}));
  }

  onProviderResumed(callback: Listener<ProviderResumedEventPayload>) {
    return this.closed ? () => {} : (this.stream.onProviderResumed?.(callback) ?? (() => {}));
  }

  onPromptWizardLibraryChanged(callback: Listener<PromptWizardLibraryChangedEventPayload>) {
    return this.closed
      ? () => {}
      : (this.stream.onPromptWizardLibraryChanged?.(callback) ?? (() => {}));
  }

  onPromptWizardAnalysisProgress(callback: Listener<PromptWizardAnalysisProgressEventPayload>) {
    return this.closed
      ? () => {}
      : (this.stream.onPromptWizardAnalysisProgress?.(callback) ?? (() => {}));
  }

  onEvent(callback: Listener<StudioEvent | UnknownStudioEvent>) {
    return this.closed ? () => {} : (this.stream.onEvent?.(callback) ?? (() => {}));
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.release();
  }
}

const sharedStreams = new Map<string, { stream: BrowserStudioEventStream; refCount: number }>();
const streamOwners = new WeakMap<StudioEventStream, StudioEventStream>();

/**
 * Create a live SSE stream for backend events. Consumers should reuse the same
 * instance when they need correlated job and asset updates.
 */
export function createStudioEventStream(apiBase?: string): StudioEventStream {
  const resolvedApiBase = apiBase ?? getStudioApiBase();
  let entry = sharedStreams.get(resolvedApiBase);
  if (!entry) {
    entry = {
      stream: new BrowserStudioEventStream(resolvedApiBase),
      refCount: 0,
    };
    sharedStreams.set(resolvedApiBase, entry);
  }

  entry.refCount += 1;

  const lease = new StudioEventStreamLease(entry.stream, () => {
    entry.refCount -= 1;
    if (entry.refCount > 0) return;
    entry.stream.close();
    sharedStreams.delete(resolvedApiBase);
  });
  streamOwners.set(lease, entry.stream);
  return lease;
}

interface JobObservation {
  result: Promise<JobStatusSnapshot>;
  consumers: number;
  dispose: () => void;
}

const jobObservations = new WeakMap<StudioEventStream, Map<string, JobObservation>>();

function acquireJobObservation(stream: StudioEventStream, jobId: string) {
  const owner = streamOwners.get(stream) ?? stream;
  let observations = jobObservations.get(owner);
  if (!observations) {
    observations = new Map();
    jobObservations.set(owner, observations);
  }
  const existing = observations.get(jobId);
  if (existing) {
    existing.consumers += 1;
    return existing;
  }

  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let requestController: AbortController | undefined;
  let eventVersion = 0;
  let latestUpdatedAt = Number.NEGATIVE_INFINITY;
  let hasSnapshot = false;
  let refreshRequested = false;
  let failures = 0;
  const subscriptions: Unsubscribe[] = [];
  let resolve!: (job: JobStatusSnapshot) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<JobStatusSnapshot>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  const observation: JobObservation = {
    result: promise,
    consumers: 1,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      globalThis.clearTimeout(timer);
      requestController?.abort();
      subscriptions.splice(0).forEach((unsubscribe) => unsubscribe());
      if (observations.get(jobId) === observation) observations.delete(jobId);
    },
  };
  observations.set(jobId, observation);

  const handleJob = (job: JobStatusSnapshot) => {
    if (disposed || job.id !== jobId) return;
    const updatedAt = Date.parse(job.updatedAt);
    if (updatedAt < latestUpdatedAt) return;
    if (Number.isFinite(updatedAt)) latestUpdatedAt = updatedAt;
    if (!isTerminalStudioJobStatus(job.status)) return;
    observation.dispose();
    if (job.status === 'completed') resolve(job);
    else reject(createJobTerminalStatusError(job));
  };
  const schedule = (delay: number) => {
    if (disposed) return;
    globalThis.clearTimeout(timer);
    timer = globalThis.setTimeout(() => void reconcile(), delay);
  };
  const reconcile = async () => {
    if (disposed) return;
    if (requestController) {
      refreshRequested = true;
      return;
    }
    globalThis.clearTimeout(timer);
    const controller = new AbortController();
    requestController = controller;
    const version = eventVersion;
    const deadline = globalThis.setTimeout(() => controller.abort(), 10_000);
    try {
      const job = await getStudioJobStatus(jobId, controller.signal);
      if (disposed) return;
      failures = 0;
      hasSnapshot = true;
      // An event delivered during this read is newer than the request's snapshot.
      if (version === eventVersion || Date.parse(job.updatedAt) > latestUpdatedAt) handleJob(job);
    } catch {
      if (disposed) return;
      failures += 1;
      if (failures >= 5) {
        observation.dispose();
        reject(new JobObservationError(jobId));
      }
    } finally {
      globalThis.clearTimeout(deadline);
      requestController = undefined;
      if (!disposed) {
        const delay = failures > 0 ? Math.min(1000 * 2 ** (failures - 1), 30_000) : 30_000;
        schedule(refreshRequested && failures === 0 ? 0 : delay);
        refreshRequested = false;
      }
    }
  };
  const subscribe = (unsubscribe: Unsubscribe) => {
    if (disposed) unsubscribe();
    else subscriptions.push(unsubscribe);
  };
  subscribe(
    owner.onJobUpdate(jobId, (job) => {
      eventVersion += 1;
      if (!hasSnapshot && isTerminalStudioJobStatus(job.status)) {
        void reconcile();
        return;
      }
      handleJob(job);
    }),
  );
  let subscribing = true;
  subscribe(
    owner.onConnectionChange((connected) => {
      if (connected && !subscribing) void reconcile();
    }),
  );
  subscribing = false;
  if (owner.onRevisionGap) subscribe(owner.onRevisionGap(() => void reconcile()));
  void reconcile();
  return observation;
}

/** Observe one durable job. A caller deadline ends observation, never execution. */
export async function watchJob(
  stream: StudioEventStream,
  jobId: string,
  signal?: AbortSignal,
  timeoutMs?: number,
) {
  if (signal?.aborted) throw new JobWatchCancelledError();
  const observation = acquireJobObservation(stream, jobId);
  return new Promise<JobStatusSnapshot>((resolve, reject) => {
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const abort = () => {
      settle(() => reject(new JobWatchCancelledError()));
    };

    const cleanup = () => {
      globalThis.clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
      observation.consumers -= 1;
      if (observation.consumers === 0) observation.dispose();
    };

    const settle = (complete: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      complete();
    };

    observation.result.then(
      (job) => settle(() => resolve(job)),
      (error) => settle(() => reject(error)),
    );
    if (timeoutMs !== undefined && Number.isFinite(timeoutMs)) {
      timeout = globalThis.setTimeout(
        () => {
          settle(() => reject(new JobWatchTimeoutError(jobId)));
        },
        Math.max(0, timeoutMs),
      );
    }
    signal?.addEventListener('abort', abort);
    if (signal?.aborted) {
      abort();
      return;
    }
  });
}
