import { localizedServerText } from '../lib/serverText';
import { useEffect } from 'react';
import { rememberAppliedCommit } from '../lib/studioUpdateGuide';
import {
  checkRepositoryUpdates,
  forgetStudioRestart,
  getRepositoryUpdateStatus,
  readPendingStudioRestart,
} from '../services/studio-api/updates';
import type { ToastUiActionsValue } from '../contexts/ToastUiContext';
import {
  refreshRepositoryUpdateStatus,
  useRepositoryUpdateStatus,
} from './useRepositoryUpdateStatus';
import { t } from '../lib/i18n';

/** The page's own origin: the Vite UI in development, the server for a built UI. */
async function isStudioUiReachable() {
  try {
    const response = await fetch(new URL('/', window.location.href), {
      method: 'HEAD',
      cache: 'no-store',
      signal: AbortSignal.timeout(3_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function useRepositoryUpdateNotifications(
  enabled: boolean,
  addToast: ToastUiActionsValue['addToast'],
) {
  useRepositoryUpdateStatus();

  // "Notify me about updates" adds an hourly background check while Studio stays open;
  // the status bar renders "Update available" directly instead of emitting status toasts.
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let checking = false;
    async function check() {
      if (checking || document.visibilityState === 'hidden') return;
      checking = true;
      try {
        await checkRepositoryUpdates();
        if (!disposed) await refreshRepositoryUpdateStatus();
      } catch {
        /* Manual checks show errors inline. */
      } finally {
        if (!disposed) checking = false;
      }
    }
    const timer = setInterval(() => void check(), 60 * 60 * 1000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [enabled]);

  useEffect(() => {
    let disposed = false;
    let polling = false;
    async function pollRestart() {
      const pending = readPendingStudioRestart();
      if (!pending || polling) return;
      if (Date.now() - pending.startedAt > 8 * 60 * 1000) {
        forgetStudioRestart();
        addToast(t('updates.notice.noReconnect'), 'error');
        return;
      }
      polling = true;
      try {
        const status = await getRepositoryUpdateStatus();
        if (disposed) return;
        if (status.instanceId !== pending.instanceId) {
          // The launcher starts the backend and the UI together: reload only once the UI answers.
          if (!(await isStudioUiReachable())) return;
          if (disposed) return;
          if (status.source === 'git' && pending.appliedCommit)
            rememberAppliedCommit(status.instanceId, pending.appliedCommit);
          forgetStudioRestart();
          window.location.reload();
        } else if (status.phase === 'error') {
          forgetStudioRestart();
          addToast(
            status.error
              ? localizedServerText(status.errorText, status.error)
              : t('updates.notice.updateFailed'),
            'error',
          );
        }
      } catch {
        /* The server is expected to disconnect during restart. */
      } finally {
        polling = false;
      }
    }
    void pollRestart();
    const timer = setInterval(() => void pollRestart(), 1500);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [addToast]);
}
