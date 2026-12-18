import { PopoverContent } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import {
  IconCoffee,
  IconLayoutSidebarRight as ActivityIcon,
  IconRefresh as RestartIcon,
} from '@tabler/icons-react';

import type {
  CommandCenterProviderProjection,
  StudioCommandCenterProjection,
} from '../../lib/commandCenterProjection';
import type { StudioRuntimeStatusItem } from '../../lib/studioDiagnostics';
import { projectProviderUsage, type ProviderUsageSummaries } from '../../lib/statusBarProjection';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import { formatDateTime, useT } from '../../lib/i18n';
import { localizedServerText } from '../../lib/serverText';
import { isExtensionProviderId } from '../../packages/shared/src/providers/registry';
import { cn } from '../../lib/utils';
import { useWorkerDiagnostics } from '../../hooks/useWorkerDiagnostics';
import { ComfyStartButton } from '../ComfyStartButton';
import { ProviderGlyph } from '../ProviderBrandMark';
import { WidgetHeader, WidgetNotice, WidgetSettingsButton } from './widgetParts';

/** What the status button reports beyond the provider pills. */
export interface RuntimeStatusDetails {
  statusItems: StudioRuntimeStatusItem[];
  /** Running jobs with no update for 30 minutes. */
  stuckJobCount: number;
  lastJobError: { message: string; at: string } | null;
}

export interface RuntimeRestartAction {
  /** Why Studio cannot restart now; null leaves the reason line out. */
  reason: string | null;
  disabled: boolean;
  error: string | null;
  onRestart: () => void;
}

const ROW = 'flex min-h-10 items-center gap-3';
const ROW_ICON = 'grid w-9 shrink-0 place-items-center text-[color:var(--wb-ink)]';

/** One provider: its logo, name and state, and the one action that gets it ready. */
function ProviderRow({
  provider,
  isDefault,
  startsComfy,
  providerUsage,
  onLeave,
}: {
  provider: CommandCenterProviderProjection;
  isDefault: boolean;
  /** Providers on ComfyUI go on together, so one row carries Start. */
  startsComfy: boolean;
  providerUsage: ProviderUsageSummaries;
  onLeave: () => void;
}) {
  const { t } = useT();
  const { usageText, usageDot } = projectProviderUsage(provider, providerUsage);
  const facts = [
    provider.statusDetail,
    ...(isDefault ? [t('settings.providers.defaultPill')] : []),
    ...(provider.canExecute && usageText ? [usageText] : []),
  ];
  const fix = provider.needsSignIn
    ? 'settings.account.signIn'
    : provider.status === 'incomplete' ||
        (!provider.canExecute && ['active', 'not_configured'].includes(provider.status))
      ? 'settings.providers.setUp'
      : null;
  return (
    <li className={ROW} data-provider={provider.id}>
      <span
        className="flex min-w-0 flex-1 items-center gap-3"
        data-tooltip-title={provider.label}
        data-tooltip={provider.tooltip}
      >
        <span aria-hidden="true" className={ROW_ICON}>
          <ProviderGlyph providerId={provider.id} size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium [overflow-wrap:anywhere] text-[color:var(--wb-ink)]">
            {provider.shortLabel}
          </span>
          <span className="flex items-baseline gap-1.5 text-[color:var(--wb-muted)]">
            <span
              aria-hidden="true"
              className={cn('size-1.5 shrink-0 -translate-y-px rounded-full', usageDot)}
            />
            <span className="min-w-0 tabular-nums">{facts.join(' · ')}</span>
          </span>
        </span>
      </span>
      {startsComfy ? (
        <span className="flex max-w-[55%] flex-wrap justify-end gap-1">
          <ComfyStartButton short />
        </span>
      ) : fix ? (
        <Button
          type="button"
          size="sm"
          variant={isDefault && !provider.canExecute ? 'default' : 'secondary'}
          onClick={() => {
            onLeave();
            if (isExtensionProviderId(provider.id))
              openStudioSettings('extensions', 'codeExtensions');
            else openStudioSettings('providers', isDefault ? 'modelSettings' : 'accounts');
          }}
        >
          {t(fix)}
        </Button>
      ) : null}
    </li>
  );
}

/**
 * The status button's panel: whether the server answers, each provider with the action that gets it
 * ready, the jobs and the last error. The welcome steps stay in the setup guide.
 */
export function RuntimeStatusPanel({
  commandCenter,
  providerUsage,
  details,
  onClose,
  onOpenSettings,
  onOpenSetupGuide,
  onOpenJobs,
  restart,
}: {
  commandCenter: StudioCommandCenterProjection;
  providerUsage: ProviderUsageSummaries;
  details: RuntimeStatusDetails;
  onClose: () => void;
  onOpenSettings?: () => void;
  onOpenSetupGuide: () => void;
  onOpenJobs: () => void;
  restart: RuntimeRestartAction;
}) {
  const { t } = useT();
  const worker = useWorkerDiagnostics();
  const backend = details.statusItems.find((item) => item.key === 'backend');
  const serverUp = backend?.tone === 'success';
  const { activeCount, reviewCount, failedCount = 0 } = commandCenter.queue;
  const pauses = Object.values(worker.status?.pausedProviders ?? {});
  const defaultId = commandCenter.provider.id;
  // The default first: it is the one Create uses.
  const providers = [...commandCenter.providerOptions].sort(
    (a, b) => Number(b.id === defaultId) - Number(a.id === defaultId),
  );
  const firstOff = providers.find((provider) => provider.status === 'off')?.id;

  return (
    <PopoverContent
      side="top"
      align="end"
      initialFocus="content"
      aria-label={t('statusBar.landmark')}
      className="max-h-[min(80dvh,640px)] w-[min(26rem,calc(100vw-1rem))] overflow-y-auto p-3 text-xs"
    >
      <WidgetHeader
        icon={<IconCoffee aria-hidden="true" className="size-5" />}
        title={t('statusBar.landmark')}
        action={
          onOpenSettings ? (
            <WidgetSettingsButton label={t('nav.settings')} onClick={onOpenSettings} />
          ) : null
        }
      >
        <span
          aria-hidden="true"
          className={cn(
            'size-1.5 shrink-0 rounded-full',
            serverUp
              ? 'bg-[color:var(--wb-success)]'
              : backend
                ? 'bg-[color:var(--wb-danger)]'
                : 'bg-[color:var(--wb-warning)]',
          )}
        />
        <span className="truncate">
          {backend
            ? t(serverUp ? 'statusBar.runtime.connected' : 'statusBar.serverOffline')
            : t('commandCenter.checking')}
        </span>
      </WidgetHeader>

      {/* Without the server no provider state is current, so the reason replaces the list. */}
      {backend && !serverUp ? (
        <WidgetNotice tone="danger">{t('statusBar.runtime.unreachable')}</WidgetNotice>
      ) : (
        <ul
          aria-label={t('settings.health.tile.providers')}
          className="m-0 flex list-none flex-col gap-1 border-t border-[color:var(--wb-line)] p-0 pt-2"
        >
          {providers.map((provider) => (
            <ProviderRow
              key={provider.id}
              provider={provider}
              isDefault={provider.id === defaultId}
              startsComfy={provider.id === firstOff}
              providerUsage={providerUsage}
              onLeave={onClose}
            />
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-2 border-t border-[color:var(--wb-line)] pt-2">
        <div className={ROW}>
          <span aria-hidden="true" className={ROW_ICON}>
            <ActivityIcon className="size-4.5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-[color:var(--wb-ink)]">
              {t('statusBar.activity.label')}
            </span>
            <span className="text-[color:var(--wb-muted)] tabular-nums">
              {[
                t('statusBar.activity.summary', {
                  active: activeCount,
                  activeCaption: t('statusBar.activity.activeCaption', { count: activeCount }),
                  count: reviewCount,
                }),
                ...(failedCount > 0
                  ? [t('statusBar.activity.failed', { count: failedCount })]
                  : []),
              ].join(', ')}
            </span>
          </span>
          <Button variant="secondary" size="sm" type="button" onClick={onOpenJobs}>
            {t('statusBar.runtime.openJobs')}
          </Button>
        </div>
        {details.stuckJobCount > 0 ? (
          <WidgetNotice tone="warning">
            {t('statusBar.runtime.stuck', { count: details.stuckJobCount })}
          </WidgetNotice>
        ) : null}
        {pauses.map((pause) => (
          <WidgetNotice key={pause.message} tone="warning">
            {localizedServerText(pause.messageText, pause.message)}
          </WidgetNotice>
        ))}
        {details.lastJobError ? (
          <WidgetNotice tone="danger">
            <span className="line-clamp-3" data-tooltip={details.lastJobError.message}>
              {details.lastJobError.message}
            </span>
            <span className="text-[color:var(--wb-muted)]">
              {t('statusBar.runtime.error')} · {formatDateTime(details.lastJobError.at)}
            </span>
          </WidgetNotice>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2 border-t border-[color:var(--wb-line)] pt-3">
        <Button
          variant="secondary"
          size="sm"
          type="button"
          className="flex-1"
          disabled={restart.disabled}
          aria-describedby={restart.reason ? 'studio-restart-reason' : undefined}
          onClick={restart.onRestart}
        >
          <RestartIcon aria-hidden="true" />
          {t('statusBar.restart.action')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          type="button"
          className="flex-1"
          onClick={onOpenSetupGuide}
        >
          {t('onboarding.settingsRow.title')}
        </Button>
        {restart.reason ? (
          <p id="studio-restart-reason" className="m-0 basis-full text-[color:var(--wb-muted)]">
            {restart.reason}
          </p>
        ) : null}
        {restart.error ? (
          <div className="basis-full">
            <WidgetNotice tone="danger" alert>
              {restart.error}
            </WidgetNotice>
          </div>
        ) : null}
      </div>
    </PopoverContent>
  );
}
