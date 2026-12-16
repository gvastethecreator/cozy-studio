import { useState } from 'react';
import { IconPlayerStop } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent } from '@/components/ui/popover';
import { useT } from '../lib/i18n';
import { openStudioSettings } from '../lib/studioSettingsDomains';
import { useComfyServer } from '../hooks/useComfyServer';
import { useComfyStart } from '../hooks/useComfyStart';
import { ComfyIcon, ComfyOpenLogButton } from './comfy/comfyParts';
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
  const launcher = useComfyServer()?.launcher;
  const { busy, note, request, start, answer, stopStart, dismiss } = useComfyStart({ onStarted });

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
        <ComfyIcon size={14} />
        {starting ? t('create.comfyStarting') : t('create.comfyStart')}
      </Button>
      {launcher.starting ? (
        <Button type="button" variant="secondary" size="sm" onClick={stopStart}>
          <IconPlayerStop aria-hidden="true" />
          {t('comfyLaunch.stopStart')}
        </Button>
      ) : null}
      {note ? <span className="basis-full">{note}</span> : null}
      {note && launcher.failure?.log ? <ComfyOpenLogButton /> : null}
      <Popover open={request !== null} onOpenChange={(open) => !open && dismiss()}>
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
