import { Field, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { CozyLoader as Loader2 } from './CozyMascot';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconAlertTriangleFilled as AlertTriangle,
  IconCircleCheckFilled as CheckCircle2,
  IconChevronLeft as ChevronLeft,
  IconChevronRight as ChevronRight,
  IconClockFilled as Clock,
  IconStack2Filled as Layers,
  IconArrowsMaximize as Maximize2,
  IconRefresh as RotateCcw,
  IconCircleXFilled as XCircle,
} from '@tabler/icons-react';

import { getActiveRecipeIndicator } from '../lib/activeRecipeIndicator';
import { getProviderFacts } from '../packages/shared/src/providerCapabilities';
import { summarizePersistentJobs } from '../lib/persistentJobSummary';
import { canRetryStudioJob, canResumeStudioJob, readableJobError } from '../lib/studioJobRetry';
import type { StudioQueueResultPreview } from '../lib/studioQueueResults';
import type { ShellActivityJob as StudioJob } from '../lib/shellActivityJob';
import { cn } from '../lib/utils';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useLatestRef } from '../hooks/useLatestRef';
import { isRegisteredRecipeId } from '../lib/recipeIds';
import { useJobHistory } from '../hooks/useJobHistory';
import { useStudioJobsListClearedAt } from '../hooks/useStudioJobsListClearedAt';
import { useWorkerDiagnostics } from '../hooks/useWorkerDiagnostics';
import {
  isStudioJobVisibleAfterAttentionClear,
  isStudioJobVisibleAfterListClear,
} from '../lib/studioJobsListClear';
import { QueueBatchCard } from './QueueBatchCard';
import { QueueReviewBulkBar } from './QueueReviewBulkBar';
import type { QueueLink } from '../hooks/useJobsDeepLink';
import type { TerminalJobStatus } from '../packages/shared/src';
import { formatDateTime, useT } from '../lib/i18n';
import {
  formatDurationMs,
  formatJobStatusLabel,
  formatWaitReason,
  getServerStatusColor,
  jobNameForLabel,
  jobTimeLabel,
  resolveQueueRecipeLabel,
  splitSharedPromptOpening,
  toEpochMs,
} from './jobs/jobListModel';

interface QueuePanelProps {
  results?: StudioQueueResultPreview[];
  serverJobs?: StudioJob[];
  selectedJobId?: string | null;
  onInspectJob: (jobId: string) => void;
  onRetryServerJob?: (jobId: string) => void;
  onCancelServerJob: (jobId: string) => void;
  onClose?: () => void;
  onOpenJobsView?: () => void;
  mode?: 'rail' | 'full';
  /** What a startup link asked for: the Review list, or one batch card above the list. */
  link?: QueueLink | null;
  onDismissLink?: () => void;
}

type QueueView = 'active' | 'review' | 'failed' | 'history';
const QUEUE_VIEWS: readonly QueueView[] = ['active', 'review', 'failed', 'history'];

const EMPTY_RESULTS: StudioQueueResultPreview[] = [];
const EMPTY_SERVER_JOBS: StudioJob[] = [];

function QueueNavigation({
  workspaceFilter,
  setWorkspaceFilter,
  setVisibleCount,
  jobHistory,
  view,
  setView,
  activeJobs,
  reviewJobs,
  failedCount,
  railOnly = false,
}: {
  workspaceFilter: string;
  setWorkspaceFilter: React.Dispatch<React.SetStateAction<string>>;
  setVisibleCount: React.Dispatch<React.SetStateAction<number>>;
  jobHistory: ReturnType<typeof useJobHistory>;
  view: QueueView;
  setView: React.Dispatch<React.SetStateAction<QueueView>>;
  activeJobs: StudioJob[];
  reviewJobs: StudioJob[];
  failedCount: number;
  railOnly?: boolean;
}) {
  const { t } = useT();
  const tabs = railOnly ? QUEUE_VIEWS.filter((item) => item !== 'history') : QUEUE_VIEWS;
  const counts: Partial<Record<QueueView, number>> = {
    active: activeJobs.length,
    review: reviewJobs.length,
    failed: failedCount,
  };
  return (
    <div className="space-y-3 border-b border-[color:var(--wb-border)] px-3 pb-3">
      <Field className="block text-xs text-[color:var(--wb-muted)]">
        <FieldLabel aria-label={t('queue.workspaceLabel')} className="sr-only">
          {t('queue.workspace')}
        </FieldLabel>
        <Select<string>
          modal={false}
          value={String(workspaceFilter)}
          onValueChange={(nextValue: string | null) => {
            setWorkspaceFilter(nextValue ?? '');
            setVisibleCount(20);
          }}
          items={[
            { value: String(''), label: t('jobs.filter.allWorkspaces') },
            ...[
              jobHistory.workspaces.map((workspace) => ({
                value: String(workspace.id),
                label: String(workspace.name),
              })),
            ]
              .flat()
              .filter((item) => item != null && typeof item === 'object'),
          ]}
        >
          <SelectTrigger
            aria-label={t('queue.workspaceLabel')}
            className="w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] p-2 text-xs text-[color:var(--wb-ink)]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={String('')}>{t('jobs.filter.allWorkspaces')}</SelectItem>
            {jobHistory.workspaces.map((workspace) => (
              <SelectItem key={workspace.id} value={String(workspace.id)}>
                {workspace.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div
        role="group"
        aria-label={t('queue.viewsLabel')}
        // The tabs show their names; the global tooltip would repeat the label and its count.
        data-tooltip-off=""
        className={cn(
          'grid gap-1 rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] p-1',
          railOnly ? 'grid-cols-3' : 'grid-cols-4',
        )}
      >
        {tabs.map((item) => (
          <Button
            variant="ghost"
            key={item}
            type="button"
            aria-pressed={view === item}
            onClick={() => {
              setView(item);
              setVisibleCount(20);
            }}
            className={cn(
              'min-h-(--control-height) rounded-[var(--wb-radius)] px-1 text-xs transition-colors',
              view === item
                ? 'bg-accent-tint text-[color:var(--wb-ink)]'
                : 'text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] hover:text-[color:var(--wb-ink)]',
            )}
          >
            {t(`queue.view.${item}`)}
            {counts[item] !== undefined ? (
              <span
                className={cn(
                  'ml-1 tabular-nums',
                  item === 'review' && reviewJobs.length > 0 && 'text-[color:var(--wb-warning)]',
                  item === 'failed' && failedCount > 0 && 'text-[color:var(--wb-danger)]',
                )}
              >
                {counts[item]}
              </span>
            ) : null}
          </Button>
        ))}
      </div>
    </div>
  );
}

function QueueHistoryFilters({
  statusFilter,
  setStatusFilter,
  results,
  onSelectResult,
  jobHistory,
  attentionClearedAt,
}: {
  statusFilter: TerminalJobStatus | '';
  setStatusFilter: React.Dispatch<React.SetStateAction<TerminalJobStatus | ''>>;
  results: StudioQueueResultPreview[];
  onSelectResult: (id: string) => void;
  jobHistory: ReturnType<typeof useJobHistory>;
  attentionClearedAt: number;
}) {
  const { t } = useT();
  return (
    <>
      <Field className="block text-xs text-[color:var(--wb-muted)]">
        <FieldLabel aria-label={t('queue.history.statusLabel')} className="block">
          {t('queue.history.status')}
        </FieldLabel>
        <Select<string>
          modal={false}
          value={String(statusFilter)}
          onValueChange={(nextValue: string | null) =>
            setStatusFilter((nextValue ?? '') as TerminalJobStatus | '')
          }
          items={[
            { value: String(''), label: t('queue.history.allFinished') },
            { value: String('completed'), label: t('jobs.status.completed') },
            { value: String('failed'), label: t('jobs.status.failed') },
            { value: String('cancelled'), label: t('jobs.status.cancelled') },
          ]}
        >
          <SelectTrigger
            aria-label={t('queue.history.statusLabel')}
            className="mt-1 w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] p-2 text-xs text-[color:var(--wb-ink)]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={String('')}>{t('queue.history.allFinished')}</SelectItem>
            <SelectItem value={String('completed')}>{t('jobs.status.completed')}</SelectItem>
            <SelectItem value={String('failed')}>{t('jobs.status.failed')}</SelectItem>
            <SelectItem value={String('cancelled')}>{t('jobs.status.cancelled')}</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {results.length > 0 ? (
        <details className="rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] p-2 text-xs text-[color:var(--wb-muted)]">
          <summary className="cursor-pointer py-1">{t('queue.history.recentImages')}</summary>
          <div className="mt-2 grid grid-cols-4 gap-1">
            {results.map((result) => (
              <Button
                variant="ghost"
                type="button"
                key={result.id}
                onClick={() => onSelectResult(result.id)}
                data-tooltip={result.prompt || t('queue.history.generatedResult')}
                className="group relative overflow-hidden rounded border border-[color:var(--wb-border)]"
              >
                <img
                  src={result.src}
                  alt={result.prompt || t('queue.history.generatedResult')}
                  width={64}
                  height={64}
                  className="aspect-square w-full object-cover"
                  loading="lazy"
                  decoding="async"
                />
                <span className="absolute inset-0 grid place-items-center text-[color:var(--wb-ink)] opacity-0 group-hover:bg-[color:var(--wb-well)] group-hover:opacity-100 group-focus-visible:opacity-100">
                  <Maximize2 width={14} height={14} />
                </span>
              </Button>
            ))}
          </div>
        </details>
      ) : null}
      <p className="text-xs text-[color:var(--wb-muted)]">
        {t('queue.history.recorded', { count: jobHistory.page?.counts.history ?? '—' })}
        {attentionClearedAt > 0 && (statusFilter === '' || statusFilter === 'failed')
          ? ` · ${t('queue.history.clearedHidden')}`
          : ''}
      </p>
    </>
  );
}

function QueueWorkerDetails({ worker }: { worker: ReturnType<typeof useWorkerDiagnostics> }) {
  const { t } = useT();
  return (
    <details className="border-t border-[color:var(--wb-border)] pt-3 text-xs text-[color:var(--wb-muted)]">
      <summary className="cursor-pointer py-1">{t('queue.worker.details')}</summary>
      <div className="mt-2 space-y-1" aria-label={t('queue.worker.capacity')}>
        {worker.status ? (
          <>
            <p>
              {t('queue.worker.slots', {
                active: worker.status.activeWorkerCount,
                max: worker.status.maxConcurrentJobs,
              })}
              {worker.status.stopping ? ` · ${t('queue.worker.stopping')}` : ''}
            </p>
            {Object.entries(worker.status.providerLimits).map(([providerId, limit]) => (
              <p key={providerId}>
                {t('queue.worker.provider', {
                  provider: getProviderFacts(providerId)?.label ?? providerId,
                  active: worker.status?.activeByProvider[providerId] ?? 0,
                  limit,
                })}
              </p>
            ))}
          </>
        ) : (
          <p>{worker.error ? t('queue.worker.unavailable') : t('queue.worker.reading')}</p>
        )}
      </div>
    </details>
  );
}

function useQueuePanelData(
  results: StudioQueueResultPreview[],
  serverJobs: StudioJob[],
  onClose: QueuePanelProps['onClose'],
  link: QueuePanelProps['link'],
) {
  const [activeResultId, setActiveResultId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useLatestRef(onClose);
  const hasClose = Boolean(onClose);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [workspaceFilter, setWorkspaceFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<TerminalJobStatus | ''>('');
  const [savedView] = useState<QueueView | null>(() => {
    const saved = sessionStorage.getItem('cozy-studio-jobs-view');
    return QUEUE_VIEWS.find((item) => item === saved) ?? null;
  });
  const [view, setView] = useState<QueueView>(savedView ?? 'active');
  const jobHistory = useJobHistory(
    serverJobs,
    workspaceFilter,
    view === 'failed' ? 'failed' : statusFilter,
  );
  const worker = useWorkerDiagnostics();
  const waitReasons = new Map(worker.status?.waiting.map((entry) => [entry.jobId, entry]) ?? []);
  const [autoSelectedView, setAutoSelectedView] = useState(savedView !== null);
  const selectView: typeof setView = (next) => {
    const value = typeof next === 'function' ? next(view) : next;
    sessionStorage.setItem('cozy-studio-jobs-view', value);
    setView(value);
  };
  // A link can arrive while the panel is already open, so it switches the view when it changes.
  const [appliedLink, setAppliedLink] = useState<QueuePanelProps['link']>(null);
  if (link !== appliedLink) {
    setAppliedLink(link);
    if (link?.kind === 'review') {
      setAutoSelectedView(true);
      setView('review');
    }
  }
  const [visibleCount, setVisibleCount] = useState(20);
  const { clearedAt, clearListedJobs, attentionClearedAt, showAllHistory } =
    useStudioJobsListClearedAt();
  const activeJobs = jobHistory.open.filter((job) => job.status !== 'needs_review');
  const reviewJobs = jobHistory.open.filter(
    (job) =>
      job.status === 'needs_review' &&
      isStudioJobVisibleAfterAttentionClear(job.status, job.updatedAt, attentionClearedAt),
  );
  const visibleHistory = jobHistory.history.filter(
    (job) =>
      isStudioJobVisibleAfterListClear(job.updatedAt, clearedAt) &&
      isStudioJobVisibleAfterAttentionClear(job.status, job.updatedAt, attentionClearedAt),
  );
  // Failed jobs count until Clear, like Review, from the jobs the shell already knows.
  const failedCount = serverJobs.filter(
    (job) =>
      job.status === 'failed' &&
      (!workspaceFilter || job.workspaceId === workspaceFilter) &&
      isStudioJobVisibleAfterAttentionClear(job.status, job.updatedAt, attentionClearedAt),
  ).length;
  const pagedView = view === 'history' || view === 'failed';
  const jobs = pagedView ? visibleHistory : view === 'review' ? reviewJobs : activeJobs;
  const visibleJobs = pagedView ? jobs : jobs.slice(0, visibleCount);
  // A batch is one group. Outside History and Failed, jobs sent alone also group by task and
  // workflow, so nine style previews read as one group instead of nine cards that start the same way.
  const jobGroups = Array.from(
    visibleJobs
      .reduce((groups, job) => {
        const key = job.batchId ?? (pagedView ? job.id : `task:${job.kind}:${job.recipeId ?? ''}`);
        const group = groups.get(key) ?? [];
        group.push(job);
        groups.set(key, group);
        return groups;
      }, new Map<string, StudioJob[]>())
      .entries(),
  );
  const activeResultIndex = activeResultId
    ? results.findIndex((result) => result.id === activeResultId)
    : -1;
  const activeResult = activeResultIndex >= 0 ? results[activeResultIndex] : null;
  const resultsByJobId = useMemo(() => {
    const previews = new Map<string, string>();
    for (const result of results) {
      if (result.jobId && !previews.has(result.jobId)) previews.set(result.jobId, result.src);
    }
    return previews;
  }, [results]);
  const summary = useMemo(() => summarizePersistentJobs(jobHistory.open), [jobHistory.open]);
  const hasLiveDurations = summary.queued + summary.running > 0;

  if (!autoSelectedView && !jobHistory.loading) {
    setAutoSelectedView(true);
    if (activeJobs.length === 0 && reviewJobs.length > 0) setView('review');
    else if (activeJobs.length === 0 && failedCount > 0) setView('failed');
  }

  useEffect(() => {
    if (!hasLiveDurations) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasLiveDurations]);

  useEffect(() => {
    if (!hasClose || !panelRef.current) return;
    const panel = panelRef.current;
    const opener = document.activeElement;
    panel.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        document.activeElement?.closest(
          '[aria-modal="true"], dialog[open]:not([aria-modal="false"])',
        ) ||
        !panel.contains(document.activeElement)
      )
        return;
      event.preventDefault();
      closeRef.current?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (
        opener instanceof HTMLElement &&
        opener.isConnected &&
        (panel.contains(document.activeElement) || document.activeElement === document.body)
      )
        opener.focus({ preventScroll: true });
    };
  }, [hasClose, closeRef]);

  return {
    activeResultId,
    setActiveResultId,
    panelRef,
    hasClose,
    nowMs,
    workspaceFilter,
    setWorkspaceFilter,
    statusFilter,
    setStatusFilter,
    jobHistory,
    worker,
    waitReasons,
    view,
    setView: selectView,
    visibleCount,
    setVisibleCount,
    clearListedJobs,
    clearedAt,
    showAllHistory,
    attentionClearedAt,
    activeJobs,
    reviewJobs,
    failedCount,
    pagedView,
    jobs,
    visibleJobs,
    jobGroups,
    activeResultIndex,
    activeResult,
    resultsByJobId,
    summary,
  };
}

function LinkedBatch({
  batchId,
  serverJobs,
  onDismiss,
}: {
  batchId: string;
  serverJobs: StudioJob[];
  onDismiss?: () => void;
}) {
  const { t } = useT();
  // The newest job change reloads the card, so a linked batch in progress stays current.
  const revision = serverJobs
    .filter((job) => job.batchId === batchId)
    .reduce((latest, job) => (job.updatedAt > latest ? job.updatedAt : latest), '');
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] text-[color:var(--wb-muted)]">
        <span>{t('queue.link.batch')}</span>
        {onDismiss ? (
          <Button
            variant="ghost"
            type="button"
            aria-label={t('queue.link.close')}
            onClick={onDismiss}
            className="studio-hit-target rounded p-1 hover:text-[color:var(--wb-ink)]"
          >
            <XCircle width={14} height={14} />
          </Button>
        ) : null}
      </div>
      <QueueBatchCard batchId={batchId} revision={revision} />
    </div>
  );
}

function QueueEmptyState({ view }: { view: QueueView }) {
  const { t } = useT();
  return (
    <div className="py-8 text-center">
      <Layers width={24} height={24} className="mx-auto mb-3 text-[color:var(--wb-muted)]" />
      <p className="text-sm text-[color:var(--wb-ink)]">
        {view === 'active'
          ? t('jobs.empty.active')
          : view === 'review'
            ? t('jobs.empty.review')
            : view === 'failed'
              ? t('jobs.empty.failed')
              : t('queue.empty.history')}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-[color:var(--wb-muted)]">
        {t(`queue.empty.${view}Hint`)}
      </p>
    </div>
  );
}

function QueueJobList({
  data,
  selectedJobId,
  onInspectJob,
  onRetryServerJob,
  onCancelServerJob,
}: Pick<
  QueuePanelProps,
  'selectedJobId' | 'onInspectJob' | 'onRetryServerJob' | 'onCancelServerJob'
> & { data: ReturnType<typeof useQueuePanelData> }) {
  const {
    view,
    pagedView,
    jobGroups,
    waitReasons,
    resultsByJobId,
    nowMs,
    jobHistory,
    jobs,
    visibleCount,
    setVisibleCount,
    visibleJobs,
  } = data;
  const { t } = useT();
  const [selectedReviewIds, setSelectedReviewIds] = useState<Set<string>>(() => new Set());
  const selectReview = view === 'review' && jobs.length > 1;
  const toggleReview = (ids: string[]) => {
    const next = new Set(selectedReviewIds);
    const select = ids.some((id) => !next.has(id));
    for (const id of ids) {
      if (select) next.add(id);
      else next.delete(id);
    }
    setSelectedReviewIds(next);
  };
  return (
    <>
      {selectReview ? (
        <QueueReviewBulkBar
          jobs={jobs}
          selectedIds={selectedReviewIds}
          onSelectionChange={setSelectedReviewIds}
          onResume={onRetryServerJob}
        />
      ) : null}
      <section aria-label={t(`queue.section.${view}`)} className="space-y-2">
        {jobGroups.map(([groupId, group]) => {
          const { opening, tails } = splitSharedPromptOpening(
            group.map((job) => job.originalPrompt || t('jobs.row.untitled')),
          );
          return (
            <div key={groupId} className="space-y-2">
              {group.length > 1 && (
                <header className="space-y-1 pt-2">
                  <div className="flex items-center justify-between gap-2 text-sm text-[color:var(--wb-ink)]">
                    <p>
                      {resolveQueueRecipeLabel(group[0].recipeId, group[0].kind)} ·{' '}
                      {t('jobs.group.jobsCount', { count: group.length })}
                    </p>
                    {selectReview ? (
                      <Button
                        variant="ghost"
                        type="button"
                        onClick={() => toggleReview(group.map((job) => job.id))}
                        className="min-h-8 rounded-[var(--wb-radius)] px-2 hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]"
                      >
                        {group.every((job) => selectedReviewIds.has(job.id))
                          ? t('jobs.group.clear')
                          : t('jobs.group.select')}
                      </Button>
                    ) : null}
                  </div>
                  {opening && (
                    <div className="rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] px-3 py-2 text-sm">
                      <span className="text-xs text-[color:var(--wb-muted)]">
                        {t('queue.sharedPrompt')}
                      </span>
                      <p className="line-clamp-3 break-words" data-tooltip={opening}>
                        {opening}
                      </p>
                    </div>
                  )}
                </header>
              )}
              {group.map((job, index) => (
                <ServerJobItem
                  key={job.id}
                  job={job}
                  showBatch={index === 0}
                  showRecipe={group.length === 1}
                  promptText={
                    opening ? t('jobs.row.variation', { text: tails[index]! }) : tails[index]!
                  }
                  waitReason={
                    job.status === 'queued' && waitReasons.has(job.id)
                      ? formatWaitReason(waitReasons.get(job.id)!)
                      : undefined
                  }
                  previewSrc={resultsByJobId.get(job.id) ?? null}
                  nowMs={nowMs}
                  isSelected={selectedJobId === job.id}
                  selection={
                    selectReview
                      ? {
                          checked: selectedReviewIds.has(job.id),
                          onToggle: () => toggleReview([job.id]),
                        }
                      : undefined
                  }
                  onInspect={() => onInspectJob(job.id)}
                  onRetry={onRetryServerJob ? () => onRetryServerJob(job.id) : undefined}
                  onCancel={() => onCancelServerJob(job.id)}
                />
              ))}
            </div>
          );
        })}
      </section>
      {!jobHistory.loading && !jobHistory.error && jobs.length === 0 ? (
        <QueueEmptyState view={view} />
      ) : null}
      {jobHistory.loading ? (
        <p role="status" className="text-xs text-[color:var(--wb-muted)]">
          {t('queue.loading')}
        </p>
      ) : null}
      {!pagedView && jobs.length > visibleCount ? (
        <Button
          variant="ghost"
          type="button"
          onClick={() => setVisibleCount((count) => count + 20)}
          className="min-h-9 w-full rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] px-2 text-xs text-[color:var(--wb-ink)]"
        >
          {t('queue.showMore', { visible: visibleJobs.length, total: jobs.length })}
        </Button>
      ) : pagedView && jobHistory.nextCursor && !jobHistory.loading ? (
        <Button
          variant="ghost"
          type="button"
          onClick={jobHistory.loadMore}
          className="min-h-9 w-full rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] px-2 text-xs text-[color:var(--wb-ink)]"
        >
          {t('jobs.loadOlder')}
        </Button>
      ) : null}
    </>
  );
}

export const QueuePanel: React.FC<QueuePanelProps> = React.memo(
  ({
    results = EMPTY_RESULTS,
    serverJobs = EMPTY_SERVER_JOBS,
    selectedJobId,
    onInspectJob,
    onRetryServerJob,
    onCancelServerJob,
    onClose,
    onOpenJobsView,
    mode = 'full',
    link,
    onDismissLink,
  }) => {
    // Memoized: subscribe so job dates and labels follow the language.
    const { t } = useT();
    const data = useQueuePanelData(results, serverJobs, onClose, link);
    const railOnly = mode === 'rail';
    const effectiveView = railOnly && data.view === 'history' ? 'active' : data.view;
    const {
      setActiveResultId,
      panelRef,
      hasClose,
      workspaceFilter,
      setWorkspaceFilter,
      statusFilter,
      setStatusFilter,
      jobHistory,
      worker,
      view,
      setView,
      setVisibleCount,
      clearListedJobs,
      clearedAt,
      showAllHistory,
      attentionClearedAt,
      activeJobs,
      reviewJobs,
      failedCount,
      jobs,
      activeResultIndex,
      activeResult,
    } = data;

    return (
      <div
        ref={panelRef}
        role="region"
        aria-label={t('activityPanel.regionLabel')}
        tabIndex={hasClose ? -1 : undefined}
        className="studio-surface flex h-full min-h-0 w-full flex-col border border-[color:var(--wb-border)] sm:w-[304px] sm:border-y-0 sm:border-r-0"
      >
        <div className="flex items-center justify-between px-3 py-3">
          <h3 className="text-sm font-semibold text-[color:var(--wb-ink)]/90">
            {t('activityPanel.title')}
          </h3>
          <div className="flex shrink-0 items-center gap-1">
            {onOpenJobsView ? (
              <Button
                variant="ghost"
                type="button"
                onClick={onOpenJobsView}
                className="studio-hit-target rounded-[var(--wb-radius)] px-2 py-1.5 text-xs font-medium text-accent-ink hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]"
              >
                {t('activityPanel.openJobs')}
              </Button>
            ) : null}
            <Button
              variant="ghost"
              type="button"
              aria-label={t('queue.clearLabel')}
              data-tooltip={t('queue.clearTooltip')}
              onClick={clearListedJobs}
              className="studio-hit-target rounded-[var(--wb-radius)] px-2 py-1.5 text-xs text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
            >
              {t('queue.clear')}
            </Button>
            {onClose ? (
              <Button
                variant="ghost"
                type="button"
                aria-label={t('activityPanel.close')}
                data-tooltip={t('activityPanel.close')}
                onClick={onClose}
                className="studio-hit-target rounded-[var(--wb-radius)] p-1.5 text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
              >
                <XCircle width={18} height={18} />
              </Button>
            ) : null}
          </div>
        </div>
        {clearedAt > 0 || attentionClearedAt > 0 ? (
          <Button
            variant="ghost"
            type="button"
            onClick={showAllHistory}
            className="border-b border-[color:var(--wb-border)] px-3 py-2 text-left text-xs text-[color:var(--wb-muted)] underline hover:text-[color:var(--wb-ink)]"
          >
            {t('queue.showCleared')}
          </Button>
        ) : null}
        <QueueNavigation
          workspaceFilter={workspaceFilter}
          setWorkspaceFilter={setWorkspaceFilter}
          setVisibleCount={setVisibleCount}
          jobHistory={jobHistory}
          view={effectiveView}
          setView={setView}
          activeJobs={activeJobs}
          reviewJobs={reviewJobs}
          failedCount={failedCount}
          railOnly={railOnly}
        />
        <div
          key={`${view}:${workspaceFilter}`}
          data-motion-panel
          className="custom-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-3"
        >
          {jobHistory.error ? (
            <div
              role="alert"
              className="space-y-2 rounded-[var(--wb-radius)] border border-[color-mix(in_srgb,var(--wb-danger)_24%,transparent)] bg-[color-mix(in_srgb,var(--wb-danger)_10%,transparent)] p-3 text-xs text-[color:var(--wb-danger)]"
            >
              <p>{jobHistory.error}</p>
              <Button
                variant="ghost"
                type="button"
                onClick={jobHistory.retry}
                className="min-h-8 underline"
              >
                {t('jobs.refresh')}
              </Button>
            </div>
          ) : null}
          {link?.kind === 'batch' ? (
            <LinkedBatch batchId={link.batchId} serverJobs={serverJobs} onDismiss={onDismissLink} />
          ) : null}
          {view === 'history' && (
            <QueueHistoryFilters
              statusFilter={statusFilter}
              setStatusFilter={setStatusFilter}
              results={results}
              onSelectResult={setActiveResultId}
              jobHistory={jobHistory}
              attentionClearedAt={attentionClearedAt}
            />
          )}
          {view === 'active'
            ? Object.entries(worker.status?.pausedProviders ?? {}).map(([providerId, pause]) => (
                <p
                  key={providerId}
                  role="status"
                  className="rounded-[var(--wb-radius)] border border-[color:var(--wb-warning)] px-3 py-2 text-xs text-[color:var(--wb-warning)]"
                >
                  {pause.message}
                </p>
              ))
            : null}
          <QueueJobList
            data={data}
            selectedJobId={selectedJobId}
            onInspectJob={onInspectJob}
            onRetryServerJob={onRetryServerJob}
            onCancelServerJob={onCancelServerJob}
          />
          {view === 'active' && <QueueWorkerDetails worker={worker} />}
        </div>

        {activeResult ? (
          <RecentResultViewer
            result={activeResult}
            index={activeResultIndex}
            total={results.length}
            onClose={() => setActiveResultId(null)}
            onPrevious={() =>
              setActiveResultId(
                results[(activeResultIndex - 1 + results.length) % results.length]?.id ?? null,
              )
            }
            onNext={() =>
              setActiveResultId(results[(activeResultIndex + 1) % results.length]?.id ?? null)
            }
            onInspect={
              activeResult.jobId ? () => onInspectJob(activeResult.jobId as string) : undefined
            }
          />
        ) : null}
      </div>
    );
  },
);

const RecentResultViewer: React.FC<{
  result: StudioQueueResultPreview;
  index: number;
  total: number;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onInspect?: () => void;
}> = ({ result, index, total, onClose: onClosed, onPrevious, onNext, onInspect }) => {
  const { t } = useT();
  const [dialogOpen, setDialogOpen] = React.useState(true);
  const onClose = () => setDialogOpen(false);

  return (
    <Dialog
      open={dialogOpen}
      closeOnOutsidePress={false}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) onClosed();
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-label={t('queue.viewer.label')}
        className="inset-0 m-0 h-dvh w-screen max-h-none max-w-none sm:max-w-none rounded-none gap-0 p-0 bg-[color:var(--wba-bg)]"
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            if (event.key === 'ArrowLeft') onPrevious();
            else onNext();
          }
        }}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-[color:var(--wb-line)] px-3">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[color:var(--wb-ink)]/90">
              {result.prompt || t('queue.history.generatedResult')}
            </p>
            <p className="text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-ink)]/35">
              {index + 1} / {total}
            </p>
          </div>
          <div className="flex items-center gap-1">
            {onInspect ? (
              <Button
                variant="ghost"
                type="button"
                onClick={onInspect}
                className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] px-3 py-2 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
              >
                {t('queue.viewer.inspect')}
              </Button>
            ) : null}
            <Button
              variant="ghost"
              type="button"
              onClick={onClose}
              aria-label={t('queue.viewer.close')}
              className="rounded-[var(--wb-radius)] p-2 text-[color:var(--wb-ink)]/50 transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
            >
              <XCircle width={18} height={18} />
            </Button>
          </div>
        </div>
        <div className="relative flex min-h-0 flex-1 items-center justify-center p-4">
          <Button
            variant="ghost"
            type="button"
            onClick={onPrevious}
            aria-label={t('queue.viewer.previous')}
            className="absolute left-3 z-10 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-2 text-[color:var(--wb-ink)]/65 transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
          >
            <ChevronLeft width={20} height={20} />
          </Button>
          <img
            src={result.fullSrc || result.src}
            alt={result.prompt || t('queue.history.generatedResult')}
            width={1024}
            height={1024}
            className="max-h-full max-w-full rounded-[var(--wb-radius)] object-contain shadow-2xl"
            decoding="async"
          />
          <Button
            variant="ghost"
            type="button"
            onClick={onNext}
            aria-label={t('queue.viewer.next')}
            className="absolute right-3 z-10 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-2 text-[color:var(--wb-ink)]/65 transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
          >
            <ChevronRight width={20} height={20} />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

function JobItemActions({
  job,
  onRetry,
  onCancel,
}: {
  job: StudioJob;
  onRetry?: () => void;
  onCancel: () => void;
}) {
  const { t } = useT();
  const canCancel = job.status === 'queued' || job.status === 'running';
  const canResume = canResumeStudioJob(job);
  const canRetry = Boolean(onRetry) && (canRetryStudioJob(job) || canResume);
  if (!canCancel && !canRetry) return null;
  const prompt = jobNameForLabel(job.originalPrompt || t('jobs.row.untitled'));
  return (
    <div className="flex shrink-0 justify-end">
      {canCancel ? (
        <Button
          variant="ghost"
          type="button"
          aria-label={t('jobs.row.cancelJob', { prompt })}
          data-tooltip={t('jobs.row.cancel')}
          onClick={onCancel}
          className="min-h-(--control-height) rounded-[var(--wb-radius)] px-2 text-xs text-[color:var(--wb-ink)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]"
        >
          {t('queue.cancel')}
        </Button>
      ) : null}
      {canRetry ? (
        <Button
          variant="ghost"
          type="button"
          aria-label={
            canResume ? t('jobs.row.resumeJob', { prompt }) : t('jobs.row.retryJob', { prompt })
          }
          onClick={onRetry}
          data-tooltip={canResume ? t('queue.resumeTooltip') : t('queue.retryTooltip')}
          className="flex min-h-(--control-height) items-center gap-1.5 rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] px-2 text-xs text-[color:var(--wb-ink)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]"
        >
          <RotateCcw width={13} height={13} />
          {canResume ? t('queue.resume') : t('queue.retry')}
        </Button>
      ) : null}
    </div>
  );
}

function JobStatusIcon({ status }: { status: StudioJob['status'] }) {
  return status === 'running' ? (
    <Loader2 size={14} className="motion-safe:animate-spin" />
  ) : status === 'completed' ? (
    <CheckCircle2 width={14} height={14} />
  ) : status === 'needs_review' || status === 'failed' ? (
    <AlertTriangle width={14} height={14} />
  ) : (
    <Clock width={14} height={14} />
  );
}

const ServerJobItem: React.FC<{
  job: StudioJob;
  showBatch?: boolean;
  showRecipe: boolean;
  /** The prompt as the card shows it: the part that differs from the rest of its group. */
  promptText: string;
  waitReason?: string;
  previewSrc: string | null;
  nowMs: number;
  isSelected: boolean;
  /** A Review checkbox for the bulk actions. */
  selection?: { checked: boolean; onToggle: () => void };
  onInspect: () => void;
  onRetry?: () => void;
  onCancel: () => void;
}> = ({
  job,
  showBatch = true,
  showRecipe,
  promptText,
  waitReason,
  previewSrc,
  nowMs,
  isSelected,
  selection,
  onInspect,
  onRetry,
  onCancel,
}) => {
  const { t } = useT();
  const [batchOpen, setBatchOpen] = useState(false);
  const recipeLabel = resolveQueueRecipeLabel(job.recipeId, job.kind);
  const createdAtMs = toEpochMs(job.createdAt);
  const statusLabel = formatJobStatusLabel(job.status);
  const errorText = readableJobError(job);
  const needsReview = job.status === 'needs_review';
  const isActive = job.status === 'queued' || job.status === 'running';
  const recoveryHint = needsReview
    ? canResumeStudioJob(job)
      ? t('queue.resumeHint')
      : t('queue.markFailedHint')
    : null;

  return (
    <article
      className={cn(
        'overflow-hidden rounded-[var(--wb-radius)] border p-2',
        isSelected
          ? 'border-[color:var(--wb-accent)] bg-accent-tint'
          : 'border-[color:var(--wb-border)] bg-[color:var(--wb-panel)]',
      )}
    >
      <div className={cn('flex gap-2', isActive ? 'items-center' : 'items-start')}>
        {selection ? (
          <Checkbox
            checked={selection.checked}
            aria-label={t('jobs.row.selectJob', {
              prompt: job.originalPrompt || t('jobs.row.untitled'),
            })}
            className="mt-3 size-4 shrink-0"
            onCheckedChange={selection.onToggle}
          />
        ) : null}
        <Button
          variant="ghost"
          type="button"
          onClick={onInspect}
          aria-label={t('queue.inspectJob', {
            prompt: jobNameForLabel(job.originalPrompt || t('jobs.row.untitled')),
          })}
          className="block h-auto min-h-(--control-height) min-w-0 flex-1 whitespace-normal rounded px-2 py-1.5 text-left"
        >
          <div className="mb-1 flex items-center justify-between gap-2 text-xs">
            <span className={cn('flex items-center gap-1.5', getServerStatusColor(job.status))}>
              <JobStatusIcon status={job.status} />
              {statusLabel}
            </span>
            <time
              dateTime={job.createdAt}
              title={formatDateTime(job.createdAt)}
              className="shrink-0 tabular-nums text-[color:var(--wb-muted)]"
            >
              {jobTimeLabel(job, nowMs, createdAtMs)}
            </time>
          </div>
          <div className="flex items-start gap-2">
            {previewSrc ? (
              <img
                src={previewSrc}
                alt=""
                width={36}
                height={36}
                className="size-9 shrink-0 rounded object-cover"
                loading="lazy"
                decoding="async"
              />
            ) : null}
            <p
              data-tooltip={job.originalPrompt || undefined}
              className="line-clamp-2 min-w-0 break-words text-sm leading-snug text-[color:var(--wb-ink)]"
            >
              {promptText}
            </p>
          </div>
          {needsReview || job.status === 'failed' ? (
            <span className="mt-1 block text-sm text-[color:var(--wb-ink)] underline underline-offset-2">
              {t('queue.inspectDetails')}
            </span>
          ) : null}
        </Button>
        {isActive && <JobItemActions job={job} onCancel={onCancel} />}
      </div>
      {waitReason ? (
        <p className="mt-2 text-xs text-[color:var(--wb-warning)] ">{waitReason}</p>
      ) : null}
      {errorText ? (
        <p className="mt-2 break-words text-sm leading-snug text-[color:var(--wb-danger)]">
          {errorText}
        </p>
      ) : null}
      {recoveryHint && (
        <p className="mt-1 text-sm leading-snug text-[color:var(--wb-muted)]">{recoveryHint}</p>
      )}
      {(!isActive || showRecipe) && (
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-xs text-[color:var(--wb-muted)]">
            {showRecipe ? recipeLabel : null}
          </span>
          {!isActive && <JobItemActions job={job} onRetry={onRetry} onCancel={onCancel} />}
        </div>
      )}
      {job.batchId && showBatch ? (
        <details
          onToggle={(event) => setBatchOpen(event.currentTarget.open)}
          className="mt-2 border-t border-[color:var(--wb-border)] pt-1 text-[11px] text-[color:var(--wb-muted)]"
        >
          <summary className="cursor-pointer py-1">{t('queue.batch')}</summary>
          {batchOpen ? <QueueBatchCard batchId={job.batchId} revision={job.updatedAt} /> : null}
        </details>
      ) : null}
    </article>
  );
};
