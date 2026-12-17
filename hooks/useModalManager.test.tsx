/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { GeneratedImageWithConfig } from '../types';
import { useModalManager } from './useModalManager';

afterEach(cleanup);

function image(id: string) {
  return { id } as GeneratedImageWithConfig;
}

it('keeps the newly opened carousel selection when an older viewer finishes closing', () => {
  const { result } = renderHook(() => useModalManager());
  act(() => result.current.openModal(image('first')));
  const firstViewer = result.current.openCount;
  act(() => {
    result.current.openModal(image('second'));
    expect(result.current.closeModal(firstViewer)).toBe(false);
  });
  act(() => result.current.setActiveCarouselId('third'));
  expect(result.current.modalImage?.id).toBe('second');
  expect(result.current.activeCarouselId).toBe('third');
  act(() => void result.current.closeModal(result.current.openCount));
  expect(result.current.isModalOpen).toBe(false);
});

it('opens and closes immediately', () => {
  const { result } = renderHook(() => useModalManager());
  act(() => result.current.openModal(image('first')));
  expect(result.current.activeCarouselId).toBe('first');
  act(() => void result.current.closeModal());
  expect(result.current.isModalOpen).toBe(false);
});
