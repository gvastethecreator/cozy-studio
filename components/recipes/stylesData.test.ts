import { describe, expect, it, vi } from 'vitest';
import type { StyleRuntimePack } from './styles/runtimeTypes';
import { createStyleRuntimeRegistry } from './stylesData';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createPack(id: string): StyleRuntimePack {
  return { id, name: id, description: id, presets: [] };
}

describe('createStyleRuntimeRegistry', () => {
  it('shares one per-pack load across focused and all-pack callers', async () => {
    const deferred = createDeferred<StyleRuntimePack | null>();
    const loadPack = vi.fn(() => deferred.promise);
    const loadThumbnail = vi.fn(async () => {});
    const registry = createStyleRuntimeRegistry({
      packIds: () => ['fixture-a'],
      loadPack,
      loadThumbnail,
    });

    const focused = registry.loadRuntimePack('fixture-a');
    const all = registry.loadRuntimePacks();
    deferred.resolve(createPack('fixture-a'));

    const [focusedPack, allPacks] = await Promise.all([focused, all]);
    expect(focusedPack).toBe(allPacks[0]);
    expect(loadPack).toHaveBeenCalledTimes(1);
    expect(loadThumbnail).toHaveBeenCalledTimes(1);
    await registry.loadRuntimePack('fixture-a');
    expect(loadPack).toHaveBeenCalledTimes(1);
  });

  it('evicts rejected promises so a later request can retry', async () => {
    const loadPack = vi
      .fn()
      .mockRejectedValueOnce(new Error('load failed'))
      .mockResolvedValueOnce(createPack('fixture-a'));
    const registry = createStyleRuntimeRegistry({
      packIds: () => ['fixture-a'],
      loadPack,
      loadThumbnail: vi.fn(async () => {}),
    });

    await expect(registry.loadRuntimePack('fixture-a')).rejects.toThrow('load failed');
    await expect(registry.loadRuntimePack('fixture-a')).resolves.toMatchObject({ id: 'fixture-a' });
    expect(loadPack).toHaveBeenCalledTimes(2);
  });
});
