import { describe, expect, it } from 'vitest';
import { VisualAnalysisRuntime } from './analysisRuntime';

describe('visual Effect runtime', () => {
  it('waits for native cancellation cleanup and preserves provider failures', async () => {
    let start!: () => void;
    const started = new Promise<void>((resolve) => {
      start = resolve;
    });
    let cancelled!: () => void;
    const cancellation = new Promise<void>((resolve) => {
      cancelled = resolve;
    });
    let finish!: () => void;
    const cleanup = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const failure = new Error('provider unavailable');
    const runtime = new VisualAnalysisRuntime({
      inspect: async ({ signal }) => {
        signal.addEventListener('abort', cancelled, { once: true });
        start();
        await cleanup;
        return [];
      },
      analyze: async () => {
        throw failure;
      },
    });
    try {
      const controller = new AbortController();
      let settled = false;
      const result = runtime.inspect(controller.signal).then(
        () => {
          settled = true;
          return 'published';
        },
        () => {
          settled = true;
          return 'cancelled';
        },
      );
      await started;
      controller.abort();
      await cancellation;
      expect(settled).toBe(false);
      finish();
      expect(await result).toBe('cancelled');
      await expect(runtime.analyze({} as never, new AbortController().signal)).rejects.toBe(
        failure,
      );
    } finally {
      finish();
      await runtime.close();
    }
  });
});
