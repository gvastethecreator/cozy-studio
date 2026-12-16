import { useState } from 'react';
import {
  IconExternalLink,
  IconPlayerPlay,
  IconPlayerStop,
  IconSettings,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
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
import { COMFY_STATUS_LABELS, ComfyDot, ComfyStopControl } from '../comfy/comfyParts';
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
  const idle = !server
    ? null
    : server.idle === null
      ? t('comfyWidget.externalNote')
      : server.idle === 'held'
        ? t('comfyWidget.held')
        : t('comfyWidget.idle', { count: server.idle });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="ghost" />}
        type="button"
        data-comfy-pill=""
        aria-expanded={open}
        aria-label={t('comfyWidget.ariaLabel', { state: label })}
        data-tooltip={label}
        className="studio-status-item"
      >
        <ComfyDot status={status} />
        <span className="hidden whitespace-nowrap sm:inline">ComfyUI</span>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        className="w-80 max-w-[92vw] space-y-2 p-3 text-xs"
        aria-label="ComfyUI"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5 font-medium text-[color:var(--wb-ink)]">
            <ComfyDot status={status} />
            <span className="truncate">{label}</span>
          </div>
          {asking ? null : (
            <Button
              data-tooltip={t('comfyWidget.settings')}
              type="button"
              variant="ghost"
              size="icon-sm"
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

        {server && status !== 'starting' ? (
          <div className="space-y-1 text-[color:var(--wb-muted)]">
            <div className="flex min-w-0 items-center gap-2">
              <code className="min-w-0 truncate text-2xs">{server.url}</code>
              {server.version ? <span className="shrink-0">v{server.version}</span> : null}
            </div>
            <p className="m-0">{idle}</p>
          </div>
        ) : null}
        {status === 'failed' && launcher?.failure ? (
          <p className="m-0 text-[color:var(--wb-danger)]">
            {localizedServerText(launcher.failure.text, launcher.failure.message)}
          </p>
        ) : null}
        {!server && state.desktop && !launcher ? (
          <p className="m-0 text-[color:var(--wb-muted)]">{t('create.comfyStartDesktop')}</p>
        ) : null}
        {/* A failed start already says why above. */}
        {start.note && status !== 'failed' ? (
          <p className="m-0 text-[color:var(--wb-muted)]">{start.note}</p>
        ) : null}
        {start.request ? (
          <ComfyLaunchGrantCard
            request={start.request}
            busy={start.busy}
            onAnswer={(card, allow) => void start.answer(card, allow)}
          />
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2">
          {server && tabUrl && !asking ? (
            // Next to Open interface the tab is the second choice: an icon, as in the view's strip.
            <Button
              type="button"
              size={framed ? 'icon-sm' : 'sm'}
              variant={framed ? 'ghost' : 'secondary'}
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
          {server?.handle && status !== 'starting' ? (
            <ComfyStopControl handle={server.handle} onAsking={setAsking} />
          ) : null}
          {framed && status !== 'starting' && !asking ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setOpen(false);
                openComfyView();
              }}
            >
              {t('comfyWidget.open')}
            </Button>
          ) : null}
          {launcher?.starting ? (
            <Button type="button" size="sm" variant="secondary" onClick={start.stopStart}>
              <IconPlayerStop aria-hidden="true" />
              {t('comfyLaunch.stopStart')}
            </Button>
          ) : null}
          {launcher && !server && !start.request ? (
            <Button
              type="button"
              size="sm"
              disabled={status === 'starting'}
              aria-busy={status === 'starting'}
              data-tooltip={t('create.comfyStartNote', { extension: launcher.title })}
              onClick={() => void start.start()}
            >
              <IconPlayerPlay aria-hidden="true" />
              {status === 'starting' ? t('create.comfyStarting') : t('create.comfyStart')}
            </Button>
          ) : null}
          {!launcher && !(state.desktop && !server) ? (
            <Button
              type="button"
              size="sm"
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
      </PopoverContent>
    </Popover>
  );
}
