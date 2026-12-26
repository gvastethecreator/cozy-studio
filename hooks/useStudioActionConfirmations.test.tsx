/** @vitest-environment jsdom */
import { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useStudioActionConfirmations } from './useStudioActionConfirmations';
import { queryCatalog } from '../services/studio-api/catalog';

vi.mock('../services/studio-api/catalog', () => ({ queryCatalog: vi.fn() }));

function setup(strict = false) {
  const props = {
    addToast: vi.fn(),
    clearWorkspace: vi.fn(),
    onDeleted: vi.fn(),
    deleteWorkspace: vi.fn(),
    resetStudio: vi.fn(),
    emptyTrash: vi.fn(),
  };
  const view = renderHook(() => useStudioActionConfirmations(props), {
    wrapper: strict ? StrictMode : undefined,
  });
  return { props, ...view };
}

const modal = (label: string) => ({
  title: `${label} title`,
  description: `${label} description`,
  confirmLabel: label,
});

describe('useStudioActionConfirmations', () => {
  it('runs a confirmed action once even when confirm fires twice before the close repaints', async () => {
    const { result, unmount } = setup();
    const onConfirm = vi.fn();
    act(() => result.current.requestConfirmation(modal('Sure'), onConfirm));
    await act(async () => {
      void result.current.confirmPendingAction();
      void result.current.confirmPendingAction();
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('fires onCancel once when a newer confirmation replaces an open one in StrictMode', () => {
    const { result, unmount } = setup(true);
    const onCancel = vi.fn();
    act(() => result.current.requestConfirmation(modal('First'), vi.fn(), onCancel));
    act(() => result.current.requestConfirmation(modal('Second'), vi.fn()));
    expect(onCancel).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('asks for the typed word before a reset and names the sign-outs', () => {
    const { props, result, unmount } = setup();
    act(() =>
      result.current.requestResetStudio({
        images: 3,
        workspaces: 2,
        filesInside: 0,
        filesPath: null,
      }),
    );
    expect(result.current.pendingConfirmation).toMatchObject({ confirmWord: 'DELETE' });
    expect(result.current.pendingConfirmation?.details?.at(-1)).toMatch(/ChatGPT.*xAI.*Google/);
    expect(props.resetStudio).not.toHaveBeenCalled();
    unmount();
  });

  it('drops a late clear count when a newer confirmation opened while counting', async () => {
    let releaseCount:
      | ((page: { total: number; images: never[]; hasMore: boolean }) => void)
      | undefined;
    vi.mocked(queryCatalog)
      .mockReset()
      .mockImplementation(
        () =>
          new Promise<{ total: number; images: never[]; hasMore: boolean }>((resolve) => {
            releaseCount = resolve;
          }),
      );
    const { result, unmount } = setup();
    act(() => {
      void result.current.requestClearWorkspace('workspace-a');
    });
    act(() => result.current.requestConfirmation(modal('Newer'), vi.fn()));
    await act(async () => {
      releaseCount?.({ total: 3, images: [], hasMore: false });
      await Promise.resolve();
    });
    expect(result.current.pendingConfirmation?.confirmLabel).toBe('Newer');
    unmount();
  });
});
