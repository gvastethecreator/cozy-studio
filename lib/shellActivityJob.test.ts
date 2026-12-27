import { LOCAL_REFERENCE_PREFIX } from '../packages/shared/src/libraryArchive';
import { describe, expect, it } from 'vitest';

import { createGenerationTaskSpec, type Job, type JobSummary } from '../packages/shared/src';
import {
  countActiveShellActivityJobs,
  mergeShellActivityJobs,
  toShellActivityJob,
} from './shellActivityJob';

function createJob(overrides: Partial<Job> = {}): Job {
  return {
    id: overrides.id ?? 'job-1',
    workspaceId: overrides.workspaceId ?? 'workspace-1',
    kind: overrides.kind ?? 'image_generate',
    providerId: overrides.providerId ?? 'codex',
    sourceSpec:
      overrides.sourceSpec ??
      createGenerationTaskSpec({
        id: 'spec-1',
        task: 'image_generate',
        providerId: 'codex',
        prompt: 'prompt',
        output: { aspectRatio: '3:2' },
        metadata: { workspaceId: 'workspace-1' },
      }),
    status: overrides.status ?? 'queued',
    execution: overrides.execution ?? null,
    originalPrompt: overrides.originalPrompt ?? 'original prompt',
    expandedPrompt: overrides.expandedPrompt ?? null,
    finalPromptUsed: overrides.finalPromptUsed ?? 'final prompt',
    error: overrides.error ?? null,
    createdAt: overrides.createdAt ?? '2026-06-28T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-06-28T00:00:01.000Z',
    completedAt: overrides.completedAt ?? null,
  };
}

describe('shellActivityJob', () => {
  it('projects full jobs and summaries into compact shell activity jobs', () => {
    const full = toShellActivityJob(
      createJob({ finalPromptUsed: `final prompt${LOCAL_REFERENCE_PREFIX}input.png` }),
      'backend_event',
    );
    const job = createJob();
    const summaryJob: JobSummary = {
      id: job.id,
      kind: job.kind,
      providerId: job.providerId,
      workspaceId: 'workspace-summary',
      recipeId: 'styles',
      aspectRatio: '2:3',
      status: job.status,
      execution: job.execution,
      error: job.error,
      promptPreview: 'summary prompt',
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      completedAt: job.completedAt,
    };
    const summary = toShellActivityJob(summaryJob, 'backend_summary');

    expect(full).toMatchObject({
      promptPreview: 'final prompt',
      workspaceId: 'workspace-1',
      aspectRatio: '3:2',
      source: 'backend_event',
    });
    expect(summary).toMatchObject({
      promptPreview: 'summary prompt',
      workspaceId: 'workspace-summary',
      recipeId: 'styles',
      aspectRatio: '2:3',
      source: 'backend_summary',
    });
  });

  it('merges updates and counts active jobs without sourceSpec detail', () => {
    const queued = toShellActivityJob(createJob({ id: 'job-1', status: 'queued' }));
    const completed = toShellActivityJob(createJob({ id: 'job-2', status: 'completed' }));
    const runningUpdate = toShellActivityJob(
      createJob({
        id: 'job-1',
        status: 'running',
        updatedAt: '2026-06-28T00:00:05.000Z',
      }),
    );

    const merged = mergeShellActivityJobs([queued, completed], runningUpdate);

    expect(merged.map((job) => `${job.id}:${job.status}`)).toEqual([
      'job-1:running',
      'job-2:completed',
    ]);
    expect(countActiveShellActivityJobs(merged)).toBe(1);
  });
});
