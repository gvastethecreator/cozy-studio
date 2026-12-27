import { useCallback, useEffect, useEffectEvent, useReducer, useMemo, useRef } from 'react';
import {
  CATALOG_WORKSPACE_SEEN,
  WORKSPACE_APPEARANCE_CHANGED,
  notifyCatalogOrganizationChanged,
  notifyCatalogTagAppearanceChanged,
} from '../services/studio-api/catalog';
import { refreshCodeExtensions } from '../lib/codeExtensionState';
import { WORKSPACE_CHANGED, WORKSPACES_INVALIDATED } from '../services/studio-api/workspaces';
import { listStudioJobs } from '../services/studio-api/jobs';
import { listStudioLogs } from '../services/studio-api/logs';
import {
  createStudioEventStream,
  type StudioEventStream,
  watchJob,
} from '../services/studioEventSource';
import type { LogEntry } from '../types';
import type {
  JobStatusSnapshot,
  SystemLog as StudioLog,
  WorkspaceAppearanceChangedEventPayload,
} from '../packages/shared/src';
import type { ShellActivityJob } from '../lib/shellActivityJob';
import {
  catalogRefreshScopeFromEvent,
  type CatalogRefreshScope,
} from '../lib/catalogOperationResult';
import {
  buildMergedStudioLogs,
  countActiveServerJobs,
  INITIAL_LOCAL_STUDIO_SYNC_BACKEND_STATE,
  localStudioSyncBackendReducer,
} from './localStudioSyncProjection';
import { createLocalStudioSyncRefreshPolicy } from './localStudioSyncRefreshPolicy';
import { addToastToStore } from '../contexts/toastStore';
import { t } from '../lib/i18n';
import { createCatalogEventRefreshPolicy } from './catalogEventRefreshPolicy';
import type { ProviderPausedEventPayload } from '../packages/shared/src/workerContracts';
import { useLatestRef } from './useLatestRef';

interface UseLocalStudioSyncProps {
  logs: LogEntry[];
  log: (message: string) => void;
  onCatalogChanged?: (scope?: CatalogRefreshScope) => void | Promise<void>;
  /** A provider rejected the session and its queued jobs wait for sign-in. */
  onProviderPaused?: (payload: ProviderPausedEventPayload) => void;
}

export interface LocalStudioSyncActivity {
  studioJobs: ShellActivityJob[];
  mergedLogs: LogEntry[];
  activeServerJobCount: number;
  isBackendConnected: boolean;
}

export interface LocalStudioSyncResult {
  activity: LocalStudioSyncActivity;
  refreshBackendState: () => Promise<void>;
  waitForBackendJob: (
    jobId: string,
    signal?: AbortSignal,
    timeoutMs?: number,
  ) => Promise<JobStatusSnapshot>;
}

export function useLocalStudioSync({
  logs,
  log,
  onCatalogChanged,
  onProviderPaused,
}: UseLocalStudioSyncProps): LocalStudioSyncResult {
  const onProviderPausedRef = useLatestRef(onProviderPaused);
  const [backendState, dispatch] = useReducer(
    localStudioSyncBackendReducer,
    INITIAL_LOCAL_STUDIO_SYNC_BACKEND_STATE,
  );
  const isMountedRef = useRef(true);
  const streamRef = useRef<StudioEventStream | null>(null);
  const eventVersionRef = useRef(0);
  const refreshRequestRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const mergedLogs = useMemo(() => {
    return buildMergedStudioLogs(backendState.logs, logs);
  }, [logs, backendState.logs]);

  const activeServerJobCount = useMemo(() => {
    return countActiveServerJobs(backendState.jobs);
  }, [backendState.jobs]);

  const refreshBackendState = useCallback(async () => {
    const requestId = ++refreshRequestRef.current;
    try {
      if (!isMountedRef.current) {
        return;
      }

      const requestedAtVersion = eventVersionRef.current;
      const [backendJobs, backendLogs] = await Promise.all([listStudioJobs(), listStudioLogs()]);
      if (!isMountedRef.current || requestId !== refreshRequestRef.current) return;

      dispatch({
        type: 'refresh',
        jobs: [...backendJobs.open, ...backendJobs.history],
        logs: backendLogs,
        requestedAtVersion,
      });
    } catch (error) {
      if (!isMountedRef.current || requestId !== refreshRequestRef.current) {
        return;
      }

      dispatch({ type: 'disconnect' });
      log(
        `Local Codex backend sync failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }, [log]);

  // Closing a similar-images search changes the refresh target. Keep the
  // pending catalog event and apply it to the current view when it flushes.
  const refreshView = useEffectEvent((scope: CatalogRefreshScope) => onCatalogChanged?.(scope));

  useEffect(() => {
    // Policies are effect-owned so React StrictMode's setup-cleanup-setup cycle
    // always receives fresh, non-disposed instances.
    const catalogRefreshPolicy = createCatalogEventRefreshPolicy({
      refreshCatalog: async (scope) => {
        // Agents file new images into tags and collections, and single-image tag edits,
        // deletes and restores arrive as catalog.updated, so those menus refresh too.
        notifyCatalogOrganizationChanged();
        await refreshView(scope);
      },
    });
    const refreshPolicy = createLocalStudioSyncRefreshPolicy({
      refreshBackendState,
      onConnectionRestored: () => catalogRefreshPolicy.request({ kind: 'all' }),
    });
    void refreshBackendState().catch(() => undefined);

    const stream = createStudioEventStream();
    streamRef.current = stream;
    const unsubscribeJob = stream.onJobUpdate('*', (job) => {
      eventVersionRef.current += 1;
      dispatch({ type: 'job_update', job });
    });
    const unsubscribeAsset = stream.onAssetAdded(() => {
      refreshPolicy.onAssetAdded();
    });
    const unsubscribeCatalog = stream.onCatalogChanged((event) => {
      // Organizing kept the collection change, but a file stayed where it was (ADR 0018).
      if (event.type === 'catalog.batch_changed' && event.batch.fileMoveFailures)
        addToastToStore(
          t('library.organize.fileMoveFailed', { count: String(event.batch.fileMoveFailures) }),
          'error',
          8000,
        );
      // An agent can generate into a workspace this window has not loaded yet.
      if (event.type === 'catalog.created' && event.image.workspaceId)
        window.dispatchEvent(
          new CustomEvent(CATALOG_WORKSPACE_SEEN, { detail: event.image.workspaceId }),
        );
      catalogRefreshPolicy.request(catalogRefreshScopeFromEvent(event));
    });
    // Patch workspace edits in open windows without reloading the catalog.
    const unsubscribeAppearance =
      stream.onEvent?.((event) => {
        if (event.type === 'extensions.changed') void refreshCodeExtensions();
        if (event.type === 'workspace.changed') {
          window.dispatchEvent(new CustomEvent(WORKSPACE_CHANGED, { detail: event.payload }));
          return;
        }
        if (event.type !== 'workspace.appearance_changed') return;
        const payload = event.payload as WorkspaceAppearanceChangedEventPayload;
        window.dispatchEvent(new CustomEvent(WORKSPACE_APPEARANCE_CHANGED, { detail: payload }));
        notifyCatalogTagAppearanceChanged(payload);
      }) ?? (() => {});
    const unsubscribeLog = stream.onLogAdded((entry) => {
      dispatch({ type: 'log_added', entry });
    });
    const unsubscribeConnection = stream.onConnectionChange((connected) => {
      dispatch({ type: 'connection_change', connected });
      refreshPolicy.onConnectionChange(connected);
    });
    // HTTP reads can fail while the local stream stays open. Refresh the lists
    // without invalidating selections, the viewer or older pages of jobs.
    const refreshLists = () => {
      refreshPolicy.onRevisionGap();
      catalogRefreshPolicy.request({ kind: 'all' });
    };
    window.addEventListener('online', refreshLists);
    const unsubscribeRevisionGap =
      stream.onRevisionGap?.(() => {
        refreshLists();
        void refreshCodeExtensions();
        window.dispatchEvent(new Event(WORKSPACES_INVALIDATED));
      }) ?? (() => {});
    const unsubscribeProviderPaused =
      stream.onProviderPaused?.((payload) => onProviderPausedRef.current?.(payload)) ?? (() => {});

    return () => {
      unsubscribeProviderPaused();
      unsubscribeJob();
      unsubscribeAsset();
      unsubscribeCatalog();
      unsubscribeAppearance();
      unsubscribeLog();
      unsubscribeConnection();
      window.removeEventListener('online', refreshLists);
      unsubscribeRevisionGap();
      stream.close();
      refreshPolicy.dispose();
      catalogRefreshPolicy.dispose();
      if (streamRef.current === stream) {
        streamRef.current = null;
      }
    };
  }, [refreshBackendState]);

  const waitForBackendJob = useCallback(
    async (jobId: string, signal?: AbortSignal, timeoutMs?: number) => {
      const existingStream = streamRef.current;
      const stream = existingStream ?? createStudioEventStream();
      try {
        return await watchJob(stream, jobId, signal, timeoutMs);
      } finally {
        if (!existingStream) stream.close();
      }
    },
    [],
  );

  return {
    activity: {
      studioJobs: backendState.jobs,
      mergedLogs,
      activeServerJobCount,
      // False only after a failed attempt or a lost connection, not while connecting.
      isBackendConnected: backendState.connected !== false,
    },
    refreshBackendState,
    waitForBackendJob,
  };
}
