import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import React, { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react';
import {
  IconRefresh as RotateCcw,
  IconSearchFilled as SearchIcon,
  IconStack2Filled as Layers,
  IconCircleXFilled as XCircle,
} from '@tabler/icons-react';

import type { JobDetailResponse } from '../../packages/shared/src';
import { getProviderFacts } from '../../packages/shared/src/providerCapabilities';
import { useJobHistory } from '../../hooks/useJobHistory';
import { useWorkerDiagnostics } from '../../hooks/useWorkerDiagnostics';
import type { ShellActivityJob as StudioJob } from '../../lib/shellActivityJob';
import { canRetryStudioJob, canResumeStudioJob, readableJobError } from '../../lib/studioJobRetry';
import type { StudioQueueResultPreview } from '../../lib/studioQueueResults';
import { cn } from '../../lib/utils';
import { getStudioJobBatchSummary, retryStudioJobBatch } from '../../services/studio-api/jobs';
import { withCreditSpendConfirmation } from '../../services/creditSpendConfirmation';
import { JobInspectorDetail } from '../JobInspectorDetail';
import { CozyLoader } from '../CozyMascot';
import { QueueReviewBulkBar } from '../QueueReviewBulkBar';
import { formatDateTime, useT } from '../../lib/i18n';
import {
  formatWaitReason,
  getServerStatusColor,
  groupJobsForList,
  jobTimeLabel,
  resolveQueueRecipeLabel,
  splitSharedPromptOpening,
  toEpochMs,
  type JobsSegment,
} from './jobListModel';

export interface JobsViewProps {
  studioJobs: StudioJob[];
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

type DateWindow = 'all' | '24h' | '7d';

export const JobsView: React.FC<JobsViewProps> = ({
  studioJobs,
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
  const [manualSegment, setSegment] = useState<JobsSegment | null>(null);
  const [workspaceFilter, setWorkspaceFilter] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [dateWindow, setDateWindow] = useState<DateWindow>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedReviewIds, setSelectedReviewIds] = useState<Set<string>>(() => new Set());
  const [retryingBatchId, setRetryingBatchId] = useState<string | null>(null);
  const [batchMessage, setBatchMessage] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const historyStatusParam =
    manualSegment === 'failed' ? 'failed' : manualSegment === 'done' ? 'completed' : '';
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

  const autoInspectFirstJob = useEffectEvent((jobId: string) => onInspectJob(jobId));
  const firstFilteredJobId = filteredJobs[0]?.id ?? null;
  useEffect(() => {
    if (selectedJobId || isLoadingSelectedJob || !firstFilteredJobId) return;
    autoInspectFirstJob(firstFilteredJobId);
  }, [firstFilteredJobId, isLoadingSelectedJob, selectedJobId]);

  const handleRetryFailedBatch = useCallback(
    async (batchId: string) => {
      setRetryingBatchId(batchId);
      setBatchMessage(null);
      try {
        const summary = await getStudioJobBatchSummary(batchId);
        if (summary.retryable.length === 0) {
          setBatchMessage('No retryable failed jobs remain in this batch.');
          return;
        }
        const result = await withCreditSpendConfirmation((confirmCreditSpend) =>
          retryStudioJobBatch(batchId, {
            requestId: crypto.randomUUID(),
            items: summary.retryable,
            ...(confirmCreditSpend ? { confirmCreditSpend } : {}),
          }),
        );
        setBatchMessage(`Queued ${result.jobs.length} batch retry job(s).`);
        if (result.jobs[0]) onInspectJob(result.jobs[0].id);
      } catch (err) {
        setBatchMessage(err instanceof Error ? err.message : 'Unable to retry failed batch.');
      } finally {
        setRetryingBatchId(null);
      }
    },
    [onInspectJob],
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

  const segmentTabs: Array<{ id: JobsSegment; label: string; count: number }> = [
    { id: 'active', label: 'Active', count: activeJobs.length },
    { id: 'review', label: 'To review', count: reviewJobs.length },
    { id: 'failed', label: 'Failed', count: jobHistory.page?.counts.failed ?? failedJobs.length },
    {
      id: 'done',
      label: 'Done',
      count:
        (jobHistory.page?.counts.completed ?? 0) + (jobHistory.page?.counts.cancelled ?? 0) ||
        doneJobs.length,
    },
  ];

  return (
    <div
      data-jobs-view
      className="grid h-full min-h-0 flex-1 grid-cols-1 overflow-hidden bg-[color:var(--wb-canvas)] lg:grid-cols-[minmax(340px,410px)_minmax(0,1fr)]"
    >
      <aside
        aria-label="Jobs list"
        className="flex min-h-0 flex-col border-b border-[color:var(--wb-line)] bg-[color:var(--wb-well)] lg:border-b-0 lg:border-r"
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
        />

        <div className="custom-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {batchMessage && (
            <p
              role="status"
              className="rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] px-3 py-2 text-xs text-[color:var(--wb-ink)]"
            >
              {batchMessage}
            </p>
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
              className="space-y-2 rounded-[var(--wb-radius)] border border-rose-500/20 bg-rose-500/10 p-3 text-xs text-[color:var(--wb-danger)]"
            >
              <p>{jobHistory.error}</p>
              <Button
                variant="ghost"
                type="button"
                onClick={jobHistory.retry}
                className="underline"
              >
                Refresh jobs
              </Button>
            </div>
          ) : null}

          {filteredJobs.length === 0 && !jobHistory.loading ? (
            <JobsEmptyListState segment={segment} createLabel={t('nav.create')} />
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
                  onInspectJob={onInspectJob}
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
              Load older jobs
            </Button>
          ) : null}
        </div>
      </aside>

      <JobsInspectorPane
        isLoadingSelectedJob={isLoadingSelectedJob}
        selectedJobDetail={selectedJobDetail}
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
}) {
  return (
    <div className="space-y-3 border-b border-[color:var(--wb-line)] p-4">
      <div
        role="tablist"
        aria-label="Job status segments"
        className="grid grid-cols-4 gap-1 rounded-[var(--wb-radius)] bg-[color:var(--wb-panel)] p-1 border border-[color:var(--wb-line)]"
      >
        {segmentTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={segment === tab.id}
            onClick={() => onSelectSegment(tab.id)}
            className={cn(
              'min-h-9 rounded-[var(--wb-radius)] px-2 text-xs font-medium transition-colors',
              segment === tab.id
                ? 'bg-accent-tint text-[color:var(--wb-ink)] font-semibold'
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
          placeholder="Search prompts, workflows, or job IDs…"
          aria-label="Search jobs"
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
              { value: '', label: 'All workspaces' },
              ...workspaces.map((ws) => ({ value: ws.id, label: ws.name })),
            ]}
          >
            <SelectTrigger
              aria-label="Filter jobs by workspace"
              className="h-8 w-full min-w-0 truncate rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] px-2.5 text-xs text-[color:var(--wb-ink)]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All workspaces</SelectItem>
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
            items={[{ value: '', label: 'All providers' }, ...providerOptions]}
          >
            <SelectTrigger
              aria-label="Filter jobs by provider"
              className="h-8 w-full min-w-0 truncate rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] px-2.5 text-xs text-[color:var(--wb-ink)]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">All providers</SelectItem>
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
              { value: 'all', label: 'Any time' },
              { value: '24h', label: 'Today' },
              { value: '7d', label: 'Last 7 days' },
            ]}
          >
            <SelectTrigger
              aria-label="Filter jobs by date"
              className="h-8 w-full min-w-0 truncate rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] px-2.5 text-xs text-[color:var(--wb-ink)]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any time</SelectItem>
              <SelectItem value="24h">Today</SelectItem>
              <SelectItem value="7d">Last 7 days</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  );
}

function JobsEmptyListState({
  segment,
  createLabel,
}: {
  segment: JobsSegment;
  createLabel: string;
}) {
  const heading =
    segment === 'active'
      ? 'No active jobs'
      : segment === 'review'
        ? 'Nothing waiting for review'
        : segment === 'failed'
          ? 'No failed jobs'
          : 'No completed jobs yet';
  return (
    <div className="py-10 text-center">
      <Layers width={24} height={24} className="mx-auto mb-2 text-[color:var(--wb-muted)]" />
      <p className="text-sm font-medium text-[color:var(--wb-ink)]">{heading}</p>
      <p className="mt-1 text-xs text-[color:var(--wb-muted)]">
        Adjust filters or queue a new generation in {createLabel}.
      </p>
    </div>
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
  const { opening, tails } = splitSharedPromptOpening(
    group.map((job) => job.originalPrompt || 'Untitled job'),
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
              {resolveQueueRecipeLabel(group[0]?.recipeId, group[0]?.kind)} · {group.length} jobs
            </span>
            {segment === 'review' && (
              <Button
                variant="ghost"
                type="button"
                onClick={() => onToggleReview(group.map((j) => j.id))}
                className="min-h-7 px-2 text-xs"
              >
                {group.every((j) => selectedReviewIds.has(j.id)) ? 'Clear group' : 'Select group'}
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
                  ? 'Retrying batch…'
                  : `Retry ${retryableFailures.length} failed`}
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
          promptText={opening ? `Variation: ${tails[idx]}` : tails[idx]!}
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
  const createdAtMs = toEpochMs(job.createdAt);
  const isActive = job.status === 'queued' || job.status === 'running';
  const errorText = readableJobError(job);
  const canRetryOrResume = canRetryStudioJob(job) || canResumeStudioJob(job);

  return (
    <article
      className={cn(
        'rounded-[var(--wb-radius)] border p-2.5 transition-colors',
        isSelected
          ? 'border-[color:var(--wb-accent)] bg-accent-tint'
          : 'border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] hover:border-[color:var(--wb-ink)]/25',
      )}
    >
      <div className="flex items-start gap-2">
        {showReviewCheckbox ? (
          <Checkbox
            checked={isReviewChecked}
            aria-label={`Select job: ${job.originalPrompt || 'Untitled job'}`}
            className="mt-1 shrink-0"
            onCheckedChange={onToggleReview}
          />
        ) : null}
        <button
          type="button"
          onClick={onInspect}
          aria-current={isSelected ? 'true' : undefined}
          className="min-w-0 flex-1 text-left focus-visible:outline-none"
        >
          <div className="mb-1 flex items-center justify-between gap-2 text-[11px]">
            <span className={cn('font-medium', getServerStatusColor(job.status))}>
              {job.status.replace(/_/g, ' ')}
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
              aria-label={`Cancel job ${job.id}`}
              onClick={onCancel}
              className="size-7 justify-center rounded p-0 text-[color:var(--wb-muted)] hover:text-[color:var(--wb-danger)]"
            >
              <XCircle width={15} height={15} />
            </Button>
          ) : canRetryOrResume ? (
            <Button
              variant="ghost"
              type="button"
              aria-label={`${canResumeStudioJob(job) ? 'Resume' : 'Retry'} job ${job.id}`}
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
  isLoadingSelectedJob,
  selectedJobDetail,
  onClearSelectedJob,
  onRetryJob,
  onCancelJob,
  onRetryFailedBatch,
  onOpenInLibrary,
}: {
  isLoadingSelectedJob: boolean;
  selectedJobDetail: JobDetailResponse | null;
  onClearSelectedJob: () => void;
  onRetryJob: (jobId: string) => void;
  onCancelJob: (jobId: string) => void;
  onRetryFailedBatch: (batchId: string) => void;
  onOpenInLibrary: (job: { workspaceId: string }) => void;
}) {
  return (
    <main className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
      {isLoadingSelectedJob && !selectedJobDetail ? (
        <div
          role="status"
          className="flex min-h-64 items-center justify-center gap-3 text-sm text-[color:var(--wb-muted)]"
        >
          <CozyLoader size={22} />
          <span>Loading job inspector…</span>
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
        <div className="flex min-h-64 flex-col items-center justify-center rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] p-8 text-center">
          <Layers width={26} height={26} className="mb-2 text-[color:var(--wb-muted)]" />
          <p className="text-sm font-medium text-[color:var(--wb-ink)]">Select a job to inspect</p>
          <p className="mt-1 max-w-sm text-xs text-[color:var(--wb-muted)]">
            Inspect outputs, prompts, execution timings, and full event history here.
          </p>
        </div>
      )}
    </main>
  );
}
