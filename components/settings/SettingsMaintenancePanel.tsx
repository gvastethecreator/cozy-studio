import { Button } from '@/components/ui/button';
import { CozyLoader as LoaderCircle } from '../CozyMascot';
import {
  IconAlertTriangle as AlertTriangle,
  IconCheck as Check,
  IconCopy as Copy,
  IconDatabase as Database,
  IconFileText as FileText,
  IconPhoto as Photo,
  IconRefresh as Refresh,
  IconTool as Tool,
  IconTrash as Trash,
} from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ConfirmationModal } from '../ConfirmationModal';
import type {
  CatalogTrashSummaryFacet,
  CatalogWorkspaceSummary,
  InputStoreMoveResult,
  InputStoreStatus,
  LibraryGrowthReport,
  StorageMaintenanceAuditReport,
  StorageMaintenanceCompactResult,
  StorageMaintenanceThumbnailBackfillResult,
} from '../../packages/shared/src';
import {
  getCatalogTrashFacets,
  queryCatalogWorkspaceSummaries,
} from '../../services/studio-api/catalog';
import {
  getInputStoreStatus,
  getLibraryGrowth,
  moveInputsIntoStore,
} from '../../services/studio-api/maintenance';
import { getStudioHealth } from '../../services/studio-api/runtime';
import { formatErrorMessage } from '../../utils/runtimeLogger';
import { InputStoreNotice } from './InputStoreNotice';
import { SettingsDuplicatesPanel } from './SettingsDuplicatesPanel';
import type { StudioResetFacts } from '../../hooks/useStudioActionConfirmations';
import { useWorkspaceState } from '../../contexts/WorkspaceContext';
import { useT } from '../../lib/i18n';
import { BarChart, GrowthChart, TickChart, type ChartPart } from './LibraryHealthCharts';

/** Tooling logs above this size ask for attention. */
const LOGS_ATTENTION_BYTES = 500 * 1024 * 1024;
const TONES = ['first', 'second', 'fourth', 'third'] as const;

export interface SettingsMaintenancePanelProps {
  maintenance: {
    audit: StorageMaintenanceAuditReport | null;
    thumbnailBackfillResult: StorageMaintenanceThumbnailBackfillResult | null;
    isLoadingAudit: boolean;
    runningAction: 'compact' | 'thumbnails' | 'tooling-logs' | null;
    refreshAudit: () => void | Promise<void>;
    compactStorage: (input?: {
      write?: boolean;
      vacuum?: boolean;
      confirm?: string | null;
    }) => Promise<StorageMaintenanceCompactResult | null>;
    backfillThumbnails: (input?: {
      write?: boolean;
      confirm?: string | null;
      limit?: number;
    }) => Promise<StorageMaintenanceThumbnailBackfillResult | null>;
    pruneToolingLogs: (input?: { retainPerTask?: number }) => void | Promise<void>;
  };
  onRebuild: (facts: StudioResetFacts) => void;
  /** Asks first; `onEmptied` runs when the files are gone. */
  onRequestEmptyTrash: (count: number, onEmptied: () => void) => void;
  isRebuilding: boolean;
  /** While Settings saves. */
  disabled: boolean;
}

/** What the charts need besides the storage audit: read-only, loaded together. */
function useLibraryHealthData() {
  const [data, setData] = useState<{
    summaries: CatalogWorkspaceSummary[] | null;
    growth: LibraryGrowthReport | null;
    trash: CatalogTrashSummaryFacet | null;
    freeBytes: number | null;
  }>({ summaries: null, growth: null, trash: null, freeBytes: null });
  const [loading, setLoading] = useState(false);
  const mounted = useRef(true);
  const load = useCallback(async () => {
    setLoading(true);
    const [summaries, growth, trash, health] = await Promise.all([
      queryCatalogWorkspaceSummaries().catch(() => null),
      getLibraryGrowth().catch(() => null),
      getCatalogTrashFacets().catch(() => null),
      getStudioHealth().catch(() => null),
    ]);
    if (!mounted.current) return;
    setData({
      summaries,
      growth,
      trash: trash?.trash ?? null,
      freeBytes: health?.storage?.libraryFreeBytes ?? null,
    });
    setLoading(false);
  }, []);
  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);
  return { ...data, loading, reload: load };
}

function useInputStore() {
  const [status, setStatus] = useState<InputStoreStatus | null>(null);
  const [result, setResult] = useState<InputStoreMoveResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'reading' | 'moving' | null>(null);
  const load = useCallback(async () => {
    setBusy('reading');
    try {
      setStatus(await getInputStoreStatus());
      setError(null);
    } catch (cause) {
      setError(formatErrorMessage(cause));
    } finally {
      setBusy(null);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const move = async () => {
    setBusy('moving');
    setError(null);
    try {
      const moved = await moveInputsIntoStore();
      setResult(moved);
      setStatus(moved.status);
    } catch (cause) {
      setError(formatErrorMessage(cause));
    } finally {
      setBusy(null);
    }
  };
  return { status, result, error, busy, load, move, dismiss: () => setResult(null) };
}

function HealthRow({
  id,
  icon,
  name,
  tip,
  chart,
  value,
  note,
  warning = false,
  action,
  children,
}: {
  /** The settings row that search and links open. */
  id?: string;
  icon: ReactNode;
  name: string;
  tip: string;
  chart: ReactNode;
  value: string;
  note: string;
  warning?: boolean;
  action: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="health-row" data-settings-row={id}>
      <span className="health-row-icon">{icon}</span>
      <span className="health-row-name">
        <span data-tooltip={tip}>{name}</span>
      </span>
      <span className="health-row-chart">{chart}</span>
      <span className="health-row-value">
        {value}
        <small data-warning={warning ? '' : undefined}>
          {warning ? <AlertTriangle aria-hidden="true" /> : null}
          {note}
        </small>
      </span>
      <span className="health-row-action">{action}</span>
      {children}
    </li>
  );
}

export function SettingsMaintenancePanel({
  maintenance,
  onRebuild,
  onRequestEmptyTrash,
  isRebuilding,
  disabled,
}: SettingsMaintenancePanelProps) {
  const { t, formatBytes, formatNumber, formatPercent, formatTime } = useT();
  const {
    audit,
    thumbnailBackfillResult,
    isLoadingAudit,
    runningAction,
    refreshAudit,
    compactStorage,
    backfillThumbnails,
    pruneToolingLogs,
  } = maintenance;
  const { workspaces, activeWorkspaceId } = useWorkspaceState();
  const health = useLibraryHealthData();
  const inputs = useInputStore();
  const busy = runningAction !== null || inputs.busy === 'moving' || disabled || isRebuilding;
  const checking = isLoadingAudit || health.loading || inputs.busy === 'reading';

  // The panel reads the audit once when it opens; Check reads everything again.
  const [requested, setRequested] = useState(Boolean(audit));
  useEffect(() => {
    if (requested) return;
    setRequested(true);
    if (!audit && !isLoadingAudit) void refreshAudit();
  }, [audit, isLoadingAudit, refreshAudit, requested]);
  const [auditAt, setAuditAt] = useState<number | null>(null);
  useEffect(() => {
    if (audit) setAuditAt(Date.now());
  }, [audit]);
  const checkAll = () => {
    void refreshAudit();
    void health.reload();
    void inputs.load();
  };

  // A write always shows its plan first: the dry run answers, then Studio asks.
  const [confirmation, setConfirmation] = useState<{ message: string; action: () => void } | null>(
    null,
  );
  const planCompact = async () => {
    const results = (await compactStorage())?.results ?? [];
    const count = results.reduce((total, item) => total + item.changedRows, 0);
    const bytes = results.reduce((total, item) => total + item.omittedBytes, 0);
    if (!count) return;
    setConfirmation({
      message: t('settings.maintenance.confirmCompact', { count, bytes: formatBytes(bytes) }),
      action: () => void compactStorage({ write: true, confirm: 'compact-inline-payloads' }),
    });
  };
  const planThumbnails = async () => {
    const count = (await backfillThumbnails({ limit: 1000 }))?.plannedRows ?? 0;
    if (!count) return;
    setConfirmation({
      message: t('settings.maintenance.confirmThumbnails', { count }),
      action: () =>
        void backfillThumbnails({ write: true, confirm: 'backfill-thumbnails', limit: 1000 }),
    });
  };

  const rows = audit?.catalog.rows ?? 0;
  const missing = audit?.catalog.missingThumbnails ?? 0;
  const copies = audit?.catalog.knownExactDuplicates ?? 0;
  // Files that the last run could not find or read: another try would not help.
  const lostFiles =
    missing && thumbnailBackfillResult
      ? thumbnailBackfillResult.missingSourceFiles + thumbnailBackfillResult.errors
      : 0;
  const inlineBytes =
    audit?.payloadFields.reduce((total, field) => total + field.inlineBytes, 0) ?? 0;
  const temporaryBytes = audit ? audit.database.walBytes + audit.database.shmBytes : 0;
  const databaseBytes = (audit?.database.bytes ?? 0) + temporaryBytes;
  const folder = (key: string) => audit?.directories[key]?.bytes ?? 0;
  const toolingBytes = folder('toolingLogs');
  const logBytes = folder('logs') + toolingBytes;
  const logsFull = toolingBytes > LOGS_ATTENTION_BYTES;

  const spaces = [...(health.summaries ?? [])].sort((a, b) => b.imageCount - a.imageCount);
  const spaceImages = spaces.reduce((total, space) => total + space.imageCount, 0);
  const imageBytes = health.summaries
    ? spaces.reduce((total, space) => total + space.totalFileSizeBytes, 0)
    : folder('outputs');
  const spaceName = (id: string) =>
    workspaces.find((workspace) => workspace.id === id)?.name ??
    (id === 'default' ? t('settings.health.defaultWorkspace') : id);

  const { trash } = health;
  const emptyTrash = async () => {
    // The question says how many images it deletes, so it counts them now.
    const now = (await getCatalogTrashFacets().catch(() => null))?.trash ?? trash;
    if (now?.totalCount) onRequestEmptyTrash(now.totalCount, () => void health.reload());
    else void health.reload();
  };

  // Everything that is not an image, a thumbnail or the database, named one by one on hover.
  const other = [
    { label: t('settings.health.storage.logs'), bytes: logBytes },
    { label: t('settings.health.storage.trash'), bytes: trash?.totalFileSizeBytes ?? 0 },
    {
      label: t('settings.health.storage.references'),
      bytes: folder('references') + (inputs.status?.store.bytes ?? 0),
    },
    { label: t('settings.health.storage.models'), bytes: folder('models') },
    { label: t('settings.health.storage.transcripts'), bytes: folder('transcripts') },
  ].filter((item) => item.bytes > 0);
  const kinds = [
    { key: 'images', label: t('settings.health.storage.images'), bytes: imageBytes },
    {
      key: 'thumbnails',
      label: t('settings.health.storage.thumbnails'),
      bytes: folder('thumbnails'),
    },
    { key: 'database', label: t('settings.health.storage.database'), bytes: databaseBytes },
    {
      key: 'other',
      label: t(
        other.some((item) => item.bytes !== logBytes)
          ? 'settings.health.storage.other'
          : 'settings.health.storage.logs',
      ),
      bytes: other.reduce((total, item) => total + item.bytes, 0),
      tip: other.map((item) => `${item.label} ${formatBytes(item.bytes)}`).join(' · '),
    },
  ];
  const totalBytes = kinds.reduce((total, kind) => total + kind.bytes, 0);
  const storageParts = kinds.map((kind, index): ChartPart => ({
    key: kind.key,
    value: kind.bytes,
    tone: (['first', 'second', 'third', 'fourth'] as const)[index]!,
    tip:
      kind.tip ||
      t('settings.health.share', {
        name: kind.label,
        size: formatBytes(kind.bytes),
        percent: formatPercent(totalBytes ? (kind.bytes / totalBytes) * 100 : 0, {
          maximumFractionDigits: 0,
        }),
      }),
  }));
  const weeks = health.growth?.weeks ?? [];
  const newImages = weeks.reduce((total, week) => total + week.count, 0);

  const actionButton = (
    label: string,
    tip: string,
    onClick: () => void,
    { running = false, off = false, name = '' } = {},
  ) => (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      aria-label={name || undefined}
      data-tooltip={off && !audit ? t('settings.health.notChecked') : tip}
      disabled={busy || off}
      onClick={onClick}
    >
      {running ? <LoaderCircle size={13} className="animate-spin" /> : null}
      {label}
    </Button>
  );
  const confirmLogs = () =>
    setConfirmation({
      message: t('settings.maintenance.confirmLogs'),
      action: () => void pruneToolingLogs({ retainPerTask: 20 }),
    });
  const canMakeThumbnails = missing > lostFiles;

  // The first problem and its fix go to the header; the rows show all of them.
  const problems = [
    missing > 0 && {
      title: t('settings.health.problem.thumbnails', { count: missing }),
      fix: canMakeThumbnails
        ? {
            label: t('settings.health.fix.thumbnails', { count: missing - lostFiles }),
            run: () => void planThumbnails(),
          }
        : null,
    },
    inlineBytes > 0 && {
      title: t('settings.health.problem.database', { size: formatBytes(inlineBytes) }),
      fix: { label: t('settings.health.fix.database'), run: () => void planCompact() },
    },
    logsFull && {
      title: t('settings.health.problem.logs', { size: formatBytes(toolingBytes) }),
      fix: { label: t('settings.health.fix.logs'), run: confirmLogs },
    },
  ].filter((problem) => problem !== false);
  const problem = problems[0];
  const failed = !audit && requested && !isLoadingAudit;
  const title = problem
    ? problem.title
    : audit
      ? t('settings.health.fine')
      : t(failed ? 'settings.health.failed' : 'settings.health.checking');
  const facts = [
    audit ? t('settings.health.images', { count: rows }) : null,
    health.freeBytes !== null
      ? t('settings.health.free', { size: formatBytes(health.freeBytes) })
      : null,
    auditAt
      ? t('settings.health.checkedAt', {
          time: formatTime(auditAt, { hour: '2-digit', minute: '2-digit' }),
        })
      : null,
    problems.length > 1 ? t('settings.health.more', { count: problems.length - 1 }) : null,
  ].filter(Boolean);
  const none = t('settings.health.noImages');
  const unknown = { value: '—', note: t('settings.health.notChecked') };

  /** The workspaces with the most images, one tone each; past four, the rest share the last. */
  const spaceParts = (items: Array<{ id: string; name: string; count: number }>): ChartPart[] => {
    const sorted = items.toSorted((a, b) => b.count - a.count);
    const rest = sorted.length > 4 ? sorted.splice(3) : [];
    return [
      ...sorted.map(({ id, name, count }, index): ChartPart => ({
        key: id,
        value: count,
        tone: TONES[index]!,
        tip: t('settings.health.spaceTip', { name, count }),
      })),
      ...(rest.length
        ? [
            {
              key: 'rest',
              value: rest.reduce((total, { count }) => total + count, 0),
              tone: TONES[3],
              tip: t('settings.health.otherSpaces', { count: rest.length }),
            },
          ]
        : []),
    ];
  };

  const [findingCopies, setFindingCopies] = useState(false);
  const activeName = spaceName(activeWorkspaceId);

  return (
    <div className="library-health" aria-busy={checking}>
      <section className="health-card" data-settings-row="storage" aria-label={title}>
        <header className="health-header">
          <span
            className="health-state"
            data-state={problem || failed ? 'warning' : audit ? 'ok' : 'checking'}
          >
            {problem || failed ? (
              <AlertTriangle width={22} height={22} aria-hidden="true" />
            ) : audit ? (
              <Check width={22} height={22} strokeWidth={2.4} aria-hidden="true" />
            ) : (
              <LoaderCircle size={20} className="animate-spin" />
            )}
          </span>
          <div className="min-w-0">
            <h3 aria-live="polite">{title}</h3>
            <p>{facts.join(' · ')}</p>
          </div>
          <div className="health-header-actions">
            {problem?.fix ? (
              <Button type="button" disabled={busy || checking} onClick={problem.fix.run}>
                {problem.fix.label}
              </Button>
            ) : null}
            <Button
              variant={failed ? 'default' : 'secondary'}
              size={problem?.fix ? 'icon' : 'default'}
              data-icon-only={problem?.fix ? '' : undefined}
              type="button"
              aria-label={t('settings.health.checkAll')}
              data-tooltip={t('settings.health.checkTip')}
              disabled={checking || busy}
              onClick={checkAll}
            >
              {checking && audit ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <Refresh width={15} height={15} aria-hidden="true" />
              )}
              {problem?.fix ? null : t('settings.health.checkAll')}
            </Button>
          </div>
        </header>
        <div className="health-halves">
          <div>
            <p className="health-total">
              <strong>{audit ? formatBytes(totalBytes) : '—'}</strong>
              {t('settings.health.total')}
            </p>
            <BarChart
              label={t('settings.health.storage')}
              parts={audit ? storageParts : []}
              size="md"
            />
            <ul className="health-legend">
              {storageParts.map((part, index) => (
                <li key={part.key} data-tooltip={part.tip}>
                  <i data-tone={part.tone} aria-hidden="true" />
                  {kinds[index]!.label}
                  <span>{audit ? formatBytes(part.value) : '—'}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="health-total">
              <strong>{health.growth ? formatNumber(newImages) : '—'}</strong>
              {t('settings.health.newImages', { count: newImages, weeks: weeks.length || 12 })}
            </p>
            <GrowthChart weeks={weeks} />
          </div>
        </div>
      </section>

      <InputStoreNotice
        status={inputs.status}
        moving={inputs.busy === 'moving'}
        result={inputs.result}
        error={inputs.error}
        disabled={busy || inputs.busy !== null}
        onRetry={() => void inputs.load()}
        onMove={() => void inputs.move()}
        onDismissResult={inputs.dismiss}
      />

      <ul className="health-card health-rows" aria-label={t('settings.health.checks')}>
        <HealthRow
          icon={<Photo aria-hidden="true" />}
          name={t('settings.health.row.thumbnails')}
          tip={t('settings.health.tip.thumbnails')}
          chart={
            <TickChart
              label={t('settings.health.thumbnailsLabel', { ready: rows - missing, count: rows })}
              parts={[
                {
                  key: 'ready',
                  value: rows - missing,
                  tone: 'first',
                  tip: t('settings.health.withThumbnail', { count: rows - missing }),
                },
                {
                  key: 'missing',
                  value: missing,
                  tone: 'warning',
                  tip: t('settings.health.withoutThumbnail', { count: missing }),
                },
              ]}
            />
          }
          {...(!audit
            ? unknown
            : {
                value: rows
                  ? t('settings.health.of', {
                      part: formatNumber(rows - missing),
                      total: formatNumber(rows),
                    })
                  : '0',
                note: missing
                  ? t('settings.health.missing', { count: missing })
                  : rows
                    ? t('settings.health.complete')
                    : none,
                warning: missing > 0,
              })}
          action={actionButton(
            t('settings.health.do.thumbnails'),
            t(missing ? 'settings.health.doTip.thumbnails' : 'settings.health.doTip.thumbnailsOff'),
            () => void planThumbnails(),
            { running: runningAction === 'thumbnails', off: !canMakeThumbnails },
          )}
        >
          {lostFiles > 0 ? (
            <p className="health-row-detail">
              {t('settings.health.lostFiles', { count: lostFiles })}
            </p>
          ) : null}
        </HealthRow>

        <HealthRow
          id="duplicates"
          icon={<Copy aria-hidden="true" />}
          name={t('settings.health.row.copies')}
          tip={t('settings.health.tip.copies')}
          chart={
            <TickChart
              label={t('settings.health.copiesLabel', { copies, count: rows })}
              parts={[
                {
                  key: 'copies',
                  value: copies,
                  tone: 'first',
                  tip: t('settings.health.extraCopies', { count: copies }),
                },
                {
                  key: 'single',
                  value: rows - copies,
                  tone: 'empty',
                  tip: t('settings.health.singleImages', { count: rows - copies }),
                },
              ]}
            />
          }
          {...(!audit
            ? unknown
            : {
                value: rows
                  ? t('settings.health.of', {
                      part: formatNumber(copies),
                      total: formatNumber(rows),
                    })
                  : '0',
                // The count covers every workspace; Find looks at one and names it.
                note: rows ? t('settings.health.allSpaces') : none,
              })}
          action={actionButton(
            t(findingCopies ? 'settings.health.do.close' : 'settings.health.do.copies'),
            t('settings.health.doTip.copies', { workspace: activeName }),
            () => setFindingCopies((open) => !open),
            {
              off: Boolean(audit) && !rows && !findingCopies,
              name: findingCopies ? '' : t('settings.duplicates.scan', { workspace: activeName }),
            },
          )}
        >
          {findingCopies ? (
            <div className="health-row-detail">
              <SettingsDuplicatesPanel />
            </div>
          ) : null}
        </HealthRow>

        <HealthRow
          icon={<Database aria-hidden="true" />}
          name={t('settings.health.row.database')}
          tip={t('settings.health.tip.database')}
          chart={
            <BarChart
              label={t('settings.health.row.database')}
              parts={[
                {
                  key: 'used',
                  value: databaseBytes - temporaryBytes,
                  tone: 'first',
                  tip: t('settings.health.inUse', {
                    size: formatBytes(databaseBytes - temporaryBytes),
                  }),
                },
                {
                  key: 'temporary',
                  value: temporaryBytes,
                  tone: 'fourth',
                  tip: t('settings.health.temporary', { size: formatBytes(temporaryBytes) }),
                },
              ]}
            />
          }
          {...(!audit
            ? unknown
            : {
                value: formatBytes(databaseBytes),
                note: inlineBytes
                  ? t('settings.health.canFree', { size: formatBytes(inlineBytes) })
                  : t('settings.health.usedPercent', {
                      percent: formatPercent(
                        databaseBytes ? (1 - temporaryBytes / databaseBytes) * 100 : 100,
                        { maximumFractionDigits: 0 },
                      ),
                    }),
                warning: inlineBytes > 0,
              })}
          action={actionButton(
            t('settings.health.fix.database'),
            t(inlineBytes ? 'settings.health.doTip.database' : 'settings.health.doTip.databaseOff'),
            () => void planCompact(),
            { running: runningAction === 'compact', off: !inlineBytes },
          )}
        />

        <HealthRow
          icon={<FileText aria-hidden="true" />}
          name={t('settings.health.row.logs')}
          tip={t('settings.health.tip.logs')}
          chart={
            <BarChart
              label={t('settings.health.row.logs')}
              limit={LOGS_ATTENTION_BYTES}
              parts={[
                {
                  key: 'logs',
                  value: logBytes,
                  tone: logsFull ? 'warning' : 'first',
                  tip: t('settings.health.ofLimit', {
                    size: formatBytes(logBytes),
                    limit: formatBytes(LOGS_ATTENTION_BYTES),
                  }),
                },
              ]}
            />
          }
          {...(!audit
            ? unknown
            : {
                value: formatBytes(logBytes),
                note: t(logsFull ? 'settings.health.overLimit' : 'settings.health.limit', {
                  size: formatBytes(LOGS_ATTENTION_BYTES),
                }),
                warning: logsFull,
              })}
          action={actionButton(
            t('settings.health.fix.logs'),
            t(toolingBytes ? 'settings.health.doTip.logs' : 'settings.health.doTip.logsOff'),
            confirmLogs,
            { running: runningAction === 'tooling-logs', off: !toolingBytes },
          )}
        />

        <HealthRow
          id="emptyTrash"
          icon={<Trash aria-hidden="true" />}
          name={t('settings.health.row.trash')}
          tip={t('settings.health.tip.trash')}
          chart={
            <TickChart
              label={t('settings.health.row.trash')}
              parts={spaceParts(
                (trash?.workspaces ?? []).map((space) => ({
                  id: space.workspaceId,
                  // A deleted workspace has no name; its images are still in the Trash.
                  name: space.name || spaceName(space.workspaceId),
                  count: space.count,
                })),
              )}
            />
          }
          {...(!trash
            ? unknown
            : {
                value: formatBytes(trash.totalFileSizeBytes),
                note: trash.totalCount
                  ? t('settings.health.images', { count: trash.totalCount })
                  : t('settings.health.trashEmpty'),
              })}
          action={
            <Button
              variant="ghost"
              size="sm"
              type="button"
              aria-label={t('library.trash.empty')}
              data-tooltip={t(
                trash?.totalCount
                  ? 'settings.health.doTip.trash'
                  : trash
                    ? 'settings.health.trashEmpty'
                    : 'settings.health.notChecked',
              )}
              disabled={busy || !trash?.totalCount}
              className="text-[color:var(--wb-danger)]"
              onClick={() => void emptyTrash()}
            >
              {t('settings.health.do.trash')}
            </Button>
          }
        />

        <HealthRow
          id="rebuild"
          icon={<Tool aria-hidden="true" />}
          name={t('settings.health.row.data')}
          tip={t('settings.health.tip.data')}
          chart={
            <TickChart
              label={t('settings.health.row.data')}
              parts={spaceParts(
                spaces.map((space) => ({
                  id: space.workspaceId,
                  name: spaceName(space.workspaceId),
                  count: space.imageCount,
                })),
              )}
            />
          }
          {...(!health.summaries
            ? unknown
            : {
                value: t('settings.health.spaces', { count: workspaces.length }),
                note: spaceImages ? t('settings.health.images', { count: spaceImages }) : none,
              })}
          action={
            <Button
              variant="ghost"
              size="sm"
              type="button"
              aria-label={t('settings.maintenance.rebuild')}
              data-tooltip={t('settings.health.doTip.data')}
              disabled={busy}
              className="text-[color:var(--wb-danger)]"
              onClick={() =>
                onRebuild({
                  images: health.summaries ? spaceImages : null,
                  workspaces: workspaces.length,
                  filesInside: audit?.directories.outputs?.files ?? null,
                  filesPath: audit
                    ? `${audit.libraryDir}${audit.libraryDir.includes('\\') ? '\\' : '/'}outputs`
                    : null,
                })
              }
            >
              {isRebuilding
                ? t('settings.maintenance.rebuilding')
                : t('settings.maintenance.rebuildAction')}
            </Button>
          }
        />
      </ul>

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
