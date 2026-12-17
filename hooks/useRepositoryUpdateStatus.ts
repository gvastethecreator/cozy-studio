import { useEffect, useSyncExternalStore } from 'react';
import type { RepositoryUpdateStatus } from '../packages/shared/src/repositoryUpdates';
import {
  applyRepositoryUpdate,
  checkRepositoryUpdates,
  forgetStudioRestart,
  getRepositoryUpdateStatus,
  readPendingStudioRestart,
  rememberStudioRestart,
  restartStudio,
} from '../services/studio-api/updates';
import { createStudioEventStream } from '../services/studioEventSource';
import { t } from '../lib/i18n';

const SKIPPED_VERSION_KEY = 'cozy-studio-skipped-update';

/** What this page is asking the server to do now; a poll or an event is not an action. */
export type RepositoryUpdateAction = 'idle' | 'checking' | 'applying' | 'restarting';

export interface RepositoryUpdateStoreSnapshot {
  status: RepositoryUpdateStatus | null;
  /** True while action is not idle. */
  busy: boolean;
  action: RepositoryUpdateAction;
  error: string | null;
  connectionError: string | null;
  skippedVersion: string | null;
}

let snapshot: RepositoryUpdateStoreSnapshot = {
  status: null,
  busy: false,
  action: 'idle',
  error: null,
  connectionError: null,
  skippedVersion:
    typeof window !== 'undefined' ? window.localStorage.getItem(SKIPPED_VERSION_KEY) : null,
};

const listeners = new Set<() => void>();
let startupPollTimer: ReturnType<typeof setInterval> | null = null;
let fastPollTimer: ReturnType<typeof setInterval> | null = null;
// Counts errors set by this page, so a poll that began earlier never clears a newer one.
let errorSeq = 0;
let activeSubscribers = 0;
let polling = false;
let startupPolls = 0;
let sseCleanup: (() => void) | null = null;

function emit() {
  for (const listener of listeners) listener();
}

function setSnapshot(patch: Partial<RepositoryUpdateStoreSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  emit();
  syncFastPoll();
}

function setAction(action: RepositoryUpdateAction) {
  setSnapshot({ action, busy: action !== 'idle' });
}

/** A status that shows no failure also ends an old request error. */
function adoptStatus(status: RepositoryUpdateStatus, seq: number) {
  setSnapshot({
    status,
    connectionError: null,
    ...(status.phase !== 'error' && seq === errorSeq ? { error: null } : {}),
  });
}

/** One poll for the whole page, only while an update or a restart is in progress. */
function shouldFastPoll() {
  const phase = snapshot.status?.phase;
  return phase === 'updating' || phase === 'restarting' || readPendingStudioRestart() !== null;
}

function syncFastPoll() {
  if (activeSubscribers === 0 || !shouldFastPoll()) {
    if (fastPollTimer) {
      clearInterval(fastPollTimer);
      fastPollTimer = null;
    }
    return;
  }
  if (fastPollTimer) return;
  fastPollTimer = setInterval(() => {
    if (!shouldFastPoll()) syncFastPoll();
    else void refreshRepositoryUpdateStatus();
  }, 2500);
}

export function skipRepositoryUpdateVersion(version: string | null) {
  if (typeof window !== 'undefined') {
    if (version) window.localStorage.setItem(SKIPPED_VERSION_KEY, version);
    else window.localStorage.removeItem(SKIPPED_VERSION_KEY);
  }
  setSnapshot({ skippedVersion: version });
}

export async function refreshRepositoryUpdateStatus() {
  if (polling) return snapshot.status;
  polling = true;
  const seq = errorSeq;
  try {
    const status = await getRepositoryUpdateStatus();
    adoptStatus(status, seq);
    return status;
  } catch (cause) {
    setSnapshot({
      connectionError: cause instanceof Error ? cause.message : t('updates.err.read'),
    });
    return null;
  } finally {
    polling = false;
  }
}

export async function triggerRepositoryUpdateCheck() {
  setSnapshot({ busy: true, action: 'checking', error: null });
  try {
    const status = await checkRepositoryUpdates();
    setSnapshot({ status, connectionError: null });
    return status;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : t('updates.err.check');
    errorSeq += 1;
    setSnapshot({ error: message });
    throw cause;
  } finally {
    if (snapshot.action === 'checking') setAction('idle');
  }
}

export async function triggerRepositoryUpdateApply(commit: string) {
  setSnapshot({ busy: true, action: 'applying', error: null });
  try {
    const status = await applyRepositoryUpdate(commit);
    rememberStudioRestart(status.instanceId, status.source === 'git' ? commit : undefined);
    setSnapshot({ status, connectionError: null });
    return status;
  } catch (cause) {
    forgetStudioRestart();
    const message = cause instanceof Error ? cause.message : t('updates.err.apply');
    errorSeq += 1;
    setSnapshot({ error: message });
    throw cause;
  } finally {
    if (snapshot.action === 'applying') setAction('idle');
  }
}

export async function triggerStudioRestart(force = false) {
  setSnapshot({ busy: true, action: 'restarting', error: null });
  try {
    const status = await restartStudio(force);
    rememberStudioRestart(status.instanceId);
    setSnapshot({ status, connectionError: null });
    return status;
  } catch (cause) {
    forgetStudioRestart();
    const message = cause instanceof Error ? cause.message : t('updates.err.restart');
    errorSeq += 1;
    setSnapshot({ error: message });
    throw cause;
  } finally {
    if (snapshot.action === 'restarting') setAction('idle');
  }
}

function startSharedWatchers() {
  if (startupPollTimer) return;
  startupPolls = 0;
  const pollStartup = async () => {
    const status = await refreshRepositoryUpdateStatus();
    if (!status) {
      if (++startupPolls >= 20 && startupPollTimer) {
        clearInterval(startupPollTimer);
        startupPollTimer = null;
      }
      return;
    }
    if (status.checkedAt || status.phase === 'error' || ++startupPolls >= 20) {
      if (startupPollTimer) {
        clearInterval(startupPollTimer);
        startupPollTimer = null;
      }
    }
  };
  void pollStartup();
  startupPollTimer = setInterval(() => void pollStartup(), 3000);
  syncFastPoll();

  if (!sseCleanup && typeof window !== 'undefined') {
    const stream = createStudioEventStream();
    const unsubscribe =
      stream.onEvent?.((event) => {
        if (event.type === 'update.status' && event.payload && typeof event.payload === 'object') {
          adoptStatus(event.payload as RepositoryUpdateStatus, errorSeq);
        }
      }) ?? (() => {});
    sseCleanup = () => {
      unsubscribe();
      stream.close();
    };
  }
}

function stopSharedWatchers() {
  if (startupPollTimer) {
    clearInterval(startupPollTimer);
    startupPollTimer = null;
  }
  if (fastPollTimer) {
    clearInterval(fastPollTimer);
    fastPollTimer = null;
  }
  sseCleanup?.();
  sseCleanup = null;
}

export function useRepositoryUpdateStatus() {
  useEffect(() => {
    activeSubscribers += 1;
    startSharedWatchers();
    return () => {
      activeSubscribers = Math.max(0, activeSubscribers - 1);
      if (activeSubscribers === 0) stopSharedWatchers();
    };
  }, []);

  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => snapshot,
    () => snapshot,
  );

  return {
    ...current,
    refresh: refreshRepositoryUpdateStatus,
    check: triggerRepositoryUpdateCheck,
    apply: triggerRepositoryUpdateApply,
    restart: triggerStudioRestart,
    skipVersion: skipRepositoryUpdateVersion,
  };
}
