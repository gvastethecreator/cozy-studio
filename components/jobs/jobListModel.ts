import { getActiveRecipeIndicator } from '../../lib/activeRecipeIndicator';
import { getProviderFacts } from '../../packages/shared/src/providerCapabilities';
import { isRegisteredRecipeId } from '../../lib/recipeIds';
import type { ShellActivityJob as StudioJob } from '../../lib/shellActivityJob';
import type { WorkerStatus } from '../../packages/shared/src/workerContracts';
import { formatDate, t } from '../../lib/i18n';

export type JobsSegment = 'active' | 'review' | 'failed' | 'done';

export function formatWaitReason(wait: WorkerStatus['waiting'][number]) {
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

export function getServerStatusColor(status: StudioJob['status']) {
  switch (status) {
    case 'completed':
      return 'text-[color:var(--wb-success)]';
    case 'failed':
      return 'text-[color:var(--wb-danger)]';
    case 'cancelled':
      return 'text-[color:var(--wb-muted)]';
    case 'needs_review':
      return 'text-[color:var(--wb-warning)]';
    default:
      return 'text-accent-ink';
  }
}

export function formatJobStatusLabel(status: StudioJob['status']): string {
  switch (status) {
    case 'queued':
      return t('jobs.status.queued');
    case 'running':
      return t('jobs.status.running');
    case 'needs_review':
      return t('jobs.status.needsReview');
    case 'completed':
      return t('jobs.status.completed');
    case 'failed':
      return t('jobs.status.failed');
    case 'cancelled':
      return t('jobs.status.cancelled');
  }
}

export function toEpochMs(value: string | null | undefined) {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatDurationMs(value: number | null) {
  if (value === null || value < 0) return '—';
  const totalSeconds = Math.floor(value / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes <= 0 ? `${seconds}s` : `${minutes}m ${seconds}s`;
}

export function formatQueueTaskLabel(value: string | null | undefined) {
  if (!value) return 'Task';
  return value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function resolveQueueRecipeLabel(
  recipeId: string | null | undefined,
  fallbackTask?: string | null,
) {
  return (
    getActiveRecipeIndicator(isRegisteredRecipeId(recipeId) ? recipeId : null)?.title ??
    formatQueueTaskLabel(fallbackTask)
  );
}

export function jobTimeLabel(job: StudioJob, nowMs: number, createdAtMs: number | null) {
  if (job.status === 'queued' || job.status === 'running') {
    return formatDurationMs(createdAtMs === null ? null : Math.max(0, nowMs - createdAtMs));
  }
  return formatDate(job.updatedAt, { month: 'short', day: 'numeric' });
}

/**
 * Jobs in one group often share a long opening. Each card then shows only the part after it,
 * so cards in the same batch differ at a glance.
 */
export function splitSharedPromptOpening(prompts: string[]) {
  if (prompts.length < 2) return { opening: '', tails: prompts };
  let shared = prompts[0] ?? '';
  for (const prompt of prompts.slice(1)) {
    let index = 0;
    while (index < shared.length && index < prompt.length && shared[index] === prompt[index]) {
      index += 1;
    }
    shared = shared.slice(0, index);
  }
  const boundary = Math.max(shared.lastIndexOf('. '), shared.lastIndexOf(': '));
  const cut = boundary >= 0 ? boundary + 2 : shared.lastIndexOf(' ') + 1;
  if (cut < 24) return { opening: '', tails: prompts };
  return {
    opening: shared.slice(0, cut).trim(),
    tails: prompts.map((prompt) => prompt.slice(cut).trim() || prompt),
  };
}

export function groupJobsForList(jobs: readonly StudioJob[], groupUngroupedByTask: boolean) {
  return Array.from(
    jobs
      .reduce((groups, job) => {
        const key =
          job.batchId ?? (groupUngroupedByTask ? `task:${job.kind}:${job.recipeId ?? ''}` : job.id);
        const group = groups.get(key) ?? [];
        group.push(job);
        groups.set(key, group);
        return groups;
      }, new Map<string, StudioJob[]>())
      .entries(),
  );
}
