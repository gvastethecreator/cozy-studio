import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import React, { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  IconArrowLeft as ArrowLeft,
  IconRefresh as RotateCcw,
  IconSearchFilled as SearchIcon,
  IconX as Xmark,
  IconStack2Filled as Layers,
  IconCircleXFilled as XCircle,
} from '@tabler/icons-react';

import type { JobDetailResponse } from '../../packages/shared/src';
import { getProviderFacts } from '../../packages/shared/src/providerCapabilities';
import { useRuntimeLogs } from '../../contexts/GlobalContext';
import { useJobHistory } from '../../hooks/useJobHistory';
import { useWorkerDiagnostics } from '../../hooks/useWorkerDiagnostics';
import type { ShellActivityJob as StudioJob } from '../../lib/shellActivityJob';
import { canRetryStudioJob, canResumeStudioJob, readableJobError } from '../../lib/studioJobRetry';
import type { StudioQueueResultPreview } from '../../lib/studioQueueResults';
import { cn } from '../../lib/utils';
import { getStudioJobBatchSummary, retryStudioJobBatch } from '../../services/studio-api/jobs';
import { withCreditSpendConfirmation } from '../../services/creditSpendConfirmation';
import type { LogEntry } from '../../types';
import { JobInspectorDetail } from '../JobInspectorDetail';
import { CozyLoader } from '../CozyMascot';
import { EmptyState, openStudioView } from '../EmptyState';
import { QueueReviewBulkBar } from '../QueueReviewBulkBar';
import { formatDateTime, formatTime, useT } from '../../lib/i18n';
import {
  formatJobStatusLabel,
  formatWaitReason,
  getServerStatusColor,
  groupJobsForList,
  jobNameForLabel,
  jobTimeLabel,
  resolveQueueRecipeLabel,
  splitSharedPromptOpening,
  toEpochMs,
  type JobsSegment,
} from './jobListModel';

export interface JobsViewProps {
  studioJobs: StudioJob[];
  logs?: LogEntry[];
  queueResults: StudioQueueResultPreview[];
  selectedJobId: string | null;
  selectedJobDetail: JobDetailResponse | null;
  isLoadingSelectedJob: boolean;
  onInspectJob: (jobId: string) => void;
  onClearSelectedJob: () => void;
  onRetryJob: (jobId: string) => void;
  onCancelJob: (jobId: string) => void;
  onOpenInLibrary: (job: { workspaceId: string }) => void;
}

const EMPTY_LOGS: LogEntry[] = [];

type DateWindow = 'all' | '24h' | '7d';

export const JobsView: React.FC<JobsViewProps> = ({
  studioJobs,
  logs = EMPTY_LOGS,
  queueResults,
  selectedJobId,
  selectedJobDetail,
  isLoadingSelectedJob,
  onInspectJob,
  onClearSelectedJob,
  onRetryJob,
  onCancelJob,
  onOpenInLibrary,
}) => {
  const { t } = useT();
  const { logs: clientSessionLogs } = useRuntimeLogs();
  const [manualSegment, setSegment] = useState<JobsSegment | null>(null);
  const [workspaceFilter, setWorkspaceFilter] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [dateWindow, setDateWindow] = useState<DateWindow>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedReviewIds, setSelectedReviewIds] = useState<Set<string>>(() => new Set());
  const [retryingBatchId, setRetryingBatchId] = useState<string | null>(null);
  const [batchMessage, setBatchMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  // Below the lg breakpoint the list and the inspector take turns filling the view.
  const [mobilePane, setMobilePane] = useState<'list' | 'detail'>(() =>
    selectedJobId ? 'detail' : 'list',
  );
  const showMobileDetail = mobilePane === 'detail' && Boolean(selectedJobId);
  const inspectFromList = useCallback(
    (jobId: string) => {
      onInspectJob(jobId);
      setMobilePane('detail');
    },
    [onInspectJob],
  );

  const mergedLogs = useMemo(() => {
    const seen = new Set<string>();
    const combined: LogEntry[] = [];
    for (const entry of [...logs, ...clientSessionLogs]) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      combined.push(entry);
    }
    return combined.sort((a, b) => b.timestamp - a.timestamp).slice(0, 150);
  }, [logs, clientSessionLogs]);

  // Done holds completed and cancelled jobs, so it reads every finished job and filters here.
  const historyStatusParam = manualSegment === 'failed' ? 'failed' : '';
  const jobHistory = useJobHistory(studioJobs, workspaceFilter, historyStatusParam);
  const worker = useWorkerDiagnostics();
  const waitReasons = useMemo(
    () => new Map(worker.status?.waiting.map((entry) => [entry.jobId, entry]) ?? []),
    [worker.status?.waiting],
  );

  const resultsByJobId = useMemo(() => {
    const previews = new Map<string, string>();
    for (const result of queueResults) {
      if (result.jobId && !previews.has(result.jobId)) previews.set(result.jobId, result.src);
    }
    return previews;
  }, [queueResults]);

  const activeJobs = useMemo(
    () => jobHistory.open.filter((job) => job.status !== 'needs_review'),
    [jobHistory.open],
  );
  const reviewJobs = useMemo(
    () => jobHistory.open.filter((job) => job.status === 'needs_review'),
    [jobHistory.open],
  );
  const failedJobs = useMemo(
    () => jobHistory.history.filter((job) => job.status === 'failed'),
    [jobHistory.history],
  );
  const doneJobs = useMemo(
    () =>
      jobHistory.history.filter((job) => job.status === 'completed' || job.status === 'cancelled'),
    [jobHistory.history],
  );

  const hasLiveDurations = activeJobs.length > 0;
  useEffect(() => {
    if (!hasLiveDurations) return undefined;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasLiveDurations]);

  // Default automatically to the first non-empty bucket on open without cascading effect state.
  const segment: JobsSegment =
    manualSegment ??
    (jobHistory.loading
      ? 'active'
      : activeJobs.length > 0
        ? 'active'
        : reviewJobs.length > 0
          ? 'review'
          : failedJobs.length > 0
            ? 'failed'
            : doneJobs.length > 0
              ? 'done'
              : 'active');

  const providerOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const job of [...jobHistory.open, ...jobHistory.history]) {
      if (job.providerId) ids.add(job.providerId);
    }
    return [...ids].sort().map((id) => ({
      value: id,
      label: getProviderFacts(id)?.label ?? id,
    }));
  }, [jobHistory.history, jobHistory.open]);

  const rawSegmentJobs =
    segment === 'active'
      ? activeJobs
      : segment === 'review'
        ? reviewJobs
        : segment === 'failed'
          ? failedJobs
          : doneJobs;

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const minAgeMs =
      dateWindow === '24h' ? 86_400_000 : dateWindow === '7d' ? 7 * 86_400_000 : null;
    return rawSegmentJobs.filter((job) => {
      if (workspaceFilter && job.workspaceId !== workspaceFilter) return false;
      if (providerFilter && job.providerId !== providerFilter) return false;
      if (minAgeMs !== null) {
        const ts = toEpochMs(job.updatedAt);
        if (ts === null || Date.now() - ts > minAgeMs) return false;
      }
      if (q) {
        const hay =
          `${job.originalPrompt} ${job.id} ${job.providerId ?? ''} ${job.recipeId ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dateWindow, providerFilter, rawSegmentJobs, searchQuery, workspaceFilter]);

  const jobGroups = useMemo(
    () => groupJobsForList(filteredJobs, segment === 'active' || segment === 'review'),
    [filteredJobs, segment],
  );

  const filterKey = `${segment}|${workspaceFilter}|${providerFilter}|${dateWindow}|${searchQuery}`;
  const autoSelectedFilterKeyRef = useRef<string | null>(null);
  const autoInspectFirstJob = useEffectEvent((jobId: string) => onInspectJob(jobId));
  const autoClearSelection = useEffectEvent(() => onClearSelectedJob());
  const firstFilteredJobId = filteredJobs[0]?.id ?? null;
  const selectedJobListed = Boolean(
    selectedJobId && filteredJobs.some((job) => job.id === selectedJobId),
  );
  const listLoading = jobHistory.loading;
  // The segment the user picked (not the automatic one) and the filters they set.
  const userFilterKey = `${manualSegment ?? ''}|${workspaceFilter}|${providerFilter}|${dateWindow}|${searchQuery}`;
  const userFilterKeyRef = useRef<string | null>(null);
  useEffect(() => {
    // A job opened from elsewhere stays selected on arrival. After the user changes the segment
    // or a filter, the inspector follows the new list instead of showing a job it no longer lists.
    const filtersChanged =
      userFilterKeyRef.current !== null && userFilterKeyRef.current !== userFilterKey;
    const remember = () => {
      autoSelectedFilterKeyRef.current = filterKey;
      userFilterKeyRef.current = userFilterKey;
    };
    if (selectedJobId && (selectedJobListed || !filtersChanged)) {
      remember();
      return;
    }
    if (isLoadingSelectedJob) return;
    if (!firstFilteredJobId) {
      if (selectedJobId && !listLoading) {
        remember();
        autoClearSelection();
      }
      return;
    }
    if (autoSelectedFilterKeyRef.current === filterKey && !filtersChanged) return;
    remember();
    autoInspectFirstJob(firstFilteredJobId);
  }, [
    filterKey,
    firstFilteredJobId,
    isLoadingSelectedJob,
    listLoading,
    selectedJobId,
    selectedJobListed,
    userFilterKey,
  ]);

  const handleRetryFailedBatch = useCallback(
    async (batchId: string) => {
      setRetryingBatchId(batchId);
      setBatchMessage(null);
      try {
        const summary = await getStudioJobBatchSummary(batchId);
        if (summary.retryable.length === 0) {
          setBatchMessage(t('jobs.batch.noRetryable'));
          return;
        }
        const result = await withCreditSpendConfirmation((confirmCreditSpend) =>
          retryStudioJobBatch(batchId, {
            requestId: crypto.randomUUID(),
            items: summary.retryable,
            ...(confirmCreditSpend ? { confirmCreditSpend } : {}),
          }),
        );
        setBatchMessage(t('jobs.batch.queuedRetries', { count: result.jobs.length }));
        if (result.jobs[0]) onInspectJob(result.jobs[0].id);
      } catch (err) {
        setBatchMessage(err instanceof Error ? err.message : t('jobs.batch.retryError'));
      } finally {
        setRetryingBatchId(null);
      }
    },
    [onInspectJob, t],
  );

  const toggleReview = (ids: string[]) => {
    const next = new Set(selectedReviewIds);
    const select = ids.some((id) => !next.has(id));
    for (const id of ids) {
      if (select) next.add(id);
      else next.delete(id);
    }
    setSelectedReviewIds(next);
  };

  const failedTotal = jobHistory.page?.counts.failed ?? failedJobs.length;
  const doneTotal =
    (jobHistory.page?.counts.completed ?? 0) + (jobHistory.page?.counts.cancelled ?? 0) ||
    doneJobs.length;
  const segmentTabs: Array<{ id: JobsSegment; label: string; count: number }> = [
    { id: 'active', label: t('jobs.segment.active'), count: activeJobs.length },
    { id: 'review', label: t('jobs.segment.review'), count: reviewJobs.length },
    { id: 'failed', label: t('jobs.segment.failed'), count: failedTotal },
    { id: 'done', label: t('jobs.segment.done'), count: doneTotal },
  ];
  const filtersActive =
    Boolean(workspaceFilter || providerFilter || searchQuery) || dateWindow !== 'all';
  const hasNoJobs =
    !jobHistory.loading && !filtersActive && segmentTabs.every((tab) => tab.count === 0);
  const otherSegment = segmentTabs.find((tab) => tab.id !== segment && tab.count > 0);
  const clearFilters = () => {
    setWorkspaceFilter('');
    setProviderFilter('');
    setDateWindow('all');
    setSearchQuery('');
  };

  const activeSegmentTotal =
    segment === 'failed'
      ? Math.max(failedTotal, rawSegmentJobs.length)
      : segment === 'done'
        ? Math.max(doneTotal, rawSegmentJobs.length)
        : rawSegmentJobs.length;
  const hasClientFilter = Boolean(providerFilter || dateWindow !== 'all' || searchQuery.trim());
  const loadedSummaryText = hasClientFilter
    ? [
        t('jobs.filter.loadedCount', {
          shown: filteredJobs.length,
          loaded: rawSegmentJobs.length,
        }),
        activeSegmentTotal > rawSegmentJobs.length
          ? t('jobs.filter.totalCount', { total: activeSegmentTotal })
          : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : activeSegmentTotal > rawSegmentJobs.length
      ? t('jobs.filter.loadedCount', {
          shown: rawSegmentJobs.length,
          loaded: activeSegmentTotal,
        })
      : null;

  return (
    <div
      data-jobs-view
      className="grid h-full min-h-0 flex-1 grid-cols-1 overflow-hidden bg-[color:var(--wb-canvas)] lg:grid-cols-[minmax(340px,410px)_minmax(0,1fr)]"
    >
      <aside
        aria-label={t('jobs.listLabel')}
        className={cn(
          'flex min-h-0 flex-col bg-[color:var(--wb-well)] lg:border-r lg:border-[color:var(--wb-line)]',
          showMobileDetail && 'max-lg:hidden',
        )}
      >
        <JobsFilterHeader
          segment={segment}
          segmentTabs={segmentTabs}
          onSelectSegment={setSegment}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          workspaceFilter={workspaceFilter}
          onWorkspaceFilterChange={setWorkspaceFilter}
          workspaces={jobHistory.workspaces}
          providerFilter={providerFilter}
          onProviderFilterChange={setProviderFilter}
          providerOptions={providerOptions}
          dateWindow={dateWindow}
          onDateWindowChange={setDateWindow}
          loadedSummaryText={loadedSummaryText}
        />

        <div className="custom-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {batchMessage && (
            <div className="flex items-start gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] py-1 pl-3 pr-1 text-xs text-[color:var(--wb-ink)]">
              <p role="status" className="min-w-0 flex-1 py-1">
                {batchMessage}
              </p>
              <Button
                variant="ghost"
                type="button"
                aria-label={t('jobs.batch.dismiss')}
                data-tooltip={t('jobs.batch.dismiss')}
                onClick={() => setBatchMessage(null)}
                className="size-7 shrink-0 justify-center rounded p-0 text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
              >
                <Xmark width={14} height={14} />
              </Button>
            </div>
          )}

          {segment === 'review' && filteredJobs.length > 1 ? (
            <QueueReviewBulkBar
              jobs={filteredJobs}
              selectedIds={selectedReviewIds}
              onSelectionChange={setSelectedReviewIds}
              onResume={onRetryJob}
            />
          ) : null}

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
                className="underline"
              >
                {t('jobs.refresh')}
              </Button>
            </div>
          ) : null}

          {filteredJobs.length === 0 && !jobHistory.loading ? (
            <JobsEmptyListState
              segment={segment}
              hasNoJobs={hasNoJobs}
              otherSegment={otherSegment}
              onShowSegment={setSegment}
              onClearFilters={filtersActive ? clearFilters : undefined}
            />
          ) : (
            <div className="space-y-3">
              {jobGroups.map(([groupId, group]) => (
                <JobsGroupSection
                  key={groupId}
                  group={group}
                  segment={segment}
                  showReviewCheckboxes={segment === 'review' && filteredJobs.length > 1}
                  selectedJobId={selectedJobId}
                  selectedReviewIds={selectedReviewIds}
                  retryingBatchId={retryingBatchId}
                  resultsByJobId={resultsByJobId}
                  waitReasons={waitReasons}
                  nowMs={nowMs}
                  onToggleReview={toggleReview}
                  onRetryFailedBatch={(batchId) => void handleRetryFailedBatch(batchId)}
                  onInspectJob={inspectFromList}
                  onRetryJob={onRetryJob}
                  onCancelJob={onCancelJob}
                />
              ))}
            </div>
          )}

          {(segment === 'failed' || segment === 'done') &&
          jobHistory.nextCursor &&
          !jobHistory.loading ? (
            <Button
              variant="ghost"
              type="button"
              onClick={jobHistory.loadMore}
              className="studio-ghost-control min-h-9 w-full justify-center text-xs"
            >
              {t('jobs.loadOlder')}
            </Button>
          ) : null}
        </div>
      </aside>

      <JobsInspectorPane
        mobileHidden={!showMobileDetail}
        hasNoJobs={hasNoJobs}
        onBackToList={() => setMobilePane('list')}
        selectedJobId={selectedJobId}
        isLoadingSelectedJob={isLoadingSelectedJob}
        selectedJobDetail={selectedJobDetail}
        mergedLogs={mergedLogs}
        onClearSelectedJob={onClearSelectedJob}
        onRetryJob={onRetryJob}
        onCancelJob={onCancelJob}
        onRetryFailedBatch={(batchId) => void handleRetryFailedBatch(batchId)}
        onOpenInLibrary={onOpenInLibrary}
      />
    </div>
  );
};

function JobsFilterHeader({
  segment,
  segmentTabs,
  onSelectSegment,
  searchQuery,
  onSearchQueryChange,
  workspaceFilter,
  onWorkspaceFilterChange,
  workspaces,
  providerFilter,
  onProviderFilterChange,
  providerOptions,
  dateWindow,
  onDateWindowChange,
  loadedSummaryText,
}: {
  segment: JobsSegment;
  segmentTabs: Array<{ id: JobsSegment; label: string; count: number }>;
  onSelectSegment: (segment: JobsSegment) => void;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  workspaceFilter: string;
  onWorkspaceFilterChange: (value: string) => void;
  workspaces: Array<{ id: string; name: string }>;
  providerFilter: string;
  onProviderFilterChange: (value: string) => void;
  providerOptions: Array<{ value: string; label: string }>;
  dateWindow: DateWindow;
  onDateWindowChange: (value: DateWindow) => void;
  loadedSummaryText: string | null;
}) {
  const { t } = useT();
  return (
    <div className="space-y-3 border-b border-[color:var(--wb-line)] p-4">
      <div
        role="tablist"
        aria-label={t('jobs.segmentsLabel')}
        // The tabs show their names; the global tooltip would repeat the label and its count.
        data-tooltip-off=""
        className="flex flex-wrap gap-0.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-1"
      >
        {segmentTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={segment === tab.id}
            onClick={() => onSelectSegment(tab.id)}
            className={cn(
              'min-h-(--control-height-sm) flex-[1_0_auto] whitespace-nowrap rounded-[var(--wb-radius)] px-1.5 text-xs font-medium transition-colors',
              segment === tab.id
                ? 'bg-accent-tint font-semibold text-[color:var(--wb-ink)]'
                : 'text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]',
            )}
          >
            <span>{tab.label}</span>
            <span className="ml-1 tabular-nums opacity-80">{tab.count}</span>
          </button>
        ))}
      </div>

      <label className="relative block">
        <SearchIcon
          width={14}
          height={14}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--wb-muted)]"
          aria-hidden="true"
        />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => onSearchQueryChange(event.target.value)}
          placeholder={t('jobs.search.placeholder')}
          aria-label={t('jobs.search.label')}
          className="h-9 w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] pl-8 pr-3 text-xs text-[color:var(--wb-ink)] placeholder:text-[color:var(--wb-muted)] focus:border-[color:var(--wb-accent)] focus:outline-none"
        />
      </label>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="min-w-0 sm:col-span-2">
          <Select<string>
            modal={false}
            value={workspaceFilter}
            onValueChange={(nextValue: string | null) => onWorkspaceFilterChange(nextValue ?? '')}
            items={[
              { value: '', label: t('jobs.filter.allWorkspaces') },
              ...workspaces.map((ws) => ({ value: ws.id, label: ws.name })),
            ]}
          >
            <SelectTrigger
              aria-label={t('jobs.filter.workspace')}
              className="h-8 w-full min-w-0 truncate rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] px-2.5 text-xs text-[color:var(--wb-ink)]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('jobs.filter.allWorkspaces')}</SelectItem>
              {workspaces.map((ws) => (
                <SelectItem key={ws.id} value={ws.id}>
                  {ws.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-0">
          <Select<string>
            modal={false}
            value={providerFilter}
            onValueChange={(nextValue: string | null) => onProviderFilterChange(nextValue ?? '')}
            items={[{ value: '', label: t('jobs.filter.allProviders') }, ...providerOptions]}
          >
            <SelectTrigger
              aria-label={t('jobs.filter.provider')}
              className="h-8 w-full min-w-0 truncate rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] px-2.5 text-xs text-[color:var(--wb-ink)]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t('jobs.filter.allProviders')}</SelectItem>
              {providerOptions.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-0">
          <Select<string>
            modal={false}
            value={dateWindow}
            onValueChange={(nextValue: string | null) =>
              onDateWindowChange((nextValue as DateWindow) || 'all')
            }
            items={[
              { value: 'all', label: t('jobs.filter.anyTime') },
              { value: '24h', label: t('jobs.filter.last24Hours') },
              { value: '7d', label: t('jobs.filter.last7Days') },
            ]}
          >
            <SelectTrigger
              aria-label={t('jobs.filter.date')}
              className="h-8 w-full min-w-0 truncate rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] px-2.5 text-xs text-[color:var(--wb-ink)]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('jobs.filter.anyTime')}</SelectItem>
              <SelectItem value="24h">{t('jobs.filter.last24Hours')}</SelectItem>
              <SelectItem value="7d">{t('jobs.filter.last7Days')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {loadedSummaryText ? (
        <p className="m-0 text-xs tabular-nums text-[color:var(--wb-muted)]">{loadedSummaryText}</p>
      ) : null}
    </div>
  );
}

function JobsEmptyListState({
  segment,
  hasNoJobs,
  otherSegment,
  onShowSegment,
  onClearFilters,
}: {
  segment: JobsSegment;
  hasNoJobs: boolean;
  otherSegment?: { id: JobsSegment; label: string };
  onShowSegment: (segment: JobsSegment) => void;
  onClearFilters?: () => void;
}) {
  const { t } = useT();
  const heading = hasNoJobs
    ? t('emptyState.jobs.none')
    : segment === 'active'
      ? t('jobs.empty.active')
      : segment === 'review'
        ? t('jobs.empty.review')
        : segment === 'failed'
          ? t('jobs.empty.failed')
          : t('jobs.empty.done');
  return (
    <EmptyState
      size="compact"
      icon={<Layers />}
      title={heading}
      actions={
        onClearFilters
          ? [{ label: t('library.clearFilters'), variant: 'ghost', onClick: onClearFilters }]
          : otherSegment
            ? [
                {
                  label: t('emptyState.jobs.show', { segment: otherSegment.label }),
                  variant: 'ghost',
                  onClick: () => onShowSegment(otherSegment.id),
                },
              ]
            : hasNoJobs
              ? [
                  {
                    label: t('library.createImage'),
                    variant: 'default',
                    tooltip: t('emptyState.library.createTip'),
                    className: 'lg:hidden',
                    onClick: () => openStudioView('recipes'),
                  },
                ]
              : undefined
      }
    />
  );
}

function JobsGroupSection({
  group,
  segment,
  showReviewCheckboxes,
  selectedJobId,
  selectedReviewIds,
  retryingBatchId,
  resultsByJobId,
  waitReasons,
  nowMs,
  onToggleReview,
  onRetryFailedBatch,
  onInspectJob,
  onRetryJob,
  onCancelJob,
}: {
  group: StudioJob[];
  segment: JobsSegment;
  showReviewCheckboxes: boolean;
  selectedJobId: string | null;
  selectedReviewIds: Set<string>;
  retryingBatchId: string | null;
  resultsByJobId: Map<string, string>;
  waitReasons: Map<string, Parameters<typeof formatWaitReason>[0]>;
  nowMs: number;
  onToggleReview: (ids: string[]) => void;
  onRetryFailedBatch: (batchId: string) => void;
  onInspectJob: (jobId: string) => void;
  onRetryJob: (jobId: string) => void;
  onCancelJob: (jobId: string) => void;
}) {
  const { t } = useT();
  const { opening, tails } = splitSharedPromptOpening(
    group.map((job) => job.originalPrompt || t('jobs.row.untitled')),
  );
  const batchId = group[0]?.batchId;
  const retryableFailures = group.filter(
    (item) => item.status === 'failed' && canRetryStudioJob(item),
  );
  return (
    <div className="space-y-1.5">
      {group.length > 1 && (
        <header className="space-y-1 pt-1">
          <div className="flex items-center justify-between gap-2 text-xs text-[color:var(--wb-muted)]">
            <span>
              {resolveQueueRecipeLabel(group[0]?.recipeId, group[0]?.kind)} ·{' '}
              {t('jobs.group.jobsCount', { count: group.length })}
            </span>
            {segment === 'review' && (
              <Button
                variant="ghost"
                type="button"
                onClick={() => onToggleReview(group.map((j) => j.id))}
                className="min-h-7 px-2 text-xs"
              >
                {group.every((j) => selectedReviewIds.has(j.id))
                  ? t('jobs.group.clear')
                  : t('jobs.group.select')}
              </Button>
            )}
            {batchId && retryableFailures.length > 1 && (
              <Button
                variant="ghost"
                type="button"
                disabled={retryingBatchId === batchId}
                onClick={() => onRetryFailedBatch(batchId)}
                className="min-h-7 px-2 text-xs text-accent-ink hover:underline"
              >
                {retryingBatchId === batchId
                  ? t('jobs.group.retryingBatch')
                  : t('jobs.group.retryFailed', { count: retryableFailures.length })}
              </Button>
            )}
          </div>
          {opening && (
            <p className="line-clamp-2 rounded-[var(--wb-radius)] bg-[color:var(--wb-panel)] px-2.5 py-1.5 text-xs text-[color:var(--wb-muted)]">
              {opening}
            </p>
          )}
        </header>
      )}

      {group.map((job, idx) => (
        <JobsListRow
          key={job.id}
          job={job}
          promptText={opening ? t('jobs.row.variation', { text: tails[idx]! }) : tails[idx]!}
          isSelected={selectedJobId === job.id}
          showReviewCheckbox={showReviewCheckboxes}
          isReviewChecked={selectedReviewIds.has(job.id)}
          previewSrc={resultsByJobId.get(job.id) ?? null}
          waitReason={
            job.status === 'queued' && waitReasons.has(job.id)
              ? formatWaitReason(waitReasons.get(job.id)!)
              : null
          }
          nowMs={nowMs}
          onToggleReview={() => onToggleReview([job.id])}
          onInspect={() => onInspectJob(job.id)}
          onRetry={() => onRetryJob(job.id)}
          onCancel={() => onCancelJob(job.id)}
        />
      ))}
    </div>
  );
}

function JobsListRow({
  job,
  promptText,
  isSelected,
  showReviewCheckbox,
  isReviewChecked,
  previewSrc,
  waitReason,
  nowMs,
  onToggleReview,
  onInspect,
  onRetry,
  onCancel,
}: {
  job: StudioJob;
  promptText: string;
  isSelected: boolean;
  showReviewCheckbox: boolean;
  isReviewChecked: boolean;
  previewSrc: string | null;
  waitReason: string | null;
  nowMs: number;
  onToggleReview: () => void;
  onInspect: () => void;
  onRetry: () => void;
  onCancel: () => void;
}) {
  const { t } = useT();
  const createdAtMs = toEpochMs(job.createdAt);
  const isActive = job.status === 'queued' || job.status === 'running';
  const errorText = readableJobError(job);
  const canRetryOrResume = canRetryStudioJob(job) || canResumeStudioJob(job);
  const fullPrompt = job.originalPrompt || t('jobs.row.untitled');
  const promptLabel = jobNameForLabel(fullPrompt);

  return (
    <article
      className={cn(
        'rounded-[var(--wb-radius)] border p-2.5 transition-colors',
        isSelected
          ? 'border-[color:var(--wb-border)] bg-accent-tint'
          : 'border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] hover:border-[color:var(--wb-ink)]/25',
      )}
    >
      <div className="flex items-start gap-2">
        {showReviewCheckbox ? (
          <Checkbox
            checked={isReviewChecked}
            aria-label={t('jobs.row.selectJob', {
              prompt: job.originalPrompt || t('jobs.row.untitled'),
            })}
            className="mt-1 shrink-0"
            onCheckedChange={onToggleReview}
          />
        ) : null}
        <button
          type="button"
          onClick={onInspect}
          aria-current={isSelected ? 'true' : undefined}
          data-tooltip={fullPrompt}
          className="min-w-0 flex-1 text-left focus-visible:outline-none"
        >
          <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
            <span className={cn('font-medium', getServerStatusColor(job.status))}>
              {formatJobStatusLabel(job.status)}
            </span>
            <time
              dateTime={job.createdAt}
              title={formatDateTime(job.createdAt)}
              className="tabular-nums text-[color:var(--wb-muted)]"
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
            <p className="line-clamp-2 min-w-0 text-xs leading-snug text-[color:var(--wb-ink)]">
              {promptText}
            </p>
          </div>
          {waitReason ? (
            <p className="mt-1 text-[11px] text-[color:var(--wb-warning)]">{waitReason}</p>
          ) : null}
          {errorText ? (
            <p className="mt-1 line-clamp-2 text-[11px] text-[color:var(--wb-danger)]">
              {errorText}
            </p>
          ) : null}
        </button>

        <div className="flex shrink-0 flex-col gap-1">
          {isActive ? (
            <Button
              variant="ghost"
              type="button"
              aria-label={t('jobs.row.cancelJob', { prompt: promptLabel })}
              data-tooltip={t('jobs.row.cancel')}
              onClick={onCancel}
              className="size-7 justify-center rounded p-0 text-[color:var(--wb-muted)] hover:text-[color:var(--wb-danger)]"
            >
              <XCircle width={15} height={15} />
            </Button>
          ) : canRetryOrResume ? (
            <Button
              variant="ghost"
              type="button"
              aria-label={
                canResumeStudioJob(job)
                  ? t('jobs.row.resumeJob', { prompt: promptLabel })
                  : t('jobs.row.retryJob', { prompt: promptLabel })
              }
              data-tooltip={canResumeStudioJob(job) ? t('jobs.row.resume') : t('jobs.row.retry')}
              onClick={onRetry}
              className="size-7 justify-center rounded p-0 text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
            >
              <RotateCcw width={15} height={15} />
            </Button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function JobsInspectorPane({
  mobileHidden,
  hasNoJobs,
  onBackToList,
  selectedJobId,
  isLoadingSelectedJob,
  selectedJobDetail,
  mergedLogs,
  onClearSelectedJob,
  onRetryJob,
  onCancelJob,
  onRetryFailedBatch,
  onOpenInLibrary,
}: {
  mobileHidden: boolean;
  hasNoJobs: boolean;
  onBackToList: () => void;
  selectedJobId: string | null;
  isLoadingSelectedJob: boolean;
  selectedJobDetail: JobDetailResponse | null;
  mergedLogs: LogEntry[];
  onClearSelectedJob: () => void;
  onRetryJob: (jobId: string) => void;
  onCancelJob: (jobId: string) => void;
  onRetryFailedBatch: (batchId: string) => void;
  onOpenInLibrary: (job: { workspaceId: string }) => void;
}) {
  const { t } = useT();
  const [activeTab, setActiveTab] = useState<'details' | 'log'>('details');
  const [showAllLogs, setShowAllLogs] = useState(false);
  const [lastSelectedJobId, setLastSelectedJobId] = useState(selectedJobId);
  if (selectedJobId !== lastSelectedJobId) {
    setLastSelectedJobId(selectedJobId);
    if (showAllLogs) setShowAllLogs(false);
  }

  const isFilteredToSelectedJob = Boolean(selectedJobId && !showAllLogs);
  const visibleLogs = useMemo(() => {
    if (!isFilteredToSelectedJob || !selectedJobId) return mergedLogs;
    // Server log lines carry a `[scope:<first 8 chars of the job id>]` prefix.
    const jobTag = `:${selectedJobId.slice(0, 8)}]`;
    return mergedLogs.filter(
      (entry) => entry.message.includes(jobTag) || entry.message.includes(selectedJobId),
    );
  }, [isFilteredToSelectedJob, mergedLogs, selectedJobId]);

  return (
    <div
      className={cn(
        'flex min-h-0 flex-1 flex-col overflow-hidden',
        mobileHidden && 'max-lg:hidden',
      )}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[color:var(--wb-line)] px-4 py-2.5 sm:px-6">
        <Button
          variant="ghost"
          type="button"
          onClick={onBackToList}
          className="studio-hit-target shrink-0 gap-1.5 px-2 text-xs lg:hidden"
        >
          <ArrowLeft width={15} height={15} aria-hidden="true" />
          {t('jobs.backToList')}
        </Button>
        <div
          role="tablist"
          aria-label={t('jobs.paneTabsLabel')}
          data-tooltip-off=""
          className="inline-flex items-center gap-1 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'details'}
            onClick={() => setActiveTab('details')}
            className={cn(
              'min-h-8 rounded-[var(--wb-radius)] px-3 text-xs font-medium transition-colors',
              activeTab === 'details'
                ? 'bg-accent-tint font-semibold text-[color:var(--wb-ink)]'
                : 'text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]',
            )}
          >
            {t('jobs.tab.details')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'log'}
            onClick={() => setActiveTab('log')}
            className={cn(
              'min-h-8 rounded-[var(--wb-radius)] px-3 text-xs font-medium transition-colors',
              activeTab === 'log'
                ? 'bg-accent-tint font-semibold text-[color:var(--wb-ink)]'
                : 'text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]',
            )}
          >
            <span>{t('jobs.tab.log')}</span>
            <span className="ml-1.5 tabular-nums opacity-80">{visibleLogs.length}</span>
          </button>
        </div>

        {activeTab === 'log' && selectedJobId ? (
          <div className="flex items-center gap-2 text-xs text-[color:var(--wb-muted)]">
            {isFilteredToSelectedJob ? (
              <>
                <span className="truncate font-mono">
                  {t('jobs.log.filteredToJob', { jobId: selectedJobId })}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => setShowAllLogs(true)}
                  className="h-7 px-2 text-xs"
                >
                  {t('jobs.log.showAll', { count: mergedLogs.length })}
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                type="button"
                onClick={() => setShowAllLogs(false)}
                className="h-7 px-2 text-xs"
              >
                {t('jobs.log.filterToJob')}
              </Button>
            )}
          </div>
        ) : null}
      </div>

      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        {activeTab === 'log' ? (
          <section aria-label={t('jobs.log.title')} className="space-y-2">
            {visibleLogs.length === 0 ? (
              <EmptyState
                size="compact"
                className="min-h-48 rounded-[var(--wb-radius)]"
                title={isFilteredToSelectedJob ? t('jobs.log.emptyForJob') : t('jobs.log.empty')}
                actions={
                  isFilteredToSelectedJob && mergedLogs.length > 0
                    ? [
                        {
                          label: t('jobs.log.showAll', { count: mergedLogs.length }),
                          variant: 'ghost',
                          onClick: () => setShowAllLogs(true),
                        },
                      ]
                    : undefined
                }
              />
            ) : (
              <ul className="m-0 list-none divide-y divide-[color:var(--wb-line)] rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] p-0">
                {visibleLogs.map((entry) => (
                  <li key={entry.id} className="flex items-start gap-3 px-3 py-2 text-xs">
                    <time
                      dateTime={new Date(entry.timestamp).toISOString()}
                      title={formatDateTime(entry.timestamp)}
                      className="shrink-0 font-mono tabular-nums text-[color:var(--wb-muted)]"
                    >
                      {formatTime(entry.timestamp)}
                    </time>
                    <span className="min-w-0 flex-1 break-words font-mono text-[color:var(--wb-ink)]">
                      {entry.message}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : isLoadingSelectedJob && !selectedJobDetail ? (
          <div
            role="status"
            className="flex min-h-64 items-center justify-center gap-3 text-sm text-[color:var(--wb-muted)]"
          >
            <CozyLoader size={22} />
            <span>{t('jobs.loadingInspector')}</span>
          </div>
        ) : selectedJobDetail ? (
          <JobInspectorDetail
            detail={selectedJobDetail}
            onClearSelectedJob={onClearSelectedJob}
            onRetryJob={onRetryJob}
            onCancelJob={onCancelJob}
            onRetryFailedBatch={onRetryFailedBatch}
            onOpenInLibrary={onOpenInLibrary}
          />
        ) : (
          <EmptyState
            className="min-h-[max(16rem,100%)] rounded-[var(--wb-radius)]"
            icon={<Layers />}
            title={hasNoJobs ? t('emptyState.jobs.none') : t('jobs.selectPromptTitle')}
            info={hasNoJobs ? t('emptyState.jobs.noneInfo') : t('jobs.selectPromptBody')}
            actions={
              hasNoJobs
                ? [
                    {
                      label: t('library.createImage'),
                      variant: 'default',
                      tooltip: t('emptyState.library.createTip'),
                      onClick: () => openStudioView('recipes'),
                    },
                  ]
                : undefined
            }
          />
        )}
      </div>
    </div>
  );
}
