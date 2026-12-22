import { JobCancelButton, JobRetryButton } from './jobs/JobCard';
import { JobStatusBadge } from './jobs/JobStatusBadge';
import { resolveQueueRecipeLabel } from './jobs/jobListModel';
import { ProviderGlyph } from './ProviderBrandMark';
import { getProviderFacts } from '../packages/shared/src/providerCapabilities';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import React, { useMemo, useRef, useState } from 'react';
import {
  canMarkStudioJobFailed,
  canRetryStudioJob,
  canResumeStudioJob,
  jobErrorNeedsAccount,
  readableJobError,
} from '../lib/studioJobRetry';
import { openStudioSettings } from '../lib/studioSettingsDomains';
import {
  IconActivity as Activity,
  IconAlertCircleFilled as AlertCircle,
  IconBrain as BrainCircuit,
  IconClock as Clock3,
  IconEyeFilled as Eye,
  IconFileFilled as FileText,
  IconPhotoFilled as MediaImage,
  IconLayersIntersect as Layers3,
  IconLink as Link2,
  IconMessageCircleFilled as MessageSquare,
  IconToolFilled as Wrench,
} from '@tabler/icons-react';

import type { JobDetailResponse } from '../packages/shared/src';
import {
  describeCodexExecution,
  CODEX_HTTP_REASONING,
} from '../packages/shared/src/codexExecutionContract';
import { formatAntigravityModelLabel } from '../packages/shared/src/antigravityUsage';
import {
  getGoogleImageModelOption,
  isGoogleImageModel,
} from '../packages/shared/src/googleImageContract';
import {
  buildJobInspectorDetailModel,
  formatJobDuration as formatDuration,
  type JobInspectorArtifact,
  type JobInspectorTextBlock,
  type JobInspectorTimelineItem,
} from '../lib/jobInspectorFormatter';
import { cn } from '../lib/utils';
import { getStudioApiBase } from '../services/studio-api/http';
import { markStudioJobFailed } from '../services/studio-api/jobs';
import { ConfirmationModal } from './ConfirmationModal';
import { readLatestSubscriptionHttpDiagnostic } from '../lib/subscriptionHttpDiagnosticView';
import { SubscriptionHttpDiagnosticNotice } from './SubscriptionHttpDiagnosticNotice';
import { formatDateTime, formatNumber, useT } from '../lib/i18n';
import { EmptyState } from './EmptyState';
import { formatJobStatusLabel } from './jobs/jobListModel';

type Translate = ReturnType<typeof useT>['t'];

interface JobInspectorDetailProps {
  detail: JobDetailResponse;
  onClearSelectedJob?: () => void;
  onRetryJob?: (jobId: string, attempt?: number) => void;
  onCancelJob?: (jobId: string) => void;
  onRetryFailedBatch?: (batchId: string) => void;
  retryingBatch?: boolean;
  onOpenInLibrary?: (job: { workspaceId: string }) => void;
}

function toneForTimeline(item: JobInspectorTimelineItem) {
  if (item.sourceType === 'event') {
    return 'border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-ink)]';
  }

  switch (item.tone) {
    case 'reasoning':
      return 'border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-ink)]';
    case 'tool':
      return 'border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-ink)]';
    case 'message':
      return 'border-[color-mix(in_srgb,var(--wb-success)_20%,transparent)] bg-[color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)]';
    default:
      return 'border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-ink)]';
  }
}

function formatTokenCount(value: number | null | undefined) {
  return value == null ? '—' : formatNumber(value);
}

function findTiming(
  timings: JobDetailResponse['metrics']['timings'],
  id: JobDetailResponse['metrics']['timings'][number]['id'],
) {
  return timings.find((segment) => segment.id === id)?.durationMs ?? null;
}

function truncateHeadline(value: string, maxLength = 140) {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1)}…`;
}

function formatTimestamp(value: string | null, t: Translate) {
  if (!value) return t('inspector.noTimestamp');
  return formatDateTime(value, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    month: 'short',
    day: 'numeric',
  });
}

function JobFailureBanner({ detail }: { detail: JobDetailResponse }) {
  const { t } = useT();
  const { status } = detail.job;
  const error = readableJobError(detail.job);
  const diagnostic = readLatestSubscriptionHttpDiagnostic(detail.events);
  const isFailure = status === 'failed';
  const title = isFailure ? t('inspector.failure.title') : t('inspector.failure.cancelledTitle');
  const body = error
    ? error
    : isFailure
      ? t('inspector.failure.noDetails')
      : t('inspector.failure.cancelledBody');

  return (
    <section className="rounded-[var(--wb-radius)] border border-[color-mix(in_srgb,var(--wb-danger)_20%,transparent)] bg-[color-mix(in_srgb,var(--wb-danger)_10%,transparent)] p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <AlertCircle
            width={18}
            height={18}
            className="mt-0.5 shrink-0 text-[color:var(--wb-danger)]"
          />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[color:var(--wb-danger)]">{title}</h3>
            <p className="mt-2 text-[length:var(--type-ui)] leading-6 text-[color:var(--wb-danger)] [overflow-wrap:anywhere]">
              {body}
            </p>
            {error && detail.job.error && !error.includes(detail.job.error.trim()) ? (
              <details className="studio-disclosure mt-2 text-[color:var(--wb-ink)]">
                <summary>{t('inspector.failure.original')}</summary>
                <pre className="custom-scrollbar mt-1 max-h-40 overflow-auto rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3 text-xs leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {detail.job.error}
                </pre>
              </details>
            ) : null}
            {isFailure && canRetryStudioJob(detail.job) ? (
              <p className="mt-2 text-sm leading-snug text-[color:var(--wb-ink)]">
                {t('inspector.failure.retryHint')}
              </p>
            ) : null}
            {isFailure && jobErrorNeedsAccount(detail.job.error) ? (
              <Button
                variant="outline"
                type="button"
                className="mt-3"
                onClick={() => openStudioSettings('providers', 'accounts')}
              >
                {t('jobs.failure.openAccounts')}
              </Button>
            ) : null}
            {isFailure && diagnostic ? (
              <SubscriptionHttpDiagnosticNotice value={diagnostic} />
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}

function JobStatusBanner({
  detail,
  hasReadableAssistantReply,
}: {
  detail: JobDetailResponse;
  hasReadableAssistantReply: boolean;
}) {
  const { t } = useT();
  const { status } = detail.job;
  const diagnostic = readLatestSubscriptionHttpDiagnostic(detail.events);

  if (status === 'failed' || status === 'cancelled') return <JobFailureBanner detail={detail} />;

  if (status === 'needs_review') {
    const transcriptPath = detail.turn?.transcriptPath;

    return (
      <section className="rounded-[var(--wb-radius)] border border-[color-mix(in_srgb,var(--wb-warning)_20%,transparent)] bg-[color-mix(in_srgb,var(--wb-warning)_10%,transparent)] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-3">
            <Eye
              width={18}
              height={18}
              className="mt-0.5 shrink-0 text-[color:var(--wb-warning)]"
            />
            <div className="min-w-0 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[color:var(--wb-warning)]">
                  {t('inspector.review.title')}
                </h3>
                <p className="mt-2 text-[length:var(--type-ui)] leading-6 text-[color:var(--wb-warning)]">
                  {readableJobError(detail.job)} {t('inspector.review.hint')}{' '}
                  {canResumeStudioJob(detail.job)
                    ? t('inspector.review.canResume')
                    : t('inspector.review.cannotResume')}
                </p>
                {diagnostic ? <SubscriptionHttpDiagnosticNotice value={diagnostic} /> : null}
              </div>

              {hasReadableAssistantReply ? (
                <div className="rounded-[var(--wb-radius)] border border-[color-mix(in_srgb,var(--wb-warning)_20%,transparent)] bg-[color:var(--wb-well)] px-3 py-2.5 text-xs leading-5 text-[color:var(--wb-warning)]">
                  {t('inspector.review.replyCaptured')}
                </div>
              ) : null}

              {transcriptPath ? (
                <div className="rounded-[var(--wb-radius)] border border-[color-mix(in_srgb,var(--wb-warning)_20%,transparent)] bg-[color:var(--wb-well)] px-3 py-2.5">
                  <p className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-warning)]">
                    {t('inspector.transcriptPath')}
                  </p>
                  <p className="mt-1 font-mono text-xs text-[color:var(--wb-warning)]  [overflow-wrap:anywhere]">
                    {transcriptPath}
                  </p>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </section>
    );
  }

  const alphaWarning = detail.events.find((event) => event.type === 'asset.transparency.warning');
  const sizeNote = detail.events.find((event) => event.type === 'asset.dimensions.info');
  if (!alphaWarning && !sizeNote) return null;

  return (
    <div className="space-y-4">
      {alphaWarning ? (
        <section role="status" className="studio-warning-notice">
          <strong>{t('inspector.notice.opaqueTitle')}</strong>
          <p>{t('inspector.notice.opaqueBody')}</p>
        </section>
      ) : null}
      {sizeNote ? (
        <section role="status" className="studio-warning-notice">
          <strong>{t('inspector.notice.sizeTitle')}</strong>
          <p>{sizeNote.message}</p>
        </section>
      ) : null}
    </div>
  );
}

function TimelineIcon({ item }: { item: JobInspectorTimelineItem }) {
  if (item.sourceType === 'event') return <Activity width={16} height={16} />;
  if (item.tone === 'reasoning') return <BrainCircuit width={16} height={16} />;
  if (item.tone === 'tool') return <Wrench width={16} height={16} />;
  if (item.tone === 'message') return <MessageSquare width={16} height={16} />;
  return <FileText width={16} height={16} />;
}

/** One card of the Execution tab: a title and aligned label and value rows. */
function FactCard({
  title,
  hint,
  icon,
  rows,
}: {
  title: string;
  hint?: string;
  icon: React.ReactNode;
  rows: readonly (readonly [label: string, value: React.ReactNode] | string[])[];
}) {
  return (
    <section className="job-fact-card">
      <h3>
        {icon}
        {hint ? (
          <span tabIndex={0} data-tooltip={hint}>
            {title}
          </span>
        ) : (
          title
        )}
      </h3>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function RenderTextBlocks({ blocks }: { blocks: JobInspectorTextBlock[] }) {
  if (blocks.length === 0) return null;

  return (
    <div className="space-y-3">
      {blocks.map((block) =>
        block.kind === 'code' ? (
          <pre
            key={`${block.kind}-${block.text}`}
            className="custom-scrollbar overflow-x-auto rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3 text-xs leading-6 text-[color:var(--wb-ink)]"
          >
            {block.text}
          </pre>
        ) : (
          <p
            key={`${block.kind}-${block.text}`}
            className="whitespace-pre-wrap text-[length:var(--type-ui)] leading-6 text-[color:var(--wb-ink)] [overflow-wrap:anywhere]"
          >
            {block.text}
          </p>
        ),
      )}
    </div>
  );
}

function ArtifactTile({
  artifact,
  className,
}: {
  artifact: JobInspectorArtifact;
  className?: string;
}) {
  const tile = (
    <div
      className={cn(
        'min-w-0 overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] transition-colors hover:border-[color:var(--wb-border)] hover:bg-[color:var(--wb-well)]',
        className,
      )}
    >
      {artifact.previewSrc ? (
        <div className="aspect-[4/3] overflow-hidden border-b border-[color:var(--wb-line)] bg-[color:var(--wb-well)]">
          <img
            src={artifact.previewSrc}
            alt={artifact.label}
            width={512}
            height={384}
            className="h-full w-full object-cover"
            loading="lazy"
            decoding="async"
          />
        </div>
      ) : null}
      <div className="space-y-1 p-3">
        <div className="flex items-center gap-2 text-[color:var(--wb-muted)]">
          {artifact.kind === 'image' ? (
            <MediaImage width={14} height={14} />
          ) : artifact.kind === 'link' ? (
            <Link2 width={14} height={14} />
          ) : (
            <FileText width={14} height={14} />
          )}
          <span className="text-[length:var(--wbp-label)] font-semibold tracking-normal">
            {artifact.sourceLabel}
          </span>
        </div>
        <p className="line-clamp-2 text-sm font-medium text-[color:var(--wb-ink)] [overflow-wrap:anywhere]">
          {artifact.label}
        </p>
        <p className="line-clamp-2 text-xs leading-5 text-[color:var(--wb-muted)] [overflow-wrap:anywhere]">
          {artifact.value}
        </p>
      </div>
    </div>
  );

  if (!artifact.href) return tile;

  return (
    <a href={artifact.href} target="_blank" rel="noreferrer" className="block">
      {tile}
    </a>
  );
}

function OutputPreviewStrip({
  title,
  emptyMessage,
  artifacts,
}: {
  title: string;
  emptyMessage: string;
  artifacts: JobInspectorArtifact[];
}) {
  if (artifacts.length === 0) {
    return (
      <div>
        <div className="mb-3 flex items-center gap-2 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
          <MediaImage width={14} height={14} className="text-accent-ink" />
          <span>{title}</span>
        </div>
        <div className="rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-4 py-5 text-sm text-[color:var(--wb-muted)]">
          {emptyMessage}
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex items-center gap-2 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
        <MediaImage width={14} height={14} className="text-accent-ink" />
        <span>{title}</span>
      </div>
      <div className="custom-scrollbar flex gap-3 overflow-x-auto pb-1">
        {artifacts.map((artifact) => (
          <ArtifactTile key={artifact.id} artifact={artifact} className="w-[190px] shrink-0" />
        ))}
      </div>
      {artifacts.length === 0 ? (
        <div className="rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-4 py-5 text-sm text-[color:var(--wb-muted)]">
          {emptyMessage}
        </div>
      ) : null}
    </div>
  );
}

function ArtifactGallery({
  artifacts,
  emptyMessage,
}: {
  artifacts: JobInspectorArtifact[];
  emptyMessage: string;
}) {
  if (artifacts.length === 0) {
    return (
      <div className="rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-4 py-5 text-sm text-[color:var(--wb-muted)]">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-2">
      {artifacts.map((artifact) => (
        <ArtifactTile key={artifact.id} artifact={artifact} />
      ))}
    </div>
  );
}

function FactGrid({ facts }: { facts: JobInspectorTimelineItem['facts'] }) {
  if (facts.length === 0) return null;

  return (
    <dl className="grid gap-2 sm:grid-cols-2 xl:grid-cols-2 2xl:grid-cols-3">
      {facts.map((fact) => (
        <div
          key={`${fact.label}-${fact.value}`}
          className="min-w-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-3 py-2.5"
        >
          <dt className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
            {fact.label}
          </dt>
          <dd className="mt-1 text-[length:var(--type-ui)] leading-5 text-[color:var(--wb-ink)] [overflow-wrap:anywhere]">
            {fact.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function runtimeFacts(metrics: JobDetailResponse['metrics'], t: Translate) {
  const usage = metrics.tokenUsage;
  return [
    [t('inspector.runtime.attempt'), metrics.attempt ?? '—'],
    [t('inspector.runtime.transport'), metrics.transport ?? '—'],
    [t('inspector.runtime.attemptElapsed'), formatDuration(findTiming(metrics.timings, 'total'))],
    [t('inspector.runtime.queueWait'), formatDuration(findTiming(metrics.timings, 'queued'))],
    [
      t('inspector.runtime.providerExecution'),
      formatDuration(findTiming(metrics.timings, 'provider')),
    ],
    [
      t('inspector.runtime.assetImport'),
      formatDuration(findTiming(metrics.timings, 'asset_import')),
    ],
    [
      t('inspector.runtime.tokensSpent'),
      usage ? (
        <span
          data-tooltip={t('inspector.runtime.tokensInOut', {
            input: formatTokenCount(usage.inputTokens),
            output: formatTokenCount(usage.outputTokens),
          })}
        >
          {formatTokenCount(usage.totalTokens)}
        </span>
      ) : (
        '—'
      ),
    ],
  ] as const;
}

function TimelineItemCard({ item }: { item: JobInspectorTimelineItem }) {
  const { t } = useT();
  const [isExpanded, setIsExpanded] = React.useState(false);
  const previewText =
    item.blocks[0]?.text ??
    item.facts[0]?.value ??
    (item.rawJson
      ? t('inspector.timeline.structuredAvailable')
      : t('inspector.timeline.noPayload'));

  return (
    <article
      className={cn(
        'rounded-[var(--wb-radius)] border p-3 transition-colors',
        isExpanded
          ? 'border-[color:var(--wb-line)] bg-[color:var(--wb-well)]'
          : toneForTimeline(item),
      )}
    >
      <Button
        variant="ghost"
        type="button"
        onClick={() => setIsExpanded((value) => !value)}
        aria-expanded={isExpanded}
        className="flex w-full items-start gap-3 text-left cursor-pointer"
      >
        <div className="flex size-10 shrink-0 items-center justify-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] text-[color:var(--wb-ink)]">
          <TimelineIcon item={item} />
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-semibold leading-5 text-[color:var(--wb-ink)] [overflow-wrap:anywhere]">
              {item.title}
            </h4>
            <Badge>
              {item.sourceType === 'transcript'
                ? t('inspector.timeline.transcript')
                : t('inspector.timeline.event')}
            </Badge>
            <Badge>{formatTimestamp(item.timestamp, t)}</Badge>
          </div>

          {previewText !== item.title ? (
            <p className="max-w-4xl text-xs leading-5 text-[color:var(--wb-muted)] [overflow-wrap:anywhere]">
              {truncateHeadline(previewText, 180)}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-2 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
            <span>{t('inspector.timeline.facts', { count: item.facts.length })}</span>
            <span>•</span>
            <span>{t('inspector.timeline.refs', { count: item.artifacts.length })}</span>
            {item.rawJson ? (
              <>
                <span>•</span>
                <span>{t('inspector.timeline.structured')}</span>
              </>
            ) : null}
          </div>
        </div>

        <Badge className="mt-1">
          {isExpanded ? t('inspector.timeline.hide') : t('inspector.timeline.open')}
        </Badge>
      </Button>

      {isExpanded ? (
        <div className="mt-3 space-y-3 border-t border-[color:var(--wb-line)] pt-3">
          <RenderTextBlocks blocks={item.blocks} />
          <FactGrid facts={item.facts} />

          {item.artifacts.length > 0 ? (
            <div>
              <div className="mb-2 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                {t('inspector.timeline.attachments')}
              </div>
              <ArtifactGallery
                artifacts={item.artifacts}
                emptyMessage={t('inspector.timeline.noAttachments')}
              />
            </div>
          ) : null}

          {item.rawJson && item.tone !== 'reasoning' && item.tone !== 'message' ? (
            <details className="studio-disclosure">
              <summary>
                {item.tone === 'tool'
                  ? t('inspector.timeline.toolPayload')
                  : t('inspector.timeline.eventPayload')}
              </summary>
              <pre className="custom-scrollbar mt-1 max-h-72 overflow-auto rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3 text-xs leading-6 text-[color:var(--wb-ink)]">
                {item.rawJson}
              </pre>
            </details>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function outputMetadata(
  primaryCatalogImage: JobDetailResponse['catalogImages'][number] | undefined,
) {
  return [
    primaryCatalogImage?.width && primaryCatalogImage?.height
      ? `${primaryCatalogImage.width} × ${primaryCatalogImage.height}`
      : null,
    primaryCatalogImage?.mimeType?.replace('image/', '').toUpperCase() ?? null,
    primaryCatalogImage?.aspectRatio ?? null,
  ].filter(Boolean) as string[];
}

function JobOutputPreview({
  detail,
  primaryOutput,
}: {
  detail: JobDetailResponse;
  primaryOutput: ReturnType<typeof buildJobInspectorDetailModel>['outputs'][number] | null;
}) {
  const { t } = useT();
  const outputName = primaryOutput?.label || t('inspector.output.returnedImage');
  const outputMeta = outputMetadata(detail.catalogImages[0]);

  const pending = detail.job.status === 'queued' || detail.job.status === 'running';
  const preview = primaryOutput?.previewSrc || primaryOutput?.href;
  return (
    <section className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] overflow-hidden">
      <div className="flex items-center justify-between border-b border-[color:var(--wb-line)] px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-normal text-[color:var(--wb-ink)]">
          <MediaImage width={14} height={14} className="text-[color:var(--wb-muted)]" />
          <span>
            {pending
              ? t('inspector.output.pending')
              : preview
                ? t('inspector.output.returnedImage')
                : t('inspector.tab.outputs')}
          </span>
        </div>
        <JobStatusBadge status={detail.job.status} />
      </div>

      <div className="bg-[color:var(--wb-well)]">
        {preview ? (
          <img
            src={preview}
            alt={outputName}
            width={1024}
            height={1024}
            className="h-[320px] w-full object-contain bg-[color:var(--wb-panel)]"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="flex min-h-20 items-center justify-center p-4 text-sm text-[color:var(--wb-muted)]">
            {t(
              pending
                ? 'inspector.output.pendingBody'
                : detail.trashedImageCount
                  ? 'inspector.output.inTrash'
                  : 'inspector.output.none',
            )}
          </div>
        )}
      </div>

      {/* The footer shows only what the header and the preview do not already say. */}
      {primaryOutput?.label || outputMeta.length > 0 || primaryOutput?.href ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--wb-line)] px-4 py-3">
          <div className="min-w-0">
            {primaryOutput?.label ? (
              <p className="truncate text-xs font-semibold tracking-normal text-[color:var(--wb-ink)]">
                {primaryOutput.label}
              </p>
            ) : null}
            {outputMeta.length > 0 ? (
              <p className="mt-1 text-xs text-[color:var(--wb-muted)]">{outputMeta.join(' · ')}</p>
            ) : null}
          </div>
          {primaryOutput?.href ? (
            <a
              href={primaryOutput.href}
              target="_blank"
              rel="noreferrer"
              className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] px-3 py-1.5 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)] transition-colors hover:border-[color:var(--wb-border)] hover:text-[color:var(--wb-ink)]"
            >
              {t('inspector.output.open')}
            </a>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function JobReferencePreview({
  detail,
  referenceArtifacts,
}: {
  detail: JobDetailResponse;
  referenceArtifacts: ReturnType<
    typeof buildJobInspectorDetailModel
  >['request']['referenceArtifacts'];
}) {
  const { t } = useT();
  const primaryReference = referenceArtifacts[0] ?? null;
  const additionalReferences = referenceArtifacts.slice(1);
  const referenceSourceSpec =
    detail.job.sourceSpec?.assets.find((asset) => asset.role === 'reference') ?? null;
  if (!primaryReference) return null;
  return (
    <section className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] overflow-hidden">
      <div className="flex items-center gap-2 border-b border-[color:var(--wb-line)] px-4 py-3 text-xs font-semibold tracking-normal text-[color:var(--wb-ink)]">
        <Layers3 width={14} height={14} className="text-accent-ink" />
        <span>{t('inspector.reference.title')}</span>
      </div>

      <div className="p-3">
        {primaryReference?.previewSrc || primaryReference?.href ? (
          <img
            src={primaryReference.previewSrc ?? primaryReference?.href ?? ''}
            alt={primaryReference.label}
            width={512}
            height={512}
            className="h-[214px] w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] object-contain"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="flex h-[214px] items-center justify-center rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] text-sm text-[color:var(--wb-muted)]">
            {t('inspector.reference.none')}
          </div>
        )}
      </div>

      <div className="border-t border-[color:var(--wb-line)] px-4 py-3 space-y-2">
        <p className="truncate text-xs font-semibold tracking-normal text-[color:var(--wb-ink)]">
          {primaryReference?.label ?? t('inspector.reference.unavailable')}
        </p>
        <div className="flex items-center justify-between text-xs text-[color:var(--wb-muted)]">
          <span className="tracking-normal text-[color:var(--wb-muted)] text-[length:var(--wbp-label)] font-semibold">
            {t('inspector.reference.strength')}
          </span>
          <span className="font-mono text-[color:var(--wb-ink)]">
            {referenceSourceSpec?.strength != null ? referenceSourceSpec.strength.toFixed(2) : '—'}
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]">
          <div
            className="h-full rounded-full bg-[color:var(--wb-accent)]"
            style={{
              width: `${Math.max(0, Math.min(100, (referenceSourceSpec?.strength ?? 0) * 100))}%`,
            }}
          />
        </div>

        {additionalReferences.length > 0 ? (
          <div className="space-y-2 pt-1">
            <p className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
              {t('inspector.reference.more', { count: additionalReferences.length })}
            </p>
            <div className="custom-scrollbar flex gap-2 overflow-x-auto pb-1">
              {additionalReferences.map((artifact) => {
                const preview = artifact.previewSrc ?? artifact.href;
                return (
                  <a
                    key={artifact.id}
                    href={artifact.href ?? undefined}
                    target="_blank"
                    rel="noreferrer"
                    className="block size-16 shrink-0"
                  >
                    <div className="size-16 overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)]">
                      {preview ? (
                        <img
                          src={preview}
                          alt={artifact.label}
                          width={64}
                          height={64}
                          className="h-full w-full object-cover"
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]">
                          {t('inspector.reference.na')}
                        </div>
                      )}
                    </div>
                  </a>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function JobAttemptHistory({ detail }: { detail: JobDetailResponse }) {
  const { t } = useT();
  return (
    <>
      {detail.attempts?.length ? (
        <details className="studio-disclosure">
          <summary>{t('inspector.attempts.summary', { count: detail.attempts.length })}</summary>
          {detail.attempts.map((attempt) => (
            <p key={attempt.attempt}>
              {t('inspector.attempts.line', {
                attempt: attempt.attempt,
                status: formatJobStatusLabel(attempt.job.status),
              })}
              {attempt.metrics
                ? ` · ${t('inspector.attempts.elapsed', {
                    duration: formatDuration(findTiming(attempt.metrics.timings, 'total')),
                  })}`
                : ''}
              {attempt.job.error ? ` — ${readableJobError(attempt.job)}` : ''}
            </p>
          ))}
        </details>
      ) : null}
    </>
  );
}

/**
 * The way out of Review for a job Studio cannot resume. The confirmation owns the usage risk: the
 * provider may have made the image, so the Retry that follows can use usage twice.
 */
function MarkJobFailedAction({ jobId, prompt }: { jobId: string; prompt: string }) {
  const { t } = useT();
  const [phase, setPhase] = useState<'idle' | 'confirming' | 'submitting'>('idle');
  const submittingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    if (phase !== 'confirming' || submittingRef.current) return;
    submittingRef.current = true;
    setPhase('submitting');
    setError(null);
    try {
      // The job.failed event refreshes this inspector, which then offers Retry.
      await markStudioJobFailed(jobId);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('inspector.markFailed.error'));
    } finally {
      submittingRef.current = false;
      setPhase('idle');
    }
  };
  return (
    <>
      <Button variant="secondary" type="button" onClick={() => setPhase('confirming')}>
        {t('inspector.markFailed.action')}
      </Button>
      {error ? (
        <p role="alert" className="basis-full text-xs text-[color:var(--wb-danger)]">
          {error}
        </p>
      ) : null}
      <ConfirmationModal
        isOpen={phase !== 'idle'}
        title={t('inspector.markFailed.title')}
        description={t('inspector.markFailed.description', {
          prompt: truncateHeadline(prompt, 90),
        })}
        details={[t('inspector.markFailed.detailNoImage'), t('inspector.markFailed.detailRetry')]}
        confirmLabel={t('inspector.markFailed.action')}
        cancelLabel={t('inspector.markFailed.keep')}
        confirmStatus={phase === 'submitting' ? 'pending' : 'idle'}
        confirmPendingLabel={t('inspector.markFailed.marking')}
        tone="warning"
        onClose={() => setPhase('idle')}
        onConfirm={confirm}
      />
    </>
  );
}

function JobInspectorHeader({
  detail,
  onClearSelectedJob,
  onRetryJob,
  onCancelJob,
  onRetryFailedBatch,
  retryingBatch,
  onOpenInLibrary,
}: JobInspectorDetailProps) {
  const { t } = useT();
  const { job } = detail;
  const titlePrompt = job.finalPromptUsed || job.originalPrompt;
  const isActive = job.status === 'queued' || job.status === 'running';
  const hasOutput = detail.catalogImages.length > 0;
  return (
    <div className="job-detail-header">
      <div className="job-detail-title">
        <div className="job-detail-facts">
          <JobStatusBadge status={job.status} />
          {job.providerId ? (
            <span className="job-detail-provider">
              <ProviderGlyph providerId={job.providerId} size={18} />
              {getProviderFacts(job.providerId)?.label ??
                job.execution?.providerOptions?.custom?.label ??
                t('inspector.header.providerUnknown')}
            </span>
          ) : null}
          <span>{resolveQueueRecipeLabel(job.recipeId, job.kind)}</span>
          <time dateTime={job.createdAt}>
            {formatDateTime(job.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}
          </time>
        </div>
        <h2 data-tooltip={titlePrompt}>{titlePrompt}</h2>
        <JobAttemptHistory detail={detail} />
      </div>

      <div className="job-detail-actions">
        {onRetryJob && (canRetryStudioJob(job) || canResumeStudioJob(job)) ? (
          <JobRetryButton
            job={job}
            variant="default"
            size="default"
            onClick={() => onRetryJob(job.id, job.attempt)}
          />
        ) : null}
        {onOpenInLibrary && hasOutput ? (
          <Button variant="secondary" type="button" onClick={() => onOpenInLibrary(job)}>
            <MediaImage aria-hidden="true" />
            {t('inspector.header.openInLibrary')}
          </Button>
        ) : null}
        {onRetryFailedBatch && job.batchId && job.status === 'failed' ? (
          <Button
            variant="secondary"
            type="button"
            disabled={retryingBatch}
            onClick={() => onRetryFailedBatch(job.batchId!)}
          >
            {retryingBatch ? t('jobs.group.retryingBatch') : t('inspector.header.retryBatch')}
          </Button>
        ) : null}
        {canMarkStudioJobFailed(job) ? (
          <MarkJobFailedAction jobId={job.id} prompt={titlePrompt} />
        ) : null}
        {onCancelJob && isActive ? (
          <JobCancelButton
            job={job}
            variant="secondary"
            size="default"
            onClick={() => onCancelJob(job.id)}
          />
        ) : null}
        {onClearSelectedJob ? (
          <Button variant="ghost" type="button" onClick={onClearSelectedJob}>
            {t('inspector.header.clearSelection')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function executionFacts(detail: JobDetailResponse, t: Translate) {
  const remoteExecution = detail.job.remoteExecution;
  const reportedImageModel =
    remoteExecution?.providerId === 'chatgpt' ? remoteExecution.reportedImageModel : null;
  const googleOptions = detail.job.execution?.providerOptions?.google;
  const googleInteractionId =
    remoteExecution?.providerId === 'google' ? remoteExecution.interactionId : null;
  const rawModel = detail.job.execution?.model || 'default';
  const displayModel =
    detail.job.providerId === 'google' && isGoogleImageModel(rawModel)
      ? `${getGoogleImageModelOption(rawModel).displayName} (${rawModel})`
      : detail.job.providerId === 'antigravity' && rawModel !== 'default'
        ? `${formatAntigravityModelLabel(rawModel)} (${rawModel})`
        : rawModel === 'default'
          ? t('inspector.exec.default')
          : rawModel;
  return [
    [t('inspector.exec.created'), formatDateTime(detail.job.createdAt)],
    [
      t('inspector.exec.completed'),
      detail.job.completedAt ? formatDateTime(detail.job.completedAt) : '—',
    ],
    [
      detail.job.providerId === 'chatgpt'
        ? t('inspector.exec.textModel')
        : t('inspector.exec.model'),
      displayModel,
    ],
    ...(detail.job.providerId === 'google'
      ? [
          ...(googleOptions?.operation
            ? [
                [
                  t('inspector.exec.operation'),
                  googleOptions.operation === 'upscale'
                    ? t('inspector.exec.upscale')
                    : t('inspector.exec.layeredSvg'),
                ] as const,
              ]
            : []),
          ...(googleOptions?.thinkingLevel
            ? [[t('inspector.exec.thinkingLevel'), googleOptions.thinkingLevel] as const]
            : []),
          ...(googleOptions?.previousInteractionId
            ? [
                [
                  t('inspector.exec.previousInteraction'),
                  googleOptions.previousInteractionId,
                ] as const,
              ]
            : []),
          ...(googleInteractionId
            ? [[t('inspector.exec.interactionId'), googleInteractionId] as const]
            : []),
        ]
      : []),
    ...(detail.job.providerId === 'antigravity' && detail.job.execution?.reasoningEffort
      ? [[t('inspector.exec.reasoningEffort'), detail.job.execution.reasoningEffort] as const]
      : []),
    ...(detail.job.providerId === 'chatgpt'
      ? [
          [
            t('inspector.exec.requestedImageModel'),
            detail.job.execution?.providerOptions?.chatgpt?.image?.model ??
              detail.job.execution?.providerOptions?.chatgpt?.imageModel ??
              t('inspector.exec.notRecorded'),
          ],
          [
            t('inspector.exec.reportedImageModel'),
            reportedImageModel ?? t('inspector.exec.notReported'),
          ],
        ]
      : []),
    ...(detail.job.providerId === 'codex'
      ? [
          [
            t('inspector.exec.acceptedExecution'),
            describeCodexExecution(detail.job.execution?.providerOptions?.codex),
          ],
          [
            t('inspector.exec.reasoning'),
            detail.job.execution?.reasoningEffort === CODEX_HTTP_REASONING
              ? t('inspector.exec.managedByProvider')
              : detail.job.execution?.reasoningEffort || t('inspector.exec.default'),
          ],
        ]
      : []),
    [
      t('inspector.exec.speed'),
      detail.job.execution?.providerOptions?.codex?.transport === 'subscription_http'
        ? t('inspector.exec.managedByProvider')
        : detail.job.execution?.serviceTier || t('inspector.exec.standard'),
    ],
    [
      t('inspector.exec.tokenSource'),
      detail.metrics.tokenUsage?.source || t('inspector.exec.tokenSourceNone'),
    ],
  ] as const;
}

export const JobInspectorDetail: React.FC<JobInspectorDetailProps> = ({
  detail,
  onClearSelectedJob,
  onRetryJob,
  onCancelJob,
  onRetryFailedBatch,
  retryingBatch,
  onOpenInLibrary,
}) => {
  const { t, language } = useT();
  const [activeTab, setActiveTab] = useState<'outputs' | 'prompt' | 'execution' | 'timeline'>(
    'outputs',
  );
  // The model holds translated labels, so a language change rebuilds it.
  const model = useMemo(
    () =>
      buildJobInspectorDetailModel(detail, {
        assetBaseUrl: getStudioApiBase(),
      }),
    [detail, language],
  );

  const titlePrompt = detail.job.finalPromptUsed || detail.job.originalPrompt;
  const hasReadableAssistantReply = model.timeline.some(
    (item) => item.sourceType === 'transcript' && item.tone === 'message',
  );
  const referenceArtifacts = model.request.referenceArtifacts;
  const primaryOutput = model.outputs[0] ?? null;

  const requestFactMap = new Map(model.request.facts.map((fact) => [fact.label, fact.value]));
  const taskLabel = t('inspector.fact.task');
  const providerLabel = t('inspector.fact.provider');
  const inputAssetsLabel = t('inspector.fact.inputAssets');
  const referenceAssetsLabel = t('inspector.fact.referenceAssets');
  const snapshotItems = [
    [t('inspector.fact.jobId'), detail.job.id],
    [taskLabel, requestFactMap.get(taskLabel) ?? detail.job.kind],
    [providerLabel, requestFactMap.get(providerLabel) ?? detail.job.providerId ?? '—'],
    [inputAssetsLabel, requestFactMap.get(inputAssetsLabel) ?? '0'],
    [
      referenceAssetsLabel,
      requestFactMap.get(referenceAssetsLabel) ?? String(referenceArtifacts.length),
    ],
    [
      t('inspector.fact.promptChars'),
      requestFactMap.get(t('inspector.fact.finalPromptChars')) ?? String(titlePrompt.length),
    ],
    [t('inspector.transcriptPath'), detail.turn?.transcriptPath ?? '—'],
  ] as const;

  const executionItems = executionFacts(detail, t);

  const tabs: Array<{ id: typeof activeTab; label: string; count?: number }> = [
    { id: 'outputs', label: t('inspector.tab.outputs'), count: model.outputs.length },
    { id: 'prompt', label: t('inspector.tab.prompt'), count: referenceArtifacts.length },
    { id: 'execution', label: t('inspector.tab.execution') },
    { id: 'timeline', label: t('inspector.tab.timeline'), count: model.timeline.length },
  ];

  return (
    <section className="job-detail overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)]">
      <JobInspectorHeader
        detail={detail}
        onClearSelectedJob={onClearSelectedJob}
        onRetryJob={onRetryJob}
        onCancelJob={onCancelJob}
        onRetryFailedBatch={onRetryFailedBatch}
        retryingBatch={retryingBatch}
        onOpenInLibrary={onOpenInLibrary}
      />

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          const next = tabs.find((tab) => tab.id === value);
          if (next) setActiveTab(next.id);
        }}
      >
        <div className="border-b border-[color:var(--wb-line)] px-5 py-2 sm:px-6">
          <TabsList
            aria-label={t('inspector.tabsLabel')}
            data-tooltip-off=""
            size="sm"
            className="flex-wrap"
          >
            {tabs.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id} trailing={tab.count}>
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent
          key={activeTab}
          value={activeTab}
          data-inspector-tab={activeTab}
          className="space-y-5 rounded-none p-5 focus-visible:-outline-offset-(--focus-ring-width) sm:p-6"
        >
          {activeTab === 'outputs' ? (
            <>
              <JobStatusBanner
                detail={detail}
                hasReadableAssistantReply={hasReadableAssistantReply}
              />
              <JobOutputPreview detail={detail} primaryOutput={primaryOutput} />
              {model.outputs.length > 1 ? (
                <OutputPreviewStrip
                  title={t('inspector.output.all', { count: model.outputs.length })}
                  emptyMessage={t('inspector.output.noMore')}
                  artifacts={model.outputs}
                />
              ) : null}
            </>
          ) : null}

          {activeTab === 'prompt' ? (
            <div className="space-y-4">
              <section className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] overflow-hidden">
                <div className="flex items-center gap-2 border-b border-[color:var(--wb-line)] px-4 py-3 text-xs font-semibold tracking-normal text-[color:var(--wb-ink)]">
                  <FileText width={14} height={14} className="text-accent-ink" />
                  <span>{t('inspector.prompt.used')}</span>
                </div>
                <div className="p-4">
                  {model.prompt.blocks.length > 0 ? (
                    <p className="whitespace-pre-wrap text-sm leading-7 text-[color:var(--wb-ink)]">
                      “{model.prompt.blocks.map((block) => block.text).join('\n\n')}”
                    </p>
                  ) : (
                    <p className="text-sm text-[color:var(--wb-muted)]">
                      {t('inspector.prompt.none')}
                    </p>
                  )}
                </div>
              </section>
              <JobReferencePreview detail={detail} referenceArtifacts={referenceArtifacts} />
            </div>
          ) : null}

          {activeTab === 'execution' ? (
            <div className="grid gap-4 xl:grid-cols-3">
              <FactCard
                title={t('inspector.runtime.title')}
                hint={t('inspector.runtime.hint')}
                icon={<Clock3 aria-hidden="true" />}
                rows={runtimeFacts(detail.metrics, t)}
              />
              <FactCard
                title={t('inspector.exec.title')}
                icon={<BrainCircuit aria-hidden="true" />}
                rows={executionItems}
              />
              <FactCard
                title={t('inspector.snapshot.title')}
                icon={<Layers3 aria-hidden="true" />}
                rows={snapshotItems}
              />
            </div>
          ) : null}

          {activeTab === 'timeline' ? (
            <div className="space-y-3">
              {model.timeline.length > 0 ? (
                model.timeline.map((item) => <TimelineItemCard key={item.id} item={item} />)
              ) : (
                <EmptyState
                  size="compact"
                  className="rounded-[var(--wb-radius)]"
                  title={t('inspector.timeline.empty')}
                />
              )}
            </div>
          ) : null}
        </TabsContent>
      </Tabs>
    </section>
  );
};
