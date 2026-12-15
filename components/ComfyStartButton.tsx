import { useCallback, useEffect, useRef, useState } from 'react';
import { IconPlayerPlay, IconPlayerStop } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent } from '@/components/ui/popover';
import { useT } from '../lib/i18n';
import { openStudioSettings } from '../lib/studioSettingsDomains';
import {
  COMFY_LAUNCHER_EVENT,
  type ComfyLaunchGrantRequest,
  type ComfyLauncherSummary,
} from '../packages/shared/src/extensionApi/comfyLauncher';
import {
  answerComfyLaunchRequest,
  getComfyLaunchState,
  getComfyLauncher,
  startComfyLauncher,
  stopComfyLauncherStart,
} from '../services/studio-api/comfyLauncher';
import { createStudioEventStream } from '../services/studioEventSource';
import { ComfyLaunchGrantCard } from './extensions/ComfyLaunchGrantCard';

/**
 * Create's Start ComfyUI next to "ComfyUI is not running" (Extension API 1.6.0). It shows only when
 * an enabled extension declares `comfyLauncher`; that extension picks the install and Studio's host
 * starts it. The first start of an install asks the user in a card here; the notice clears when
 * the server answers.
 */
export function ComfyStartButton({
  onStarted,
}: {
  onStarted: (url: string, handle: string | null) => void;
}) {
  const { t } = useT();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [launcher, setLauncher] = useState<ComfyLauncherSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [request, setRequest] = useState<ComfyLaunchGrantRequest | null>(null);

  // A start the user stopped fails like any other; that failure is not news.
  const stopped = useRef(false);

  const load = useCallback(() => {
    getComfyLauncher().then(
      ({ launcher: next }) => setLauncher(next),
      () => setLauncher(null),
    );
  }, []);
  useEffect(() => {
    load();
    const stream = createStudioEventStream();
    const off = stream.onEvent?.((event) => {
      if ((event as { type?: string }).type === COMFY_LAUNCHER_EVENT) load();
    });
    return () => {
      off?.();
      stream.close();
    };
  }, [load]);

  const start = async () => {
    setBusy(true);
    setNote(null);
    stopped.current = false;
    try {
      const { result } = await startComfyLauncher();
      if (result.state === 'running') {
        onStarted(result.url, result.handle);
        return;
      }
      if (result.reason === 'desktop') {
        setNote(t('create.comfyStartDesktop'));
        return;
      }
      const state = await getComfyLaunchState();
      setRequest(state.requests.find((entry) => entry.id === result.requestId) ?? null);
    } catch (error) {
      if (stopped.current) return;
      setNote(
        t('create.comfyStartFailed', {
          reason: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      setBusy(false);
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
    if (allow) await start();
  };

  const stop = () => {
    stopped.current = true;
    stopComfyLauncherStart().then(({ launcher: next }) => setLauncher(next), load);
  };

  if (!launcher) return null;
  const starting = busy || launcher.starting;
  return (
    <>
      <Button
        ref={setAnchor}
        type="button"
        variant="secondary"
        size="sm"
        data-comfy-start={launcher.extensionId}
        data-tooltip={t('create.comfyStartNote', { extension: launcher.title })}
        disabled={starting}
        aria-busy={starting}
        aria-haspopup="dialog"
        aria-expanded={request !== null}
        onClick={() => void start()}
      >
        <IconPlayerPlay aria-hidden="true" />
        {starting ? t('create.comfyStarting') : t('create.comfyStart')}
      </Button>
      {launcher.starting ? (
        <Button type="button" variant="secondary" size="sm" onClick={stop}>
          <IconPlayerStop aria-hidden="true" />
          {t('comfyLaunch.stopStart')}
        </Button>
      ) : null}
      {note ? <span className="basis-full">{note}</span> : null}
      <Popover open={request !== null} onOpenChange={(open) => !open && setRequest(null)}>
        <PopoverContent
          anchor={anchor ?? undefined}
          side="top"
          align="start"
          initialFocus="[data-comfy-grant-dismiss]"
          className="w-[min(92vw,26rem)] p-(--space-1)"
          aria-label={t('comfyLaunch.grant.infoLabel')}
        >
          <ComfyLaunchGrantCard
            request={request}
            busy={busy}
            onAnswer={(card, allow) => void answer(card, allow)}
            inPopover
          />
        </PopoverContent>
      </Popover>
    </>
  );
}

export function ComfyProviderSettingsButton() {
  const { t } = useT();
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={() => openStudioSettings('providers', 'accounts')}
    >
      {t('settings.nav.providers')}
    </Button>
  );
}
