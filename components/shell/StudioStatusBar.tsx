import { QueuePanel } from './lazyPanels';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { useEffect, useRef, useState } from 'react';
import type { CatalogProgress } from '../../packages/shared/src';
import { createStudioEventStream } from '../../services/studioEventSource';
import {
  IconAlertTriangle as ReviewIcon,
  IconAlertTriangleFilled as AlertTriangle,
  IconCircleArrowUpFilled as UpdateIcon,
  IconFolderFilled as FolderIcon,
  IconLayoutSidebarRightFilled as SidebarRight,
  IconLoader2 as RunningIcon,
  IconX as Xmark,
} from '@tabler/icons-react';

import type { RepositoryUpdateStatus } from '../../packages/shared/src/repositoryUpdates';
import type { StudioMcpHealthStatus } from '../../packages/shared/src/studioMcp';
import type {
  CommandCenterProviderProjection,
  StudioCommandCenterProjection,
} from '../../lib/commandCenterProjection';
import { cn } from '../../lib/utils';
import {
  projectProviderUsage,
  projectStatusBarItems,
  type ProviderUsageSummaries,
} from '../../lib/statusBarProjection';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import { useFitSteps } from '../../hooks/useFitSteps';
import { useMcpStatus } from '../../hooks/useMcpStatus';
import { useRepositoryUpdateStatus } from '../../hooks/useRepositoryUpdateStatus';
import { useUpdateShowcase } from '../../hooks/useUpdateShowcase';
import { ComfyStatusPill } from './ComfyStatusPill';
import { McpStatusPill } from './McpStatusPill';
import { UsageStatusCard } from '../header/UsageStatusCard';
import { ConfirmationModal } from '../ConfirmationModal';
import { UpdateChangelogDialog } from './UpdateChangelogDialog';
import { CozyStatusCup } from '../CozyMascot';
import { ProviderBrandMark } from '../ProviderBrandMark';
import Tooltip from '../StudioTooltip';
import { RuntimeStatusPanel, type RuntimeStatusDetails } from './RuntimeStatusPanel';
import { GiftChip } from '../gift/GiftChip';
import { SetupReminderChip, type SetupReminderChipProps } from './SetupReminderChip';
import type { WorkspaceAccent } from '../../packages/shared/src/workspaceContracts';
import { WorkspaceMark } from '../workspaces/WorkspaceMark';
import { OPEN_WORKSPACE_SWITCHER } from '../../lib/workspaceLifecycle';
import { t, useT } from '../../lib/i18n';

export interface StudioStatusBarProps {
  currentView?: 'studio' | 'recipes' | 'styles' | 'jobs' | 'comfy' | `ext/${string}`;
  selectedCount?: number;
  onClearSelection?: () => void;
  providerUsage: ProviderUsageSummaries;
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
  onOpenOnboarding: () => void;
  setupReminder?: SetupReminderChipProps | null;
  onOpenSettings?: () => void;
  runtimeDetails?: RuntimeStatusDetails;
  notifyOnUpdates?: boolean;
  /** The person lets gift packs show here. */
  giftPacks?: boolean;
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

const isInUse = ({ status }: CommandCenterProviderProjection) =>
  status === 'active' || status === 'incomplete';

/**
 * What the bar gives up when it runs out of room, in this order (`data-fit` in the markup). What
 * stays at every width: the workspace's mark, the default provider, the cup and Activity with its
 * counts.
 */
const FIT_STEPS = [
  'usage',
  'labels',
  'captions',
  'names',
  'meters',
  'count',
  'others',
  'alerts',
  'workspace',
] as const;

function UpdateStatusNotice({
  updateStatus,
  summary,
  compact,
  busy,
  error,
  onApply,
  onCheck,
  onSkipVersion,
}: {
  updateStatus: RepositoryUpdateStatus | null;
  summary: ReturnType<typeof projectStatusBarItems>['updateSummary'];
  /** The bar shows only the icon, so a tooltip names it. */
  compact: boolean;
  busy: boolean;
  error: string | null;
  onApply: (commit: string) => Promise<unknown>;
  onCheck: () => Promise<unknown>;
  onSkipVersion: (version: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  // The update that the first click confirmed: a newer check makes the second click ask again.
  const [confirmedTarget, setConfirmedTarget] = useState<string | null>(null);
  const showcase = useUpdateShowcase(
    summary.visible ? updateStatus?.showcase : undefined,
    updateStatus?.latestVersion ?? null,
  );
  // The dialog keeps what it had when it opened, so its size never changes while it is open. The
  // update it was taken for is kept too: a newer check drops it instead of mixing two updates.
  const [shown, setShown] = useState<{
    showcase: typeof showcase;
    version: string | null;
    commit: string | null;
  } | null>(null);

  const liveAnnouncement = (
    <span role="status" aria-live="polite" className="sr-only">
      {summary.visible ? summary.label : ''}
    </span>
  );

  if (!summary.visible || !updateStatus) return liveAnnouncement;

  const targetVersion = updateStatus.latestVersion ?? updateStatus.latestCommit;
  const targetCommit = updateStatus.latestCommit;
  const confirmInstall = confirmedTarget === `${targetVersion}|${targetCommit}`;
  const failed = updateStatus.phase === 'error';

  return (
    <>
      {liveAnnouncement}
      <Button
        variant="ghost"
        type="button"
        aria-haspopup="dialog"
        aria-label={summary.label}
        data-tooltip={compact ? summary.label : undefined}
        onClick={() => {
          setShown({
            showcase,
            version: updateStatus.latestVersion,
            commit: updateStatus.latestCommit,
          });
          setOpen(true);
        }}
        className={cn(
          'studio-status-item font-medium',
          summary.shimmer && 'studio-update-shimmer',
          failed && 'text-[color:var(--wb-danger)]',
        )}
      >
        {/* Its own colour: the shimmer paints only the text. */}
        <UpdateIcon
          aria-hidden="true"
          className={cn('size-3.5 shrink-0', !failed && 'text-[color:var(--wb-accent-ink)]')}
        />
        <span data-fit="labels">{summary.label}</span>
      </Button>
      <UpdateChangelogDialog
        open={open}
        onClose={() => {
          setOpen(false);
          setConfirmedTarget(null);
        }}
        title={summary.label}
        updateStatus={updateStatus}
        showcase={
          shown?.version === updateStatus.latestVersion &&
          shown?.commit === updateStatus.latestCommit
            ? shown.showcase
            : null
        }
        actions={{
          error,
          busy,
          confirmInstall,
          onRetryCheck: () => void onCheck().catch(() => undefined),
          onInstallClick: () => {
            if (!confirmInstall) {
              setConfirmedTarget(`${targetVersion}|${targetCommit}`);
              return;
            }
            setConfirmedTarget(null);
            setOpen(false);
            if (targetCommit) void onApply(targetCommit).catch(() => undefined);
          },
          onSkipVersion: () => {
            if (!targetVersion) return;
            onSkipVersion(targetVersion);
            setOpen(false);
          },
          onOpenUpdates: () => {
            setOpen(false);
            openStudioSettings('help', 'studioUpdates');
          },
        }}
      />
    </>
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
  onOpenOnboarding,
  setupReminder,
  onOpenSettings,
  runtimeDetails = NO_RUNTIME_DETAILS,
  notifyOnUpdates = false,
  giftPacks = false,
  mcpStatus: mcpStatusProp,
  updateState: updateStateProp,
}: StudioStatusBarProps) {
  const { t: translate } = useT();
  const [files, setFiles] = useState<CatalogProgress | null>(null);
  useEffect(() => {
    const stream = createStudioEventStream();
    const off = stream.onEvent?.((event) => {
      if (event.type === 'catalog.progress') setFiles(event.payload as CatalogProgress | null);
    });
    const disconnect = stream.onConnectionChange((connected) => {
      if (!connected) setFiles(null);
    });
    return () => {
      off?.();
      disconnect();
      stream.close();
    };
  }, []);
  const barRef = useRef<HTMLElement>(null);
  const hidden = useFitSteps(barRef, FIT_STEPS);
  const compact = hidden.includes('labels');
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
    updateStatus:
      notifyOnUpdates || updateStatus?.phase === 'updating' || updateStatus?.phase === 'restarting'
        ? updateStatus
        : null,
    skippedVersion,
  });

  const runtimeStatus = commandCenter.runtimeStatus;
  const queueCount = commandCenter.queue.activeCount;
  const reviewCount = commandCenter.queue.reviewCount;
  const failedCount = commandCenter.queue.failedCount ?? 0;
  const { waitingForSpace } = commandCenter.queue;
  const activeCaption = translate('statusBar.activity.activeCaption', { count: queueCount });
  const queueLabel = waitingForSpace
    ? translate('queue.storageNotice')
    : [
        translate('statusBar.activity.summary', {
          active: queueCount,
          activeCaption,
          count: reviewCount,
        }),
        ...(failedCount > 0
          ? [translate('statusBar.activity.failed', { count: failedCount })]
          : []),
      ].join(', ');
  const selected = commandCenter.provider;
  const options = commandCenter.providerOptions.some((provider) => provider.id === selected.id)
    ? commandCenter.providerOptions
    : [selected, ...commandCenter.providerOptions];
  // A pill that was active stays while readiness refreshes; its dot shows the current state.
  const [seenActive, setSeenActive] = useState<ReadonlySet<string>>(() => new Set());
  const newlyActive = options.filter(
    (provider) => isInUse(provider) && !seenActive.has(provider.id),
  );
  if (newlyActive.length > 0)
    setSeenActive(new Set([...seenActive, ...newlyActive.map((provider) => provider.id)]));

  // The provider projection marks every provider offline when the live connection to the local
  // server drops. Say that the server is down, not the provider, and announce the return.
  // While connecting, nothing is offline, so a normal start is silent. A server that is down from the
  // start is announced like a drop.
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
    <footer
      ref={barRef}
      className="studio-status-bar studio-bar studio-frame-bar"
      aria-label={translate('statusBar.landmark')}
    >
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
          <span className="truncate" data-fit="workspace">
            {isAllWorkspaces ? translate('statusBar.allWorkspaces') : workspaceDisplayName}
          </span>
        </Button>
      ) : null}

      {projection.selectionText ? (
        <div
          className="studio-status-item studio-status-group-start font-medium text-[color:var(--wb-ink)]"
          data-fit="alerts"
        >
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
      ) : !files && imageHistory && projection.catalogText ? (
        <div className="studio-status-image-history studio-status-group-start" data-fit="count">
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

      {files && (
        <span
          role="status"
          className="studio-status-image-history studio-status-group-start text-accent-ink"
        >
          {translate(`statusBar.files.${files.action}`)} {files.done}
          {files.total !== undefined && `/${files.total}`}
        </span>
      )}
      <div className="studio-status-spacer" />

      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {queueLabel}
      </span>
      <span aria-live="polite" aria-atomic="true" className="sr-only">
        {serverAnnouncement}
      </span>
      {serverOffline ? (
        <Button
          variant="ghost"
          type="button"
          onClick={() => setIsStatusOpen(true)}
          aria-haspopup="dialog"
          aria-label={translate('statusBar.serverOffline')}
          data-tooltip={translate('statusBar.serverOfflineTooltip')}
          className="studio-status-item font-medium text-[color:var(--wb-danger)]!"
        >
          <AlertTriangle className="size-3.5" aria-hidden="true" />
          <span data-fit="alerts">{translate('statusBar.serverOffline')}</span>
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
                isInUse(provider) || provider.id === selected.id || seenActive.has(provider.id),
            )
            .map((provider) => (
              <StatusBarProviderPill
                key={provider.id}
                provider={provider}
                isSelected={provider.id === selected.id}
                providerUsage={providerUsage}
              />
            ))}
        </ul>
      ) : null}

      {projection.showProviderUsage ? (
        <span className="studio-status-sep" aria-hidden="true" data-fit="others" />
      ) : null}

      {setupReminder ? <SetupReminderChip {...setupReminder} compact={compact} /> : null}
      <GiftChip enabled={giftPacks} compact={compact} />

      <UpdateStatusNotice
        updateStatus={updateStatus}
        summary={projection.updateSummary}
        compact={compact}
        busy={updateBusy}
        error={updateError}
        onApply={applyUpdate}
        onCheck={checkUpdate}
        onSkipVersion={skipUpdateVersion}
      />

      <McpStatusPill status={mcpStatus} summary={projection.mcpSummary} compact={compact} />
      <ComfyStatusPill />

      <div className="relative shrink-0">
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
          content={
            waitingForSpace
              ? translate('queue.storageNotice')
              : translate('statusBar.activity.tooltip', { summary: queueLabel })
          }
          position="top"
          className="shrink-0"
        >
          <Button
            variant="ghost"
            type="button"
            data-jobs-trigger=""
            onPointerEnter={QueuePanel.preload}
            onFocus={QueuePanel.preload}
            onClick={onToggleQueue}
            aria-label={
              isQueueOpen
                ? translate('statusBar.activity.close', { summary: queueLabel })
                : translate('statusBar.activity.open', { summary: queueLabel })
            }
            data-icon-action={isQueueOpen ? '' : undefined}
            aria-pressed={isQueueOpen}
            className={cn(
              'studio-command-surface studio-hit-target studio-status-item justify-center transition-colors',
              isQueueOpen && 'bg-accent-tint text-[color:var(--wb-ink)]',
            )}
          >
            <SidebarRight width={13} height={13} aria-hidden="true" />
            <span data-fit="captions">{translate('statusBar.activity.label')}</span>
            {/* The only sign of running jobs on most views, so it never leaves the bar. */}
            {queueCount > 0 ? (
              <span className="flex items-center gap-1 text-accent-ink tabular-nums">
                {waitingForSpace ? (
                  <AlertTriangle
                    size={13}
                    className="text-[color:var(--wb-warning)]"
                    aria-hidden="true"
                  />
                ) : (
                  <RunningIcon
                    aria-hidden="true"
                    data-jobs-running=""
                    className="size-3 motion-safe:animate-spin"
                  />
                )}
                <span className="inline-block min-w-[2ch] text-right tabular-nums">
                  {queueCount}
                </span>
                <span data-fit="captions">
                  {waitingForSpace ? translate('jobs.wait.paused') : activeCaption}
                </span>
              </span>
            ) : null}
            {reviewCount > 0 ? (
              <span className="flex items-center gap-1 pl-1 text-[color:var(--wb-warning)] tabular-nums">
                <ReviewIcon width={12} height={12} aria-hidden="true" />
                <span className="inline-block min-w-[2ch] text-right tabular-nums">
                  {reviewCount}
                </span>
                <span data-fit="captions">{translate('statusBar.activity.reviewCaption')}</span>
              </span>
            ) : null}
            {failedCount > 0 ? (
              // Icon and count only: the bar is already full; the tooltip and the label name it.
              <span className="flex items-center gap-1 pl-1 tabular-nums text-[color:var(--wb-danger)]">
                <AlertTriangle width={11} height={11} aria-hidden="true" />
                <span className="inline-block min-w-[2ch] text-right tabular-nums">
                  {failedCount}
                </span>
              </span>
            ) : null}
          </Button>
        </Tooltip>
      ) : null}
    </footer>
  );
}

function StatusBarProviderPill({
  provider,
  isSelected,
  providerUsage,
}: {
  provider: StudioStatusBarProps['commandCenter']['provider'];
  isSelected: boolean;
  providerUsage: ProviderUsageSummaries;
}) {
  const { usage, usageText, usageDot, ariaLabel, meterPercent } = projectProviderUsage(
    provider,
    providerUsage,
  );
  const pillClassName = cn('studio-status-provider', isSelected && 'is-active');
  // The default provider's problem outlives the usage of the others: Create depends on it.
  // While the initial probe is still checking, keep only the amber dot so the bar does not widen
  // for a transient "Checking" word and snap back once ready.
  const problem =
    isSelected &&
    provider.status !== 'unknown' &&
    (!provider.canExecute || provider.status === 'incomplete')
      ? provider.statusDetail
      : null;
  const detailText = problem ?? usageText;
  // Reserve the meter and percent slot while live usage is still loading so the right-aligned
  // provider group stays put when a slow usage probe (such as Antigravity) settles.
  const loadingUsage = provider.canExecute && !problem && !detailText && Boolean(usage?.isLoading);
  const showMeter = provider.canExecute && (meterPercent !== null || loadingUsage);
  const reservePercentWidth =
    !problem && (loadingUsage || provider.id === 'antigravity' || provider.id === 'codex');
  const content = (
    <>
      <ProviderBrandMark providerId={provider.id} size="xs" />
      <span className="studio-status-provider-label" data-fit="names">
        {provider.shortLabel}
      </span>
      <span aria-hidden="true" className={cn('studio-status-provider-dot', usageDot)} />
      {showMeter ? (
        <span aria-hidden="true" className="studio-status-meter" data-fit="meters">
          <span
            style={{
              inlineSize: `${meterPercent === null ? 0 : Math.max(0, Math.min(100, Math.round(meterPercent)))}%`,
            }}
          />
        </span>
      ) : null}
      {detailText || loadingUsage ? (
        <span
          className={cn(
            'studio-status-provider-usage',
            reservePercentWidth && 'studio-status-provider-usage-pct',
          )}
          data-fit={problem ? 'names' : 'usage'}
          aria-hidden={loadingUsage || undefined}
        >
          {detailText ?? '\u00A0'}
        </span>
      ) : null}
    </>
  );

  // Screen readers hear the provider's status, never only its name or usage.
  return (
    <li data-fit={isSelected ? undefined : 'others'}>
      {usage ? (
        <UsageStatusCard
          usage={usage}
          providerId={provider.id}
          providerLabel={provider.shortLabel}
          stateLabel={provider.statusDetail}
          dotClass={usageDot}
          label={ariaLabel}
          className={pillClassName}
        >
          {content}
        </UsageStatusCard>
      ) : (
        <span
          data-tooltip-title={provider.label}
          data-tooltip={`${provider.statusDetail}\n${provider.tooltip}`}
        >
          <span className={pillClassName} aria-hidden="true">
            {content}
          </span>
          <span className="sr-only">{ariaLabel}</span>
        </span>
      )}
    </li>
  );
}
