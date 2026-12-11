import { getActiveRecipeIndicator } from '../../lib/activeRecipeIndicator';
import { getProviderFacts } from '../../packages/shared/src/providerCapabilities';
import { isRegisteredRecipeId } from '../../lib/recipeIds';
import { extensionWorkflowTitle } from '../../lib/codeExtensionState';
import type { ShellActivityJob as StudioJob } from '../../lib/shellActivityJob';
import type { WorkerStatus } from '../../packages/shared/src/workerContracts';
import { formatDate, formatTime, t, type TranslationKey } from '../../lib/i18n';

export type JobsSegment = 'active' | 'review' | 'failed' | 'done';

export function formatWaitReason(wait: WorkerStatus['waiting'][number]) {
  const provider = getProviderFacts(wait.providerId)?.label ?? wait.providerId;
  switch (wait.reason) {
    case 'provider_capacity':
      return t('jobs.wait.providerCapacity', { provider });
    case 'global_capacity':
      return t('jobs.wait.globalCapacity');
    case 'provider_turn':
      return t('jobs.wait.providerTurn', { provider });
    case 'provider_paused':
      return t('jobs.wait.providerPaused', { provider });
    case 'stopping':
      return t('jobs.wait.stopping');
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

/** A prompt short enough to name a job in a control's accessible name. */
export function jobNameForLabel(prompt: string, maxLength = 60) {
  const text = prompt.replace(/\s+/g, ' ').trim();
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1).trimEnd()}…`;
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

const TASK_LABEL_KEYS: Record<string, TranslationKey> = {
  image_generate: 'jobs.task.image_generate',
  image_edit: 'jobs.task.image_edit',
  style_preset_card: 'jobs.task.style_preset_card',
  sprite_sheet: 'jobs.task.sprite_sheet',
  texture_generate: 'jobs.task.texture_generate',
  dry_run: 'jobs.task.dry_run',
  codex_imagegen: 'jobs.task.codex_imagegen',
};

/** A job kind as the user reads it; unknown kinds keep a readable form of their id. */
export function formatQueueTaskLabel(value: string | null | undefined) {
  if (!value) return t('jobs.task.unknown');
  const key = TASK_LABEL_KEYS[value];
  if (key) return t(key);
  return value.replace(/[_.]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function resolveQueueRecipeLabel(
  recipeId: string | null | undefined,
  fallbackTask?: string | null,
) {
  return (
    getActiveRecipeIndicator(isRegisteredRecipeId(recipeId) ? recipeId : null)?.title ??
    extensionWorkflowTitle(recipeId) ??
    formatQueueTaskLabel(fallbackTask)
  );
}

export function jobTimeLabel(job: StudioJob, nowMs: number, createdAtMs: number | null) {
  if (job.status === 'queued' || job.status === 'running') {
    return formatDurationMs(createdAtMs === null ? null : Math.max(0, nowMs - createdAtMs));
  }
  // Today's jobs show the time, so recent failures can be told apart; older ones show the day.
  const updated = new Date(job.updatedAt);
  return updated.toDateString() === new Date(nowMs).toDateString()
    ? formatTime(updated, { hour: '2-digit', minute: '2-digit' })
    : formatDate(job.updatedAt, { month: 'short', day: 'numeric' });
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
