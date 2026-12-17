import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDepthModelService } from './depthModel';

let libraryDir: string;

beforeEach(() => {
  libraryDir = mkdtempSync(path.join(tmpdir(), 'depth-model-'));
});

afterEach(() => {
  rmSync(libraryDir, { recursive: true, force: true });
});

async function settle(service: ReturnType<typeof createDepthModelService>) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const status = await service.status();
    if (status.state !== 'downloading') return status;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('download did not settle');
}

describe('depth model download', () => {
  it('refuses a redirect off the Hugging Face CDN and keeps nothing on disk', async () => {
    const requested: string[] = [];
    const service = createDepthModelService({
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
    const service = createDepthModelService({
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

  it('starts one download for a double click and answers Cancel after its cleanup', async () => {
    // A local fake server serves a file that never ends.
    let requests = 0;
    const server = createServer((request, response) => {
      requests += 1;
      response.writeHead(200, { 'content-length': '999999999' });
      const timer = setInterval(() => response.write(Buffer.alloc(64, 1)), 25);
      request.on('close', () => clearInterval(timer));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    const service = createDepthModelService({
      readLibraryDir: () => libraryDir,
      fetchImpl: ((_url: URL, init?: RequestInit) =>
        fetch(`http://127.0.0.1:${port}/model`, init)) as unknown as typeof fetch,
    });
    try {
      const [first, second] = await Promise.all([service.startDownload(), service.startDownload()]);
      expect([first.state, second.state]).toEqual(['downloading', 'downloading']);
      for (let wait = 0; wait < 100 && requests === 0; wait += 1)
        await new Promise((resolve) => setTimeout(resolve, 20));
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(requests).toBe(1);
      const cancelled = await service.cancelDownload();
      expect(cancelled.state).toBe('missing');
      expect(readdirSync(cancelled.folder)).toEqual([]);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
