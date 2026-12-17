import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createExtensionProxyRoutes } from '../proxyRoutes';
import type { ExtensionHost } from '../extensionHost';
import { EngineProcess, stopStaleEngine } from './engine';
import { createExtensionRuntimeManager, recommendedModelId } from './manager';
import { processMark } from '../processMark';

const sha = 'a'.repeat(64);
const file = (fileName: string) => ({
  url: `https://huggingface.co/example/model/resolve/${'0'.repeat(40)}/${fileName}`,
  fileName,
  size: 1024,
  sha256: sha,
});
const catalog = {
  schemaVersion: 1,
  engines: {
    'win32-x64': [
      {
        id: 'engine-a',
        build: 'b1',
        accelerator: 'cpu',
        archive: 'zip',
        executable: 'llama-server.exe',
        license: 'MIT',
        url: 'https://github.com/example/engine/releases/download/b1/engine.zip',
        fileName: 'engine.zip',
        size: 1024,
        sha256: sha,
      },
    ],
  },
  models: [
    {
      id: 'model-a',
      label: 'Model A',
      license: 'Apache-2.0',
      model: file('model-a.gguf'),
      mmproj: file('mmproj-a.gguf'),
      recommended: true,
    },
  ],
};

let root = '';
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

async function setup(options: { files?: unknown } = {}) {
  root = await mkdtemp(path.join(os.tmpdir(), 'runtime-manager-'));
  const extRoot = path.join(root, 'ext');
  await mkdir(path.join(extRoot, 'runtime'), { recursive: true });
  await writeFile(
    path.join(extRoot, 'runtime', 'catalog.json'),
    JSON.stringify(options.files ?? catalog),
  );
  const library = path.join(root, 'Library');
  await mkdir(library, { recursive: true });
  const fetchImpl = vi.fn(
    async (..._args: [URL, RequestInit?]) => new Response('missing', { status: 404 }),
  );
  const manager = createExtensionRuntimeManager({
    defaultFolder: path.join(root, 'ExtensionRuntime'),
    stateDir: path.join(root, 'state'),
    protectedRoots: () => [library],
    gpuJobs: () => 0,
    publishEvent: () => undefined,
    log: () => undefined,
    platform: 'win32-x64',
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  const ext = {
    id: 'example.ext',
    version: '1.0.0',
    root: extRoot,
    catalog: 'runtime/catalog.json',
    kind: options.files ? ('files' as const) : ('llama-server' as const),
  };
  return { manager, ext, library, fetchImpl, root };
}

describe('stale engine cleanup', () => {
  it('stops a left-over engine only while its start time still matches the record', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'studio-engine-'));
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    try {
      const mark = processMark(child.pid!);
      expect(mark).toBeTruthy();
      const pidFile = path.join(dir, 'engine.pid');
      const record = { pid: child.pid, executable: process.execPath };
      // A reused pid has another start time, and a record without one cannot be trusted.
      await writeFile(pidFile, JSON.stringify({ ...record, mark: 'another start' }));
      stopStaleEngine(pidFile);
      await writeFile(pidFile, JSON.stringify(record));
      stopStaleEngine(pidFile);
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(child.exitCode === null && child.signalCode === null).toBe(true);
      const exited = new Promise((resolve) => child.once('exit', resolve));
      await writeFile(pidFile, JSON.stringify({ ...record, mark }));
      stopStaleEngine(pidFile);
      await exited;
    } finally {
      child.kill();
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe('extension runtime manager', () => {
  it('downloads, resumes, serves and removes the files of an engine-less runtime', async () => {
    const bytes = Buffer.from('0123456789abcdef'.repeat(64));
    const fileEntry = {
      url: `https://github.com/example/models/releases/download/model-1/${'weights.bin'}`,
      fileName: 'weights.bin',
      size: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
    const files = {
      schemaVersion: 1,
      models: [{ id: 'model-a', label: 'Model A', license: 'MIT', files: [fileEntry] }],
    };
    const { manager, ext, fetchImpl, root: base } = await setup({ files });
    // An earlier download stopped halfway: Studio resumes from the part file.
    const dir = path.join(base, 'ExtensionRuntime', ext.id, 'models');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'weights.bin.part'), bytes.subarray(0, 400));
    fetchImpl.mockImplementation(async (_url, init) => {
      const range = new Headers(init?.headers).get('range');
      const start = range ? Number(/bytes=(\d+)-/.exec(range)![1]) : 0;
      return new Response(bytes.subarray(start), {
        status: range ? 206 : 200,
        headers: range
          ? { 'content-range': `bytes ${start}-${bytes.length - 1}/${bytes.length}` }
          : {},
      });
    });

    // The owning UI reads files over the host route; no other extension and no other name can.
    const host = {
      runtimeTarget: async (id: string) => {
        if (id !== ext.id) throw new Error('unknown');
        return ext;
      },
    } as unknown as ExtensionHost;
    const routes = createExtensionProxyRoutes(host, manager);
    const get = (id: string, name: string, range?: string) =>
      routes.request(`/${id}/runtime/files/${name}`, range ? { headers: { range } } : {});
    // A partial download is never served, even under its catalog name.
    expect((await get(ext.id, 'weights.bin')).status).toBe(404);

    const idle = await manager.status(ext);
    expect(idle).toMatchObject({ kind: 'files', available: true, engine: null });
    expect(idle.models[0]).toMatchObject({ installed: false, files: ['weights.bin'] });
    expect(await manager.verifiedFile(ext, 'weights.bin')).toBeNull();
    await expect(manager.start(ext)).rejects.toMatchObject({ code: 'runtime_unavailable' });

    await manager.download(ext, 'model-a');
    await vi.waitFor(async () => expect((await manager.status(ext)).job?.state).toBe('done'));
    expect(new Headers(fetchImpl.mock.calls[0]![1]?.headers).get('range')).toBe('bytes=400-');
    expect((await manager.status(ext)).models[0]!.installed).toBe(true);
    const served = await manager.verifiedFile(ext, 'weights.bin');
    expect(served?.size).toBe(bytes.length);
    expect(await readFile(served!.path)).toEqual(bytes);
    // Only catalog names are served.
    expect(await manager.verifiedFile(ext, 'other.bin')).toBeNull();
    const whole = await get(ext.id, 'weights.bin');
    expect(whole.status).toBe(200);
    expect(whole.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await whole.arrayBuffer())).toEqual(bytes);
    const slice = await get(ext.id, 'weights.bin', 'bytes=10-19');
    expect(slice.status).toBe(206);
    expect(slice.headers.get('content-range')).toBe(`bytes 10-19/${bytes.length}`);
    expect(Buffer.from(await slice.arrayBuffer())).toEqual(bytes.subarray(10, 20));
    expect((await get(ext.id, 'weights.bin', `bytes=${bytes.length}-`)).status).toBe(416);
    expect((await get(ext.id, 'other.bin')).status).toBe(404);
    expect((await get('example.other', 'weights.bin')).status).toBe(404);

    await manager.remove(ext, 'model-a');
    expect((await manager.status(ext)).models[0]!.installed).toBe(false);
    expect(await manager.verifiedFile(ext, 'weights.bin')).toBeNull();
    expect(existsSync(path.join(base, 'ExtensionRuntime', ext.id))).toBe(false);
    await manager.shutdown();
  });

  it('starts one download for a double click and answers Cancel after its cleanup', async () => {
    const bytes = Buffer.from('0123456789abcdef'.repeat(64));
    const files = {
      schemaVersion: 1,
      models: [
        {
          id: 'model-a',
          label: 'Model A',
          license: 'MIT',
          files: [
            {
              url: 'https://github.com/example/models/releases/download/model-1/weights.bin',
              fileName: 'weights.bin',
              size: bytes.length,
              sha256: createHash('sha256').update(bytes).digest('hex'),
            },
          ],
        },
      ],
    };
    const { manager, ext, fetchImpl, root: base } = await setup({ files });
    // A local fake server sends the file slowly and never finishes it.
    const server = createServer((request, response) => {
      response.writeHead(200, { 'content-length': '999999999' });
      const timer = setInterval(() => response.write(bytes.subarray(0, 32)), 25);
      request.on('close', () => clearInterval(timer));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;
    fetchImpl.mockImplementation(async (_url, init) => fetch(`http://127.0.0.1:${port}/`, init));
    try {
      const results = await Promise.allSettled([
        manager.download(ext, 'model-a'),
        manager.download(ext, 'model-a'),
      ]);
      expect(results.map((entry) => entry.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(results.find((entry) => entry.status === 'rejected')).toMatchObject({
        reason: { code: 'busy' },
      });
      await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
      const part = path.join(base, 'ExtensionRuntime', ext.id, 'models', 'weights.bin.part');
      await vi.waitFor(() => expect(existsSync(part)).toBe(true));
      const cancelled = await manager.cancel(ext);
      expect(cancelled.job?.state).toBe('cancelled');
      expect(fetchImpl).toHaveBeenCalledTimes(1);

      // A Cancel while the download is still being prepared stops it too.
      const starting = manager.download(ext, 'model-a');
      const stopped = await manager.cancel(ext);
      await starting;
      expect(stopped.job?.state).toBe('cancelled');
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await manager.shutdown();
    }
  });

  it('keeps an agent request waiting until the user confirms it', async () => {
    const { manager, ext, library, fetchImpl } = await setup();

    await expect(
      manager.request(ext, {
        action: 'download',
        modelId: 'model-a',
        folder: path.join(library, 'models'),
      }),
    ).rejects.toMatchObject({ code: 'folder_in_library' });

    const pending = await manager.request(ext, { action: 'download', modelId: 'model-a' });
    expect(pending.request).toMatchObject({ action: 'download', modelId: 'model-a' });
    expect(fetchImpl).not.toHaveBeenCalled();

    await manager.confirmRequest(ext, pending.request!.id);
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalled());
    await manager.shutdown();
  });

  it('recommends a lighter model when the graphics memory is too small', () => {
    const models = [
      { id: 'large', recommended: true, vramMiB: 3900 },
      { id: 'small', vramMiB: 3000 },
    ];
    // No reading yet (engine not downloaded, or a CPU build): the catalog's pick.
    expect(recommendedModelId(models, null)).toBe('large');
    // 3900 MiB plus 2 GB fits a 6 GB card.
    expect(recommendedModelId(models, 6144)).toBe('large');
    expect(recommendedModelId(models, 4096)).toBe('small');
  });

  it('never spawns or marks ready after stop() during waiting_gpu or loading', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'engine-process-'));
    const script = path.join(dir, 'fake-engine.cjs');
    await writeFile(
      script,
      `
      const http = require('node:http');
      const args = process.argv.slice(2);
      const port = Number(args[args.indexOf('--port') + 1]);
      const delay = Number(process.env.FAKE_READY_DELAY_MS || 0);
      const readyAt = Date.now() + delay;
      http.createServer((req, res) => {
        if (req.url === '/health') {
          res.writeHead(Date.now() >= readyAt ? 200 : 503);
          return res.end();
        }
        res.writeHead(200);
        res.end('{}');
      }).listen(port, '127.0.0.1');
      `,
    );
    let gpuJobs = 1;
    let spawns = 0;
    const children: ReturnType<typeof spawn>[] = [];
    const engine = new EngineProcess({
      pidFile: path.join(dir, 'ext.engine.pid'),
      gpuJobs: () => gpuJobs,
      log: () => undefined,
      onChange: () => undefined,
      pollMs: 20,
      spawnProcess: (_exe, args, env) => {
        spawns += 1;
        const child = spawn(process.execPath, [script, ...args], { env, stdio: 'ignore' });
        children.push(child);
        return child;
      },
    });
    const launch = {
      executable: path.join(dir, 'llama-server.exe'),
      modelPath: path.join(dir, 'model.gguf'),
      mmprojPath: path.join(dir, 'mmproj.gguf'),
      modelId: 'model-a',
    };
    try {
      const pending = expect(engine.start(launch)).rejects.toMatchObject({ code: 'cancelled' });
      expect(engine.state).toBe('waiting_gpu');
      expect(engine.modelId).toBe('model-a');

      await engine.stop();
      await pending;
      expect(engine.state).toBe('stopped');
      expect(engine.modelId).toBeNull();

      // Even after the GPU frees up, the stopped model must never spawn.
      gpuJobs = 0;
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(spawns).toBe(0);

      // Stopping during loading kills the process and never transitions to ready.
      process.env.FAKE_READY_DELAY_MS = '5000';
      const loading = expect(engine.start(launch)).rejects.toMatchObject({ code: 'cancelled' });
      await vi.waitFor(() => expect(spawns).toBe(1));
      expect(engine.state).toBe('loading');
      await engine.stop();
      await loading;
      expect(engine.state).toBe('stopped');
      expect(engine.modelId).toBeNull();
    } finally {
      delete process.env.FAKE_READY_DELAY_MS;
      for (const child of children) if (child.exitCode === null) child.kill();
      await rm(dir, { recursive: true, force: true });
    }
  });
});
