/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() => ({ addToast: vi.fn() }));
vi.mock('../../contexts/GlobalContext', () => ({
  useToastUi: () => toast,
}));
const { openConversion } = vi.hoisted(() => ({ openConversion: vi.fn() }));
vi.mock('../../hooks/useTheme', () => ({ useTheme: () => ({ appearance: 'light' }) }));
vi.mock('../../contexts/ImageConversionContext', () => ({
  useImageConversion: () => openConversion,
}));
// Loading and interrupted swaps are covered at the shared presentation hook seam.
vi.mock('../../hooks/useImagePresentation', () => ({
  useImagePresentation: (value: unknown, src: string) => ({ value, src }),
}));

import { MODELS } from '../../constants';
import { RecipeResultPreview } from './RecipeResultPreview';
import { RecipeWorkbenchContext, createWorkflowPromptStore } from './recipeWorkbenchContextState';
import type { Attachment, GeneratedImageWithConfig } from '../../types';
import type { RunProgress } from '../../hooks/useRunProgress';

// Pay Vite's first transform of the lazy menu chain here, so findByRole only waits for the render.
beforeAll(async () => {
  await Promise.all([import('../ImageActionsMenu'), import('../ui/menu')]);
});

afterEach(() => {
  cleanup();
  toast.addToast.mockClear();
  openConversion.mockClear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const IMAGE: GeneratedImageWithConfig = {
  id: 'img-1',
  src: '/library/one.png',
  thumbnail: '/library/one-thumb.png',
  batchId: 'batch-1',
  createdAt: Date.parse('2026-05-26T00:00:00.000Z'),
  config: {
    prompt: 'A lantern',
    attachments: [],
    aspectRatio: '3:4',
    batchCount: 1,
    model: MODELS.CODEX_IMAGEGEN,
    executionModel: 'gpt-5.4-codex',
    executionReasoningEffort: 'medium',
    executionSpeed: 'standard',
    recipeId: 'styles',
  },
};

const IMAGE_TWO: GeneratedImageWithConfig = {
  ...IMAGE,
  id: 'img-2',
  src: '/library/two.png',
  thumbnail: '/library/two-thumb.png',
};

describe('RecipeResultPreview', () => {
  it('loads the original and measures fit separately from one image pixel per CSS pixel', () => {
    vi.useFakeTimers();
    let resize!: () => void;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    render(
      <RecipeResultPreview
        variant="stage"
        images={[{ ...IMAGE, src: IMAGE.thumbnail!, sourceUrl: '/library/original.png' }]}
      />,
    );
    const image = screen.getByRole('img', { name: 'Generated result' });
    const canvas = screen.getByRole('group', { name: 'Image canvas' });
    Object.defineProperties(image, {
      naturalWidth: { configurable: true, value: 2048 },
      naturalHeight: { configurable: true, value: 2048 },
    });
    Object.defineProperties(canvas, {
      clientWidth: { configurable: true, value: 1024 },
      clientHeight: { configurable: true, value: 512 },
    });
    fireEvent.load(image);
    expect(image.getAttribute('src')).toBe('/library/original.png');
    expect(image.style.width).toBe('2048px');
    expect(image.style.height).toBe('2048px');
    expect(image.style.transform).toContain('scale(0.25)');
    expect(screen.getByRole('button', { name: 'Reset zoom to 100%' }).textContent).toBe('25%');
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Reset zoom to 100%' }));
      vi.advanceTimersByTime(500);
    });
    expect(image.style.transform).toContain('scale(1)');
    expect(screen.getByRole('button', { name: 'Reset zoom to 100%' }).textContent).toBe('100%');
    Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 1024 });
    act(resize);
    expect(image.style.transform).toContain('scale(1)');
    expect(screen.getByRole('button', { name: 'Reset zoom to 100%' }).textContent).toBe('100%');
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Fit image' }));
      vi.advanceTimersByTime(500);
    });
    expect(image.style.transform).toContain('scale(0.5)');
    expect(screen.getByRole('button', { name: 'Reset zoom to 100%' }).textContent).toBe('50%');
    Object.defineProperty(canvas, 'clientHeight', { configurable: true, value: 512 });
    act(resize);
    expect(screen.getByRole('button', { name: 'Reset zoom to 100%' }).textContent).toBe('25%');
  });
  it('keeps zoom working after StrictMode cleanup and resets when switching images', () => {
    vi.useFakeTimers();
    render(
      <StrictMode>
        <RecipeResultPreview
          variant="stage"
          images={[IMAGE, IMAGE_TWO]}
          reference={{
            id: 'ref-1',
            name: 'Reference',
            dataUrl: '/library/reference.png',
            strength: 1,
          }}
        />
      </StrictMode>,
    );
    const zoomIn = () =>
      act(() => {
        fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
        vi.advanceTimersByTime(500);
      });
    zoomIn();
    expect(screen.getByRole('img', { name: 'Generated result' }).style.transform).toContain(
      'scale(1.25)',
    );
    fireEvent.click(screen.getByRole('button', { name: 'View result 2' }));
    expect(screen.getByRole('img', { name: 'Generated result' }).style.transform).toContain(
      'scale(1)',
    );
    zoomIn();
    expect(screen.getByRole('img', { name: 'Generated result' }).style.transform).toContain(
      'scale(1.25)',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Compare reference' }));
    expect(screen.getByRole('img', { name: 'Reference image' }).style.transform).toContain(
      'scale(1)',
    );
    zoomIn();
    expect(screen.getByRole('img', { name: 'Reference image' }).style.transform).toContain(
      'scale(1.25)',
    );
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Reset zoom to 100%' }));
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByRole('img', { name: 'Reference image' }).style.transform).toContain(
      'scale(1)',
    );
  });

  it('uses the stage presentation without writing draft state on select', () => {
    const onOpen = vi.fn();
    const run: RunProgress = {
      id: 1,
      batchId: 'batch-1',
      workspaceId: 'workspace-1',
      jobIds: ['job-1', 'job-2'],
      statuses: ['running', 'failed'],
      done: 0,
      failed: 1,
      failureReason: null,
      isActive: true,
      aspectRatio: '1:1',
    };
    render(
      <RecipeResultPreview
        variant="stage"
        images={[IMAGE]}
        onOpen={onOpen}
        isGenerating
        run={run}
      />,
    );

    const preview = screen.getByRole('region', { name: 'Result preview' });
    expect(preview.getAttribute('data-result-variant')).toBe('stage');
    expect(preview.getAttribute('aria-busy')).toBe('true');
    // The canvas keeps a place for each image, until the user picks another one to look at.
    expect(screen.getByRole('group', { name: 'Images being made' }).children).toHaveLength(2);
    expect(screen.queryByRole('group', { name: 'Image canvas' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'View result 1' }));
    expect(screen.getByRole('button', { name: 'View result 1' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByRole('status').textContent).toBe('0 of 2 images');
    expect(onOpen).not.toHaveBeenCalled();
    expect(screen.queryByText('Compare reference')).toBeNull();
    expect(screen.queryByText('Result')).toBeNull();
  });

  it('keeps thumbnail clicks active after dragging the result strip', () => {
    render(<RecipeResultPreview variant="stage" images={[IMAGE, IMAGE_TWO]} onOpen={vi.fn()} />);

    const strip = screen.getByLabelText('Library results');
    Object.defineProperties(strip, {
      clientWidth: { configurable: true, value: 120 },
      scrollWidth: { configurable: true, value: 400 },
      setPointerCapture: { configurable: true, value: vi.fn() },
      hasPointerCapture: { configurable: true, value: vi.fn(() => false) },
    });

    fireEvent.pointerDown(strip, {
      button: 0,
      clientX: 100,
      isPrimary: true,
      pointerId: 1,
      pointerType: 'mouse',
    });
    fireEvent.pointerMove(strip, { clientX: 60, pointerId: 1 });
    fireEvent.pointerUp(strip, { clientX: 60, pointerId: 1 });

    const secondResult = screen.getByRole('button', { name: 'View result 2' });
    fireEvent.pointerDown(secondResult, {
      button: 0,
      clientX: 60,
      isPrimary: true,
      pointerId: 2,
      pointerType: 'mouse',
    });
    fireEvent.pointerUp(secondResult, { clientX: 60, pointerId: 2 });
    fireEvent.click(secondResult);

    expect(secondResult.getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps recipe images in the library stage and exposes canvas actions', () => {
    const onToggleFavorite = vi.fn();
    const onUseAsSource = vi.fn();
    render(
      <RecipeResultPreview
        variant="stage"
        images={[IMAGE, IMAGE_TWO]}
        onOpen={vi.fn()}
        onToggleFavorite={onToggleFavorite}
        onUseAsSource={onUseAsSource}
      />,
    );

    expect(screen.getByRole('button', { name: 'View result 2' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Next result' })).toBeNull();
    const canvas = screen.getByRole('group', { name: 'Image canvas' });
    expect(canvas).toBeTruthy();
    vi.spyOn(canvas as HTMLElement, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 400,
      bottom: 300,
      width: 400,
      height: 300,
      toJSON() {
        return {};
      },
    });
    fireEvent.pointerMove(canvas as HTMLElement, { clientX: 300, clientY: 80 });
    fireEvent.click(screen.getByRole('button', { name: 'Next result' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to favorites' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use as reference' }));
    // The theme gives the first canvas; the browser keeps the one the user picks.
    expect(
      screen.getByRole('region', { name: 'Result preview' }).getAttribute('data-stage-background'),
    ).toBe('light');
    fireEvent.click(screen.getByRole('button', { name: 'Checkered background' }));
    expect(localStorage.getItem('cozy-studio-canvas-background')).toBe('"checkered"');
    expect(screen.getByRole('toolbar', { name: 'Selected result actions' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open result' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zoom out' })).toBeTruthy();
    expect(onToggleFavorite).toHaveBeenCalledWith('img-2');
    expect(onUseAsSource).toHaveBeenCalledWith(expect.objectContaining({ id: 'img-2' }));
    expect(
      screen.getByRole('region', { name: 'Result preview' }).getAttribute('data-stage-background'),
    ).toBe('checkered');
  });

  it('keeps the prompt folded below the stage tools', async () => {
    const reference: Attachment = {
      id: 'ref-1',
      name: 'ref.png',
      dataUrl: '/library/ref.png',
      strength: 1,
    };
    render(<RecipeResultPreview variant="stage" images={[IMAGE]} reference={reference} />);

    expect(screen.getByRole('button', { name: 'Compare reference' })).toBeTruthy();
    const prompt = screen.getByText('A lantern');
    expect(prompt.closest('details')?.open).toBe(false);
    fireEvent.click(screen.getByText('Prompt'));
    expect(prompt.closest('details')?.open).toBe(true);
    expect(screen.getByRole('button', { name: 'Copy image' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download image' })).toBeTruthy();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Download image' }));
    });
    expect(toast.addToast).toHaveBeenCalledWith('Offline', 'error');
    fireEvent.click(screen.getByRole('button', { name: 'Convert or compress image' }));
    expect(openConversion).toHaveBeenCalledWith([IMAGE]);
    fireEvent.click(screen.getByRole('button', { name: 'Compare reference' }));
    expect(screen.queryByRole('button', { name: 'Convert or compress image' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show result' }));
    expect(screen.getByRole('group', { name: 'Canvas background' })).toBeTruthy();
    const toolbar = screen.getByRole('toolbar', { name: 'Selected result actions' });
    expect(toolbar.contains(screen.getByRole('group', { name: 'Canvas background' }))).toBe(true);
    expect(toolbar.contains(screen.getByRole('group', { name: 'Zoom controls' }))).toBe(true);
    expect(screen.getByText('Result')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Previous result' })).toBeNull();
  });
});

it('targets the thumbnail actions independently from the selected result', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const favorite = vi.fn();
  const select = vi.fn();
  const reference = vi.fn();
  render(
    <RecipeWorkbenchContext.Provider
      value={{
        controls: null,
        action: null,
        overlay: null,
        sidePanel: null,
        compare: null,
        setCompare: vi.fn(),
        promptStore: createWorkflowPromptStore(),
        imageActions: {
          workspaceId: 'default',
          onLoadConfig: vi.fn(),
          onRegenerate: vi.fn(),
          onDelete: vi.fn(),
        },
      }}
    >
      <RecipeResultPreview
        variant="stage"
        images={[IMAGE, IMAGE_TWO]}
        selectedId={IMAGE.id}
        onSelectId={select}
        onToggleFavorite={favorite}
        onUseAsSource={reference}
      />
    </RecipeWorkbenchContext.Provider>,
  );
  fireEvent.contextMenu(screen.getByRole('button', { name: 'View result 2' }), {
    clientX: 90,
    clientY: 100,
  });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Add favorite' }));
  expect(favorite).toHaveBeenCalledWith(IMAGE_TWO.id);
  expect(screen.getByRole('button', { name: 'View result 1' }).getAttribute('aria-pressed')).toBe(
    'true',
  );
  fireEvent.contextMenu(screen.getByRole('button', { name: 'View result 2' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Use as reference' }));
  expect(reference).toHaveBeenCalledWith(IMAGE_TWO);
  expect(select).not.toHaveBeenCalled();
});
