/** @vitest-environment jsdom */
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { useGenerationQueueController } from './useGenerationQueueController';

describe('useGenerationQueueController', () => {
  it('opens Queue once when generation starts', () => {
    const setIsQueueOpen = vi.fn();
    const { rerender } = renderHook(
      ({ isGenerating, isQueueOpen }) =>
        useGenerationQueueController({ isGenerating, isQueueOpen, setIsQueueOpen }),
      { initialProps: { isGenerating: false, isQueueOpen: false } },
    );

    rerender({ isGenerating: true, isQueueOpen: false });
    expect(setIsQueueOpen).toHaveBeenCalledOnce();
    expect(setIsQueueOpen).toHaveBeenCalledWith(true);

    rerender({ isGenerating: true, isQueueOpen: true });
    expect(setIsQueueOpen).toHaveBeenCalledOnce();

    // On a narrow screen Activity lies over the page, so it waits for its button.
    vi.stubGlobal('innerWidth', 390);
    rerender({ isGenerating: false, isQueueOpen: false });
    rerender({ isGenerating: true, isQueueOpen: false });
    vi.unstubAllGlobals();
    expect(setIsQueueOpen).toHaveBeenCalledOnce();
  });
});
