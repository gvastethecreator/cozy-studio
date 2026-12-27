import { Button } from '@/components/ui/button';
import React, { useEffect, useRef, useState } from 'react';
import {
  IconArrowsMaximize as OpenJobs,
  IconCircleXFilled as XCircle,
  IconClearAll as ClearAll,
  IconFilter as Filter,
  IconStack2Filled as Layers,
  IconX as X,
} from '@tabler/icons-react';

import { ActivityRequestCard } from './activity/ActivityRequestCard';
import { groupActivityRequests, isActiveJob } from './activity/activityRequests';
import { ProviderBadge } from './ProviderBadge';
import type { ShellActivityJob as StudioJob } from '../lib/shellActivityJob';
import { useLatestRef } from '../hooks/useLatestRef';
import { requestStudioOpen } from '../hooks/useStudioOpenRequest';
import { useJobHistory } from '../hooks/useJobHistory';
import { useConfirmedJobCounts } from '../hooks/useConfirmedJobCounts';
import type { StudioJobsListState } from '../hooks/useStudioJobsListClearedAt';
import { useWorkerDiagnostics } from '../hooks/useWorkerDiagnostics';
import {
  isStudioJobVisibleAfterAttentionClear,
  isStudioJobVisibleAfterListClear,
} from '../lib/studioJobsListClear';
import { JobCard, JobGroupHeader } from './jobs/JobCard';
import { QueueBatchCard } from './QueueBatchCard';
import { QueueReviewBulkBar } from './QueueReviewBulkBar';
import type { QueueLink } from '../hooks/useJobsDeepLink';
import { formatNumber, useT } from '../lib/i18n';
import { localizedServerText } from '../lib/serverText';
import { EmptyState } from './EmptyState';
import { formatWaitReason, splitSharedPromptOpening } from './jobs/jobListModel';
import { WidgetNotice } from './shell/widgetParts';
import { Skeleton } from './ui/skeleton';
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from './ui/menu';

interface QueuePanelProps {
  jobsList: StudioJobsListState;
  serverJobs?: StudioJob[];
  selectedJobId?: string | null;
  onInspectJob: (jobId: string) => void;
  onRetryServerJob?: (jobId: string, attempt?: number) => void;
  onCancelServerJobs: (jobIds: readonly string[]) => void;
  onClose?: () => void;
  onOpenJobsView?: () => void;
  /** What a startup link asked for: the Review list, or one batch. */
  link?: QueueLink | null;
  onDismissLink?: () => void;
}

const QUEUE_VIEWS = ['all', 'active', 'review', 'failed', 'done'] as const;
type QueueView = (typeof QUEUE_VIEWS)[number];
const VIEW_KEY = 'cozy-studio-activity-view';
const PAGE = 20;

const EMPTY_SERVER_JOBS: StudioJob[] = [];

/** Which requests the list shows, by state and by workspace. */
function QueueFilterMenu({ data }: { data: ReturnType<typeof useQueuePanelData> }) {
  const { t } = useT();
  const { view, setView, workspaceFilter, setWorkspaceFilter, jobHistory, counts } = data;
  const isFiltering = view !== 'all' || workspaceFilter !== '';
  return (
    <Menu modal={false}>
      <MenuTrigger
        render={<Button variant="ghost" size="icon" />}
        type="button"
        aria-label={t('activity.filter')}
        data-tooltip={t('activity.filter')}
        data-active={isFiltering ? '' : undefined}
        className="studio-hit-target studio-panel-icon"
      >
        <Filter size={16} aria-hidden="true" />
      </MenuTrigger>
      <MenuContent side="bottom" align="end" className="w-60 p-1.5">
        <MenuGroup>
          <MenuLabel>{t('activity.filter.state')}</MenuLabel>
          <MenuRadioGroup value={view} onValueChange={(value) => setView(value as QueueView)}>
            {QUEUE_VIEWS.map((item) => (
              <MenuRadioItem
                key={item}
                value={item}
                label={t(`activity.view.${item}`)}
                closeOnSelect
              >
                {t(`activity.view.${item}`)}
                {counts[item] ? (
                  <span className="text-[color:var(--wb-muted)] tabular-nums">
                    {formatNumber(counts[item])}
                  </span>
                ) : null}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
        {jobHistory.workspaces.length > 1 ? (
          <>
            <MenuSeparator />
            <MenuGroup>
              <MenuLabel>{t('queue.workspace')}</MenuLabel>
              <MenuRadioGroup value={workspaceFilter} onValueChange={setWorkspaceFilter}>
                {[{ id: '', name: t('jobs.filter.allWorkspaces') }, ...jobHistory.workspaces].map(
                  (workspace) => (
                    <MenuRadioItem
                      key={workspace.id}
                      value={workspace.id}
                      label={workspace.name}
                      closeOnSelect
                    >
                      <span className="truncate">{workspace.name}</span>
                    </MenuRadioItem>
                  ),
                )}
              </MenuRadioGroup>
            </MenuGroup>
          </>
        ) : null}
      </MenuContent>
    </Menu>
  );
}

/** What the filter menu is hiding, each with its own way back. */
function QueueFilterChips({ data }: { data: ReturnType<typeof useQueuePanelData> }) {
  const { t } = useT();
  const { view, setView, workspaceFilter, setWorkspaceFilter, jobHistory, isCleared } = data;
  const workspace = jobHistory.workspaces.find(({ id }) => id === workspaceFilter);
  const chips = [
    ...(view === 'all'
      ? []
      : [{ id: 'view', label: t(`activity.view.${view}`), remove: () => setView('all') }]),
    ...(workspace
      ? [{ id: 'workspace', label: workspace.name, remove: () => setWorkspaceFilter('') }]
      : []),
    ...(isCleared
      ? [{ id: 'cleared', label: t('activity.clearedChip'), remove: data.showAllHistory }]
      : []),
  ];
  if (!chips.length) return null;
  return (
    <div className="activity-chips" role="group" aria-label={t('activity.filter')}>
      {chips.map((chip) => (
        <Button
          key={chip.id}
          variant="secondary"
          size="sm"
          type="button"
          aria-label={
            chip.id === 'cleared'
              ? t('queue.showCleared')
              : t('library.filters.remove', { filter: chip.label })
          }
          onClick={chip.remove}
        >
          <span className="truncate">{chip.label}</span>
          <X size={13} aria-hidden="true" />
        </Button>
      ))}
    </div>
  );
}

function QueueWorkerDetails({ worker }: { worker: ReturnType<typeof useWorkerDiagnostics> }) {
  const { t } = useT();
  return (
    <details className="studio-disclosure">
      <summary>{t('queue.worker.details')}</summary>
      {worker.status ? (
        <dl className="job-facts" aria-label={t('queue.worker.capacity')}>
          <div>
            <dt>
              {t('queue.worker.slots')}
              {worker.status.stopping ? ` · ${t('queue.worker.stopping')}` : ''}
            </dt>
            <dd>
              {worker.status.activeWorkerCount} / {worker.status.maxConcurrentJobs}
            </dd>
          </div>
          {Object.entries(worker.status.providerLimits).map(([providerId, limit]) => (
            <div key={providerId}>
              <dt>
                <ProviderBadge providerId={providerId} />
              </dt>
              <dd>
                {worker.status?.activeByProvider[providerId] ?? 0} / {limit}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="job-facts">
          {worker.error ? t('queue.worker.unavailable') : t('queue.worker.reading')}
        </p>
      )}
    </details>
  );
}

function useQueuePanelData(
  jobsList: StudioJobsListState,
  serverJobs: StudioJob[],
  onClose: QueuePanelProps['onClose'],
  link: QueuePanelProps['link'],
) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useLatestRef(onClose);
  const hasClose = Boolean(onClose);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [workspaceFilter, chooseWorkspace] = useState('');
  const [view, chooseView] = useState<QueueView>(() => {
    const saved = sessionStorage.getItem(VIEW_KEY);
    return QUEUE_VIEWS.find((item) => item === saved) ?? 'all';
  });
  const [visibleCount, setVisibleCount] = useState(PAGE);
  const setView = (next: QueueView) => {
    sessionStorage.setItem(VIEW_KEY, next);
    chooseView(next);
    setVisibleCount(PAGE);
  };
  const setWorkspaceFilter = (next: string) => {
    chooseWorkspace(next);
    setVisibleCount(PAGE);
  };
  // A link can arrive while the panel is already open, so it switches the view when it changes.
  const [appliedLink, setAppliedLink] = useState<QueuePanelProps['link']>(null);
  if (link !== appliedLink) {
    setAppliedLink(link);
    if (link) chooseView(link.kind === 'review' ? 'review' : 'all');
  }
  const jobHistory = useJobHistory(
    serverJobs,
    workspaceFilter,
    view === 'failed' ? 'failed' : view === 'done' ? 'completed' : '',
  );
  const worker = useWorkerDiagnostics();
  const { clearedAt, clearListedJobs, attentionClearedAt, showAllHistory } = jobsList;
  const activeJobs = jobHistory.open.filter(isActiveJob);
  const reviewJobs = jobHistory.open.filter(
    (job) =>
      job.status === 'needs_review' &&
      isStudioJobVisibleAfterAttentionClear(job.status, job.updatedAt, attentionClearedAt),
  );
  const finishedJobs = jobHistory.history.filter(
    (job) =>
      isStudioJobVisibleAfterListClear(job.updatedAt, clearedAt) &&
      isStudioJobVisibleAfterAttentionClear(job.status, job.updatedAt, attentionClearedAt),
  );
  // Failed counts come from the history counts; the last 20 jobs undercount older failures.
  const effectiveCounts = useConfirmedJobCounts(jobHistory.page, workspaceFilter);
  // After a deliberate Clear only newer failures count, read from the recent jobs: exact
  // failures-since-a-time would need a server parameter this batch does not add, so more than
  // a page of post-clear failures can still undercount until the next Clear. Without a Clear,
  // the history counts see failures older than the recent-job cap.
  const recentFailed = serverJobs.filter(
    (job) =>
      job.status === 'failed' &&
      (!workspaceFilter || job.workspaceId === workspaceFilter) &&
      isStudioJobVisibleAfterAttentionClear(job.status, job.updatedAt, attentionClearedAt),
  ).length;
  const failedCount =
    attentionClearedAt > 0 ? recentFailed : Math.max(effectiveCounts?.failed ?? 0, recentFailed);
  const jobs =
    view === 'all'
      ? [...activeJobs, ...reviewJobs, ...finishedJobs]
      : view === 'active'
        ? activeJobs
        : view === 'review'
          ? reviewJobs
          : finishedJobs;
  const hasLiveDurations = activeJobs.length > 0;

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
    panelRef,
    hasClose,
    nowMs,
    workspaceFilter,
    setWorkspaceFilter,
    jobHistory,
    worker,
    waitReasons: new Map(worker.status?.waiting.map((entry) => [entry.jobId, entry]) ?? []),
    view,
    setView,
    visibleCount,
    showMore: () => setVisibleCount((count) => count + PAGE),
    clearListedJobs,
    canClear: reviewJobs.length + finishedJobs.length > 0,
    isCleared: clearedAt > 0 || attentionClearedAt > 0,
    showAllHistory,
    activeJobs,
    jobs,
    counts: {
      all: 0,
      active: activeJobs.length,
      review: reviewJobs.length,
      failed: failedCount,
      done: 0,
    } satisfies Record<QueueView, number>,
    /** Failures that are older than the jobs in the list. */
    olderFailures:
      view === 'all'
        ? Math.max(0, failedCount - finishedJobs.filter((job) => job.status === 'failed').length)
        : 0,
  };
}

type QueuePanelData = ReturnType<typeof useQueuePanelData>;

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
            data-icon-action=""
            onClick={onDismiss}
            className="studio-hit-target rounded p-1 hover:text-[color:var(--wb-ink)]"
          >
            <XCircle width={14} height={14} />
          </Button>
        ) : null}
      </div>
      <QueueBatchCard batchId={batchId} revision={revision} framed />
    </div>
  );
}

function QueueEmptyState({ view }: { view: QueueView }) {
  const { t } = useT();
  return (
    <EmptyState
      size="compact"
      icon={<Layers />}
      title={t(`activity.empty.${view}`)}
      info={t(`activity.empty.${view}Hint`)}
    />
  );
}

/** Jobs in Review one by one: the person looks at each result before it is asked for again. */
function QueueReviewList({
  data,
  jobs,
  selectedJobId,
  onInspectJob,
  onRetryServerJob,
  onCancelServerJobs,
}: Pick<
  QueuePanelProps,
  'selectedJobId' | 'onInspectJob' | 'onRetryServerJob' | 'onCancelServerJobs'
> & { data: QueuePanelData; jobs: StudioJob[] }) {
  const { t } = useT();
  const [selectedReviewIds, setSelectedReviewIds] = useState<Set<string>>(() => new Set());
  const groups = groupActivityRequests(jobs);
  const selectReview = data.jobs.length > 1;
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
          jobs={data.jobs}
          selectedIds={selectedReviewIds}
          onSelectionChange={setSelectedReviewIds}
          onResume={onRetryServerJob}
        />
      ) : null}
      <section aria-label={t('queue.section.review')} className="space-y-2">
        {groups.map(({ key, jobs: group }) => {
          const { opening, tails } = splitSharedPromptOpening(
            group.map((job) => job.originalPrompt || t('jobs.row.untitled')),
          );
          return (
            <div key={key} className="space-y-2">
              {group.length > 1 && (
                <JobGroupHeader
                  group={group}
                  opening={opening}
                  actions={
                    selectReview && groups.length > 1 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        type="button"
                        onClick={() => toggleReview(group.map((job) => job.id))}
                      >
                        {group.every((job) => selectedReviewIds.has(job.id))
                          ? t('jobs.group.clear')
                          : t('jobs.group.select')}
                      </Button>
                    ) : undefined
                  }
                />
              )}
              {group.map((job, index) => (
                <JobCard
                  key={job.id}
                  job={job}
                  showWorkflow={group.length === 1}
                  promptText={
                    opening && tails[index]
                      ? t('jobs.row.variation', { text: tails[index] })
                      : tails[index]!
                  }
                  previewSrc={null}
                  nowMs={data.nowMs}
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
                  onRetry={
                    onRetryServerJob ? () => onRetryServerJob(job.id, job.attempt) : undefined
                  }
                  onCancel={() => onCancelServerJobs([job.id])}
                />
              ))}
            </div>
          );
        })}
      </section>
    </>
  );
}

function QueueJobList({
  data,
  link,
  onClose,
  ...actions
}: Pick<
  QueuePanelProps,
  'selectedJobId' | 'onInspectJob' | 'onRetryServerJob' | 'onCancelServerJobs' | 'link' | 'onClose'
> & { data: QueuePanelData }) {
  const { t } = useT();
  const { view, setView, jobs, jobHistory, visibleCount, waitReasons, olderFailures } = data;
  const isReview = view === 'review';
  const requests = isReview ? [] : groupActivityRequests(jobs);
  const total = isReview ? jobs.length : requests.length;
  return (
    <>
      {isReview ? (
        <QueueReviewList data={data} jobs={jobs.slice(0, visibleCount)} {...actions} />
      ) : (
        <section aria-label={t('activity.list')} className="activity-list">
          {requests.slice(0, visibleCount).map((request) => {
            const waiting = request.jobs.some((job) => job.status === 'running')
              ? undefined
              : request.jobs.find((job) => waitReasons.has(job.id));
            return (
              <ActivityRequestCard
                key={request.key}
                request={request}
                nowMs={data.nowMs}
                waitReason={waiting ? formatWaitReason(waitReasons.get(waiting.id)!) : null}
                isSelected={request.jobs.some((job) => job.id === actions.selectedJobId)}
                isLinked={link?.kind === 'batch' && link.batchId === request.batchId}
                onInspectJob={actions.onInspectJob}
                onRetryJob={actions.onRetryServerJob}
                onCancelJobs={actions.onCancelServerJobs}
                onReview={() => setView('review')}
                onEdit={(jobId) => {
                  requestStudioOpen({ kind: 'job', jobId });
                  // Below `sm` the panel lies over Create and would hide what it just filled.
                  if (window.matchMedia?.('(max-width: 639px)').matches) onClose?.();
                }}
              />
            );
          })}
        </section>
      )}
      {!jobHistory.loading && !jobHistory.error && total === 0 && !olderFailures ? (
        <QueueEmptyState view={view} />
      ) : null}
      {jobHistory.loading && total === 0 ? (
        <div className="activity-list" role="status" aria-label={t('queue.loading')}>
          {[0, 1, 2].map((row) => (
            <Skeleton key={row} className="activity-loading" />
          ))}
        </div>
      ) : null}
      {total > visibleCount ? (
        <Button variant="ghost" type="button" onClick={data.showMore}>
          {t('queue.showMore', { visible: visibleCount, total })}
        </Button>
      ) : (view === 'all' || view === 'failed' || view === 'done') &&
        jobHistory.nextCursor &&
        !jobHistory.loading ? (
        <Button variant="ghost" type="button" onClick={jobHistory.loadMore}>
          {t('jobs.loadOlder')}
        </Button>
      ) : null}
      {olderFailures && !jobHistory.loading ? (
        <Button variant="ghost" type="button" onClick={() => setView('failed')}>
          {t('activity.olderFailures', { count: olderFailures })}
        </Button>
      ) : null}
    </>
  );
}

export const QueuePanel: React.FC<QueuePanelProps> = React.memo(
  ({
    jobsList,
    serverJobs = EMPTY_SERVER_JOBS,
    selectedJobId,
    onInspectJob,
    onRetryServerJob,
    onCancelServerJobs,
    onClose,
    onOpenJobsView,
    link,
    onDismissLink,
  }) => {
    // Memoized: subscribe so job dates and labels follow the language.
    const { t } = useT();
    const data = useQueuePanelData(jobsList, serverJobs, onClose, link);
    const { panelRef, hasClose, workspaceFilter, jobHistory, worker, view, jobs, activeJobs } =
      data;
    const showsActive = view === 'all' || view === 'active';
    // The card of a linked batch lights up in the list; a batch that is not there gets its own.
    const linkedBatchId =
      link?.kind === 'batch' && !jobs.some((job) => job.batchId === link.batchId)
        ? link.batchId
        : null;

    return (
      <div
        ref={panelRef}
        role="region"
        aria-label={t('activityPanel.regionLabel')}
        tabIndex={hasClose ? -1 : undefined}
        className="studio-panel jobs-rail-panel h-full w-full sm:w-[304px]"
      >
        <header className="studio-panel-header">
          <h3 className="studio-panel-title">{t('activityPanel.title')}</h3>
          <div className="studio-panel-tools">
            <QueueFilterMenu data={data} />
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label={t('queue.clearLabel')}
              data-tooltip={t('queue.clearTooltip')}
              disabled={!data.canClear}
              onClick={data.clearListedJobs}
              className="studio-hit-target studio-panel-icon"
            >
              <ClearAll size={16} aria-hidden="true" />
            </Button>
            {onOpenJobsView ? (
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label={t('activityPanel.openJobs')}
                data-tooltip={t('activityPanel.openJobs')}
                onClick={onOpenJobsView}
                className="studio-hit-target studio-panel-icon"
              >
                <OpenJobs size={16} aria-hidden="true" />
              </Button>
            ) : null}
            {onClose ? (
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label={t('activityPanel.close')}
                data-icon-action=""
                data-tooltip={t('activityPanel.close')}
                onClick={onClose}
                className="studio-hit-target studio-panel-icon"
              >
                <X width={16} height={16} aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        </header>
        <QueueFilterChips data={data} />
        <div
          key={`${view}:${workspaceFilter}`}
          data-motion-panel
          className="custom-scrollbar flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 pt-1"
        >
          {jobHistory.error ? (
            <WidgetNotice tone="danger" alert>
              <p className="m-0">{jobHistory.error}</p>
              <Button variant="ghost" size="sm" type="button" onClick={jobHistory.retry}>
                {t('jobs.refresh')}
              </Button>
            </WidgetNotice>
          ) : null}
          {linkedBatchId && !jobHistory.loading ? (
            <LinkedBatch
              batchId={linkedBatchId}
              serverJobs={serverJobs}
              onDismiss={onDismissLink}
            />
          ) : null}
          {serverJobs.some((job) => job.waitingForSpace) ? (
            <WidgetNotice tone="warning" alert>
              {t('queue.storageNotice')}
            </WidgetNotice>
          ) : null}
          {showsActive
            ? Object.entries(worker.status?.pausedProviders ?? {}).map(([providerId, pause]) => (
                <WidgetNotice key={providerId} tone="warning" alert>
                  {localizedServerText(pause.messageText, pause.message)}
                </WidgetNotice>
              ))
            : null}
          <QueueJobList
            data={data}
            link={link}
            onClose={onClose}
            selectedJobId={selectedJobId}
            onInspectJob={onInspectJob}
            onRetryServerJob={onRetryServerJob}
            onCancelServerJobs={onCancelServerJobs}
          />
          {view === 'active' || (view === 'all' && activeJobs.length > 0) ? (
            <div className="mt-auto">
              <QueueWorkerDetails worker={worker} />
            </div>
          ) : null}
        </div>
      </div>
    );
  },
);
