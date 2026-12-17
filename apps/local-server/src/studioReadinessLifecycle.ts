import type {
  CodexRuntimeDoctorReport,
  LocalCodexSessionResponse,
  StudioReadinessEnvelope,
  StudioReadinessRefreshRequest,
} from '../../../packages/shared/src';
import { readStudioChatgptSession } from './codex/chatgptAccountHttp';
import { refreshCodexRuntimeDoctor } from './providers/codex/codexRuntimeDoctor';

interface StudioReadinessLifecycleDependencies {
  now?: () => Date;
  maxAgeMs?: number;
  /** `fresh` asks for a probe that starts now, not one already running. */
  probeCodexRuntime?: (options?: { fresh?: boolean }) => Promise<CodexRuntimeDoctorReport>;
  readLocalCodexSession: () => Promise<LocalCodexSessionResponse>;
  /** Reads the Studio ChatGPT sign-in over HTTP; null when there is none. Never starts app-server. */
  readChatgptSession?: () => Promise<LocalCodexSessionResponse | null>;
  isAppServerRunning: () => boolean;
}

const forceableRefreshReasons = new Set<StudioReadinessRefreshRequest['reason']>([
  'manual',
  'session_verify',
  'app_server_change',
]);

export interface StudioReadinessLifecycle {
  readSnapshot(): StudioReadinessEnvelope;
  refresh(request: StudioReadinessRefreshRequest): Promise<StudioReadinessEnvelope>;
  dispose(): void;
}

export function createStudioReadinessLifecycle({
  now = () => new Date(),
  maxAgeMs = 30_000,
  probeCodexRuntime = refreshCodexRuntimeDoctor,
  readLocalCodexSession,
  readChatgptSession = readStudioChatgptSession,
  isAppServerRunning,
}: StudioReadinessLifecycleDependencies): StudioReadinessLifecycle {
  let disposed = false;
  let expiresAt = 0;
  let inFlight: Promise<StudioReadinessEnvelope> | null = null;
  // Each probe gets a number. Only the newest one may write the snapshot.
  let generation = 0;
  let snapshot: StudioReadinessEnvelope = {
    revision: 0,
    observedAt: null,
    freshness: 'unknown',
    refreshState: 'idle',
    lastAttemptAt: null,
    lastSuccessAt: null,
    codexRuntime: null,
    localCodexSession: null,
    chatgptSession: null,
  };

  const readSnapshot = () => {
    if (snapshot.freshness === 'fresh' && expiresAt <= now().getTime()) {
      return { ...snapshot, freshness: 'stale' as const };
    }
    return snapshot;
  };

  const refresh = (request: StudioReadinessRefreshRequest) => {
    if (disposed) return Promise.reject(new Error('Studio Readiness lifecycle is disposed'));
    const force = request.force === true && forceableRefreshReasons.has(request.reason);
    if (!force && readSnapshot().freshness === 'fresh') {
      return Promise.resolve(snapshot);
    }
    // A forced refresh follows an action (sign-in, start): a probe that began before it cannot
    // answer for the new state, so it starts anew and the older answer is dropped.
    if (inFlight && !force) return inFlight;

    const run = ++generation;
    const attemptedAt = now().toISOString();
    snapshot = { ...readSnapshot(), refreshState: 'refreshing', lastAttemptAt: attemptedAt };
    const probing: Promise<StudioReadinessEnvelope> = (async () => {
      try {
        const codexRuntime = await probeCodexRuntime({ fresh: force });
        const [codexSession, chatgptSession] = await Promise.all([
          codexRuntime.canRunJobs && isAppServerRunning() ? readLocalCodexSession() : null,
          readChatgptSession(),
        ]);
        const localCodexSession = codexSession ?? chatgptSession;
        if (disposed) throw new Error('Studio Readiness lifecycle is disposed');
        if (run !== generation) return (await inFlight) ?? snapshot;
        const observedAt = now().toISOString();
        expiresAt = now().getTime() + maxAgeMs;
        snapshot = {
          revision: snapshot.revision + 1,
          observedAt,
          freshness: 'fresh',
          refreshState: 'idle',
          lastAttemptAt: attemptedAt,
          lastSuccessAt: observedAt,
          codexRuntime,
          localCodexSession,
          chatgptSession,
        };
        return snapshot;
      } catch (error) {
        if (run !== generation && inFlight) return inFlight;
        if (!disposed) {
          snapshot = {
            ...readSnapshot(),
            refreshState: 'failed',
            lastAttemptAt: attemptedAt,
          };
        }
        throw error;
      } finally {
        if (run === generation) inFlight = null;
      }
    })();
    inFlight = probing;
    return probing;
  };

  return {
    readSnapshot,
    refresh,
    dispose() {
      disposed = true;
    },
  };
}
