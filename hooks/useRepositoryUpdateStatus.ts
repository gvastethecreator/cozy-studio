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

export interface RepositoryUpdateStoreSnapshot {
  status: RepositoryUpdateStatus | null;
  busy: boolean;
  error: string | null;
  connectionError: string | null;
  skippedVersion: string | null;
}

let snapshot: RepositoryUpdateStoreSnapshot = {
  status: null,
  busy: false,
  error: null,
  connectionError: null,
  skippedVersion:
    typeof window !== 'undefined' ? window.localStorage.getItem(SKIPPED_VERSION_KEY) : null,
};

const listeners = new Set<() => void>();
let startupPollTimer: ReturnType<typeof setInterval> | null = null;
let restartPollTimer: ReturnType<typeof setInterval> | null = null;
let hourlyCheckTimer: ReturnType<typeof setInterval> | null = null;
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
  try {
    const status = await getRepositoryUpdateStatus();
    setSnapshot({ status, connectionError: null });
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
  setSnapshot({ busy: true, error: null });
  try {
    const status = await checkRepositoryUpdates();
    setSnapshot({ status, connectionError: null });
    return status;
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : t('updates.err.check');
    setSnapshot({ error: message });
    throw cause;
  } finally {
    setSnapshot({ busy: false });
  }
}

export async function triggerRepositoryUpdateApply(commit: string) {
  setSnapshot({ busy: true, error: null });
  try {
    const status = await applyRepositoryUpdate(commit);
    rememberStudioRestart(status.instanceId, status.source === 'git' ? commit : undefined);
    setSnapshot({ status, connectionError: null });
    return status;
  } catch (cause) {
    forgetStudioRestart();
    const message = cause instanceof Error ? cause.message : t('updates.err.apply');
    setSnapshot({ error: message });
    throw cause;
  } finally {
    setSnapshot({ busy: false });
  }
}

export async function triggerStudioRestart(force = false) {
  setSnapshot({ busy: true, error: null });
  try {
    const status = await restartStudio(force);
    rememberStudioRestart(status.instanceId);
    setSnapshot({ status, connectionError: null });
    return status;
  } catch (cause) {
    forgetStudioRestart();
    const message = cause instanceof Error ? cause.message : t('updates.err.restart');
    setSnapshot({ error: message });
    throw cause;
  } finally {
    setSnapshot({ busy: false });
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

  if (!sseCleanup && typeof window !== 'undefined') {
    const stream = createStudioEventStream();
    const unsubscribe =
      stream.onEvent?.((event) => {
        if (event.type === 'update.status' && event.payload && typeof event.payload === 'object') {
          setSnapshot({ status: event.payload as RepositoryUpdateStatus, connectionError: null });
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
  if (restartPollTimer) {
    clearInterval(restartPollTimer);
    restartPollTimer = null;
  }
  if (hourlyCheckTimer) {
    clearInterval(hourlyCheckTimer);
    hourlyCheckTimer = null;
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

  // Rapidly poll only while actively updating / restarting until Studio reconnects.
  const phase = current.status?.phase;
  useEffect(() => {
    const pending = readPendingStudioRestart();
    if (phase !== 'updating' && phase !== 'restarting' && !pending) return;
    const timer = setInterval(() => {
      void refreshRepositoryUpdateStatus();
    }, 2500);
    return () => clearInterval(timer);
  }, [phase]);

  return {
    ...current,
    refresh: refreshRepositoryUpdateStatus,
    check: triggerRepositoryUpdateCheck,
    apply: triggerRepositoryUpdateApply,
    restart: triggerStudioRestart,
    skipVersion: skipRepositoryUpdateVersion,
  };
}
