import { jobProvider } from '../../lib/providerBrand';
import { ProviderBadge } from '../ProviderBadge';
import type { ComponentProps, ReactNode } from 'react';
import { IconRefresh as Retry, IconX as X } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { formatDateTime, useT } from '../../lib/i18n';
import type { ShellActivityJob as StudioJob } from '../../lib/shellActivityJob';
import { canResumeStudioJob, canRetryStudioJob, readableJobError } from '../../lib/studioJobRetry';
import { JobStatusBadge } from './JobStatusBadge';
import {
  formatJobStatusLabel,
  jobNameForLabel,
  jobTimeLabel,
  resolveQueueRecipeLabel,
  toEpochMs,
} from './jobListModel';

type JobActionProps = Omit<ComponentProps<typeof Button>, 'children' | 'onClick'> & {
  job: Pick<StudioJob, 'originalPrompt'>;
  onClick: () => void;
};

/** The one Cancel of a queued or running job, in Activity, the Jobs list and the job detail. */
export function JobCancelButton({ job, ...props }: JobActionProps) {
  const { t } = useT();
  const prompt = jobNameForLabel(job.originalPrompt || t('jobs.row.untitled'));
  return (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      aria-label={t('jobs.row.cancelJob', { prompt })}
      {...props}
    >
      <X aria-hidden="true" />
      {t('queue.cancel')}
    </Button>
  );
}

/** Retry sends a failed job again; Resume reads the remote result of a job in Review. */
export function JobRetryButton({
  job,
  ...props
}: JobActionProps & { job: Parameters<typeof canResumeStudioJob>[0] }) {
  const { t } = useT();
  const prompt = jobNameForLabel(job.originalPrompt || t('jobs.row.untitled'));
  const resume = canResumeStudioJob(job);
  return (
    <Button
      variant="secondary"
      size="sm"
      type="button"
      aria-label={t(resume ? 'jobs.row.resumeJob' : 'jobs.row.retryJob', { prompt })}
      data-tooltip={t(resume ? 'queue.resumeTooltip' : 'queue.retryTooltip')}
      {...props}
    >
      <Retry aria-hidden="true" />
      {t(resume ? 'queue.resume' : 'queue.retry')}
    </Button>
  );
}

/** The heading of a group of jobs: its workflow, the count, and the prompt that they share. */
export function JobGroupHeader({
  group,
  opening,
  actions,
  children,
}: {
  group: readonly StudioJob[];
  opening: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useT();
  return (
    <header className="job-group-header">
      <div>
        <p>
          {resolveQueueRecipeLabel(group[0]?.recipeId, group[0]?.kind)}
          <span>{t('jobs.group.jobsCount', { count: group.length })}</span>
        </p>
        {actions}
      </div>
      {opening ? (
        <p className="job-group-prompt" data-tooltip={opening}>
          {opening}
        </p>
      ) : null}
      {children}
    </header>
  );
}

/**
 * One job, the same in Activity and in Jobs: state and time, the prompt, then the workflow or what
 * went wrong, then the actions. Cancel is the only action of an active job, so it stays quiet on the
 * first line. Everything starts at one left edge, and the whole card opens the job.
 */
export function JobCard({
  job,
  promptText,
  showWorkflow,
  waitReason,
  previewSrc,
  nowMs,
  isSelected,
  selection,
  showDetailsAction = false,
  onInspect,
  onRetry,
  onCancel,
  children,
}: {
  job: StudioJob;
  /** The prompt as the card shows it: the part that differs from the rest of its group, or none. */
  promptText: string;
  /** Off in a group, whose header names the workflow. */
  showWorkflow: boolean;
  waitReason?: string | null;
  previewSrc: string | null;
  nowMs: number;
  isSelected: boolean;
  /** A Review checkbox for the bulk actions. */
  selection?: { checked: boolean; onToggle: () => void };
  /** Off where the detail is already beside the list. */
  showDetailsAction?: boolean;
  onInspect: () => void;
  onRetry?: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const { t } = useT();
  const fullPrompt = job.originalPrompt || t('jobs.row.untitled');
  const prompt = jobNameForLabel(fullPrompt);
  const isActive = job.status === 'queued' || job.status === 'running';
  const needsReview = job.status === 'needs_review';
  const errorText = readableJobError(job);
  const canRetry = Boolean(onRetry) && (canRetryStudioJob(job) || canResumeStudioJob(job));
  const showDetails = showDetailsAction && (needsReview || job.status === 'failed');
  const reason = errorText ?? waitReason;
  return (
    <article className="job-card" data-selected={isSelected ? '' : undefined}>
      <button
        type="button"
        className="job-card-open"
        aria-label={t('queue.inspectJob', { prompt })}
        aria-current={isSelected ? 'true' : undefined}
        data-tooltip-title={
          errorText ? formatJobStatusLabel(job.status) : t('viewer.details.prompt')
        }
        data-tooltip={errorText ?? fullPrompt}
        onClick={onInspect}
      />
      <div className="job-card-head">
        {selection ? (
          <Checkbox
            className="job-card-check"
            checked={selection.checked}
            aria-label={t('jobs.row.selectJob', { prompt: fullPrompt })}
            onCheckedChange={selection.onToggle}
          />
        ) : null}
        <JobStatusBadge status={job.status} />
        <ProviderBadge {...jobProvider(job)} />
        <time dateTime={job.createdAt} data-tooltip={formatDateTime(job.createdAt)}>
          {jobTimeLabel(job, nowMs, toEpochMs(job.createdAt))}
        </time>
        {isActive ? (
          <JobCancelButton job={job} className="job-card-cancel" onClick={onCancel} />
        ) : null}
      </div>
      {previewSrc || promptText ? (
        <div className="job-card-prompt">
          {previewSrc ? (
            <img src={previewSrc} alt="" width={40} height={40} loading="lazy" decoding="async" />
          ) : null}
          {promptText ? <p>{promptText}</p> : null}
        </div>
      ) : null}
      {reason ? (
        <p
          className="job-card-reason"
          data-tone={job.status === 'failed' ? 'danger' : isActive ? 'warning' : undefined}
        >
          {reason}
        </p>
      ) : showWorkflow ? (
        <p className="job-card-workflow">{resolveQueueRecipeLabel(job.recipeId, job.kind)}</p>
      ) : null}
      {canRetry || showDetails ? (
        <div className="job-card-actions">
          {canRetry ? <JobRetryButton job={job} onClick={() => onRetry?.()} /> : null}
          {showDetails ? (
            <Button
              variant={canRetry ? 'ghost' : 'secondary'}
              size="sm"
              type="button"
              aria-label={`${t('queue.inspectDetails')}: ${prompt}`}
              data-tooltip={needsReview && !canRetry ? t('queue.markFailedHint') : undefined}
              onClick={onInspect}
            >
              {t('queue.inspectDetails')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {children}
    </article>
  );
}
