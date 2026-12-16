import { useState } from 'react';
import {
  IconAlertTriangleFilled,
  IconExternalLink,
  IconPlayerPlay,
  IconPlayerStop,
  IconSettings,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useComfyServer, useComfyServerRefresh } from '../../hooks/useComfyServer';
import { useComfyStart } from '../../hooks/useComfyStart';
import { useCodeExtensions } from '../../lib/codeExtensionState';
import {
  comfyFrameUrl,
  comfyStatus,
  comfyTabUrl,
  openComfyView,
  studioCanFrameComfy,
} from '../../lib/comfyView';
import { useT } from '../../lib/i18n';
import { localizedServerText } from '../../lib/serverText';
import { openStudioSettings, openStudioSettingsExtension } from '../../lib/studioSettingsDomains';
import { holdComfyServer } from '../../services/studio-api/comfyLauncher';
import {
  COMFY_STATUS_LABELS,
  ComfyDot,
  ComfyElapsed,
  ComfyIcon,
  ComfyOpenLogButton,
  ComfyStopControl,
  SoftHeight,
} from '../comfy/comfyParts';
import { ComfyLaunchGrantCard } from '../extensions/ComfyLaunchGrantCard';

/** The extension Studio's sources publish to start ComfyUI. */
const COMFY_EXTENSION_ID = 'cozy.comfyui';

/**
 * ComfyUI in the status bar: off, starting, running (by Studio or not) or failed, with the actions
 * that apply. Nothing shows when no ComfyUI is detected and no extension starts one.
 */
export function ComfyStatusPill() {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  // While Stop asks, its question is the only action.
  const [asking, setAsking] = useState(false);
  const state = useComfyServer();
  useComfyServerRefresh(open);
  const start = useComfyStart();
  // An installed extension that is off needs turning on, not adding.
  const installed = useCodeExtensions().some((item) => item.id === COMFY_EXTENSION_ID);
  if (!state || (!state.detected && !state.launcher)) return null;

  const { launcher, server } = state;
  const status = comfyStatus(state, start.busy);
  const label = t(COMFY_STATUS_LABELS[status]);
  const tabUrl = comfyTabUrl(server);
  const framed = comfyFrameUrl(server) !== null && server?.frameable !== false;
  const stops = !server
    ? null
    : server.idle === null
      ? t('comfyWidget.externalNote')
      : server.idle === 'held'
        ? t('comfyWidget.held')
        : t('comfyWidget.idle', { count: server.idle });
  const starting = status === 'starting';
  const failure = status === 'failed' ? launcher?.failure : null;
  const running = server && !starting ? server : null;
  const canAdd = !launcher && !(state.desktop && !server);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="ghost" />}
        type="button"
        data-comfy-pill=""
        aria-expanded={open}
        aria-label={t('comfyWidget.ariaLabel', { state: label })}
        data-tooltip={t('comfyWidget.ariaLabel', { state: label })}
        className="studio-status-item"
      >
        <span className="relative grid shrink-0 place-items-center">
          <ComfyIcon size={14} />
          <ComfyDot
            status={status}
            className="absolute -right-1 -bottom-0.5 size-[7px] ring-2 ring-[color:var(--studio-chrome)]"
          />
        </span>
        <span className="hidden whitespace-nowrap sm:inline">ComfyUI</span>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        className="w-80 max-w-[92vw] p-3 text-xs"
        aria-label="ComfyUI"
      >
        <SoftHeight>
          <div className="flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_7%,transparent)] text-[color:var(--wb-ink)] shadow-[var(--shadow-raised)]">
              <ComfyIcon size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-[color:var(--wb-ink)]">
                ComfyUI
              </span>
              <span
                role="status"
                className="flex min-w-0 items-center gap-1.5 text-[color:var(--wb-muted)]"
              >
                <ComfyDot status={status} className="size-1.5" />
                <span className="truncate">{label}</span>
                {starting && launcher?.startingSince ? (
                  <ComfyElapsed since={launcher.startingSince} />
                ) : null}
              </span>
            </span>
            {asking ? null : (
              <Button
                data-tooltip={t('comfyWidget.settings')}
                type="button"
                variant="ghost"
                size="icon-sm"
                className="self-start"
                aria-label={t('comfyWidget.settings')}
                onClick={() => {
                  setOpen(false);
                  openStudioSettings('library', 'importSources');
                }}
              >
                <IconSettings aria-hidden="true" />
              </Button>
            )}
          </div>

          {starting ? <div aria-hidden="true" className="comfy-progress" /> : null}

          {running ? (
            <dl className="comfy-fade m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_5%,transparent)] px-3 py-2.5">
              <dt className="text-[color:var(--wb-muted)]">{t('comfyWidget.address')}</dt>
              <dd className="m-0 truncate font-mono text-[color:var(--wb-ink)]" title={running.url}>
                {running.url.replace(/^https?:\/\//, '')}
              </dd>
              {running.version ? (
                <>
                  <dt className="text-[color:var(--wb-muted)]">{t('comfyWidget.version')}</dt>
                  <dd className="m-0 truncate text-[color:var(--wb-ink)]">{running.version}</dd>
                </>
              ) : null}
              <dt className="text-[color:var(--wb-muted)]">{t('comfyWidget.stops')}</dt>
              <dd className="m-0 text-[color:var(--wb-ink)]">{stops}</dd>
            </dl>
          ) : null}

          {failure ? (
            <div className="comfy-fade flex items-start gap-2 rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-danger)_12%,transparent)] px-3 py-2.5 text-[color:var(--wb-ink)]">
              <IconAlertTriangleFilled
                aria-hidden="true"
                className="mt-px size-3.5 shrink-0 text-[color:var(--wb-danger)]"
              />
              <p className="m-0 min-w-0">{localizedServerText(failure.text, failure.message)}</p>
            </div>
          ) : null}
          {!server && state.desktop && !launcher ? (
            <p className="m-0 text-[color:var(--wb-muted)]">{t('create.comfyStartDesktop')}</p>
          ) : null}
          {/* A failed start already says why above. */}
          {start.note && !failure ? (
            <p className="m-0 text-[color:var(--wb-muted)]">{start.note}</p>
          ) : null}
          {start.request ? (
            <ComfyLaunchGrantCard
              request={start.request}
              busy={start.busy}
              onAnswer={(card, allow) => void start.answer(card, allow)}
            />
          ) : null}

          {/* While the permission card asks, its two buttons are the actions. */}
          {start.request ? null : (
            <div
              className={cn(
                'flex flex-wrap items-center gap-2',
                // The progress line already separates while starting.
                !starting && 'border-t border-[color:var(--wb-line)] pt-3',
              )}
            >
              {failure?.log ? <ComfyOpenLogButton /> : null}
              {server && tabUrl && !asking && !starting ? (
                // Next to Open interface the tab is the second choice: an icon, as in the view.
                <Button
                  type="button"
                  size={framed ? 'icon-sm' : 'sm'}
                  variant={framed ? 'ghost' : 'default'}
                  className={framed ? undefined : 'order-last flex-1'}
                  aria-label={t('comfyWidget.openTab')}
                  data-tooltip={
                    framed
                      ? t('comfyWidget.openTab')
                      : studioCanFrameComfy()
                        ? undefined
                        : t('comfyWidget.tabOnly')
                  }
                  onClick={() => {
                    // Opening it either way keeps ComfyUI on while the user works in it.
                    if (server.handle) void holdComfyServer(server.handle).catch(() => undefined);
                    window.open(tabUrl, '_blank', 'noopener,noreferrer');
                  }}
                >
                  <IconExternalLink aria-hidden="true" />
                  {framed ? null : t('comfyWidget.openTab')}
                </Button>
              ) : null}
              {server?.handle && !starting ? (
                <ComfyStopControl handle={server.handle} onAsking={setAsking} stacked />
              ) : null}
              {framed && !starting && !asking ? (
                <Button
                  type="button"
                  size="sm"
                  className="flex-1"
                  onClick={() => {
                    setOpen(false);
                    openComfyView();
                  }}
                >
                  {t('comfyWidget.open')}
                </Button>
              ) : null}
              {starting ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="flex-1"
                  onClick={start.stopStart}
                >
                  <IconPlayerStop aria-hidden="true" />
                  {t('comfyLaunch.stopStart')}
                </Button>
              ) : null}
              {launcher && !server && !starting ? (
                <Button
                  type="button"
                  size="sm"
                  className="flex-1"
                  data-tooltip={t('create.comfyStartNote', { extension: launcher.title })}
                  onClick={() => void start.start()}
                >
                  <IconPlayerPlay aria-hidden="true" />
                  {t(failure ? 'comfyWidget.startAgain' : 'create.comfyStart')}
                </Button>
              ) : null}
              {canAdd ? (
                <Button
                  type="button"
                  size="sm"
                  variant={server ? 'secondary' : 'default'}
                  className="flex-1"
                  data-tooltip={t('comfyWidget.addExtensionNote')}
                  onClick={() => {
                    setOpen(false);
                    openStudioSettingsExtension(COMFY_EXTENSION_ID);
                  }}
                >
                  {t(installed ? 'comfyWidget.enableExtension' : 'comfyWidget.addExtension')}
                </Button>
              ) : null}
            </div>
          )}
        </SoftHeight>
      </PopoverContent>
    </Popover>
  );
}
