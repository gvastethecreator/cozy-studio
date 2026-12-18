import {
  STUDIO_RESET_CONFIRMATION,
  type HealthResponse,
  type OnboardingSetupRequest,
  type OnboardingSetupSuccessResponse,
  type StudioReadinessEnvelope,
  type StudioReadinessRefreshReason,
  type StudioResetResponse,
  type StudioRuntimeSnapshotResponse,
} from '../../packages/shared/src';
import { request } from './http';

export interface StudioReadinessRefreshOptions {
  reason?: StudioReadinessRefreshReason;
  force?: boolean;
}

const runtimeSnapshotCacheTtlMs = 1_000;
let runtimeSnapshotCache: { value: StudioRuntimeSnapshotResponse; cachedAt: number } | null = null;
let runtimeSnapshotGeneration = 0;
let runtimeSnapshotInFlight: {
  generation: number;
  promise: Promise<StudioRuntimeSnapshotResponse>;
} | null = null;
let passiveReadinessRefreshInFlight: Promise<StudioReadinessEnvelope> | null = null;
let forcedReadinessRefreshInFlight: Promise<StudioReadinessEnvelope> | null = null;
// Passive and forced refreshes share one lane: a newer read is never overtaken by server work
// that started earlier. The lane itself never rejects, so one failed probe cannot block the next.
let readinessRefreshLane: Promise<void> = Promise.resolve();

function invalidateRuntimeSnapshot() {
  runtimeSnapshotGeneration += 1;
  runtimeSnapshotCache = null;
}

export async function getStudioHealth(signal?: AbortSignal) {
  return request<HealthResponse>('/api/health', { signal });
}

export async function runOnboardingSetup(body: OnboardingSetupRequest) {
  const result = await request<OnboardingSetupSuccessResponse>('/api/onboarding/setup', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  invalidateRuntimeSnapshot();
  return result;
}

export async function getStudioRuntimeSnapshot({ bypassCache = false } = {}) {
  if (bypassCache) invalidateRuntimeSnapshot();

  const now = Date.now();
  if (
    !bypassCache &&
    runtimeSnapshotCache &&
    now - runtimeSnapshotCache.cachedAt < runtimeSnapshotCacheTtlMs
  ) {
    return runtimeSnapshotCache.value;
  }

  const generation = runtimeSnapshotGeneration;
  if (runtimeSnapshotInFlight?.generation === generation) {
    return runtimeSnapshotInFlight.promise;
  }

  const promise = request<StudioRuntimeSnapshotResponse>('/api/runtime/snapshot')
    .then((value) => {
      if (runtimeSnapshotGeneration === generation) {
        runtimeSnapshotCache = { value, cachedAt: Date.now() };
      }
      return value;
    })
    .finally(() => {
      if (runtimeSnapshotInFlight?.promise === promise) runtimeSnapshotInFlight = null;
    });
  runtimeSnapshotInFlight = { generation, promise };
  return promise;
}

export async function refreshStudioReadiness({
  reason = 'passive',
  force = false,
}: StudioReadinessRefreshOptions = {}) {
  const satisfying = force
    ? forcedReadinessRefreshInFlight
    : (forcedReadinessRefreshInFlight ?? passiveReadinessRefreshInFlight);
  if (satisfying) return satisfying;

  const refreshRequest = readinessRefreshLane.then(async () => {
    if (force) invalidateRuntimeSnapshot();
    const value = await request<StudioReadinessEnvelope>('/api/readiness/refresh', {
      method: 'POST',
      body: JSON.stringify({ reason, force }),
    });
    invalidateRuntimeSnapshot();
    return value;
  });
  readinessRefreshLane = refreshRequest.then(
    () => undefined,
    () => undefined,
  );

  if (force) forcedReadinessRefreshInFlight = refreshRequest;
  else passiveReadinessRefreshInFlight = refreshRequest;
  const clear = () => {
    if (force && forcedReadinessRefreshInFlight === refreshRequest)
      forcedReadinessRefreshInFlight = null;
    if (!force && passiveReadinessRefreshInFlight === refreshRequest)
      passiveReadinessRefreshInFlight = null;
  };
  void refreshRequest.then(clear, clear);
  return refreshRequest;
}

export async function resetStudioData() {
  return request<StudioResetResponse>('/api/studio/reset', {
    method: 'POST',
    body: JSON.stringify({ confirm: STUDIO_RESET_CONFIRMATION }),
  });
}
