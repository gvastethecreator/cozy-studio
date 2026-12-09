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
import type { WorkerStatus } from '../packages/shared/src/workerContracts';
import { formatDate, formatDateTime, useT } from '../lib/i18n';

function formatWaitReason(wait: WorkerStatus['waiting'][number]) {
  const provider = getProviderFacts(wait.providerId)?.label ?? wait.providerId;
  switch (wait.reason) {
    case 'provider_capacity':
      return `Waiting for ${provider} capacity`;
    case 'global_capacity':
      return 'Waiting for a worker slot';
    case 'provider_turn':
      return `Waiting for ${provider}'s turn`;
    case 'provider_paused':
      return `Paused until you sign in to ${provider} again in Settings`;
    case 'stopping':
      return 'Worker stopping; job remains queued';
  }
}

interface QueuePanelProps {
  results?: StudioQueueResultPreview[];
  serverJobs?: StudioJob[];
  selectedJobId?: string | null;
  onInspectJob: (jobId: string) => void;
  onRetryServerJob?: (jobId: string) => void;
  onCancelServerJob: (jobId: string) => void;
  onClose?: () => void;
  /** What a startup link asked for: the Review list, or one batch card above the list. */
  link?: QueueLink | null;
  onDismissLink?: () => void;
}

const EMPTY_RESULTS: StudioQueueResultPreview[] = [];
const EMPTY_SERVER_JOBS: StudioJob[] = [];

function getServerStatusColor(status: StudioJob['status']) {
  switch (status) {
    case 'completed':
      return 'text-[color:var(--wb-success)]';
    case 'failed':
      return 'text-[color:var(--wb-danger)]';
    case 'cancelled':
      return 'text-[color:var(--wb-muted)]';
    case 'needs_review':
      return 'text-[color:var(--wb-warning)] ';
    default:
      return 'text-accent-400';
  }
}

function toEpochMs(value: string | null | undefined) {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatDurationMs(value: number | null) {
  if (value === null || value < 0) return '—';
  const totalSeconds = Math.floor(value / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes <= 0 ? `${seconds}s` : `${minutes}m ${seconds}s`;
}

function formatQueueTaskLabel(value: string | null | undefined) {
  if (!value) return 'Task';
  return value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function resolveQueueRecipeLabel(
  recipeId: string | null | undefined,
  fallbackTask?: string | null,
) {
  return (
    getActiveRecipeIndicator(isRegisteredRecipeId(recipeId) ? recipeId : null)?.title ??
    formatQueueTaskLabel(fallbackTask)
  );
}

/**
 * Jobs in one group often share a long opening ("Create one portrait 3:4 style-preview image.
 * Preview brief: …"). Each card then shows only the part after it, so the cards differ at a glance.
 */
export function splitSharedPromptOpening(prompts: string[]) {
  if (prompts.length < 2) return { opening: '', tails: prompts };
  let shared = prompts[0];
  for (const prompt of prompts.slice(1)) {
    let index = 0;
    while (index < shared.length && index < prompt.length && shared[index] === prompt[index])
      index += 1;
    shared = shared.slice(0, index);
  }
  // Cut after a sentence, a colon or at least a word, never inside one.
  const boundary = Math.max(shared.lastIndexOf('. '), shared.lastIndexOf(': '));
  const cut = boundary >= 0 ? boundary + 2 : shared.lastIndexOf(' ') + 1;
  if (cut < 24) return { opening: '', tails: prompts };
  return {
    opening: shared.slice(0, cut).trim(),
    tails: prompts.map((prompt) => prompt.slice(cut).trim() || prompt),
  };
}

function QueueNavigation({
  workspaceFilter,
  setWorkspaceFilter,
  setVisibleCount,
  jobHistory,
  view,
  setView,
  activeJobs,
  reviewJobs,
}: {
  workspaceFilter: string;
  setWorkspaceFilter: React.Dispatch<React.SetStateAction<string>>;
  setVisibleCount: React.Dispatch<React.SetStateAction<number>>;
  jobHistory: ReturnType<typeof useJobHistory>;
  view: 'active' | 'review' | 'history';
  setView: React.Dispatch<React.SetStateAction<'active' | 'review' | 'history'>>;
  activeJobs: StudioJob[];
  reviewJobs: StudioJob[];
}) {
  return (
    <div className="space-y-3 border-b border-[color:var(--wb-border)] px-3 pb-3">
      <Field className="block text-xs text-[color:var(--wb-muted)]">
        <FieldLabel aria-label="Job workspace" className="sr-only">
          Workspace
        </FieldLabel>
        <Select<string>
          modal={false}
          value={String(workspaceFilter)}
          onValueChange={(nextValue: string | null) => {
            setWorkspaceFilter(nextValue ?? '');
            setVisibleCount(20);
          }}
          items={[
            { value: String(''), label: 'All workspaces' },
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
            aria-label="Job workspace"
            className="w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] p-2 text-xs text-[color:var(--wb-ink)]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={String('')}>All workspaces</SelectItem>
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
        aria-label="Job views"
        className="grid grid-cols-3 gap-1 rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] p-1"
      >
        {(['active', 'review', 'history'] as const).map((item) => (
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
              'min-h-11 rounded-[var(--wb-radius)] px-1 text-xs transition-colors',
              view === item
                ? 'bg-accent-tint text-[color:var(--wb-ink)]'
                : 'text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] hover:text-[color:var(--wb-ink)]',
            )}
          >
            {item === 'active' ? 'Active' : item === 'review' ? 'Review' : 'History'}
            {item !== 'history' ? (
              <span
                className={cn(
                  'ml-1 tabular-nums',
                  item === 'review' && reviewJobs.length > 0 && 'text-[color:var(--wb-warning)] ',
                )}
              >
                {item === 'active' ? activeJobs.length : reviewJobs.length}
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
  return (
    <>
      <Field className="block text-xs text-[color:var(--wb-muted)]">
        <FieldLabel aria-label="Job history status" className="block">
          Status
        </FieldLabel>
        <Select<string>
          modal={false}
          value={String(statusFilter)}
          onValueChange={(nextValue: string | null) =>
            setStatusFilter((nextValue ?? '') as TerminalJobStatus | '')
          }
          items={[
            { value: String(''), label: 'All finished jobs' },
            { value: String('completed'), label: 'Completed' },
            { value: String('failed'), label: 'Failed' },
            { value: String('cancelled'), label: 'Cancelled' },
          ]}
        >
          <SelectTrigger
            aria-label="Job history status"
            className="mt-1 w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] p-2 text-xs text-[color:var(--wb-ink)]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={String('')}>All finished jobs</SelectItem>
            <SelectItem value={String('completed')}>Completed</SelectItem>
            <SelectItem value={String('failed')}>Failed</SelectItem>
            <SelectItem value={String('cancelled')}>Cancelled</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      {results.length > 0 ? (
        <details className="rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] p-2 text-xs text-[color:var(--wb-muted)]">
          <summary className="cursor-pointer py-1">Recent images · current workspace</summary>
          <div className="mt-2 grid grid-cols-4 gap-1">
            {results.map((result) => (
              <Button
                variant="ghost"
                type="button"
                key={result.id}
                onClick={() => onSelectResult(result.id)}
                data-tooltip={result.prompt || 'Generated result'}
                className="group relative overflow-hidden rounded border border-[color:var(--wb-border)]"
              >
                <img
                  src={result.src}
                  alt={result.prompt || 'Generated result'}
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
        {jobHistory.page?.counts.history ?? '—'} recorded jobs
        {attentionClearedAt > 0 && (statusFilter === '' || statusFilter === 'failed')
          ? ' · prior failures hidden from this list'
          : ''}
      </p>
    </>
  );
}

function QueueWorkerDetails({ worker }: { worker: ReturnType<typeof useWorkerDiagnostics> }) {
  return (
    <details className="border-t border-[color:var(--wb-border)] pt-3 text-xs text-[color:var(--wb-muted)]">
      <summary className="cursor-pointer py-1">Worker details</summary>
      <div className="mt-2 space-y-1" aria-label="Worker capacity">
        {worker.status ? (
          <>
            <p>
              {worker.status.activeWorkerCount} / {worker.status.maxConcurrentJobs} worker slots
              active
              {worker.status.stopping ? ' · Stopping' : ''}
            </p>
            {Object.entries(worker.status.providerLimits).map(([providerId, limit]) => (
              <p key={providerId}>
                {providerId}: {worker.status?.activeByProvider[providerId] ?? 0} / {limit} active
              </p>
            ))}
          </>
        ) : (
          <p>{worker.error ? 'Worker capacity unavailable' : 'Reading worker capacity'}</p>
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
  const jobHistory = useJobHistory(serverJobs, workspaceFilter, statusFilter);
  const worker = useWorkerDiagnostics();
  const waitReasons = new Map(worker.status?.waiting.map((entry) => [entry.jobId, entry]) ?? []);
  const [savedView] = useState<'active' | 'review' | 'history' | null>(() => {
    const saved = sessionStorage.getItem('cozy-studio-jobs-view');
    return saved === 'active' || saved === 'review' || saved === 'history' ? saved : null;
  });
  const [view, setView] = useState<'active' | 'review' | 'history'>(savedView ?? 'active');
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
  const jobs = view === 'history' ? visibleHistory : view === 'review' ? reviewJobs : activeJobs;
  const visibleJobs = view === 'history' ? jobs : jobs.slice(0, visibleCount);
  // A batch is one group. Outside History, jobs sent alone also group by task and workflow, so
  // nine style previews read as one group instead of nine cards that start the same way.
  const jobGroups = Array.from(
    visibleJobs
      .reduce((groups, job) => {
        const key =
          job.batchId ?? (view === 'history' ? job.id : `task:${job.kind}:${job.recipeId ?? ''}`);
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
  // The newest job change reloads the card, so a linked batch in progress stays current.
  const revision = serverJobs
    .filter((job) => job.batchId === batchId)
    .reduce((latest, job) => (job.updatedAt > latest ? job.updatedAt : latest), '');
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] text-[color:var(--wb-muted)]">
        <span>Batch from a link</span>
        {onDismiss ? (
          <Button
            variant="ghost"
            type="button"
            aria-label="Close linked batch"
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

function QueueEmptyState({ view }: { view: 'active' | 'review' | 'history' }) {
  return (
    <div className="py-8 text-center">
      <Layers width={24} height={24} className="mx-auto mb-3 text-[color:var(--wb-muted)]" />
      <p className="text-sm text-[color:var(--wb-ink)]">
        {view === 'active'
          ? 'No active jobs'
          : view === 'review'
            ? 'Nothing to review'
            : 'No matching history'}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-[color:var(--wb-muted)]">
        {view === 'active'
          ? 'New generations will appear here.'
          : view === 'review'
            ? 'Jobs that need your input will appear here.'
            : 'Try another status or workspace.'}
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
      <section
        aria-label={
          view === 'active'
            ? 'Active jobs'
            : view === 'review'
              ? 'Jobs needing review'
              : 'Job history'
        }
        className="space-y-2"
      >
        {jobGroups.map(([groupId, group]) => {
          const { opening, tails } = splitSharedPromptOpening(
            group.map((job) => job.originalPrompt || 'Untitled job'),
          );
          return (
            <div key={groupId} className="space-y-2">
              {group.length > 1 && (
                <header className="space-y-1 pt-2">
                  <div className="flex items-center justify-between gap-2 text-sm text-[color:var(--wb-ink)]">
                    <p>
                      {resolveQueueRecipeLabel(group[0].recipeId, group[0].kind)} · {group.length}{' '}
                      jobs
                    </p>
                    {selectReview ? (
                      <Button
                        variant="ghost"
                        type="button"
                        onClick={() => toggleReview(group.map((job) => job.id))}
                        className="min-h-8 rounded-[var(--wb-radius)] px-2 hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]"
                      >
                        {group.every((job) => selectedReviewIds.has(job.id))
                          ? 'Clear group'
                          : 'Select group'}
                      </Button>
                    ) : null}
                  </div>
                  {opening && (
                    <div className="rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] px-3 py-2 text-sm">
                      <span className="text-xs text-[color:var(--wb-muted)]">Shared prompt</span>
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
                  promptText={opening ? `Variation: ${tails[index]}` : tails[index]}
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
          Loading jobs…
        </p>
      ) : null}
      {view !== 'history' && jobs.length > visibleCount ? (
        <Button
          variant="ghost"
          type="button"
          onClick={() => setVisibleCount((count) => count + 20)}
          className="min-h-9 w-full rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] px-2 text-xs text-[color:var(--wb-ink)]"
        >
          Show more · {visibleJobs.length} of {jobs.length}
        </Button>
      ) : view === 'history' && jobHistory.nextCursor && !jobHistory.loading ? (
        <Button
          variant="ghost"
          type="button"
          onClick={jobHistory.loadMore}
          className="min-h-9 w-full rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] px-2 text-xs text-[color:var(--wb-ink)]"
        >
          Load older jobs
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
    link,
    onDismissLink,
  }) => {
    // Memoized: subscribe so job dates follow the language.
    useT();
    const data = useQueuePanelData(results, serverJobs, onClose, link);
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
      jobs,
      activeResultIndex,
      activeResult,
    } = data;

    return (
      <div
        ref={panelRef}
        role="region"
        aria-label="Jobs"
        tabIndex={hasClose ? -1 : undefined}
        className="studio-surface flex h-full min-h-0 w-full flex-col border border-[color:var(--wb-border)] sm:w-[304px] sm:border-y-0 sm:border-r-0"
      >
        <div className="flex items-center justify-between px-3 py-3">
          <h3 className="text-sm font-semibold text-[color:var(--wb-ink)]/90">Jobs</h3>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              type="button"
              aria-label="Clear finished and review jobs"
              data-tooltip="Hide finished and review jobs; active jobs, images and records are kept"
              onClick={clearListedJobs}
              className="studio-hit-target rounded-[var(--wb-radius)] px-2 py-1.5 text-xs text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
            >
              Clear
            </Button>
            {onClose ? (
              <Button
                variant="ghost"
                type="button"
                aria-label="Close jobs"
                data-tooltip="Close jobs"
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
            Show cleared jobs
          </Button>
        ) : null}
        <QueueNavigation
          workspaceFilter={workspaceFilter}
          setWorkspaceFilter={setWorkspaceFilter}
          setVisibleCount={setVisibleCount}
          jobHistory={jobHistory}
          view={view}
          setView={setView}
          activeJobs={activeJobs}
          reviewJobs={reviewJobs}
        />
        <div
          key={`${view}:${workspaceFilter}`}
          data-motion-panel
          className="custom-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto p-3"
        >
          {jobHistory.error ? (
            <div
              role="alert"
              className="space-y-2 rounded-[var(--wb-radius)] border border-rose-500/20 p-3 text-xs text-[color:var(--wb-danger)] "
            >
              <p>{jobHistory.error}</p>
              <Button
                variant="ghost"
                type="button"
                onClick={jobHistory.retry}
                className="min-h-8 underline"
              >
                Refresh jobs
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
        aria-label="Recent result viewer"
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
              {result.prompt || 'Generated result'}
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
                Inspect
              </Button>
            ) : null}
            <Button
              variant="ghost"
              type="button"
              onClick={onClose}
              aria-label="Close recent result"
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
            aria-label="Previous recent result"
            className="absolute left-3 z-10 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-2 text-[color:var(--wb-ink)]/65 transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
          >
            <ChevronLeft width={20} height={20} />
          </Button>
          <img
            src={result.fullSrc || result.src}
            alt={result.prompt || 'Generated result'}
            width={1024}
            height={1024}
            className="max-h-full max-w-full rounded-[var(--wb-radius)] object-contain shadow-2xl"
            decoding="async"
          />
          <Button
            variant="ghost"
            type="button"
            onClick={onNext}
            aria-label="Next recent result"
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
  const canCancel = job.status === 'queued' || job.status === 'running';
  const canResume = canResumeStudioJob(job);
  const canRetry = Boolean(onRetry) && (canRetryStudioJob(job) || canResume);
  if (!canCancel && !canRetry) return null;
  return (
    <div className="flex shrink-0 justify-end">
      {canCancel ? (
        <Button
          variant="ghost"
          type="button"
          aria-label={`Cancel backend job ${job.id}`}
          onClick={onCancel}
          className="min-h-11 rounded-[var(--wb-radius)] px-2 text-xs text-[color:var(--wb-ink)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]"
        >
          Cancel
        </Button>
      ) : null}
      {canRetry ? (
        <Button
          variant="ghost"
          type="button"
          aria-label={`${canResume ? 'Resume' : 'Retry'} backend job ${job.id}`}
          onClick={onRetry}
          data-tooltip={canResume ? 'Resume existing remote job' : 'Retry this job'}
          className="flex min-h-11 items-center gap-1.5 rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] px-2 text-xs text-[color:var(--wb-ink)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]"
        >
          <RotateCcw width={13} height={13} />
          {canResume ? 'Resume' : 'Retry'}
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

function jobTimeLabel(job: StudioJob, nowMs: number, createdAtMs: number | null) {
  return job.status === 'running' || job.status === 'queued'
    ? formatDurationMs(createdAtMs === null ? null : nowMs - createdAtMs)
    : formatDate(job.createdAt, { month: 'short', day: 'numeric' });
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
  const [batchOpen, setBatchOpen] = useState(false);
  const recipeLabel = resolveQueueRecipeLabel(job.recipeId, job.kind);
  const createdAtMs = toEpochMs(job.createdAt);
  const statusLabel =
    job.status === 'needs_review' ? 'Needs review' : formatQueueTaskLabel(job.status);
  const errorText = readableJobError(job);
  const needsReview = job.status === 'needs_review';
  const isActive = job.status === 'queued' || job.status === 'running';
  const recoveryHint = needsReview
    ? canResumeStudioJob(job)
      ? 'Resume checks the existing remote result.'
      : 'Inspect the result first. If no image arrived, mark as failed to enable Retry.'
    : null;

  return (
    <article
      className={cn(
        'overflow-hidden rounded-[var(--wb-radius)] border p-2',
        isSelected
          ? 'border-[color:var(--border)] bg-accent-tint'
          : 'border-[color:var(--wb-border)] bg-white/[0.025]',
      )}
    >
      <div className={cn('flex gap-2', isActive ? 'items-center' : 'items-start')}>
        {selection ? (
          <Checkbox
            checked={selection.checked}
            aria-label={`Select job: ${job.originalPrompt || 'Untitled job'}`}
            className="mt-3 size-4 shrink-0"
            onCheckedChange={selection.onToggle}
          />
        ) : null}
        <Button
          variant="ghost"
          type="button"
          onClick={onInspect}
          aria-label={`Inspect job: ${job.originalPrompt || 'Untitled job'}`}
          className="block h-auto min-h-11 min-w-0 flex-1 whitespace-normal rounded px-2 py-1.5 text-left"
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
              Inspect details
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
          <summary className="cursor-pointer py-1">Batch</summary>
          {batchOpen ? <QueueBatchCard batchId={job.batchId} revision={job.updatedAt} /> : null}
        </details>
      ) : null}
    </article>
  );
};
