import { afterEach, describe, expect, it, vi } from 'vitest';

import { LIBRARY_WORKER_PREFIX, runLibraryWorker } from './libraryLocationRun';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('runLibraryWorker', () => {
  it('kills the worker child if the parent exits before it settles', async () => {
    const result = { waiting: false, folder: 'D:/library' };
    let resolveExit!: (code: number) => void;
    const exited = new Promise<number>((resolve) => {
      resolveExit = resolve;
    });
    const kill = vi.fn();
    const stdout = (async function* () {
      yield new TextEncoder().encode(`${LIBRARY_WORKER_PREFIX}${JSON.stringify({ result })}\n`);
    })();
    const spawn = vi.fn(() => ({
      pid: 123,
      exitCode: null,
      stdout,
      stderr: null,
      exited,
      kill,
    }));
    vi.stubGlobal('Bun', { spawn });
    const onSpy = vi.spyOn(process, 'on');
    const offSpy = vi.spyOn(process, 'off');

    const running = runLibraryWorker('D:/library', 'start', () => {});
    const exitCall = onSpy.mock.calls.find(([event]) => (event as string) === 'exit');
    const exitListener = exitCall?.[1] as (() => void) | undefined;
    expect(exitListener).toBeTypeOf('function');

    exitListener!();
    expect(kill).toHaveBeenCalledTimes(1);
    resolveExit(0);
    await expect(running).resolves.toEqual(result);
    expect(offSpy).toHaveBeenCalledWith('exit', exitListener);
  });
});
