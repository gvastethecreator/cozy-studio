import { Button } from '@/components/ui/button';
import { CozyLoader as LoaderCircle } from '../CozyMascot';
import {
  IconAlertCircleFilled as AlertCircle,
  IconAlertTriangleFilled as AlertTriangle,
  IconCheck as Check,
  IconCircleCheckFilled as CircleCheck,
  IconCircleMinus as CircleMinus,
  IconCopy as Copy,
  IconDatabaseFilled as Database,
  IconFileTextFilled as FileText,
  IconFolderFilled as Folder,
  IconHelpCircle as HelpCircle,
  IconInboxFilled as Inbox,
  IconPhotoFilled as FileImage,
  IconPlugConnected as Plug,
  IconPuzzleFilled as Puzzle,
  IconRefresh as RefreshCw,
  IconSparklesFilled as Sparkles,
} from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ConfirmationModal } from '../ConfirmationModal';
import type {
  CatalogWorkspaceSummary,
  InputStoreMoveResult,
  InputStoreStatus,
  LibraryGrowthReport,
  StorageMaintenanceAuditReport,
  StorageMaintenanceCompactResult,
  StorageMaintenanceThumbnailBackfillResult,
  ToolingLogsPruneResult,
} from '../../packages/shared/src';
import type { InstalledExtensionsResponse } from '../../packages/shared/src/extensions';
import type { GenerationProviderCapabilitiesResponse } from '../../packages/shared/src/providerCapabilities';
import { queryCatalogWorkspaceSummaries } from '../../services/studio-api/catalog';
import { listInstalledExtensions } from '../../services/studio-api/extensions';
import {
  getInputStoreStatus,
  getLibraryGrowth,
  moveInputsIntoStore,
} from '../../services/studio-api/maintenance';
import { formatErrorMessage } from '../../utils/runtimeLogger';
import { useWorkspaceState } from '../../contexts/WorkspaceContext';
import { isWorkflowModuleEnabled } from '../../lib/workflowModuleState';
import { useT } from '../../lib/i18n';
import type { MessageKey } from '../../lib/i18n/en';
import {
  LibraryGrowthChart,
  RecentThumbnailStrip,
  StorageByKindChart,
  ThumbnailCoverageChart,
  WorkspaceImagesChart,
} from './LibraryHealthCharts';

const MAINTENANCE_MODE_LABELS = {
  'dry-run': 'settings.maintenance.modePreview',
  write: 'settings.maintenance.modeWrite',
} as const satisfies Record<StorageMaintenanceCompactResult['mode'], MessageKey>;

/** Tooling logs above this size make the Logs tile ask for attention. */
const LOGS_ATTENTION_BYTES = 500 * 1024 * 1024;

type DiagnosticPromptId =
  | 'missingImages'
  | 'duplicates'
  | 'brokenThumbnails'
  | 'dbSchema'
  | 'providerAuth'
  | 'slowLibrary';

const DIAGNOSTIC_PROMPTS = {
  missingImages: {
    titleKey: 'settings.maintenance.prompt.missingImages.title',
    summaryKey: 'settings.maintenance.prompt.missingImages.summary',
    textKey: 'settings.maintenance.prompt.missingImages.text',
  },
  duplicates: {
    titleKey: 'settings.maintenance.prompt.duplicates.title',
    summaryKey: 'settings.maintenance.prompt.duplicates.summary',
    textKey: 'settings.maintenance.prompt.duplicates.text',
  },
  brokenThumbnails: {
    titleKey: 'settings.maintenance.prompt.brokenThumbnails.title',
    summaryKey: 'settings.maintenance.prompt.brokenThumbnails.summary',
    textKey: 'settings.maintenance.prompt.brokenThumbnails.text',
  },
  dbSchema: {
    titleKey: 'settings.maintenance.prompt.dbSchema.title',
    summaryKey: 'settings.maintenance.prompt.dbSchema.summary',
    textKey: 'settings.maintenance.prompt.dbSchema.text',
  },
  providerAuth: {
    titleKey: 'settings.maintenance.prompt.providerAuth.title',
    summaryKey: 'settings.maintenance.prompt.providerAuth.summary',
    textKey: 'settings.maintenance.prompt.providerAuth.text',
  },
  slowLibrary: {
    titleKey: 'settings.maintenance.prompt.slowLibrary.title',
    summaryKey: 'settings.maintenance.prompt.slowLibrary.summary',
    textKey: 'settings.maintenance.prompt.slowLibrary.text',
  },
} as const satisfies Record<
  DiagnosticPromptId,
  { titleKey: MessageKey; summaryKey: MessageKey; textKey: MessageKey }
>;

export interface SettingsMaintenancePanelProps {
  maintenance: {
    audit: StorageMaintenanceAuditReport | null;
    compactResult: StorageMaintenanceCompactResult | null;
    thumbnailBackfillResult: StorageMaintenanceThumbnailBackfillResult | null;
    toolingLogsPruneResult: ToolingLogsPruneResult | null;
    isLoadingAudit: boolean;
    runningAction: 'compact' | 'thumbnails' | 'tooling-logs' | null;
    refreshAudit: () => void | Promise<void>;
    compactStorage: (input?: {
      write?: boolean;
      vacuum?: boolean;
      confirm?: string | null;
    }) => void | Promise<void>;
    backfillThumbnails: (input?: {
      write?: boolean;
      confirm?: string | null;
      limit?: number;
    }) => void | Promise<void>;
    pruneToolingLogs: (input?: { retainPerTask?: number }) => void | Promise<void>;
  };
  providerCapabilities?: GenerationProviderCapabilitiesResponse | null;
}

type HealthStatus = 'ok' | 'attention' | 'problem' | 'off' | 'unknown';

const STATUS_PRESENTATION: Record<
  HealthStatus,
  { labelKey: MessageKey; icon: typeof CircleCheck; className: string }
> = {
  ok: {
    labelKey: 'settings.health.status.ok',
    icon: CircleCheck,
    className: 'text-[color:var(--wb-success)]',
  },
  attention: {
    labelKey: 'settings.health.status.attention',
    icon: AlertTriangle,
    className: 'text-[color:var(--wb-warning)]',
  },
  problem: {
    labelKey: 'settings.health.status.problem',
    icon: AlertCircle,
    className: 'text-[color:var(--wb-danger)]',
  },
  off: {
    labelKey: 'settings.health.status.off',
    icon: CircleMinus,
    className: 'text-[color:var(--wb-muted)]',
  },
  unknown: {
    labelKey: 'settings.health.status.unknown',
    icon: HelpCircle,
    className: 'text-[color:var(--wb-muted)]',
  },
};

function getCompactOmittedBytes(result: StorageMaintenanceCompactResult | null) {
  return result?.results.reduce((total, item) => total + item.omittedBytes, 0) ?? 0;
}

function getCompactChangedRows(result: StorageMaintenanceCompactResult | null) {
  return result?.results.reduce((total, item) => total + item.changedRows, 0) ?? 0;
}

/** Workspace counts, weekly growth and installed extensions: read-only, loaded together. */
function useLibraryHealthData() {
  const [summaries, setSummaries] = useState<CatalogWorkspaceSummary[] | null>(null);
  const [growth, setGrowth] = useState<LibraryGrowthReport | null>(null);
  const [extensions, setExtensions] = useState<InstalledExtensionsResponse | null>(null);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const mounted = useRef(true);
  const load = useCallback(async () => {
    setLoading(true);
    const [nextSummaries, nextGrowth, nextExtensions] = await Promise.allSettled([
      (async () => queryCatalogWorkspaceSummaries())(),
      (async () => getLibraryGrowth())(),
      (async () => listInstalledExtensions())(),
    ]);
    if (!mounted.current) return;
    setSummaries(nextSummaries.status === 'fulfilled' ? nextSummaries.value : null);
    setGrowth(nextGrowth.status === 'fulfilled' ? nextGrowth.value : null);
    setExtensions(nextExtensions.status === 'fulfilled' ? nextExtensions.value : null);
    setCheckedAt(Date.now());
    setLoading(false);
  }, []);
  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);
  return { summaries, growth, extensions, checkedAt, loading, reload: load };
}

/** The time a value last arrived, for a tile's "Last check". */
function useArrivedAt(value: unknown) {
  const [arrivedAt, setArrivedAt] = useState<number | null>(null);
  useEffect(() => {
    if (value) setArrivedAt(Date.now());
  }, [value]);
  return arrivedAt;
}

function MaintenanceToolGuide({
  checksKey,
  whenKey,
  safetyKey,
}: {
  checksKey: MessageKey;
  whenKey: MessageKey;
  safetyKey: MessageKey;
}) {
  const { t } = useT();
  return (
    <dl className="settings-maintenance-guide">
      <div>
        <dt>{t('settings.maintenance.labelChecks')}</dt>
        <dd>{t(checksKey)}</dd>
      </div>
      <div>
        <dt>{t('settings.maintenance.labelWhen')}</dt>
        <dd>{t(whenKey)}</dd>
      </div>
      <div>
        <dt>{t('settings.maintenance.labelSafety')}</dt>
        <dd>{t(safetyKey)}</dd>
      </div>
    </dl>
  );
}

function DiagnosticPrompt({
  id,
  copiedId,
  onCopy,
}: {
  id: DiagnosticPromptId;
  copiedId: string | null;
  onCopy: (id: string, text: string) => void;
}) {
  const { t } = useT();
  const item = DIAGNOSTIC_PROMPTS[id];
  const title = t(item.titleKey);
  const promptText = t(item.textKey);
  const isCopied = copiedId === id;
  return (
    <div data-diagnostic-prompt={id} className="grid min-w-0 gap-1">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-(--space-2)">
        <div className="min-w-[10rem] flex-1">
          <div className="text-xs font-medium text-[color:var(--wb-ink)]">{title}</div>
          <div className="text-[11px] leading-snug text-[color:var(--wb-muted)]">
            {t(item.summaryKey)}
          </div>
        </div>
        <Button
          variant="secondary"
          size="xs"
          type="button"
          aria-label={`${t('settings.maintenance.promptsCopy')}: ${title}`}
          onClick={() => onCopy(id, promptText)}
          className="shrink-0"
        >
          {isCopied ? (
            <Check width={13} height={13} aria-hidden="true" />
          ) : (
            <Copy width={13} height={13} aria-hidden="true" />
          )}
          {isCopied
            ? t('settings.maintenance.promptsCopied')
            : t('settings.maintenance.promptsCopy')}
        </Button>
      </div>
      <details className="settings-disclosure">
        <summary>{t('settings.maintenance.promptsPreview')}</summary>
        <pre className="settings-diagnostic-prompt-code">{promptText}</pre>
      </details>
    </div>
  );
}

function HealthTile({
  id,
  icon,
  title,
  status,
  value,
  detail,
  checkedAt,
  about,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  status: HealthStatus;
  value: string;
  detail?: ReactNode;
  checkedAt: number | null;
  about?: { checksKey: MessageKey; whenKey: MessageKey; safetyKey: MessageKey };
  children?: ReactNode;
}) {
  const { t, formatTime } = useT();
  const presentation = STATUS_PRESENTATION[status];
  const StatusIcon = presentation.icon;
  const needsHelp = status === 'attention' || status === 'problem';
  return (
    <article
      className="settings-health-tile"
      data-health-tile={id}
      data-status={status}
      aria-label={title}
    >
      <header className="flex min-w-0 items-start justify-between gap-(--space-2)">
        <span className="flex min-w-0 items-center gap-(--space-2) text-xs font-semibold text-[color:var(--wb-ink)]">
          <span className="shrink-0 text-[color:var(--wb-muted)]">{icon}</span>
          <span className="truncate">{title}</span>
        </span>
        <span
          className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold ${presentation.className}`}
        >
          <StatusIcon width={13} height={13} aria-hidden="true" />
          {t(presentation.labelKey)}
        </span>
      </header>
      <div className="text-lg font-semibold text-[color:var(--wb-ink)] tabular-nums">{value}</div>
      {detail ? (
        <div className="text-[11px] leading-snug text-[color:var(--wb-muted)]">{detail}</div>
      ) : null}
      <div className="text-[10px] text-[color:var(--wb-muted)]">
        {checkedAt
          ? t('settings.health.lastCheck', { time: formatTime(checkedAt) })
          : t('settings.health.notChecked')}
      </div>
      {children ? (
        <details
          key={needsHelp ? 'open' : 'closed'}
          open={needsHelp}
          className="settings-health-tile-section"
        >
          <summary>{t('settings.health.troubleshoot')}</summary>
          <div className="grid min-w-0 gap-(--space-3) pt-(--space-2)">{children}</div>
        </details>
      ) : null}
      {about ? (
        <details className="settings-health-tile-section">
          <summary>{t('settings.health.about')}</summary>
          <MaintenanceToolGuide {...about} />
        </details>
      ) : null}
    </article>
  );
}

function ResultLine({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="status" className="text-[11px] text-[color:var(--wb-muted)]">
      <span className="font-medium text-[color:var(--wb-ink)]">{title}</span>{' '}
      <span className="font-mono">{children}</span>
    </div>
  );
}

export function SettingsMaintenancePanel({
  maintenance,
  providerCapabilities = null,
}: SettingsMaintenancePanelProps) {
  const { t, formatBytes, formatNumber, formatTime } = useT();
  const {
    audit,
    compactResult,
    thumbnailBackfillResult,
    toolingLogsPruneResult,
    isLoadingAudit,
    runningAction,
    refreshAudit,
    compactStorage,
    backfillThumbnails,
    pruneToolingLogs,
  } = maintenance;
  const { workspaces } = useWorkspaceState();
  const health = useLibraryHealthData();
  const auditAt = useArrivedAt(audit);
  const providersAt = useArrivedAt(providerCapabilities);
  const isCompactRunning = runningAction === 'compact';
  const isThumbnailRunning = runningAction === 'thumbnails';
  const isPruneRunning = runningAction === 'tooling-logs';
  const compactRows = getCompactChangedRows(compactResult);
  const compactBytes = getCompactOmittedBytes(compactResult);

  // The dashboard reads the audit once when it opens; Check all reads everything again.
  const auditRequested = useRef(false);
  useEffect(() => {
    if (auditRequested.current || audit || isLoadingAudit) return;
    auditRequested.current = true;
    void refreshAudit();
  }, [audit, isLoadingAudit, refreshAudit]);
  // The Input Store tile: legacy input files wait for the user's move (ADR 0022).
  const [inputStore, setInputStore] = useState<InputStoreStatus | null>(null);
  const [inputsAt, setInputsAt] = useState<number | null>(null);
  const [inputMove, setInputMove] = useState<InputStoreMoveResult | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [movingInputs, setMovingInputs] = useState(false);
  const loadInputStore = useCallback(async () => {
    try {
      setInputStore(await getInputStoreStatus());
      setInputsAt(Date.now());
      setInputError(null);
    } catch (error) {
      setInputError(formatErrorMessage(error));
    }
  }, []);
  useEffect(() => {
    void loadInputStore();
  }, [loadInputStore]);
  const moveInputs = async () => {
    setMovingInputs(true);
    setInputError(null);
    try {
      const result = await moveInputsIntoStore();
      setInputMove(result);
      setInputStore(result.status);
      setInputsAt(Date.now());
    } catch (error) {
      setInputError(formatErrorMessage(error));
    } finally {
      setMovingInputs(false);
    }
  };

  const checkAll = () => {
    void refreshAudit();
    void health.reload();
    void loadInputStore();
  };
  const checking = isLoadingAudit || health.loading;
  const lastFullCheck = auditAt && health.checkedAt ? Math.min(auditAt, health.checkedAt) : null;

  const workspaceNames = useMemo(
    () =>
      new Map(
        workspaces.map((workspace) => [
          workspace.id,
          workspace.name ??
            (workspace.id === 'default' ? t('settings.health.defaultWorkspace') : workspace.id),
        ]),
      ),
    [t, workspaces],
  );

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    },
    [],
  );
  const copyPrompt = async (id: string, promptText: string) => {
    setCopyError(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(promptText);
      setCopiedId(id);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedId(null), 2500);
    } catch {
      setCopyError(t('settings.maintenance.promptsCopyFailed'));
    }
  };
  const prompt = (id: DiagnosticPromptId) => (
    <DiagnosticPrompt
      id={id}
      copiedId={copiedId}
      onCopy={(key, text) => void copyPrompt(key, text)}
    />
  );

  const [confirmation, setConfirmation] = useState<{ message: string; action: () => void } | null>(
    null,
  );
  const handleWriteCompact = () =>
    setConfirmation({
      message: t('settings.maintenance.confirmCompact', {
        count: String(compactRows),
        bytes: formatBytes(compactBytes),
      }),
      action: () => {
        void compactStorage({ write: true, confirm: 'compact-inline-payloads' });
      },
    });
  const handleWriteThumbnails = () =>
    setConfirmation({
      message: t('settings.maintenance.confirmThumbnails', {
        count: String(thumbnailBackfillResult?.plannedRows ?? 0),
      }),
      action: () => {
        void backfillThumbnails({ write: true, confirm: 'backfill-thumbnails', limit: 1000 });
      },
    });

  // Tile states from real data; no data yet reads as "Not checked".
  const inlineRows =
    audit?.payloadFields.reduce((total, field) => total + field.inlineRows, 0) ?? 0;
  const inlineBytes =
    audit?.payloadFields.reduce((total, field) => total + field.inlineBytes, 0) ?? 0;
  const catalogRows = audit?.catalog.rows ?? 0;
  const missingThumbnails = audit?.catalog.missingThumbnails ?? 0;
  const coverage =
    catalogRows > 0 ? Math.floor(((catalogRows - missingThumbnails) / catalogRows) * 100) : 100;
  const databaseBytes = audit
    ? audit.database.bytes + audit.database.walBytes + audit.database.shmBytes
    : 0;
  const folderBytes = audit
    ? Object.values(audit.directories).reduce((total, item) => total + item.bytes, 0)
    : 0;
  const logBytes =
    (audit?.directories.logs?.bytes ?? 0) + (audit?.directories.toolingLogs?.bytes ?? 0);
  const logFiles =
    (audit?.directories.logs?.files ?? 0) + (audit?.directories.toolingLogs?.files ?? 0);
  const providers = providerCapabilities?.providers ?? [];
  const readyProviders = providers.filter((provider) => provider.canExecute);
  const defaultProvider = providers.find((provider) => provider.isDefault);
  const extensionCount = health.extensions?.extensions.length ?? 0;
  const invalidExtensions = health.extensions?.invalid ?? [];
  const promptWizardOn = isWorkflowModuleEnabled('prompt-wizard');

  const libraryStatus: HealthStatus = !audit ? 'unknown' : inlineRows > 0 ? 'attention' : 'ok';
  const thumbnailStatus: HealthStatus = !audit
    ? 'unknown'
    : missingThumbnails === 0
      ? 'ok'
      : coverage < 50
        ? 'problem'
        : 'attention';
  const storageStatus: HealthStatus = audit ? 'ok' : 'unknown';
  const providerStatus: HealthStatus = !providerCapabilities
    ? 'unknown'
    : readyProviders.length === 0
      ? 'problem'
      : defaultProvider && !defaultProvider.canExecute
        ? 'attention'
        : 'ok';
  const extensionStatus: HealthStatus = !health.extensions
    ? 'unknown'
    : invalidExtensions.length > 0
      ? 'attention'
      : 'ok';
  const inputStatus: HealthStatus = !inputStore
    ? 'unknown'
    : inputStore.moveRecommended
      ? 'attention'
      : 'ok';
  const logStatus: HealthStatus = !audit
    ? 'unknown'
    : (audit.directories.toolingLogs?.bytes ?? 0) > LOGS_ATTENTION_BYTES
      ? 'attention'
      : 'ok';

  return (
    <div className="grid min-w-0 gap-(--space-4)">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-(--space-3)">
        <p className="min-w-0 text-xs text-[color:var(--wb-muted)]">
          {lastFullCheck
            ? t('settings.health.lastFullCheck', { time: formatTime(lastFullCheck) })
            : t('settings.health.notChecked')}
        </p>
        <Button
          variant="secondary"
          type="button"
          onClick={checkAll}
          disabled={checking}
          className="w-auto shrink-0 gap-(--space-2) px-(--space-4)"
        >
          {checking ? (
            <LoaderCircle size={13} className="animate-spin" />
          ) : (
            <RefreshCw width={13} height={13} aria-hidden="true" />
          )}
          {t('settings.health.checkAll')}
        </Button>
      </div>

      <section className="grid min-w-0 gap-(--space-2)" aria-label={t('settings.health.glance')}>
        <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-(--space-2)">
          <WorkspaceImagesChart summaries={health.summaries} workspaceNames={workspaceNames} />
          <StorageByKindChart audit={audit} />
          <LibraryGrowthChart growth={health.growth} />
          <ThumbnailCoverageChart audit={audit} />
        </div>
        <RecentThumbnailStrip summaries={health.summaries} workspaceNames={workspaceNames} />
      </section>

      <section className="grid min-w-0 gap-(--space-2)" aria-label={t('settings.health.checks')}>
        {copyError ? (
          <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
            {copyError}
          </p>
        ) : null}
        <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] items-start gap-(--space-2)">
          <HealthTile
            id="library"
            icon={<Database width={14} height={14} />}
            title={t('settings.health.tile.library')}
            status={libraryStatus}
            value={audit ? t('settings.health.value.images', { count: catalogRows }) : '—'}
            detail={
              audit
                ? inlineRows > 0
                  ? t('settings.health.detail.inline', {
                      count: inlineRows,
                      size: formatBytes(inlineBytes),
                    })
                  : t('settings.health.detail.database', { size: formatBytes(databaseBytes) })
                : null
            }
            checkedAt={auditAt}
            about={{
              checksKey: 'settings.maintenance.compactChecks',
              whenKey: 'settings.maintenance.compactWhen',
              safetyKey: 'settings.maintenance.compactSafety',
            }}
          >
            <div className="flex flex-wrap gap-(--space-2)">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                aria-label={t('settings.maintenance.planCleanup')}
                onClick={() => void compactStorage()}
                disabled={isCompactRunning}
              >
                {isCompactRunning ? <LoaderCircle size={13} className="animate-spin" /> : null}
                {t('settings.maintenance.previewCleanup')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={handleWriteCompact}
                disabled={
                  isCompactRunning || compactResult?.mode !== 'dry-run' || compactRows === 0
                }
                className="text-[color:var(--wb-warning)]"
              >
                {t('settings.maintenance.applyPlan')}
              </Button>
            </div>
            {compactResult ? (
              <ResultLine
                title={t('settings.maintenance.compactResult', {
                  mode: t(MAINTENANCE_MODE_LABELS[compactResult.mode]),
                })}
              >
                {t('settings.maintenance.compactSummary', {
                  count: String(compactRows),
                  bytes: formatBytes(compactBytes),
                })}
              </ResultLine>
            ) : null}
            {prompt('dbSchema')}
            {prompt('slowLibrary')}
            {prompt('missingImages')}
          </HealthTile>

          <HealthTile
            id="thumbnails"
            icon={<FileImage width={14} height={14} />}
            title={t('settings.health.tile.thumbnails')}
            status={thumbnailStatus}
            value={audit ? `${coverage}%` : '—'}
            detail={
              audit
                ? missingThumbnails > 0
                  ? t('settings.health.chart.coverageMissing', { count: missingThumbnails })
                  : t('settings.health.detail.allThumbnails')
                : null
            }
            checkedAt={auditAt}
            about={{
              checksKey: 'settings.maintenance.thumbnailsChecks',
              whenKey: 'settings.maintenance.thumbnailsWhen',
              safetyKey: 'settings.maintenance.thumbnailsSafety',
            }}
          >
            <div className="flex flex-wrap gap-(--space-2)">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                aria-label={t('settings.maintenance.planThumbnails')}
                onClick={() => void backfillThumbnails({ limit: 1000 })}
                disabled={isThumbnailRunning}
              >
                {isThumbnailRunning ? <LoaderCircle size={13} className="animate-spin" /> : null}
                {t('settings.maintenance.previewRepair')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={handleWriteThumbnails}
                disabled={
                  isThumbnailRunning ||
                  thumbnailBackfillResult?.mode !== 'dry-run' ||
                  thumbnailBackfillResult.plannedRows === 0
                }
              >
                {t('settings.maintenance.applyPlan')}
              </Button>
            </div>
            {thumbnailBackfillResult ? (
              <ResultLine
                title={t('settings.maintenance.thumbnailResult', {
                  mode: t(MAINTENANCE_MODE_LABELS[thumbnailBackfillResult.mode]),
                })}
              >
                {t('settings.maintenance.thumbnailSummary', {
                  wrote: String(thumbnailBackfillResult.wroteRows),
                  planned: String(thumbnailBackfillResult.plannedRows),
                  missing: String(thumbnailBackfillResult.missingSourceFiles),
                })}
              </ResultLine>
            ) : null}
            {prompt('brokenThumbnails')}
          </HealthTile>

          <HealthTile
            id="storage"
            icon={<Folder width={14} height={14} />}
            title={t('settings.health.tile.storage')}
            status={storageStatus}
            value={audit ? formatBytes(folderBytes + databaseBytes) : '—'}
            detail={
              audit && audit.references.duplicateFiles > 0
                ? t('settings.health.detail.duplicates', {
                    count: audit.references.duplicateFiles,
                    size: audit.references.formattedDuplicateBytes,
                  })
                : null
            }
            checkedAt={auditAt}
            about={{
              checksKey: 'settings.maintenance.auditChecks',
              whenKey: 'settings.maintenance.auditWhen',
              safetyKey: 'settings.maintenance.auditSafety',
            }}
          >
            {prompt('duplicates')}
          </HealthTile>

          <HealthTile
            id="inputs"
            icon={<Inbox width={14} height={14} />}
            title={t('settings.health.tile.inputs')}
            status={inputStatus}
            value={
              inputStore
                ? t('settings.health.value.files', {
                    count: inputStore.store.files + inputStore.legacy.files,
                  })
                : '—'
            }
            detail={
              inputMove ? (
                // Outside Troubleshoot, which closes once the tile turns OK.
                <ResultLine title={t('settings.maintenance.inputsMoved')}>
                  {t('settings.maintenance.inputsMovedSummary', {
                    moved: String(inputMove.moved),
                    rows: String(inputMove.rowsUpdated),
                    skipped: String(inputMove.skipped.length),
                  })}
                </ResultLine>
              ) : inputStore ? (
                inputStore.moveRecommended ? (
                  t('settings.health.detail.inputsLegacy', {
                    count: inputStore.legacy.files,
                    size: formatBytes(inputStore.legacy.bytes),
                  })
                ) : (
                  t('settings.health.detail.inputsStored', {
                    size: formatBytes(inputStore.store.bytes),
                  })
                )
              ) : null
            }
            checkedAt={inputsAt}
            about={{
              checksKey: 'settings.maintenance.inputsChecks',
              whenKey: 'settings.maintenance.inputsWhen',
              safetyKey: 'settings.maintenance.inputsSafety',
            }}
          >
            <p className="text-[11px] leading-snug text-[color:var(--wb-muted)]">
              {t('settings.maintenance.moveInputsHint')}
            </p>
            <div className="flex flex-wrap gap-(--space-2)">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                title={t('settings.maintenance.moveInputsHint')}
                disabled={movingInputs || !inputStore?.moveRecommended}
                onClick={() => {
                  if (!inputStore) return;
                  setConfirmation({
                    message: t('settings.maintenance.confirmMoveInputs', {
                      count: inputStore.legacy.files,
                      size: formatBytes(inputStore.legacy.bytes),
                    }),
                    action: () => {
                      void moveInputs();
                    },
                  });
                }}
              >
                {movingInputs ? <LoaderCircle size={13} className="animate-spin" /> : null}
                {t('settings.maintenance.moveInputs')}
              </Button>
            </div>
            {inputError ? (
              <p role="alert" className="text-[11px] text-[color:var(--wb-danger)]">
                {inputError}
              </p>
            ) : null}
          </HealthTile>

          <HealthTile
            id="providers"
            icon={<Plug width={14} height={14} />}
            title={t('settings.health.tile.providers')}
            status={providerStatus}
            value={
              providerCapabilities
                ? t('settings.health.value.ready', {
                    ready: formatNumber(readyProviders.length),
                    count: providers.length,
                  })
                : '—'
            }
            detail={
              defaultProvider
                ? t('settings.health.detail.defaultProvider', { name: defaultProvider.label })
                : null
            }
            checkedAt={providersAt}
          >
            {prompt('providerAuth')}
          </HealthTile>

          <HealthTile
            id="extensions"
            icon={<Puzzle width={14} height={14} />}
            title={t('settings.health.tile.extensions')}
            status={extensionStatus}
            value={
              health.extensions
                ? t('settings.health.value.installed', { count: extensionCount })
                : '—'
            }
            detail={
              invalidExtensions.length > 0
                ? t('settings.health.detail.invalidExtensions', {
                    count: invalidExtensions.length,
                    folders: invalidExtensions.map((item) => item.folder).join(', '),
                  })
                : null
            }
            checkedAt={health.extensions ? health.checkedAt : null}
          />

          <HealthTile
            id="promptWizard"
            icon={<Sparkles width={14} height={14} />}
            title={t('settings.health.tile.promptWizard')}
            status={promptWizardOn ? 'ok' : 'off'}
            value={promptWizardOn ? t('settings.health.value.on') : t('settings.health.value.off')}
            detail={
              promptWizardOn
                ? t('settings.health.detail.promptWizardOn')
                : t('settings.health.detail.promptWizardOff')
            }
            checkedAt={health.checkedAt}
          />

          <HealthTile
            id="logs"
            icon={<FileText width={14} height={14} />}
            title={t('settings.health.tile.logs')}
            status={logStatus}
            value={audit ? formatBytes(logBytes) : '—'}
            detail={audit ? t('settings.health.detail.logFiles', { count: logFiles }) : null}
            checkedAt={auditAt}
            about={{
              checksKey: 'settings.maintenance.logsChecks',
              whenKey: 'settings.maintenance.logsWhen',
              safetyKey: 'settings.maintenance.logsSafety',
            }}
          >
            <div className="flex flex-wrap gap-(--space-2)">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={() =>
                  setConfirmation({
                    message: t('settings.maintenance.confirmLogs'),
                    action: () => {
                      void pruneToolingLogs({ retainPerTask: 20 });
                    },
                  })
                }
                aria-label={t('settings.maintenance.pruneLogs')}
                disabled={isPruneRunning}
              >
                {isPruneRunning ? <LoaderCircle size={13} className="animate-spin" /> : null}
                {t('settings.maintenance.removeOldLogs')}
              </Button>
            </div>
            {toolingLogsPruneResult ? (
              <ResultLine title={t('settings.maintenance.logsPruned')}>
                {t('settings.maintenance.logsSummary', {
                  count: String(toolingLogsPruneResult.pruned),
                  retain: String(toolingLogsPruneResult.retainPerTask),
                })}
              </ResultLine>
            ) : null}
          </HealthTile>
        </div>
      </section>

      <ConfirmationModal
        isOpen={Boolean(confirmation)}
        title={t('settings.maintenance.confirmTitle')}
        description={confirmation?.message ?? ''}
        confirmLabel={t('settings.maintenance.continue')}
        cancelLabel={t('settings.maintenance.cancel')}
        tone="warning"
        onClose={() => setConfirmation(null)}
        onConfirm={() => {
          confirmation?.action();
          setConfirmation(null);
        }}
      />
    </div>
  );
}
