import { Button } from '@/components/ui/button';
import React, { useMemo, useState } from 'react';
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
  IconClockFilled as Clock3,
  IconEyeFilled as Eye,
  IconFileFilled as FileText,
  IconPhotoFilled as MediaImage,
  IconLayersIntersect as Layers3,
  IconLink as Link2,
  IconMessageCircleFilled as MessageSquare,
  IconRefresh as RotateCcw,
  IconToolFilled as Wrench,
} from '@tabler/icons-react';

import type { Job as StudioJob, JobDetailResponse } from '../packages/shared/src';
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

interface JobInspectorDetailProps {
  detail: JobDetailResponse;
  onClearSelectedJob?: () => void;
  onRetryJob?: (jobId: string) => void;
  onCancelJob?: (jobId: string) => void;
  onRetryFailedBatch?: (batchId: string) => void;
  onOpenInLibrary?: (job: { workspaceId: string }) => void;
}

function toneForStatus(status: StudioJob['status']) {
  switch (status) {
    case 'completed':
      return 'border-[color-mix(in_srgb,var(--wb-success)_20%,transparent)] bg-[color-mix(in_srgb,var(--wb-success)_10%,transparent)] text-[color:var(--wb-success)]';
    case 'cancelled':
      return 'border-[color:var(--wb-border)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] text-[color:var(--wb-ink)]';
    case 'failed':
      return 'border-[color-mix(in_srgb,var(--wb-danger)_20%,transparent)] bg-[color-mix(in_srgb,var(--wb-danger)_10%,transparent)] text-[color:var(--wb-danger)]';
    case 'needs_review':
      return 'border-[color-mix(in_srgb,var(--wb-warning)_20%,transparent)] bg-[color-mix(in_srgb,var(--wb-warning)_10%,transparent)] text-[color:var(--wb-warning)]';
    default:
      return 'border-accent-500/20 bg-accent-500/10 text-accent-ink';
  }
}

function toneForTimeline(item: JobInspectorTimelineItem) {
  if (item.sourceType === 'event') {
    return 'border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] text-[color:var(--wb-ink)]';
  }

  switch (item.tone) {
    case 'reasoning':
      return 'border-fuchsia-500/20 bg-fuchsia-500/10 text-[color:var(--wb-ink)]';
    case 'tool':
      return 'border-cyan-500/20 bg-cyan-500/10 text-[color:var(--wb-ink)]';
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

function formatTimestamp(value: string | null) {
  if (!value) return 'No timestamp';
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
  const title = isFailure ? 'Job failed' : 'Job was cancelled';
  const body = error
    ? error
    : isFailure
      ? 'No error details were recorded. Check the activity timeline for more context.'
      : 'This job was cancelled before it could complete.';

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
            <p className="mt-2 text-[13px] leading-6 text-[color:var(--wb-danger)] [overflow-wrap:anywhere]">
              {body}
            </p>
            {isFailure && canRetryStudioJob(detail.job) ? (
              <p className="mt-2 text-sm leading-snug text-[color:var(--wb-ink)]">
                Retry sends the same request again. If the input needs changing, correct it in
                Create before sending a new job.
              </p>
            ) : null}
            {isFailure && jobErrorNeedsAccount(error) ? (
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
                  Review the provider result
                </h3>
                <p className="mt-2 text-[13px] leading-6 text-[color:var(--wb-warning)]">
                  {readableJobError(detail.job)} Check the activity timeline and the provider
                  runtime for this job.{' '}
                  {canResumeStudioJob(detail.job)
                    ? 'Resume job checks the existing remote execution and imports its output.'
                    : 'Studio cannot read this result again. If no image arrived, mark the job as failed to get Retry.'}
                </p>
                {diagnostic ? <SubscriptionHttpDiagnosticNotice value={diagnostic} /> : null}
              </div>

              {hasReadableAssistantReply ? (
                <div className="rounded-[var(--wb-radius)] border border-[color-mix(in_srgb,var(--wb-warning)_20%,transparent)] bg-[color:var(--wb-well)] px-3 py-2.5 text-[12px] leading-5 text-[color:var(--wb-warning)]">
                  The final assistant response is already captured in the timeline below, so we do
                  not repeat it here.
                </div>
              ) : null}

              {transcriptPath ? (
                <div className="rounded-[var(--wb-radius)] border border-[color-mix(in_srgb,var(--wb-warning)_20%,transparent)] bg-[color:var(--wb-well)] px-3 py-2.5">
                  <p className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-warning)]">
                    Transcript path
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-[color:var(--wb-warning)]  [overflow-wrap:anywhere]">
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
          <strong>Transparency was not returned</strong>
          <p>
            The provider returned an opaque image. Your original result is preserved; no background
            removal was applied.
          </p>
        </section>
      ) : null}
      {sizeNote ? (
        <section role="status" className="studio-warning-notice">
          <strong>Size differs from the request</strong>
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

function SectionCard({
  title,
  eyebrow,
  icon,
  children,
  className,
}: {
  title: string;
  eyebrow?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('space-y-3', className)}>
      <div className="mb-3 flex items-center gap-3">
        {icon ? <span className="text-accent-ink">{icon}</span> : null}
        <div>
          {eyebrow ? (
            <p className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
              {eyebrow}
            </p>
          ) : null}
          <h3 className="text-sm font-semibold text-[color:var(--wb-ink)]">{title}</h3>
        </div>
      </div>
      {children}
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
            className="custom-scrollbar overflow-x-auto rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3 text-[11px] leading-6 text-[color:var(--wb-ink)]"
          >
            {block.text}
          </pre>
        ) : (
          <p
            key={`${block.kind}-${block.text}`}
            className="whitespace-pre-wrap text-[13px] leading-6 text-[color:var(--wb-ink)] [overflow-wrap:anywhere]"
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
        <p className="line-clamp-2 text-[11px] leading-5 text-[color:var(--wb-muted)] [overflow-wrap:anywhere]">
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
          <dd className="mt-1 text-[13px] leading-5 text-[color:var(--wb-ink)] [overflow-wrap:anywhere]">
            {fact.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function TaskMetricSummary({ metrics }: { metrics: JobDetailResponse['metrics'] }) {
  const queuedMs = findTiming(metrics.timings, 'queued');
  const providerMs = findTiming(metrics.timings, 'provider');
  const assetImportMs = findTiming(metrics.timings, 'asset_import');

  return (
    <SectionCard title="Runtime summary" eyebrow="Metrics" icon={<Clock3 width={16} height={16} />}>
      <p className="mb-2 text-xs text-[color:var(--wb-muted)]">
        Attempt {metrics.attempt ?? 'unknown'} ·{' '}
        {metrics.transport ?? 'Execution transport unavailable'}. Stages describe the latest worker
        execution. Elapsed time includes this attempt's queue and interruptions.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3.5">
          <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
            Attempt elapsed
          </div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-[color:var(--wb-ink)]">
            {formatDuration(findTiming(metrics.timings, 'total'))}
          </div>
        </div>
        <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3.5">
          <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
            Tokens spent
          </div>
          <div className="mt-1.5 font-mono text-xl font-semibold text-accent-ink">
            {formatTokenCount(metrics.tokenUsage?.totalTokens)}
          </div>
          <div className="mt-1 text-[11px] text-[color:var(--wb-muted)]">
            in {formatTokenCount(metrics.tokenUsage?.inputTokens)} · out{' '}
            {formatTokenCount(metrics.tokenUsage?.outputTokens)}
          </div>
        </div>
      </div>

      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        {[
          ['Initial queue wait', formatDuration(queuedMs)],
          ['Latest provider execution', formatDuration(providerMs)],
          ['Latest asset import', formatDuration(assetImportMs)],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-3 py-2.5"
          >
            <div className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
              {label}
            </div>
            <div className="mt-1 font-mono text-[13px] font-semibold text-[color:var(--wb-ink)]">
              {value}
            </div>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

function TimelineItemCard({ item }: { item: JobInspectorTimelineItem }) {
  const [isExpanded, setIsExpanded] = React.useState(false);
  const previewText =
    item.blocks[0]?.text ??
    item.facts[0]?.value ??
    (item.rawJson ? 'Structured payload available.' : 'No payload text detected.');

  return (
    <article
      className={cn(
        'rounded-[var(--wb-radius)] border p-3 transition-colors',
        isExpanded ? 'border-[color:var(--wb-line)] bg-white/[0.055]' : toneForTimeline(item),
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
            <h4 className="text-[14px] font-semibold leading-5 text-[color:var(--wb-ink)] [overflow-wrap:anywhere]">
              {item.title}
            </h4>
            <span className="rounded-full border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 py-0.5 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
              {item.sourceType === 'transcript' ? 'Transcript' : 'Event'}
            </span>
            <span className="rounded-full border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 py-0.5 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
              {formatTimestamp(item.timestamp)}
            </span>
          </div>

          <p className="max-w-4xl text-[12px] leading-5 text-[color:var(--wb-muted)] [overflow-wrap:anywhere]">
            {truncateHeadline(previewText, 180)}
          </p>

          <div className="flex flex-wrap items-center gap-2 text-[length:var(--wbp-label)] font-semibold tracking-[0.16em] text-[color:var(--wb-muted)]">
            <span>{item.facts.length} facts</span>
            <span>•</span>
            <span>{item.artifacts.length} refs</span>
            {item.rawJson ? (
              <>
                <span>•</span>
                <span>structured payload</span>
              </>
            ) : null}
          </div>
        </div>

        <div className="mt-1 shrink-0 rounded-full border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2.5 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)] transition-colors hover:border-[color:var(--wb-border)] hover:text-[color:var(--wb-ink)]">
          {isExpanded ? 'Hide' : 'Open'}
        </div>
      </Button>

      {isExpanded ? (
        <div className="mt-3 space-y-3 border-t border-[color:var(--wb-line)] pt-3">
          <RenderTextBlocks blocks={item.blocks} />
          <FactGrid facts={item.facts} />

          {item.artifacts.length > 0 ? (
            <div>
              <div className="mb-2 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                Attachments and outputs
              </div>
              <ArtifactGallery
                artifacts={item.artifacts}
                emptyMessage="No attachments or output references were detected for this step."
              />
            </div>
          ) : null}

          {item.rawJson && item.tone !== 'reasoning' && item.tone !== 'message' ? (
            <details className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3">
              <summary className="cursor-pointer text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                {item.tone === 'tool' ? 'Tool call payload' : 'Event payload'}
              </summary>
              <pre className="custom-scrollbar mt-3 max-h-72 overflow-auto rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3 text-[11px] leading-6 text-[color:var(--wb-ink)]">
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
  const outputName = primaryOutput?.label || 'Returned image';
  const outputMeta = outputMetadata(detail.catalogImages[0]);

  const pending = detail.job.status === 'queued' || detail.job.status === 'running';
  const preview = primaryOutput?.previewSrc || primaryOutput?.href;
  return (
    <section className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] overflow-hidden">
      <div className="flex items-center justify-between border-b border-[color:var(--wb-line)] px-4 py-3">
        <div className="flex items-center gap-2 text-[11px] font-semibold tracking-normal text-[color:var(--wb-ink)]">
          <MediaImage width={14} height={14} className="text-[color:var(--wb-success)]" />
          <span>{pending ? 'Output pending' : 'Returned image'}</span>
        </div>
        <span
          className={cn(
            'rounded-[var(--wb-radius)] border px-2 py-0.5 text-[length:var(--wbp-label)] font-semibold tracking-normal',
            toneForStatus(detail.job.status),
          )}
        >
          {detail.job.status}
        </span>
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
            {pending
              ? 'The image will appear here when the provider returns it.'
              : 'This job returned no image.'}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--wb-line)] px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold tracking-normal text-[color:var(--wb-ink)]">
            {outputName}
          </p>
          <p className="mt-1 text-[11px] text-[color:var(--wb-muted)]">
            {outputMeta.length > 0
              ? outputMeta.join(' · ')
              : pending
                ? 'Details appear when the output arrives'
                : 'No output metadata available'}
          </p>
        </div>
        {primaryOutput?.href ? (
          <a
            href={primaryOutput.href}
            target="_blank"
            rel="noreferrer"
            className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] px-3 py-1.5 text-[length:var(--wbp-label)] font-semibold tracking-[0.16em] text-[color:var(--wb-ink)] transition-colors hover:border-[color:var(--wb-border)] hover:text-[color:var(--wb-ink)]"
          >
            Open image
          </a>
        ) : null}
      </div>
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
  const primaryReference = referenceArtifacts[0] ?? null;
  const additionalReferences = referenceArtifacts.slice(1);
  const referenceSourceSpec =
    detail.job.sourceSpec?.assets.find((asset) => asset.role === 'reference') ?? null;
  if (!primaryReference) return null;
  return (
    <section className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] overflow-hidden">
      <div className="flex items-center gap-2 border-b border-[color:var(--wb-line)] px-4 py-3 text-[11px] font-semibold tracking-normal text-[color:var(--wb-ink)]">
        <Layers3 width={14} height={14} className="text-accent-ink" />
        <span>Reference context</span>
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
            No reference image.
          </div>
        )}
      </div>

      <div className="border-t border-[color:var(--wb-line)] px-4 py-3 space-y-2">
        <p className="truncate text-[11px] font-semibold tracking-normal text-[color:var(--wb-ink)]">
          {primaryReference?.label ?? 'Reference unavailable'}
        </p>
        <div className="flex items-center justify-between text-[11px] text-[color:var(--wb-muted)]">
          <span className="tracking-[0.16em] text-[color:var(--wb-muted)] text-[length:var(--wbp-label)] font-semibold">
            Reference strength
          </span>
          <span className="font-mono text-[color:var(--wb-ink)]">
            {referenceSourceSpec?.strength != null ? referenceSourceSpec.strength.toFixed(2) : '—'}
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]">
          <div
            className="h-full rounded-full bg-accent-400"
            style={{
              width: `${Math.max(0, Math.min(100, (referenceSourceSpec?.strength ?? 0) * 100))}%`,
            }}
          />
        </div>

        {additionalReferences.length > 0 ? (
          <div className="space-y-2 pt-1">
            <p className="text-[length:var(--wbp-label)] font-semibold tracking-[0.16em] text-[color:var(--wb-muted)]">
              More references ({additionalReferences.length})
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
                          N/A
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
  return (
    <>
      {detail.attempts?.length ? (
        <details className="mt-2 text-xs text-[color:var(--wb-muted)]">
          <summary className="cursor-pointer">Previous attempts ({detail.attempts.length})</summary>
          {detail.attempts.map((attempt) => (
            <p key={attempt.attempt} className="mt-1">
              Attempt {attempt.attempt}: {attempt.job.status}
              {attempt.metrics
                ? ` · elapsed ${formatDuration(findTiming(attempt.metrics.timings, 'total'))}`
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
  const [isConfirming, setIsConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    setIsConfirming(false);
    setError(null);
    try {
      // The job.failed event refreshes this inspector, which then offers Retry.
      await markStudioJobFailed(jobId);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Studio could not mark this job.');
    }
  };
  return (
    <>
      <Button
        variant="ghost"
        type="button"
        onClick={() => setIsConfirming(true)}
        className="inline-flex items-center justify-center gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-4 py-2.5 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)] transition-colors hover:border-[color:var(--wb-border)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] cursor-pointer"
      >
        Mark as failed
      </Button>
      {error ? (
        <p role="alert" className="basis-full text-[12px] text-[color:var(--wb-danger)]">
          {error}
        </p>
      ) : null}
      <ConfirmationModal
        isOpen={isConfirming}
        title="Mark this job as failed?"
        description={`“${truncateHeadline(prompt, 90)}” is in Review because Studio could not confirm its result. The provider may already have made the image.`}
        details={[
          'Only do this if no image from this job arrived in the Library.',
          'After this, Retry sends the job again. If the provider did make the image, the retry uses your provider usage a second time.',
        ]}
        confirmLabel="Mark as failed"
        cancelLabel="Keep in Review"
        tone="warning"
        onClose={() => setIsConfirming(false)}
        onConfirm={confirm}
      />
    </>
  );
}

function JobInspectorHeader({
  detail,
  model,
  onClearSelectedJob,
  onRetryJob,
  onCancelJob,
  onRetryFailedBatch,
  onOpenInLibrary,
}: JobInspectorDetailProps & { model: ReturnType<typeof buildJobInspectorDetailModel> }) {
  const titlePrompt = detail.job.finalPromptUsed || detail.job.originalPrompt;
  const isActive = detail.job.status === 'queued' || detail.job.status === 'running';
  return (
    <div className="border-b border-[color:var(--wb-line)] px-5 py-4 sm:px-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'rounded-full border px-2.5 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal',
                toneForStatus(detail.job.status),
              )}
            >
              {detail.job.status.replace(/_/g, ' ')}
            </span>
            <span className="rounded-full border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2.5 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)]">
              {detail.job.kind.replace(/_/g, ' ')}
            </span>
            <span className="rounded-full border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2.5 py-1 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
              {detail.job.providerId ?? 'provider unknown'}
            </span>
          </div>

          <h2 className="max-w-5xl text-[19px] font-semibold leading-tight text-[color:var(--wb-ink)]">
            {truncateHeadline(titlePrompt)}
          </h2>
          <JobAttemptHistory detail={detail} />
          <p className="mt-2 text-xs text-[color:var(--wb-muted)]">
            Accepted execution:{' '}
            {detail.job.execution?.providerOptions?.codex
              ? describeCodexExecution(detail.job.execution.providerOptions.codex)
              : `${detail.job.providerId ?? 'Provider'} · ${isActive ? 'execution details pending' : 'transport not recorded'}`}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {onOpenInLibrary && detail.catalogImages.length > 0 ? (
            <Button
              variant="ghost"
              type="button"
              onClick={() => onOpenInLibrary(detail.job)}
              className="studio-ghost-control inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium"
            >
              <MediaImage width={14} height={14} />
              <span>Open in Library</span>
            </Button>
          ) : null}
          {onCancelJob && isActive ? (
            <Button
              variant="ghost"
              type="button"
              onClick={() => onCancelJob(detail.job.id)}
              className="inline-flex items-center justify-center gap-2 rounded-[var(--wb-radius)] border border-[color-mix(in_srgb,var(--wb-danger)_25%,transparent)] bg-[color-mix(in_srgb,var(--wb-danger)_10%,transparent)] px-3.5 py-2 text-xs font-semibold text-[color:var(--wb-danger)] hover:bg-[color-mix(in_srgb,var(--wb-danger)_20%,transparent)]"
            >
              Cancel job
            </Button>
          ) : null}
          {onRetryJob && (canRetryStudioJob(detail.job) || canResumeStudioJob(detail.job)) ? (
            <Button
              variant="ghost"
              type="button"
              onClick={() => onRetryJob(detail.job.id)}
              className="inline-flex items-center justify-center gap-2 rounded-[var(--wb-radius)] border border-accent-500/25 bg-accent-tint px-3.5 py-2 text-xs font-semibold text-[color:var(--wb-ink)] transition-colors hover:border-accent-400/40"
            >
              <RotateCcw width={14} height={14} />
              <span>{canResumeStudioJob(detail.job) ? 'Resume job' : 'Retry job'}</span>
            </Button>
          ) : null}
          {onRetryFailedBatch && detail.job.batchId && detail.job.status === 'failed' ? (
            <Button
              variant="ghost"
              type="button"
              onClick={() => onRetryFailedBatch(detail.job.batchId!)}
              className="studio-ghost-control px-3 py-2 text-xs font-medium"
            >
              Retry failed in batch
            </Button>
          ) : null}
          {canMarkStudioJobFailed(detail.job) ? (
            <MarkJobFailedAction jobId={detail.job.id} prompt={titlePrompt} />
          ) : null}
          {onClearSelectedJob ? (
            <Button
              variant="ghost"
              type="button"
              onClick={onClearSelectedJob}
              className="studio-ghost-control px-3 py-2 text-xs"
            >
              Clear selection
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function executionFacts(detail: JobDetailResponse) {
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
        : rawModel;
  return [
    ['Created', formatDateTime(detail.job.createdAt)],
    ['Completed', detail.job.completedAt ? formatDateTime(detail.job.completedAt) : '—'],
    [detail.job.providerId === 'chatgpt' ? 'Text model' : 'Model', displayModel],
    ...(detail.job.providerId === 'google'
      ? [
          ...(googleOptions?.operation
            ? [
                [
                  'Operation',
                  googleOptions.operation === 'upscale' ? 'Upscale' : 'Layered SVG',
                ] as const,
              ]
            : []),
          ...(googleOptions?.thinkingLevel
            ? [['Thinking level', googleOptions.thinkingLevel] as const]
            : []),
          ...(googleOptions?.previousInteractionId
            ? [['Previous interaction', googleOptions.previousInteractionId] as const]
            : []),
          ...(googleInteractionId ? [['Interaction ID', googleInteractionId] as const] : []),
        ]
      : []),
    ...(detail.job.providerId === 'antigravity' && detail.job.execution?.reasoningEffort
      ? [['Reasoning effort', detail.job.execution.reasoningEffort] as const]
      : []),
    ...(detail.job.providerId === 'chatgpt'
      ? [
          [
            'Requested image model',
            detail.job.execution?.providerOptions?.chatgpt?.image?.model ??
              detail.job.execution?.providerOptions?.chatgpt?.imageModel ??
              'Not recorded',
          ],
          ['Image model reported by ChatGPT', reportedImageModel ?? 'Not reported'],
        ]
      : []),
    ...(detail.job.providerId === 'codex'
      ? [
          [
            'Accepted execution',
            describeCodexExecution(detail.job.execution?.providerOptions?.codex),
          ],
          [
            'Reasoning',
            detail.job.execution?.reasoningEffort === CODEX_HTTP_REASONING
              ? 'Managed by provider'
              : detail.job.execution?.reasoningEffort || 'default',
          ],
        ]
      : []),
    [
      'Speed',
      detail.job.execution?.providerOptions?.codex?.transport === 'subscription_http'
        ? 'Managed by provider'
        : detail.job.execution?.serviceTier || 'standard',
    ],
    ['Token source', detail.metrics.tokenUsage?.source || 'not reported'],
  ] as const;
}

export const JobInspectorDetail: React.FC<JobInspectorDetailProps> = ({
  detail,
  onClearSelectedJob,
  onRetryJob,
  onCancelJob,
  onRetryFailedBatch,
  onOpenInLibrary,
}) => {
  const [activeTab, setActiveTab] = useState<'outputs' | 'prompt' | 'execution' | 'timeline'>(
    'outputs',
  );
  const model = useMemo(
    () =>
      buildJobInspectorDetailModel(detail, {
        assetBaseUrl: getStudioApiBase(),
      }),
    [detail],
  );

  const titlePrompt = detail.job.finalPromptUsed || detail.job.originalPrompt;
  const hasReadableAssistantReply = model.timeline.some(
    (item) => item.sourceType === 'transcript' && item.tone === 'message',
  );
  const referenceArtifacts = model.request.referenceArtifacts;
  const primaryOutput = model.outputs[0] ?? null;

  const requestFactMap = new Map(model.request.facts.map((fact) => [fact.label, fact.value]));
  const snapshotItems = [
    ['Job ID', detail.job.id],
    ['Task', requestFactMap.get('Task') ?? detail.job.kind],
    ['Provider', requestFactMap.get('Provider') ?? detail.job.providerId ?? '—'],
    ['Input assets', requestFactMap.get('Input assets') ?? '0'],
    [
      'Reference assets',
      requestFactMap.get('Reference assets') ?? String(referenceArtifacts.length),
    ],
    ['Prompt chars', requestFactMap.get('Final prompt chars') ?? String(titlePrompt.length)],
    ['Transcript path', detail.turn?.transcriptPath ?? '—'],
  ] as const;

  const executionItems = executionFacts(detail);

  const tabs: Array<{ id: typeof activeTab; label: string }> = [
    { id: 'outputs', label: `Outputs (${model.outputs.length})` },
    { id: 'prompt', label: `Prompt & Refs (${referenceArtifacts.length})` },
    { id: 'execution', label: 'Execution' },
    { id: 'timeline', label: `Timeline (${model.timeline.length})` },
  ];

  return (
    <section className="overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)]">
      <JobInspectorHeader
        detail={detail}
        model={model}
        onClearSelectedJob={onClearSelectedJob}
        onRetryJob={onRetryJob}
        onCancelJob={onCancelJob}
        onRetryFailedBatch={onRetryFailedBatch}
        onOpenInLibrary={onOpenInLibrary}
      />

      <div
        role="tablist"
        aria-label="Job details"
        className="flex flex-wrap gap-1 border-b border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-5 py-2 sm:px-6"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              'studio-tab min-h-8 px-3 text-xs font-medium',
              activeTab === tab.id && 'is-active',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" className="space-y-5 p-5 sm:p-6">
        {activeTab === 'outputs' ? (
          <>
            <JobStatusBanner
              detail={detail}
              hasReadableAssistantReply={hasReadableAssistantReply}
            />
            <JobOutputPreview detail={detail} primaryOutput={primaryOutput} />
            {model.outputs.length > 1 ? (
              <OutputPreviewStrip
                title={`All outputs (${model.outputs.length})`}
                emptyMessage="No additional outputs."
                artifacts={model.outputs}
              />
            ) : null}
          </>
        ) : null}

        {activeTab === 'prompt' ? (
          <div className="space-y-4">
            <section className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] overflow-hidden">
              <div className="flex items-center gap-2 border-b border-[color:var(--wb-line)] px-4 py-3 text-[11px] font-semibold tracking-normal text-[color:var(--wb-ink)]">
                <FileText width={14} height={14} className="text-accent-ink" />
                <span>Prompt used</span>
              </div>
              <div className="p-4">
                {model.prompt.blocks.length > 0 ? (
                  <p className="whitespace-pre-wrap text-[14px] leading-7 text-[color:var(--wb-ink)]">
                    “{model.prompt.blocks.map((block) => block.text).join('\n\n')}”
                  </p>
                ) : (
                  <p className="text-sm text-[color:var(--wb-muted)]">
                    No prompt text captured for this job.
                  </p>
                )}
              </div>
            </section>
            <JobReferencePreview detail={detail} referenceArtifacts={referenceArtifacts} />
          </div>
        ) : null}

        {activeTab === 'execution' ? (
          <div className="grid gap-4 xl:grid-cols-3">
            <section className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-4">
              <TaskMetricSummary metrics={detail.metrics} />
            </section>

            <section className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-4 space-y-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold tracking-normal text-[color:var(--wb-ink)]">
                <BrainCircuit width={14} height={14} className="text-[color:var(--wb-success)]" />
                <span>Execution facts</span>
              </div>
              <dl className="space-y-2.5">
                {executionItems.map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-3">
                    <dt className="text-[length:var(--wbp-label)] font-semibold tracking-[0.16em] text-[color:var(--wb-muted)]">
                      {label}
                    </dt>
                    <dd className="text-right text-[12px] leading-5 text-[color:var(--wb-ink)] [overflow-wrap:anywhere]">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-4 space-y-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold tracking-normal text-[color:var(--wb-ink)]">
                <Layers3 width={14} height={14} className="text-[color:var(--wb-warning)]" />
                <span>Job snapshot</span>
              </div>
              <dl className="space-y-2.5">
                {snapshotItems.map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-3">
                    <dt className="text-[length:var(--wbp-label)] font-semibold tracking-[0.16em] text-[color:var(--wb-muted)]">
                      {label}
                    </dt>
                    <dd className="text-right text-[12px] leading-5 text-[color:var(--wb-ink)] [overflow-wrap:anywhere]">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
        ) : null}

        {activeTab === 'timeline' ? (
          <div className="space-y-3">
            {model.timeline.length > 0 ? (
              model.timeline.map((item) => <TimelineItemCard key={item.id} item={item} />)
            ) : (
              <div className="rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-4 py-6 text-sm text-[color:var(--wb-muted)]">
                No transcript or event history was recorded for this job.
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
};
