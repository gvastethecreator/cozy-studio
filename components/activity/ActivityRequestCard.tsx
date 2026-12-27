import {
  IconBan,
  IconEye,
  IconInfoCircle,
  IconPhoto,
  IconPhotoOff,
  IconRefresh,
  IconX,
} from '@tabler/icons-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useJobBatch } from '../../hooks/useJobBatch';
import { useRequestImages } from '../../hooks/useRequestImages';
import { requestStudioOpen } from '../../hooks/useStudioOpenRequest';
import { formatDateTime, formatNumber, useT } from '../../lib/i18n';
import { jobProvider } from '../../lib/providerBrand';
import type { ShellActivityJob as StudioJob } from '../../lib/shellActivityJob';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import { canRetryStudioJob, jobErrorNeedsAccount } from '../../lib/studioJobRetry';
import type { CatalogImage } from '../../packages/shared/src';
import { toStudioAssetUrl } from '../../services/studio-api/assetUrls';
import {
  jobNameForLabel,
  jobTimeLabel,
  splitSharedPromptOpening,
  toEpochMs,
} from '../jobs/jobListModel';
import { ProviderBadge } from '../ProviderBadge';
import { isActiveJob, requestFailureReason, type ActivityRequest } from './activityRequests';

/** A row of four; the last place counts the rest when there are more. */
const TILES = 4;

const IMAGE_KINDS = new Set([
  'image_generate',
  'image_edit',
  'style_preset_card',
  'dry_run',
  'codex_imagegen',
]);

/** Opens in the viewer, which then browses the images of the same request. */
function ImageTile({ image, images }: { image: CatalogImage; images: readonly CatalogImage[] }) {
  const { t } = useT();
  return (
    <button
      type="button"
      className="activity-tile"
      aria-label={t('activity.openImage')}
      data-tooltip={image.title || t('activity.openImage')}
      onClick={() =>
        requestStudioOpen({
          kind: 'image',
          imageId: image.id,
          imageIds: images.map(({ id }) => id),
        })
      }
    >
      <img
        src={
          image.thumbnailUrl
            ? toStudioAssetUrl(image.thumbnailUrl)
            : toStudioAssetUrl(image.publicUrl, { variant: 'thumb', maxEdge: 256 })
        }
        alt=""
        loading="lazy"
        decoding="async"
      />
    </button>
  );
}

function JobTile({
  job,
  image,
  images,
  onInspect,
}: {
  job: StudioJob;
  image?: CatalogImage;
  images: readonly CatalogImage[];
  onInspect: () => void;
}) {
  const { t } = useT();
  const { status } = job;
  if (status === 'running') return <Skeleton className="activity-tile" />;
  if (status === 'queued') return <span className="activity-tile" data-state="queued" />;
  if (image) return <ImageTile image={image} images={images} />;
  const label = t(`activity.tile.${status === 'completed' ? 'gone' : status}`);
  const Icon =
    status === 'failed'
      ? IconPhotoOff
      : status === 'needs_review'
        ? IconEye
        : status === 'cancelled'
          ? IconBan
          : IconPhoto;
  return (
    <button
      type="button"
      className="activity-tile"
      data-state={status}
      aria-label={label}
      data-tooltip={label}
      onClick={onInspect}
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  );
}

function StatusLine({
  tone,
  info,
  children,
  end,
}: {
  tone?: 'success' | 'warning' | 'danger';
  /** The whole story, for a line that tells only the start. */
  info?: string;
  children: ReactNode;
  end?: ReactNode;
}) {
  return (
    <div className="activity-line">
      <span className="activity-state" data-tone={tone}>
        <i aria-hidden="true" />
        <span>
          {children}
          {info ? (
            <span
              className="activity-info"
              tabIndex={0}
              role="img"
              aria-label={info}
              data-tooltip={info}
            >
              <IconInfoCircle size={14} aria-hidden="true" />
            </span>
          ) : null}
        </span>
      </span>
      {end}
    </div>
  );
}

/**
 * One request, whatever it made: its images, its prompt, one line for each state, and one button
 * for what comes next. Jobs in Review may already be charged, so Retry never includes them.
 */
export function ActivityRequestCard({
  request,
  nowMs,
  waitReason,
  isSelected,
  isLinked,
  onInspectJob,
  onRetryJob,
  onCancelJobs,
  onReview,
  onEdit,
}: {
  request: ActivityRequest;
  nowMs: number;
  /** Why the first waiting job of the request waits. */
  waitReason: string | null;
  isSelected: boolean;
  isLinked: boolean;
  onInspectJob: (jobId: string) => void;
  onRetryJob?: (jobId: string, attempt?: number) => void;
  onCancelJobs: (jobIds: readonly string[]) => void;
  onReview: () => void;
  onEdit?: (jobId: string) => void;
}) {
  const { t } = useT();
  const { jobs, batchId } = request;
  const first = jobs[0]!;
  const last = jobs.at(-1)!;
  const having = (status: StudioJob['status']) => jobs.filter((job) => job.status === status);
  const active = jobs.filter(isActiveJob);
  const waitingForSpace = active.some((job) => job.waitingForSpace);
  const failed = having('failed');
  const cancelled = having('cancelled');
  const revision = jobs.reduce((at, job) => (job.updatedAt > at ? job.updatedAt : at), '');
  // The list can hold only some jobs of a big batch, so the server counts the ones that matter.
  const { batch, busy, retryError, retryRequest, retryFailed } = useJobBatch(
    batchId && (active.length || failed.length) ? batchId : null,
    revision,
  );
  const completed = batch?.counts.completed ?? having('completed').length;
  const pictures = useRequestImages({ batchId, jobId: first.id }, completed);
  const images = [...pictures.images.values()];
  const total = batch?.requestedCount ?? Math.max(jobs.length, pictures.total);
  const failedCount = batch?.counts.failed ?? failed.length;
  const reviewCount = batch?.counts.needs_review ?? having('needs_review').length;
  const settled = batch
    ? total - batch.counts.queued - batch.counts.running
    : jobs.length - active.length;
  const isImages = IMAGE_KINDS.has(first.kind);
  const amount = (count: number) =>
    t(isImages ? 'activity.images' : 'jobs.group.jobsCount', { count });
  const reason = requestFailureReason(failed);
  const review = requestFailureReason(having('needs_review'));
  const alone = batchId ? null : [...failed, ...cancelled].find(canRetryStudioJob);
  const retryCount = batchId ? (batch?.retryable.length ?? 0) : alone && onRetryJob ? 1 : 0;
  const { opening } = splitSharedPromptOpening(jobs.map((job) => job.originalPrompt));
  const prompt = opening || first.originalPrompt || t('jobs.row.untitled');
  // Beside one tile the line is short, so its badge keeps the name for the tooltip.
  const provider = (
    <ProviderBadge
      {...jobProvider(first)}
      iconOnly={failedCount > 0 || (total === 1 && active.length > 0)}
    />
  );
  const timed = active[0] ?? last;
  const time = (
    <time dateTime={timed.createdAt} data-tooltip={formatDateTime(timed.createdAt)}>
      {jobTimeLabel(timed, nowMs, toEpochMs(timed.createdAt))}
    </time>
  );
  // A page of the list can cut a batch: the images that it left out were asked for earlier.
  const listed = new Set(jobs.map((job) => job.id));
  const earlier = images.filter((image) => image.jobId && !listed.has(image.jobId));
  const places = [...earlier.map((image) => ({ image })), ...jobs.map((job) => ({ job }))].slice(
    0,
    total > TILES ? TILES - 1 : TILES,
  );

  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (isLinked) card.current?.scrollIntoView({ block: 'nearest' });
  }, [isLinked]);

  return (
    <article
      ref={card}
      className="job-card activity-card"
      data-selected={isSelected || isLinked ? '' : undefined}
      data-single={total === 1 ? '' : undefined}
    >
      <button
        type="button"
        className="job-card-open"
        aria-label={t('queue.inspectJob', { prompt: jobNameForLabel(prompt) })}
        aria-current={isSelected ? 'true' : undefined}
        data-tooltip-title={t('viewer.details.prompt')}
        data-tooltip={prompt}
        onClick={() => onInspectJob((failed[0] ?? active[0] ?? first).id)}
      />
      <div className="activity-tiles">
        {places.map((place) =>
          'image' in place ? (
            <ImageTile key={place.image.id} image={place.image} images={images} />
          ) : (
            <JobTile
              key={place.job.id}
              job={place.job}
              image={pictures.images.get(place.job.id)}
              images={images}
              onInspect={() => onInspectJob(place.job.id)}
            />
          ),
        )}
        {total > places.length ? (
          <span className="activity-tile" data-state="more">
            +{formatNumber(total - places.length)}
          </span>
        ) : null}
      </div>
      <div className="activity-text">
        <p className="activity-prompt">{prompt}</p>
        {active.length ? (
          <div className="activity-line">
            <span className="activity-state" data-tone="busy">
              <span>
                {waitingForSpace
                  ? t('jobs.wait.storage')
                  : total > 1
                    ? t('activity.progress', { done: completed, total })
                    : t(first.status === 'queued' ? 'jobs.status.queued' : 'jobs.status.running')}
                {waitingForSpace ? null : <span className="activity-quiet"> · {time}</span>}
              </span>
              {failedCount ? null : provider}
            </span>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              className="activity-cancel"
              aria-label={t('jobs.row.cancelJob', { prompt: jobNameForLabel(prompt) })}
              data-tooltip={total === 1 ? t('queue.cancel') : undefined}
              onClick={() => onCancelJobs(active.map((job) => job.id))}
            >
              {total === 1 ? <IconX size={14} aria-hidden="true" /> : t('queue.cancel')}
            </Button>
          </div>
        ) : null}
        {active.length && waitReason ? <p className="activity-wait">{waitReason}</p> : null}
        {failedCount ? (
          <StatusLine
            tone="danger"
            info={reason?.full}
            end={
              <>
                {provider}
                {active.length ? null : time}
              </>
            }
          >
            {failedCount < total
              ? `${t('activity.failedOf', { count: failedCount, total })} · `
              : null}
            {reason?.short ?? t('activity.tile.failed')}
          </StatusLine>
        ) : null}
        {reviewCount ? (
          <StatusLine
            tone="warning"
            info={`${review?.full ?? ''}\n${t('activity.reviewHint')}`.trim()}
            end={active.length || failedCount ? null : time}
          >
            {t('activity.toReview', { count: reviewCount })}
          </StatusLine>
        ) : null}
        {!active.length && !failedCount && !reviewCount ? (
          <StatusLine tone={completed ? 'success' : undefined} end={time}>
            {completed ? amount(completed) : t('jobs.status.cancelled')}
            {provider}
          </StatusLine>
        ) : null}
      </div>
      {active.length && total > 1 ? (
        <span className="activity-bar" aria-hidden="true">
          <i style={{ width: `${(settled / total) * 100}%` }} />
        </span>
      ) : null}
      {retryCount || retryRequest || reviewCount || (failedCount && onEdit) ? (
        <div className="job-card-actions">
          {retryCount || retryRequest ? (
            <Button
              variant="secondary"
              size="sm"
              type="button"
              aria-disabled={busy || undefined}
              data-tooltip={t('activity.retryHint')}
              onClick={() =>
                alone
                  ? onRetryJob?.(alone.id, alone.attempt)
                  : busy
                    ? undefined
                    : void retryFailed()
              }
            >
              <IconRefresh aria-hidden="true" />
              {busy
                ? t('queue.batchCard.queuingRetry')
                : t(isImages ? 'activity.retryImages' : 'activity.retryJobs', {
                    count: retryRequest?.items.length ?? retryCount,
                  })}
            </Button>
          ) : null}
          {reviewCount ? (
            <Button
              variant={retryCount ? 'ghost' : 'secondary'}
              size="sm"
              type="button"
              onClick={onReview}
            >
              <IconEye aria-hidden="true" />
              {t('activity.review')}
            </Button>
          ) : null}
          {failed.some((job) => jobErrorNeedsAccount(job.error)) ? (
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={() => openStudioSettings('providers', 'accounts')}
            >
              {t('activity.openProvider')}
            </Button>
          ) : failed[0] && onEdit ? (
            <Button
              variant="ghost"
              size="sm"
              type="button"
              data-tooltip={t('activity.editHint')}
              onClick={() => onEdit(failed[0]!.id)}
            >
              {t('activity.edit')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {retryError ? (
        <p role="alert" className="job-card-reason" data-tone="danger">
          {retryError}
        </p>
      ) : null}
    </article>
  );
}
