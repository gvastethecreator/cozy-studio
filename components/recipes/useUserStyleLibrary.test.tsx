/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useUserStyleLibrary } from './useUserStyleLibrary';

vi.mock('../../services/studio-api/userStyles', () => ({
  listUserStylePresets: vi.fn(async () => ({ styles: [] })),
}));

afterEach(cleanup);

it('reports whether the editor session really opened', async () => {
  const { result } = renderHook(() =>
    useUserStyleLibrary({
      onReconciled: () => {},
      onSaved: () => {},
      onArchived: () => {},
    }),
  );

  let missingOpened: boolean | undefined;
  await act(async () => {
    missingOpened = await result.current.open({ kind: 'edit', styleId: 'missing-style' });
  });
  expect(missingOpened).toBe(false);
  expect(result.current.session).toBeNull();

  let createOpened: boolean | undefined;
  await act(async () => {
    createOpened = await result.current.open({ kind: 'create' });
  });
  expect(createOpened).toBe(true);
  expect(result.current.session?.mode).toBe('create');
});
