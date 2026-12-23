/** @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_GENERATION_CONFIG } from '../constants';
import {
  buildEditGenerationConfig,
  getCurrentActiveGenerationRun,
  removeActiveGenerationRun,
  resolveActiveRecipeGenerationConfig,
  resolveGenerationWorkspaceId,
  type ActiveGenerationRun,
  useGenerationPipeline,
} from './useGenerationPipeline';

const runs = vi.hoisted(() => [] as Array<(outcome: unknown) => void>);
vi.mock('../services/localGenerationRun', () => ({
  runLocalGenerationWithLifecycle: ({
    onJobCreated,
  }: {
    onJobCreated: (job: { batchId: string }) => void;
  }) => {
    const batchId = 'batch-' + runs.length;
    return new Promise((resolve) =>
      runs.push((outcome) => {
        onJobCreated({ batchId });
        resolve(outcome);
      }),
    );
  },
}));

describe('resolveGenerationWorkspaceId', () => {
  it('prefers an explicit queued workspace over the current active workspace', () => {
    expect(resolveGenerationWorkspaceId('workspace-new', 'workspace-queued')).toBe(
      'workspace-queued',
    );
  });

  it('falls back to the current active workspace when no override is provided', () => {
    expect(resolveGenerationWorkspaceId('workspace-active')).toBe('workspace-active');
  });
});

describe('resolveActiveRecipeGenerationConfig', () => {
  it('does not silently enqueue a generic job from an active Recipe route', () => {
    const config = resolveActiveRecipeGenerationConfig(
      { ...DEFAULT_GENERATION_CONFIG, prompt: 'a brass robot' },
      'camera',
    );

    expect(config.recipeId).toBe('camera');
  });

  it('keeps Default generation style-free when the styles route is open', () => {
    const config = resolveActiveRecipeGenerationConfig(
      { ...DEFAULT_GENERATION_CONFIG, prompt: 'a brass robot', recipeId: null },
      'styles',
    );

    expect(config.recipeId).toBeNull();
  });

  it('preserves an explicit recipe carried by the request', () => {
    const config = resolveActiveRecipeGenerationConfig(
      { ...DEFAULT_GENERATION_CONFIG, recipeId: 'camera' },
      'styles',
    );

    expect(config.recipeId).toBe('camera');
  });
});

describe('buildEditGenerationConfig', () => {
  it('does not carry stale composer attachments into edit jobs', () => {
    const config = buildEditGenerationConfig({
      generationConfig: {
        ...DEFAULT_GENERATION_CONFIG,
        outputBackground: 'transparent',
        googleImageOptions: { operation: 'upscale', thinkingLevel: 'high' },
        attachments: [
          {
            id: 'att-old',
            name: 'stale-ref.png',
            dataUrl: 'data:image/png;base64,AAAA',
            strength: 0.2,
          },
        ],
      },
      original: {
        id: 'img-1',
        name: 'base.png',
        dataUrl: 'data:image/png;base64,BBBB',
        strength: 1,
      },
      mask: 'data:image/png;base64,MASK',
      prompt: '  keep the face and change only the jacket  ',
    });

    expect(config.prompt).toBe('keep the face and change only the jacket');
    expect(config.outputBackground).toBe('transparent');
    expect(config.googleImageOptions).toEqual({ thinkingLevel: 'high' });
    expect(config.attachments).toHaveLength(1);
    expect(config.attachments[0]?.id.startsWith('mask-')).toBe(true);
    expect(config.attachments[0]?.dataUrl).toBe('data:image/png;base64,MASK');
  });
});

describe('active generation run projection', () => {
  const createRun = (id: number, prompt: string): ActiveGenerationRun => ({
    id,
    config: { ...DEFAULT_GENERATION_CONFIG, prompt },
    startedAt: id * 100,
    jobIds: [],
    batchId: null,
    workspaceId: 'default',
  });

  it('keeps the newest active run visible when an older run finishes first', () => {
    const first = createRun(1, 'first');
    const second = createRun(2, 'second');

    expect(
      getCurrentActiveGenerationRun(removeActiveGenerationRun([first, second], first.id)),
    ).toBe(second);
  });

  it('falls back to the older active run when the newest run finishes first', () => {
    const first = createRun(1, 'first');
    const second = createRun(2, 'second');
    const remaining = removeActiveGenerationRun([first, second], second.id);

    expect(getCurrentActiveGenerationRun(remaining)).toBe(first);
    expect(
      getCurrentActiveGenerationRun(removeActiveGenerationRun(remaining, first.id)),
    ).toBeNull();
  });
});

describe('generation failure ownership', () => {
  it('shows a failure only for the draft and the newest run that it came from', async () => {
    const failed = {
      status: 'failed',
      reason: 'failed',
      message: 'Provider failed',
      durationMs: 1,
    };
    const draft = { ...DEFAULT_GENERATION_CONFIG, prompt: 'first' };
    const { result, rerender } = renderHook(
      ({ generationConfig }) =>
        useGenerationPipeline({
          generationConfig,
          activeWorkspaceId: 'default',
          addToast: vi.fn(),
          log: vi.fn(),
          activeRecipe: null,
          openModal: vi.fn(),
          setIsInteractingWithToolbar: vi.fn(),
        }),
      { initialProps: { generationConfig: draft } },
    );
    const start = (workflowPanel?: string) => {
      let run!: Promise<unknown>;
      act(() => {
        run = result.current.executeGeneration({}, { providerId: 'codex', workflowPanel });
      });
      return run;
    };

    const older = start();
    const newer = start();
    await vi.waitFor(() => expect(runs).toHaveLength(2));
    await act(async () => {
      runs[0]!(failed);
      await older;
    });
    expect(result.current.isGenerating).toBe(true);
    expect(result.current.generationFailure).toBeNull();

    const edited = { ...draft, prompt: 'second' };
    rerender({ generationConfig: edited });
    await act(async () => {
      runs[1]!(failed);
      await newer;
    });
    expect(result.current.generationFailure).toBeNull();
    rerender({ generationConfig: draft });
    expect(result.current.generationFailure).toMatchObject({ message: 'Provider failed' });

    const first = start('lab');
    const latest = start('lab');
    const other = start('view');
    await vi.waitFor(() => expect(runs).toHaveLength(5));
    await act(async () => {
      runs[3]!(failed);
      runs[4]!(failed);
      runs[2]!(failed);
      await Promise.all([first, latest, other]);
    });
    rerender({ generationConfig: edited });
    expect(result.current.panelRuns.lab?.failure?.batchId).toBe('batch-3');
    expect(result.current.panelRuns.view?.failure?.batchId).toBe('batch-4');
    act(() => result.current.dismissPanelFailure('view'));
    expect(result.current.panelRuns.view).toBeUndefined();
    expect(result.current.panelRuns.lab?.failure?.batchId).toBe('batch-3');
    const next = start('lab');
    expect(result.current.panelRuns.lab?.failure).toBeUndefined();
    await vi.waitFor(() => expect(runs).toHaveLength(6));
    await act(async () => {
      runs[5]!({ status: 'cancelled', message: 'Cancelled' });
      await next;
    });
  });
});
