import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createParallaxDepthModelService } from './parallaxDepthModel';

let libraryDir: string;

beforeEach(() => {
  libraryDir = mkdtempSync(path.join(tmpdir(), 'parallax-depth-'));
});

afterEach(() => {
  rmSync(libraryDir, { recursive: true, force: true });
});

async function settle(service: ReturnType<typeof createParallaxDepthModelService>) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const status = await service.status();
    if (status.state !== 'downloading') return status;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('download did not settle');
}

describe('parallax depth model download', () => {
  it('refuses a redirect off the Hugging Face CDN and keeps nothing on disk', async () => {
    const requested: string[] = [];
    const service = createParallaxDepthModelService({
      readLibraryDir: () => libraryDir,
      fetchImpl: (async (url: URL) => {
        requested.push(url.hostname);
        return new Response(null, { status: 302, headers: { location: 'https://evil.example/x' } });
      }) as unknown as typeof fetch,
    });

    await service.startDownload();
    const status = await settle(service);

    expect(requested).toEqual(['huggingface.co']);
    expect(status.state).toBe('failed');
    expect(status.error?.code).toBe('host_not_allowed');
    expect(existsSync(status.folder) ? readdirSync(status.folder) : []).toEqual([]);
  });

  it('deletes a file that does not match the pinned hash and never serves it', async () => {
    const service = createParallaxDepthModelService({
      readLibraryDir: () => libraryDir,
      fetchImpl: (async () =>
        new Response(new Uint8Array(1024).fill(1))) as unknown as typeof fetch,
    });

    await service.startDownload();
    const status = await settle(service);

    expect(status.state).toBe('failed');
    expect(status.error?.code).toBe('mismatch');
    expect(readdirSync(status.folder)).toEqual([]);
    expect(await service.readVerifiedModelPath()).toBeNull();
  });
});
