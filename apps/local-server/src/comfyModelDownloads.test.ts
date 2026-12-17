import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { validateCustomProviderDescriptor } from '../../../packages/shared/src/customProviders';
import type { ComfyInstallCandidate } from '../../../packages/shared/src/outputSources';
import { createComfyModelDownloads } from './comfyModelDownloads';
import { openTestDatabase } from './db/testDatabase';
import { loadCustomProviders, saveCustomProvider } from './providers/custom/customProviderStore';

const good = Buffer.alloc(4096, 1);
const bad = Buffer.alloc(2048, 2);
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const pin = (name: string, bytes: Buffer, sha256 = sha(bytes)) => ({
  name,
  size: bytes.length,
  sha256,
  url: `https://huggingface.co/example/fixture/resolve/main/${name}`,
  license: 'MIT',
  commercial: true,
});

let root = '';
afterEach(async () => {
  loadCustomProviders(null);
  if (root) await rm(root, { recursive: true, force: true });
});

describe('ComfyUI model downloads', () => {
  it('adds verified new files only, never touches a file already there, and drops its own part on a hash mismatch', async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'comfy-models-'));
    const models = path.join(root, 'ComfyUI', 'models');
    await mkdir(path.join(models, 'vae'), { recursive: true });
    // In the folder, but the server does not list it yet: Studio leaves it alone.
    await writeFile(path.join(models, 'vae', 'example-vae.safetensors'), 'user file');
    const workflow = {
      '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'a.safetensors' } },
      '7': { class_type: 'VAELoader', inputs: { vae_name: 'b.safetensors' } },
      '8': { class_type: 'CLIPLoader', inputs: { clip_name: 'c.safetensors' } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: 'a cat', clip: ['4', 1] } },
      '9': { class_type: 'SaveImage', inputs: { images: ['4', 0] } },
    };
    const result = validateCustomProviderDescriptor(
      {
        schemaVersion: 1,
        id: 'custom.fixture-comfy',
        kind: 'comfy-workflow',
        label: 'Fixture Comfy',
        baseUrl: 'http://127.0.0.1:8188',
        auth: { type: 'none' },
        nodeMap: { prompt: '6.text' },
        outputNode: '9',
        modelFiles: [
          {
            ref: '4.ckpt_name',
            directory: 'checkpoints',
            files: [pin('example-good.safetensors', good)],
          },
          { ref: '7.vae_name', directory: 'vae', files: [pin('example-vae.safetensors', good)] },
          {
            ref: '8.clip_name',
            directory: 'text_encoders',
            files: [pin('example-bad.safetensors', bad, 'f'.repeat(64))],
          },
        ],
      },
      { workflow },
    );
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    saveCustomProvider(result.descriptor, '2026-12-11T00:00:00.000Z', openTestDatabase());

    const install = {
      id: 'portable:fixture',
      flavor: 'portable',
      label: 'ComfyUI Portable',
      root,
      outputDir: null,
      inputDir: null,
      modelsDir: models,
      runningUrl: 'http://127.0.0.1:8188',
      portHints: [8188],
      outputSourceId: '',
      status: 'detected',
    } as ComfyInstallCandidate;
    const events: unknown[] = [];
    let slowPort = 0;
    const downloads = createComfyModelDownloads({
      readLibraryDir: () => path.join(root, 'Library'),
      readInstalls: async () => [install],
      publishEvent: (_type, payload) => events.push(payload),
      log: () => undefined,
      // ComfyUI lists no model files yet.
      serverFetch: async (input) =>
        Response.json(
          (input instanceof Request ? input.url : input.toString()).endsWith('/system_stats')
            ? { system: {} }
            : [],
        ),
      isAllowedUrl: (url) => url.hostname === 'huggingface.co',
      fetchImpl: (async (input: URL, init?: RequestInit) => {
        if (slowPort) return fetch(`http://127.0.0.1:${slowPort}${input.pathname}`, init);
        return new Response(input.pathname.endsWith('example-good.safetensors') ? good : bad);
      }) as never,
    });

    const plan = await downloads.plan('custom.fixture-comfy');
    expect(plan.folders).toMatchObject([{ installId: 'portable:fixture', servesProvider: true }]);
    expect(plan.files.map((file) => [file.name, file.state])).toEqual([
      ['example-good.safetensors', 'missing'],
      ['example-vae.safetensors', 'on_disk'],
      ['example-bad.safetensors', 'missing'],
    ]);
    expect(plan.downloadBytes).toBe(good.length + bad.length);

    await downloads.start('custom.fixture-comfy', 'portable:fixture');
    await expect.poll(() => downloads.status()?.state).not.toBe('running');

    expect(downloads.status()).toMatchObject({
      state: 'failed',
      error: { code: 'mismatch', fileName: 'example-bad.safetensors' },
    });
    expect(await readFile(path.join(models, 'checkpoints', 'example-good.safetensors'))).toEqual(
      good,
    );
    expect(await readFile(path.join(models, 'vae', 'example-vae.safetensors'), 'utf8')).toBe(
      'user file',
    );
    // Nothing of the mismatched file stays behind: no file and no partial file.
    // The mismatch leaves nothing behind, not even the folder Studio created for it.
    expect(existsSync(path.join(models, 'text_encoders'))).toBe(false);
    expect(existsSync(path.join(models, 'checkpoints', 'example-good.safetensors.cozy-part'))).toBe(
      false,
    );
    expect(events.at(-1)).toMatchObject({ state: 'failed' });

    // A double click or a second tab starts one download, and Cancel answers only after it
    // removed its own partial file. A local fake server serves a slow file.
    let requests = 0;
    const server = createServer((request, response) => {
      requests += 1;
      response.writeHead(200, { 'content-length': '999999999' });
      const timer = setInterval(() => response.write(bad.subarray(0, 64)), 25);
      request.on('close', () => clearInterval(timer));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    slowPort = (server.address() as { port: number }).port;
    try {
      const results = await Promise.allSettled([
        downloads.start('custom.fixture-comfy', 'portable:fixture'),
        downloads.start('custom.fixture-comfy', 'portable:fixture'),
      ]);
      expect(results.map((entry) => entry.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(results.find((entry) => entry.status === 'rejected')).toMatchObject({
        reason: { code: 'busy' },
      });
      await expect.poll(() => requests).toBe(1);
      const partFile = path.join(models, 'text_encoders', 'example-bad.safetensors.cozy-part');
      await expect.poll(() => existsSync(partFile)).toBe(true);
      const cancelled = await downloads.cancel();
      expect(cancelled?.state).toBe('cancelled');
      expect(existsSync(partFile)).toBe(false);
      expect(requests).toBe(1);

      // A Cancel while the download is still being prepared stops it too.
      const starting = downloads.start('custom.fixture-comfy', 'portable:fixture');
      const stopped = await downloads.cancel();
      await starting;
      expect(stopped?.state).toBe('cancelled');
      expect(downloads.status()?.state).toBe('cancelled');
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
