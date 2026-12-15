import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import React, { useState } from 'react';
import {
  IconAlertTriangleFilled as AlertTriangle,
  IconFolderFilled as FolderIcon,
  IconLayoutSidebarRightFilled as SidebarRight,
  IconX as Xmark,
} from '@tabler/icons-react';

import type { RepositoryUpdateStatus } from '../../packages/shared/src/repositoryUpdates';
import type { StudioMcpHealthStatus } from '../../packages/shared/src/studioMcp';
import type { StudioCommandCenterProjection } from '../../lib/commandCenterProjection';
import type { StudioUsageSummary } from '../../lib/studioDiagnostics';
import { cn } from '../../lib/utils';
import { formatChatgptCreditBalance } from '../../packages/shared/src/chatgptUsage';
import { providerRuntimeStatusDotClass } from '../../lib/providerBrand';
import { projectStatusBarItems, type McpStatusTone } from '../../lib/statusBarProjection';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import { useMcpStatus } from '../../hooks/useMcpStatus';
import { useRepositoryUpdateStatus } from '../../hooks/useRepositoryUpdateStatus';
import { UsageStatusCard } from '../header/UsageStatusCard';
import { ConfirmationModal } from '../ConfirmationModal';
import { CozyStatusCup } from '../CozyMascot';
import { ProviderBrandMark } from '../ProviderBrandMark';
import Tooltip from '../StudioTooltip';
import { RuntimeStatusPanel, type RuntimeStatusDetails } from './RuntimeStatusPanel';
import { SetupReminderChip, type SetupReminderChipProps } from './SetupReminderChip';
import type { WorkspaceAccent } from '../../packages/shared/src/workspaceContracts';
import { WorkspaceMark } from '../workspaces/WorkspaceMark';
import { OPEN_WORKSPACE_SWITCHER } from '../../lib/workspaceLifecycle';
import { t, useT } from '../../lib/i18n';

export interface StudioStatusBarProps {
  currentView?: 'studio' | 'recipes' | 'styles' | 'prompt-wizard' | 'jobs' | `ext/${string}`;
  selectedCount?: number;
  onClearSelection?: () => void;
  providerUsage: Partial<Record<'codex' | 'chatgpt' | 'antigravity', StudioUsageSummary>>;
  commandCenter: StudioCommandCenterProjection;
  activeWorkspace?: {
    id: string;
    name?: string | null;
    accent?: WorkspaceAccent | null;
    emoji?: string | null;
  };
  isAllWorkspaces?: boolean;
  imageHistory?: {
    total: number;
    isLoading: boolean;
    error: Error | string | null;
    hasMore: boolean;
    loadMore: () => void | Promise<unknown>;
    refresh: () => void | Promise<unknown>;
  };
  isQueueOpen: boolean;
  onToggleQueue: () => void;
  onOpenDashboard?: () => void;
  onOpenOnboarding: () => void;
  setupReminder?: SetupReminderChipProps | null;
  onOpenSettings?: () => void;
  runtimeDetails?: RuntimeStatusDetails;
  mcpStatus?: StudioMcpHealthStatus | null;
  updateState?: {
    status: RepositoryUpdateStatus | null;
    busy?: boolean;
    error?: string | null;
    skippedVersion?: string | null;
    apply?: (commit: string) => Promise<unknown>;
    check?: () => Promise<unknown>;
    skipVersion?: (version: string | null) => void;
    refresh?: () => Promise<RepositoryUpdateStatus | null>;
    restart?: (force: boolean) => Promise<unknown>;
  };
}

const NO_RUNTIME_DETAILS: RuntimeStatusDetails = {
  statusItems: [],
  stuckJobCount: 0,
  lastJobError: null,
};

const MCP_DOT_CLASSES: Record<Exclude<McpStatusTone, 'hidden'>, string> = {
  idle: 'bg-[color:var(--wb-muted)] opacity-75',
  active: 'bg-[color:var(--wb-success)]',
  blocked: 'bg-[color:var(--wb-warning)]',
  error: 'bg-[color:var(--wb-danger)]',
};

function McpStatusPill({
  status,
  summary,
}: {
  status: StudioMcpHealthStatus | null | undefined;
  summary: ReturnType<typeof projectStatusBarItems>['mcpSummary'];
}) {
  const [open, setOpen] = useState(false);
  if (summary.tone === 'hidden') return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="ghost" />}
        type="button"
        aria-expanded={open}
        aria-label={t('statusBar.mcp.ariaLabel', { label: summary.label })}
        className="studio-status-item"
      >
        <span
          aria-hidden="true"
          className={cn('size-2 rounded-full', MCP_DOT_CLASSES[summary.tone])}
        />
        <span className="hidden whitespace-nowrap sm:inline">{summary.label}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-72 space-y-2 p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-medium text-[color:var(--wb-ink)]">
            <span
              aria-hidden="true"
              className={cn('size-2 rounded-full', MCP_DOT_CLASSES[summary.tone])}
            />
            <span>{summary.label}</span>
          </div>
          {status?.access ? (
            <span className="rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] px-1.5 py-0.5 text-2xs capitalize text-[color:var(--wb-muted)]">
              {status.access}
            </span>
          ) : null}
        </div>
        <p className="m-0 text-[color:var(--wb-muted)]">{summary.detail}</p>
        {status?.lastTool ? (
          <div className="truncate font-mono text-2xs text-[color:var(--wb-muted)]">
            {t('statusBar.mcp.lastTool', { tool: status.lastTool })}
          </div>
        ) : null}
        <div className="flex items-center justify-end border-t border-[color:var(--wb-line)] pt-2">
          <Button
            variant="ghost"
            size="sm"
            type="button"
            className="h-7 px-2 text-xs"
            onClick={() => {
              setOpen(false);
              openStudioSettings('maintenance', 'agentAccess');
            }}
          >
            {t('statusBar.mcp.settings')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function UpdateStatusNotice({
  updateStatus,
  summary,
  busy,
  error,
  onApply,
  onCheck,
  onSkipVersion,
}: {
  updateStatus: RepositoryUpdateStatus | null;
  summary: ReturnType<typeof projectStatusBarItems>['updateSummary'];
  busy: boolean;
  error: string | null;
  onApply: (commit: string) => Promise<unknown>;
  onCheck: () => Promise<unknown>;
  onSkipVersion: (version: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirmInstall, setConfirmInstall] = useState(false);

  const liveAnnouncement = (
    <span role="status" aria-live="polite" className="sr-only">
      {summary.visible ? summary.label : ''}
    </span>
  );

  if (!summary.visible || !updateStatus) return liveAnnouncement;

  const targetVersion = updateStatus.latestVersion ?? updateStatus.latestCommit;
  const targetCommit = updateStatus.latestCommit;
  const blockedReason = updateStatus.blocker;
  const currentVersionLabel =
    updateStatus.currentVersion ??
    (updateStatus.currentCommit
      ? updateStatus.currentCommit.slice(0, 7)
      : t('statusBar.update.current'));
  const inProgress = updateStatus.phase === 'updating' || updateStatus.phase === 'restarting';
  const failed = updateStatus.phase === 'error';

  return (
    <>
      {liveAnnouncement}
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setConfirmInstall(false);
        }}
      >
        <PopoverTrigger
          render={<Button variant="ghost" />}
          type="button"
          aria-expanded={open}
          aria-label={summary.label}
          className={cn(
            'studio-status-item font-medium',
            summary.shimmer && 'studio-update-shimmer',
            failed && 'text-[color:var(--wb-danger)]',
          )}
        >
          {summary.label}
        </PopoverTrigger>
        <PopoverContent side="top" align="end" className="w-80 space-y-2.5 p-3 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-medium text-[color:var(--wb-ink)]">{summary.label}</div>
              <div className="mt-0.5 text-2xs text-[color:var(--wb-muted)]">
                {currentVersionLabel}
                {targetVersion ? ` → ${targetVersion}` : ''}
                {updateStatus.behind > 0
                  ? ` ${t('statusBar.update.commitsBehind', { count: updateStatus.behind })}`
                  : ''}
              </div>
            </div>
          </div>

          {error || updateStatus.error ? (
            <p className="m-0 rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-danger)_10%,transparent)] px-2 py-1.5 text-2xs text-[color:var(--wb-danger)]">
              {error ?? updateStatus.error}
            </p>
          ) : null}

          {blockedReason ? (
            <p className="m-0 rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-warning)_12%,transparent)] px-2 py-1.5 text-2xs text-[color:var(--wb-warning)]">
              {blockedReason}
            </p>
          ) : null}

          <UpdateStatusActions
            failed={failed}
            busy={busy}
            inProgress={inProgress}
            canUpdate={updateStatus.canUpdate}
            targetCommit={targetCommit}
            targetVersion={targetVersion}
            blockedReason={blockedReason}
            confirmInstall={confirmInstall}
            onRetryCheck={() => void onCheck().catch(() => undefined)}
            onInstallClick={() => {
              if (!confirmInstall) {
                setConfirmInstall(true);
                return;
              }
              setConfirmInstall(false);
              setOpen(false);
              if (targetCommit) void onApply(targetCommit).catch(() => undefined);
            }}
            onSkipVersion={() => {
              if (!targetVersion) return;
              onSkipVersion(targetVersion);
              setOpen(false);
            }}
            onOpenUpdates={() => {
              setOpen(false);
              openStudioSettings('help', 'studioUpdates');
            }}
          />
        </PopoverContent>
      </Popover>
    </>
  );
}

function UpdateStatusActions({
  failed,
  busy,
  inProgress,
  canUpdate,
  targetCommit,
  targetVersion,
  blockedReason,
  confirmInstall,
  onRetryCheck,
  onInstallClick,
  onSkipVersion,
  onOpenUpdates,
}: {
  failed: boolean;
  busy: boolean;
  inProgress: boolean;
  canUpdate: boolean;
  targetCommit: string | null;
  targetVersion: string | null;
  blockedReason: string | null;
  confirmInstall: boolean;
  onRetryCheck: () => void;
  onInstallClick: () => void;
  onSkipVersion: () => void;
  onOpenUpdates: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--wb-line)] pt-2">
      <div className="flex items-center gap-1.5">
        {failed ? (
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={busy}
            className="h-7 px-2.5 text-xs"
            onClick={onRetryCheck}
          >
            {t('statusBar.update.retryCheck')}
          </Button>
        ) : targetCommit ? (
          <Tooltip content={blockedReason ?? undefined} position="top" hidden={!blockedReason}>
            <Button
              variant={confirmInstall ? 'default' : 'outline'}
              size="sm"
              type="button"
              disabled={busy || inProgress || !canUpdate}
              className="h-7 px-2.5 text-xs"
              onClick={onInstallClick}
            >
              {confirmInstall
                ? t('statusBar.update.confirmInstall')
                : t('statusBar.update.install')}
            </Button>
          </Tooltip>
        ) : null}

        {!inProgress && targetVersion ? (
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={busy}
            className="h-7 px-2 text-xs text-[color:var(--wb-muted)]"
            onClick={onSkipVersion}
          >
            {t('statusBar.update.skipVersion')}
          </Button>
        ) : null}
      </div>

      <Button
        variant="ghost"
        size="sm"
        type="button"
        className="h-7 px-2 text-2xs text-[color:var(--wb-muted)]"
        onClick={onOpenUpdates}
      >
        {t('statusBar.update.openUpdates')}
      </Button>
    </div>
  );
}

/** The cup panel's "Restart Studio" button and its confirmation. */
function useStudioRestartAction({
  status,
  refresh,
  restart,
  setPanelOpen,
}: {
  status: RepositoryUpdateStatus | null;
  refresh: () => Promise<RepositoryUpdateStatus | null>;
  restart: (force: boolean) => Promise<unknown>;
  setPanelOpen: (open: boolean) => void;
}) {
  const { t: translate } = useT();
  // The job count stays after closing, so the dialog text does not change while it fades out.
  const [confirm, setConfirm] = useState({ open: false, jobs: 0 });
  const [error, setError] = useState<string | null>(null);
  const inProgress = status?.phase === 'updating' || status?.phase === 'restarting';
  const available = Boolean(status && (status.canRestart || status.canForceRestart));
  const reason =
    !status || inProgress || available
      ? null
      : status.managedRestart
        ? translate('statusBar.restart.busy')
        : translate('statusBar.restart.noLauncher');

  const action = {
    reason,
    error,
    disabled: !available,
    onRestart: () => {
      setError(null);
      setPanelOpen(false);
      // Jobs may have started or finished since the last read.
      void refresh().then((fresh) => {
        const current = fresh ?? status;
        if (current?.canRestart) setConfirm({ open: true, jobs: 0 });
        else if (current?.canForceRestart) setConfirm({ open: true, jobs: current.activeJobs });
        else setPanelOpen(true);
      });
    },
  };

  const confirmation = (
    <ConfirmationModal
      isOpen={confirm.open}
      title={translate('statusBar.restart.title')}
      description={
        confirm.jobs
          ? translate('statusBar.restart.jobs', { count: confirm.jobs })
          : translate('statusBar.restart.idle')
      }
      confirmLabel={translate('statusBar.restart.action')}
      cancelLabel={translate('statusBar.restart.cancel')}
      tone={confirm.jobs ? 'warning' : 'accent'}
      onClose={() => setConfirm((previous) => ({ ...previous, open: false }))}
      onConfirm={() => {
        setConfirm((previous) => ({ ...previous, open: false }));
        void restart(confirm.jobs > 0).catch((cause: unknown) => {
          setError(cause instanceof Error ? cause.message : String(cause));
          setPanelOpen(true);
        });
      }}
    />
  );

  return { action, confirmation };
}

export function StudioStatusBar({
  currentView = 'studio',
  selectedCount = 0,
  onClearSelection,
  providerUsage,
  commandCenter,
  activeWorkspace,
  isAllWorkspaces = false,
  imageHistory,
  isQueueOpen,
  onToggleQueue,
  onOpenDashboard,
  onOpenOnboarding,
  setupReminder,
  onOpenSettings,
  runtimeDetails = NO_RUNTIME_DETAILS,
  mcpStatus: mcpStatusProp,
  updateState: updateStateProp,
}: StudioStatusBarProps) {
  const { t: translate } = useT();
  const [isStatusOpen, setIsStatusOpen] = useState(false);
  const closeStatusThen = (action: () => void) => () => {
    setIsStatusOpen(false);
    action();
  };
  const liveMcpStatus = useMcpStatus(mcpStatusProp === undefined);
  const mcpStatus = mcpStatusProp === undefined ? liveMcpStatus : mcpStatusProp;
  const liveUpdate = useRepositoryUpdateStatus();
  const updateStatus = updateStateProp ? updateStateProp.status : liveUpdate.status;
  const updateBusy = updateStateProp ? Boolean(updateStateProp.busy) : liveUpdate.busy;
  const updateError = updateStateProp ? (updateStateProp.error ?? null) : liveUpdate.error;
  const skippedVersion = updateStateProp
    ? (updateStateProp.skippedVersion ?? null)
    : liveUpdate.skippedVersion;
  const applyUpdate = updateStateProp?.apply ?? liveUpdate.apply;
  const checkUpdate = updateStateProp?.check ?? liveUpdate.check;
  const skipUpdateVersion = updateStateProp?.skipVersion ?? liveUpdate.skipVersion;
  const refreshUpdate = updateStateProp?.refresh ?? liveUpdate.refresh;
  const studioRestart = useStudioRestartAction({
    status: updateStatus,
    refresh: refreshUpdate,
    restart: updateStateProp?.restart ?? liveUpdate.restart,
    setPanelOpen: setIsStatusOpen,
  });

  const projection = projectStatusBarItems({
    currentView,
    isAllWorkspaces,
    selectedCount,
    totalCount: imageHistory?.total ?? 0,
    isLoadingCatalog: imageHistory?.isLoading ?? false,
    commandCenter,
    providerUsage,
    mcpStatus,
    updateStatus,
    skippedVersion,
  });

  const runtimeStatus = commandCenter.runtimeStatus;
  const queueCount = commandCenter.queue.activeCount;
  const reviewCount = commandCenter.queue.reviewCount;
  const failedCount = commandCenter.queue.failedCount ?? 0;
  const activeCaption = translate('statusBar.activity.activeCaption', { count: queueCount });
  const queueLabel = [
    translate('statusBar.activity.summary', {
      active: queueCount,
      activeCaption,
      count: reviewCount,
    }),
    ...(failedCount > 0 ? [translate('statusBar.activity.failed', { count: failedCount })] : []),
  ].join(', ');
  const selected = commandCenter.provider;
  const options = commandCenter.providerOptions.some((provider) => provider.id === selected.id)
    ? commandCenter.providerOptions
    : [selected, ...commandCenter.providerOptions];
  // A pill that was active stays while readiness refreshes; its dot shows the current state.
  const [seenActive, setSeenActive] = useState<ReadonlySet<string>>(() => new Set());
  const newlyActive = options.filter(
    (provider) => provider.status === 'active' && !seenActive.has(provider.id),
  );
  if (newlyActive.length > 0)
    setSeenActive(new Set([...seenActive, ...newlyActive.map((provider) => provider.id)]));

  // The provider projection marks every provider offline when the live connection to the local
  // server drops. Say that the server is down, not the provider, and announce the return.
  // The first connect at startup is silent: only a drop after the connection opened is announced.
  const serverOffline = selected.status === 'offline';
  const [serverConnected, setServerConnected] = useState(!serverOffline);
  const [serverWasOffline, setServerWasOffline] = useState(false);
  if (!serverOffline && !serverConnected) setServerConnected(true);
  if (serverOffline && serverConnected && !serverWasOffline) setServerWasOffline(true);
  const serverAnnouncement = serverWasOffline
    ? serverOffline
      ? translate('statusBar.serverOfflineTooltip')
      : translate('statusBar.serverReconnected')
    : '';

  const workspaceDisplayName = activeWorkspace?.name || translate('statusBar.defaultWorkspace');

  const showWorkspace = projection.showWorkspace && (isAllWorkspaces || Boolean(activeWorkspace));
  const workspaceLabel = isAllWorkspaces
    ? translate('statusBar.allWorkspaces')
    : translate('statusBar.workspace', { name: workspaceDisplayName });

  return (
    <footer className="studio-status-bar studio-bar" aria-label={translate('statusBar.landmark')}>
      {showWorkspace ? (
        <Button
          variant="ghost"
          type="button"
          onClick={() => window.dispatchEvent(new Event(OPEN_WORKSPACE_SWITCHER))}
          aria-label={workspaceLabel}
          data-tooltip={workspaceLabel}
          className="studio-status-item studio-status-workspace"
        >
          {!isAllWorkspaces && (activeWorkspace?.accent || activeWorkspace?.emoji) ? (
            <WorkspaceMark
              accent={activeWorkspace?.accent}
              emoji={activeWorkspace?.emoji}
              size="xs"
            />
          ) : (
            <FolderIcon width={13} height={13} aria-hidden="true" />
          )}
          <span className="truncate">
            {isAllWorkspaces ? translate('statusBar.allWorkspaces') : workspaceDisplayName}
          </span>
        </Button>
      ) : null}

      {projection.selectionText ? (
        <div className="studio-status-item studio-status-group-start font-medium text-[color:var(--wb-ink)]">
          <span role="status">{projection.selectionText}</span>
          {onClearSelection ? (
            <Button
              variant="ghost"
              type="button"
              aria-label={translate('statusBar.clearSelection')}
              onClick={onClearSelection}
              className="size-6 min-h-0 p-0 text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
            >
              <Xmark width={12} height={12} />
            </Button>
          ) : null}
        </div>
      ) : imageHistory && projection.catalogText ? (
        <div className="studio-status-image-history studio-status-group-start">
          <span role="status">{projection.catalogText}</span>
          {imageHistory.error && (
            <Button
              variant="ghost"
              type="button"
              aria-label={translate('statusBar.retryLoadingImages')}
              onClick={() =>
                void Promise.resolve(
                  imageHistory.hasMore ? imageHistory.loadMore() : imageHistory.refresh(),
                ).catch(() => undefined)
              }
            >
              {translate('statusBar.retry')}
            </Button>
          )}
        </div>
      ) : null}

      <div className="studio-status-spacer" />

      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {serverAnnouncement}
      </span>
      {serverOffline ? (
        <Button
          variant="ghost"
          type="button"
          onClick={() => setIsStatusOpen(true)}
          aria-haspopup="dialog"
          data-tooltip={translate('statusBar.serverOfflineTooltip')}
          className="studio-status-item font-medium text-[color:var(--wb-danger)]"
        >
          <span aria-hidden="true" className="size-2 rounded-full bg-[color:var(--wb-danger)]" />
          <span className="whitespace-nowrap">{translate('statusBar.serverOffline')}</span>
        </Button>
      ) : null}

      {projection.showProviderUsage ? (
        <ul
          className="studio-status-providers m-0 list-none p-0"
          aria-label={translate('statusBar.providerStatus')}
        >
          {options
            .filter(
              (provider) =>
                provider.status === 'active' ||
                provider.id === selected.id ||
                seenActive.has(provider.id),
            )
            .map((provider) => (
              <StatusBarProviderPill
                key={provider.id}
                provider={provider}
                isSelected={provider.id === selected.id}
                providerUsage={providerUsage}
                onOpenDashboard={onOpenDashboard}
              />
            ))}
        </ul>
      ) : null}

      {projection.showProviderUsage ? (
        <span className="studio-status-sep" aria-hidden="true" />
      ) : null}

      {setupReminder ? <SetupReminderChip {...setupReminder} /> : null}

      <UpdateStatusNotice
        updateStatus={updateStatus}
        summary={projection.updateSummary}
        busy={updateBusy}
        error={updateError}
        onApply={applyUpdate}
        onCheck={checkUpdate}
        onSkipVersion={skipUpdateVersion}
      />

      <McpStatusPill status={mcpStatus} summary={projection.mcpSummary} />

      <div className="studio-status-flyout-anchor relative shrink-0">
        <Popover
          open={isStatusOpen}
          onOpenChange={(next) => {
            setIsStatusOpen(next);
            if (next) void refreshUpdate();
          }}
        >
          <Tooltip content={runtimeStatus.tooltip} position="top" hidden={isStatusOpen}>
            <PopoverTrigger
              render={<Button variant="ghost" />}
              type="button"
              aria-expanded={isStatusOpen}
              data-runtime-status=""
              aria-label={translate('statusBar.runtime.open', { label: runtimeStatus.label })}
              className={`studio-command-surface studio-hit-target studio-status-item justify-center ${runtimeStatus.tone === 'success' ? 'text-[color:var(--wb-success)]' : runtimeStatus.tone === 'warning' ? 'text-[color:var(--wb-warning)]' : 'text-[color:var(--wb-danger)]'}`}
            >
              <CozyStatusCup tone={runtimeStatus.tone} />
            </PopoverTrigger>
          </Tooltip>
          <RuntimeStatusPanel
            commandCenter={commandCenter}
            providerUsage={providerUsage}
            details={runtimeDetails}
            onClose={() => {
              setIsStatusOpen(false);
            }}
            onOpenSettings={onOpenSettings && closeStatusThen(onOpenSettings)}
            onOpenSetupGuide={closeStatusThen(onOpenOnboarding)}
            onOpenJobs={closeStatusThen(() => {
              if (!isQueueOpen) onToggleQueue();
            })}
            restart={studioRestart.action}
          />
        </Popover>
        {studioRestart.confirmation}
      </div>

      {projection.showActivityToggle ? (
        <Tooltip
          content={translate('statusBar.activity.tooltip', { summary: queueLabel })}
          position="top"
          className="shrink-0"
        >
          <Button
            variant="ghost"
            type="button"
            data-jobs-trigger=""
            onClick={onToggleQueue}
            aria-label={
              isQueueOpen
                ? translate('statusBar.activity.close', { summary: queueLabel })
                : translate('statusBar.activity.open', { summary: queueLabel })
            }
            aria-pressed={isQueueOpen}
            className={cn(
              'studio-command-surface studio-hit-target studio-status-item justify-center transition-colors',
              isQueueOpen && 'bg-accent-tint text-[color:var(--wb-ink)]',
            )}
          >
            <SidebarRight width={13} height={13} />
            <span className="studio-status-activity-label">
              {translate('statusBar.activity.label')}
            </span>
            {queueCount > 0 ? (
              <span className="tabular-nums text-accent-ink">
                {queueCount}
                <span className="studio-status-job-caption"> {activeCaption}</span>
              </span>
            ) : null}
            {reviewCount > 0 ? (
              <span className="border-l border-[color:var(--wb-line)] pl-1.5 text-[color:var(--wb-warning)]">
                {reviewCount}
                <span className="studio-status-job-caption">
                  {' '}
                  {translate('statusBar.activity.reviewCaption')}
                </span>
              </span>
            ) : null}
            {failedCount > 0 ? (
              // Icon and count only: the bar is already full; the tooltip and the label name it.
              <span className="flex items-center gap-1 border-l border-[color:var(--wb-line)] pl-1.5 tabular-nums text-[color:var(--wb-danger)]">
                <AlertTriangle width={11} height={11} aria-hidden="true" />
                {failedCount}
              </span>
            ) : null}
          </Button>
        </Tooltip>
      ) : null}
    </footer>
  );
}

function resolveStatusBarProviderUsage(
  provider: StudioStatusBarProps['commandCenter']['provider'],
  providerUsage: StudioStatusBarProps['providerUsage'],
) {
  const usage =
    provider.id === 'codex'
      ? providerUsage.codex
      : provider.id === 'chatgpt'
        ? providerUsage.chatgpt
        : provider.id === 'antigravity'
          ? providerUsage.antigravity
          : undefined;
  const weeklyLimit = usage?.limits.find((limit) => /weekly/i.test(limit.label));
  const antigravityLowestPercent =
    provider.id === 'antigravity' && usage?.limits.length
      ? Math.min(...usage.limits.map((limit) => limit.availablePercent))
      : null;
  const usageCopy = provider.id === 'chatgpt' ? usage?.usageCopy : null;
  const creditBalance =
    provider.id === 'chatgpt' && usage?.usageStatus
      ? formatChatgptCreditBalance(usage.usageStatus)
      : null;
  const usageText =
    provider.id === 'chatgpt'
      ? usageCopy?.state === 'credits' && !usageCopy.blocksGeneration && creditBalance
        ? t('statusBar.provider.usingCredits', { balance: creditBalance })
        : [
            usageCopy?.short,
            creditBalance && t('statusBar.provider.credits', { balance: creditBalance }),
          ]
            .filter(Boolean)
            .join(' · ') || null
      : provider.id === 'antigravity'
        ? usage?.tone === 'available'
          ? usage.value
          : null
        : weeklyLimit && usage?.tone !== 'offline'
          ? t('statusBar.provider.percentLeft', {
              percent: Math.round(weeklyLimit.availablePercent),
            })
          : null;
  const usageDot =
    provider.canExecute && usageCopy?.tone === 'warning'
      ? 'bg-[color:var(--wb-warning)]'
      : provider.canExecute && usageCopy?.tone === 'danger'
        ? 'bg-[color:var(--wb-danger)]'
        : provider.canExecute && antigravityLowestPercent !== null && antigravityLowestPercent <= 0
          ? 'bg-[color:var(--wb-danger)]'
          : provider.canExecute &&
              antigravityLowestPercent !== null &&
              antigravityLowestPercent <= 15
            ? 'bg-[color:var(--wb-warning)]'
            : providerRuntimeStatusDotClass(provider);
  const meterPercent =
    weeklyLimit && usage?.tone !== 'offline'
      ? weeklyLimit.availablePercent
      : antigravityLowestPercent !== null
        ? antigravityLowestPercent
        : provider.id === 'chatgpt' && usage?.limits.length
          ? Math.min(...usage.limits.map((limit) => limit.availablePercent))
          : null;
  const ariaLabel = `${provider.shortLabel}: ${provider.statusDetail}${usageCopy?.line ? `. ${usageCopy.line}` : ''}${creditBalance ? `. ${t('statusBar.provider.creditBalanceAria', { balance: creditBalance })}` : ''}`;
  return { usage, usageText, usageDot, ariaLabel, meterPercent };
}

function StatusBarProviderPill({
  provider,
  isSelected,
  providerUsage,
  onOpenDashboard,
}: {
  provider: StudioStatusBarProps['commandCenter']['provider'];
  isSelected: boolean;
  providerUsage: StudioStatusBarProps['providerUsage'];
  onOpenDashboard?: () => void;
}) {
  const { usage, usageText, usageDot, ariaLabel, meterPercent } = resolveStatusBarProviderUsage(
    provider,
    providerUsage,
  );
  const pillClassName = cn('studio-status-provider', isSelected && 'is-active');
  const detailText = isSelected && !provider.canExecute ? provider.statusDetail : usageText;
  const content = (
    <>
      <ProviderBrandMark providerId={provider.id} size="xs" />
      <span className="studio-status-provider-label">{provider.shortLabel}</span>
      <span aria-hidden="true" className={cn('studio-status-provider-dot', usageDot)} />
      {meterPercent !== null && provider.canExecute ? (
        <span aria-hidden="true" className="studio-status-meter">
          <span
            style={{ inlineSize: `${Math.max(0, Math.min(100, Math.round(meterPercent)))}%` }}
          />
        </span>
      ) : null}
      {detailText ? <span className="studio-status-provider-usage">{detailText}</span> : null}
    </>
  );

  // Screen readers hear the provider's status, never only its name or usage.
  return (
    <li data-tooltip={provider.tooltip}>
      {usage ? (
        <UsageStatusCard
          usage={usage}
          providerLabel={provider.shortLabel}
          label={ariaLabel}
          onOpenDashboard={onOpenDashboard}
          className={pillClassName}
          popoverPlacement="top"
        >
          {content}
        </UsageStatusCard>
      ) : (
        <>
          <span className={pillClassName} aria-hidden="true">
            {content}
          </span>
          <span className="sr-only">{ariaLabel}</span>
        </>
      )}
    </li>
  );
}
