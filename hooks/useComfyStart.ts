import { useState } from 'react';
import { useT } from '../lib/i18n';
import type { ComfyLaunchGrantRequest } from '../packages/shared/src/extensionApi/comfyLauncher';
import {
  answerComfyLaunchRequest,
  getComfyLaunchState,
  startComfyLauncher,
  stopComfyLauncherStart,
} from '../services/studio-api/comfyLauncher';
import { StudioApiError } from '../services/studio-api/http';
import { refreshComfyServer, useComfyServer } from './useComfyServer';

/**
 * The user's Start ComfyUI and Stop start, with the permission card of an install's first start
 * (Extension API 1.6.0). Create's button and the status widget share it.
 */
export function useComfyStart({
  onStarted,
}: { onStarted?: (url: string, handle: string | null) => void } = {}) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [request, setRequest] = useState<ComfyLaunchGrantRequest | null>(null);
  // A server that answers ends an old note, so it does not come back when ComfyUI stops.
  if (useComfyServer()?.server && note) setNote(null);

  const start = async (installId?: string) => {
    setBusy(true);
    setNote(null);
    try {
      const { result } = await startComfyLauncher(installId);
      if (result.state === 'running') {
        onStarted?.(result.url, result.handle);
        return;
      }
      if (result.state === 'stopped') return;
      if (result.reason === 'desktop') {
        setNote(t('create.comfyStartDesktop'));
        return;
      }
      const state = await getComfyLaunchState();
      setRequest(state.requests.find((entry) => entry.id === result.requestId) ?? null);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      // The launcher's own reason already says that ComfyUI did not start.
      const complete = error instanceof StudioApiError && error.code === 'start_failed';
      setNote(complete ? reason : t('create.comfyStartFailed', { reason }));
    } finally {
      setBusy(false);
      refreshComfyServer();
    }
  };

  const answer = async (card: ComfyLaunchGrantRequest, allow: boolean) => {
    setBusy(true);
    try {
      await answerComfyLaunchRequest(card.id, allow);
    } catch {
      // The card is gone already; the next Start asks again.
    }
    setRequest(null);
    setBusy(false);
    if (allow) await start(card.installId);
  };

  const stopStart = () => {
    stopComfyLauncherStart().then(
      () => refreshComfyServer(),
      () => refreshComfyServer(),
    );
  };

  return {
    busy,
    note,
    request,
    start,
    answer,
    stopStart,
    dismiss: () => setRequest(null),
  };
}
