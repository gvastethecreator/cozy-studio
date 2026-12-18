/** @vitest-environment jsdom */
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalLibraryGate } from './LocalLibraryGate';

const ensureLibrarySettings = vi.hoisted(() => vi.fn());
vi.mock('../store/settingsStore', () => ({ ensureLibrarySettings }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('LocalLibraryGate', () => {
  it('keeps the opening state when StrictMode discards the first attempt', async () => {
    const releases: Array<() => void> = [];
    ensureLibrarySettings.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releases.push(resolve);
        }),
    );
    const onReady = vi.fn();
    render(
      <StrictMode>
        <LocalLibraryGate onReady={onReady} />
      </StrictMode>,
    );
    expect(ensureLibrarySettings).toHaveBeenCalledTimes(2);

    await act(async () => {
      releases[0]();
      await Promise.resolve();
    });
    expect(screen.getByRole('status').textContent).toMatch(/opening|abriendo/i);
    expect(onReady).not.toHaveBeenCalled();

    await act(async () => {
      releases[1]();
      await Promise.resolve();
    });
    expect(onReady).toHaveBeenCalledTimes(1);
  });
});
