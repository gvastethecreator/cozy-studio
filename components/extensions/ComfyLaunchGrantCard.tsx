import { useEffect, useState, type ReactNode } from 'react';
import { IconPlayerPlay as Play } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { SettingsInfo } from '../settings/SettingsLayout';
import { useExtensionTitle } from '../../lib/codeExtensionState';
import { useT } from '../../lib/i18n';
import type { ComfyLaunchGrantRequest } from '../../packages/shared/src/extensionApi/comfyLauncher';

// The per-install grant of `comfy.launch` (Extension API 1.6.0): "Let {extension} start ComfyUI at
// {folder}?" with Allow and Not now. Settings → Extensions and Create's Start ComfyUI show it.

/** Opens and closes by height and fade; reduced motion shows and hides it at once. */
export function Reveal({ open, children }: { open: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(open));
    return () => cancelAnimationFrame(frame);
  }, [open]);
  return (
    <div
      aria-hidden={!open}
      className={`grid min-w-0 transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${shown ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
    >
      <div className="min-h-0 min-w-0 overflow-hidden">{children}</div>
    </div>
  );
}

export function ComfyLaunchGrantCard({
  request,
  busy,
  onAnswer,
  inPopover = false,
}: {
  request: ComfyLaunchGrantRequest | null;
  busy: boolean;
  onAnswer: (request: ComfyLaunchGrantRequest, allow: boolean) => void;
  /** A popover animates itself; the card then skips its own reveal. */
  inPopover?: boolean;
}) {
  const { t } = useT();
  const extensionTitle = useExtensionTitle();
  // Keep the last card while it closes.
  const [last, setLast] = useState(request);
  useEffect(() => {
    if (request) setLast(request);
  }, [request]);
  const shown = request ?? last;
  const question = shown
    ? t('comfyLaunch.grant.ask', {
        extension: extensionTitle(shown.extensionId, shown.extensionTitle),
        label: shown.label,
      })
    : '';
  const card = shown ? (
    <div
      data-comfy-grant={shown.id}
      role="region"
      aria-label={question}
      className="grid min-w-0 gap-1 rounded-[var(--wb-radius)] bg-[color:var(--accent-tint)] px-(--space-3) py-(--space-2)"
    >
      <div className="flex min-w-0 items-start gap-(--space-2)">
        <Play
          width={16}
          height={16}
          aria-hidden="true"
          className="mt-px shrink-0 text-[color:var(--wb-ink)]"
        />
        <span className="min-w-0 flex-1 text-xs font-medium text-[color:var(--wb-ink)]">
          {question}
        </span>
        <SettingsInfo label={t('comfyLaunch.grant.infoLabel')} text={t('comfyLaunch.grant.info')} />
      </div>
      <div className="flex min-w-0 items-center gap-(--space-2) pl-6">
        <code
          className="min-w-0 flex-1 truncate text-[11px] text-[color:var(--wb-muted)]"
          data-tooltip={shown.root}
        >
          {shown.root}
        </code>
        <span className="flex shrink-0 gap-(--space-1)">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-comfy-grant-dismiss=""
            disabled={busy || !request}
            onClick={() => onAnswer(shown, false)}
          >
            {t('comfyLaunch.grant.notNow')}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy || !request}
            data-tooltip={t('comfyLaunch.grant.allowNote')}
            onClick={() => onAnswer(shown, true)}
          >
            {t('comfyLaunch.grant.allow')}
          </Button>
        </span>
      </div>
    </div>
  ) : null;
  return inPopover ? card : <Reveal open={Boolean(request)}>{card}</Reveal>;
}
