import { useState } from 'react';
import { IconPlayerStop } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent } from '@/components/ui/popover';
import { useT } from '../lib/i18n';
import { useComfyServer } from '../hooks/useComfyServer';
import { useComfyStart } from '../hooks/useComfyStart';
import { ComfyDot, ComfyIcon, ComfyOpenLogButton } from './comfy/comfyParts';
import { ComfyLaunchGrantCard } from './extensions/ComfyLaunchGrantCard';

/**
 * Start ComfyUI next to "ComfyUI is off" in Create and Settings (Extension API 1.6.0). It needs an
 * enabled extension that declares `comfyLauncher`; that extension picks the install and Studio's host
 * starts it. The first start of an install asks the user in a card here; the notice clears when
 * the server answers.
 */
export function ComfyStartButton({
  onStarted,
  short = false,
}: {
  onStarted?: (url: string, handle: string | null) => void;
  /** Where the row already names ComfyUI's provider, the button only says Start. */
  short?: boolean;
}) {
  const { t } = useT();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const launcher = useComfyServer()?.launcher;
  const { busy, note, request, start, answer, stopStart, dismiss } = useComfyStart({ onStarted });

  // Studio cannot start it, so the user does; the notice clears when the server answers.
  if (!launcher)
    return <span className="text-[color:var(--wb-muted)]">{t('create.comfyOpenIt')}</span>;
  // The line beside it already says that ComfyUI starts.
  if (launcher.starting)
    return (
      <Button type="button" variant="secondary" size="sm" onClick={stopStart}>
        <IconPlayerStop aria-hidden="true" />
        {t('comfyLaunch.stopStart')}
      </Button>
    );
  return (
    <>
      <Button
        ref={setAnchor}
        type="button"
        variant="secondary"
        size="sm"
        data-comfy-start={launcher.extensionId}
        data-tooltip={t('create.comfyStartNote', { extension: launcher.title })}
        disabled={busy}
        aria-busy={busy}
        aria-label={short && !busy ? t('create.comfyStart') : undefined}
        aria-haspopup="dialog"
        aria-expanded={request !== null}
        onClick={() => void start()}
      >
        <ComfyIcon size={14} />
        {t(busy ? 'create.comfyStarting' : short ? 'comfyWidget.start' : 'create.comfyStart')}
      </Button>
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

/** In Settings: why a ComfyUI provider cannot run now, with Start ComfyUI beside it. */
export function ComfyOffLine() {
  const { t } = useT();
  const starting = useComfyServer()?.launcher?.starting;
  return (
    <div className="settings-comfy-models comfy-fade" role="status">
      <div className="settings-comfy-models-line flex-wrap">
        {/* Off is not a fault: a grey dot and plain text, as in the status widget. */}
        <span className="flex grow items-center gap-2 whitespace-nowrap text-[color:var(--wb-ink)]">
          <ComfyDot status="off" className="size-1.5" />
          {t(starting ? 'create.comfyStartingLine' : 'create.comfyOff')}
        </span>
        <ComfyStartButton />
      </div>
    </div>
  );
}
