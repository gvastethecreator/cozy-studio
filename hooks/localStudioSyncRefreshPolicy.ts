export interface LocalStudioSyncRefreshPolicy {
  onAssetAdded: () => void;
  onConnectionChange: (connected: boolean) => void;
  onRevisionGap: () => void;
  dispose: () => void;
}

export type LocalStudioSyncRefreshTrigger = 'asset_added' | 'connection_restored' | 'revision_gap';

type RefreshState =
  | { phase: 'idle' | 'disposed' }
  | { phase: 'running'; queued: LocalStudioSyncRefreshTrigger | null }
  | { phase: 'retry'; trigger: LocalStudioSyncRefreshTrigger; handle: unknown };

interface CreateLocalStudioSyncRefreshPolicyOptions {
  refreshBackendState: () => Promise<void>;
  onConnectionRestored?: () => void;
  scheduleRetry?: (callback: () => void, delayMs: number) => unknown;
  cancelRetry?: (handle: unknown) => void;
  maxRetryAttempts?: number;
}

export function createLocalStudioSyncRefreshPolicy({
  refreshBackendState,
  onConnectionRestored,
  scheduleRetry = (callback, delayMs) => {
    return setTimeout(callback, delayMs);
  },
  cancelRetry = (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  maxRetryAttempts = 2,
}: CreateLocalStudioSyncRefreshPolicyOptions): LocalStudioSyncRefreshPolicy {
  let state: RefreshState = { phase: 'idle' };
  let retryAttempts = 0;
  let lastConnectionState: boolean | null = null;

  const triggerPriority: Record<LocalStudioSyncRefreshTrigger, number> = {
    asset_added: 0,
    connection_restored: 1,
    revision_gap: 2,
  };

  const requestRefresh = (trigger: LocalStudioSyncRefreshTrigger) => {
    if (state.phase === 'disposed') return;
    if (state.phase === 'running') {
      if (!state.queued || triggerPriority[trigger] > triggerPriority[state.queued])
        state.queued = trigger;
      return;
    }
    // A fresh read takes over the pending retry, including its retry budget on failure.
    if (state.phase === 'retry') {
      cancelRetry(state.handle);
      if (triggerPriority[state.trigger] > triggerPriority[trigger]) trigger = state.trigger;
    }
    state = { phase: 'running', queued: null };
    const finish = (success: boolean) => {
      if (state.phase !== 'running') return;
      const { queued } = state;
      state = { phase: 'idle' };
      if (success) retryAttempts = 0;
      if (queued) {
        requestRefresh(
          !success && triggerPriority[trigger] > triggerPriority[queued] ? trigger : queued,
        );
      } else if (!success && trigger !== 'asset_added' && retryAttempts < maxRetryAttempts) {
        const retry: RefreshState = { phase: 'retry', trigger, handle: null };
        state = retry;
        retry.handle = scheduleRetry(
          () => {
            if (state !== retry) return;
            state = { phase: 'idle' };
            requestRefresh(trigger);
          },
          300 * 2 ** retryAttempts++,
        );
      }
    };
    void refreshBackendState().then(
      () => finish(true),
      () => finish(false),
    );
  };

  return {
    onAssetAdded: () => {
      requestRefresh('asset_added');
    },
    onConnectionChange: (connected: boolean) => {
      const previousConnectionState = lastConnectionState;
      lastConnectionState = connected;

      if (state.phase !== 'disposed' && connected && previousConnectionState === false) {
        onConnectionRestored?.();
        requestRefresh('connection_restored');
      }
    },
    onRevisionGap: () => {
      requestRefresh('revision_gap');
    },
    dispose: () => {
      if (state.phase === 'retry') cancelRetry(state.handle);
      state = { phase: 'disposed' };
    },
  };
}
