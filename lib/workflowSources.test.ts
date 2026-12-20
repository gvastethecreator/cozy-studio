import { afterEach, expect, it, vi } from 'vitest';
import type { Job } from '../packages/shared/src/types';
import { runWorkflowSteps, type PreparedStep } from './workflowSteps';
import { reviewedEdit, type EditConfig } from './workflowEdit';
import { workflowPixelScope } from './workflowSources';

afterEach(() => vi.unstubAllGlobals());

it('limits reads to a live selection and rejects a changed workspace before loading bytes', async () => {
  const source = {
    id: 'selected',
    catalogImageId: 'sample',
    dataUrl: '',
    name: 'Test',
    strength: 1,
  };
  const entry = { id: 'sample', workspaceId: 'other', publicUrl: '/library/sample.png' };
  const fetch = vi.fn(async () => Response.json(entry));
  vi.stubGlobal('fetch', fetch);
  let enabled = true;
  const scope = workflowPixelScope(source, undefined, 'here', () => enabled);
  const { input, guide } = scope.pixels;
  expect(guide).toBeUndefined();
  expect(input.id).not.toContain(source.id);
  const revoke = scope.activate();
  await expect(input.read({ maxEdge: 8193 })).rejects.toThrow(TypeError);
  await expect(input.read({ signal: AbortSignal.abort() })).rejects.toMatchObject({
    name: 'AbortError',
  });
  expect(fetch).not.toHaveBeenCalled();
  await expect(input.read()).rejects.toThrow('Source image unavailable');
  expect(fetch).toHaveBeenCalledTimes(1);

  entry.workspaceId = 'here';
  const result = scope.result('approved-job', entry.id);
  expect(result.id).not.toBe(entry.id);
  // Even a real image in this workspace cannot replace the approved job's result.
  await expect(result.read()).rejects.toThrow('Source image unavailable');
  expect(fetch).toHaveBeenCalledTimes(2);
  const pending = input.read();
  revoke();
  await expect(result.read()).rejects.toMatchObject({ name: 'AbortError' });
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  await expect(input.read()).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).toHaveBeenCalledTimes(3);
  const next = workflowPixelScope(source, undefined, 'here', () => enabled);
  expect(next.pixels.input.id).not.toBe(input.id);
  next.activate();
  enabled = false;
  await expect(next.pixels.input.read()).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('keeps completed results and offers only the failed step for a fresh review', async () => {
  const source = { id: 'selected', name: 'input', strength: 1, dataUrl: '' };
  const scope = workflowPixelScope(source, undefined, 'here', () => true);
  const revoke = scope.activate();
  const recipeId = 'example.editor/sketch';
  const steps = ['first', 'second', 'third'].map(
    (id) =>
      ({
        id,
        label: id,
        overrides: {},
        approval: {
          workspaceId: 'here',
          provider: 'dry_run',
          workflow: { recipeId },
          contribution: { prompt: id },
        },
      }) as PreparedStep,
  );
  const requests: string[] = [];
  const retry = vi.fn(async (step: PreparedStep) => ({
    status: 'cancelled' as const,
    stoppedAt: step.id,
    results: [],
  }));
  vi.stubGlobal('fetch', async () => Response.json({ id: 'second', status: 'failed' }));
  const result = await runWorkflowSteps(
    steps,
    scope,
    async (prompt, overrides, options) => {
      const id = prompt!;
      requests.push(id);
      options!.onJobCreated!({
        id,
        recipeId,
        workspaceId: 'here',
        providerId: 'dry_run',
        kind: 'image_edit',
      } as Job);
      if (id === 'second') return { status: 'failed', message: 'Failed' };
      (overrides as EditConfig)[reviewedEdit]!.onResult!(id, 'result');
      return { status: 'completed' };
    },
    () => true,
    async () => true,
    retry,
  );
  expect(requests).toEqual(['first', 'second']);
  expect(result.status).toBe('failed');
  expect(result.results.map((item) => item.id)).toEqual(['first']);
  expect((await result.retry!()).stoppedAt).toBe('second');
  await result.retry!();
  expect(retry).toHaveBeenCalledTimes(1);
  const generate = vi.fn(async () => ({ status: 'completed' as const }));
  let live = true;
  const stopped = await runWorkflowSteps(
    steps,
    scope,
    generate,
    () => live,
    async () => {
      live = false;
      return true;
    },
    retry,
  );
  expect(stopped.status).toBe('cancelled');
  expect(generate).not.toHaveBeenCalled();
  const unknown = await runWorkflowSteps(
    steps,
    scope,
    generate,
    () => true,
    async () => true,
    retry,
  );
  expect(unknown.status).toBe('needs_review');
  expect(unknown.retry).toBeUndefined();
  expect(generate).toHaveBeenCalledTimes(1);
  revoke();
});
