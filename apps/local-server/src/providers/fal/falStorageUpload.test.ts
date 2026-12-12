import { Effect } from 'effect';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import type { ProviderAssetInputRef } from '../externalProviderInputs';
import { createFalLocalAssetUploader } from './falStorageUpload';

function asset(overrides: Partial<ProviderAssetInputRef>): ProviderAssetInputRef {
  return {
    role: 'input',
    name: 'asset.png',
    catalogId: null,
    localPath: null,
    sourceUrl: null,
    strength: null,
    hasInlineData: false,
    ...overrides,
  };
}

describe('fal storage upload', () => {
  it('uploads a local asset as a typed file and returns the hosted URL', async () => {
    const seenFiles: File[] = [];
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
    onTestFinished(() => clock.mockRestore());
    let live = true;
    let hosted = 'https://v3.fal.media/files/source.png';
    let bytes = new Uint8Array([1, 2, 3]);
    const run = (apiKey = 'fixture-a', apiBase = 'https://example.test') => {
      const uploadLocalAsset = createFalLocalAssetUploader({
        apiKey,
        apiBase,
        readFile: (filePath) => {
          expect(filePath).toBe('D:/inputs/source.png');
          return bytes;
        },
        upload: async (file) => {
          seenFiles.push(file as File);
          return hosted;
        },
        fetch: async (url, init) => {
          expect(url).toBe('https://v3.fal.media/files/source.png');
          expect(init).toMatchObject({ method: 'HEAD', redirect: 'error' });
          expect(init?.headers).toBeUndefined();
          return new Response(null, { status: live ? 200 : 404 });
        },
      });
      return Effect.runPromise(
        Effect.scoped(
          uploadLocalAsset(asset({ name: 'source.png', localPath: 'D:/inputs/source.png' })),
        ),
      );
    };
    const [url, reused] = await Promise.all([run(), run()]);
    expect(reused).toBe(url);

    expect(url).toBe('https://v3.fal.media/files/source.png');
    expect(seenFiles).toHaveLength(1);
    expect(seenFiles[0].name).toBe('source.png');
    expect(seenFiles[0].type).toBe('image/png');
    expect(Array.from(new Uint8Array(await seenFiles[0].arrayBuffer()))).toEqual([1, 2, 3]);
    live = false;
    await run();
    expect(seenFiles).toHaveLength(2);
    live = true;
    clock.mockReturnValue(3_602_000);
    await run();
    await run('fixture-b');
    await run('fixture-a', 'https://other.example.test');
    expect(seenFiles).toHaveLength(5);
    bytes = new Uint8Array([1, 2, 4]);
    hosted += '?signature=fixture';
    await run();
    await run();
    expect(seenFiles).toHaveLength(7);
  });

  it('fails when asked to upload an asset without localPath', async () => {
    const uploadLocalAsset = createFalLocalAssetUploader({
      apiKey: 'secret-fal-value',
      apiBase: 'https://example.test',
      upload: async () => 'https://v3.fal.media/files/source.png',
    });

    await expect(
      Effect.runPromise(Effect.scoped(uploadLocalAsset(asset({ name: 'source.png' })))),
    ).rejects.toThrow('does not have a local path');
  });
});
