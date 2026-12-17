import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_MODELS } from './catalog';
import type { GpuInfo } from './hardware';
import { ENGINE_PID_FILE, EngineRuntime, LocalEngineError, type EngineLaunch } from './runtime';

// A fake llama-server: answers /health (503 while "loading") and checks the per-start API key.
const FAKE_ENGINE = `
const http = require('node:http');
const args = process.argv.slice(2);
const port = Number(args[args.indexOf('--port') + 1]);
const readyAt = Date.now() + 150;
http.createServer((request, response) => {
  if (request.url === '/health') {
    response.writeHead(Date.now() >= readyAt ? 200 : 503);
    return response.end();
  }
  const ok = request.headers.authorization === 'Bearer ' + process.env.LLAMA_API_KEY;
  response.writeHead(ok ? 200 : 401);
  response.end('{}');
}).listen(port, '127.0.0.1');
`;

const FULL_GPU: GpuInfo = { name: 'Test GPU', totalMb: 24_576, usedMb: 500, freeMb: 24_000 };

let dir: string;
let script: string;
let launch: EngineLaunch;
let children: ChildProcess[];
let spawnedArgs: string[][];

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'pw-engine-'));
  script = path.join(dir, 'fake-llama-server.cjs');
  writeFileSync(script, FAKE_ENGINE);
  for (const name of ['llama-server.exe', 'model.gguf', 'mmproj.gguf'])
    writeFileSync(path.join(dir, name), '');
  launch = {
    executable: path.join(dir, 'llama-server.exe'),
    modelPath: path.join(dir, 'model.gguf'),
    mmprojPath: path.join(dir, 'mmproj.gguf'),
    model: LOCAL_MODELS[0]!,
  };
  children = [];
  spawnedArgs = [];
});

afterEach(() => {
  for (const child of children) if (child.exitCode === null) child.kill();
  rmSync(dir, { recursive: true, force: true });
});

function createRuntime(state: { gpu?: GpuInfo; comfyJobs?: number } = {}) {
  return new EngineRuntime({
    stateDir: dir,
    readGpu: async () => state.gpu ?? FULL_GPU,
    freeRamBytes: () => 64 * 1024 ** 3,
    cozyGpuJobs: () => state.comfyJobs ?? 0,
    idleSeconds: () => 600,
    pollMs: 20,
    spawnProcess: (_executable, args, env) => {
      spawnedArgs.push(args);
      const child = spawn(process.execPath, [script, ...args], { env, stdio: 'ignore' });
      children.push(child);
      return child;
    },
    readCommandLine: async () => null,
  });
}

const exited = (child: ChildProcess) =>
  child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve()
    : new Promise<void>((resolve) => child.once('exit', () => resolve()));

describe('EngineRuntime', () => {
  it('starts on demand on loopback with a per-start key and stops with engine.pid cleaned', async () => {
    const runtime = createRuntime();
    expect(runtime.status().state).toBe('stopped');
    expect(spawnedArgs).toHaveLength(0);

    const engine = await runtime.ensure(launch);
    expect(engine.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(engine.mode).toBe('gpu');
    expect(runtime.status().state).toBe('ready');
    expect(spawnedArgs[0]).toEqual(expect.arrayContaining(['--host', '127.0.0.1', '--no-webui']));
    expect(spawnedArgs[0]!.join(' ')).not.toContain(engine.apiKey);
    expect(
      (
        await fetch(`${engine.baseUrl}/v1/models`, {
          headers: { Authorization: `Bearer ${engine.apiKey}` },
        })
      ).status,
    ).toBe(200);
    expect(JSON.parse(readFileSync(path.join(dir, ENGINE_PID_FILE), 'utf8')).pid).toBe(
      children[0]!.pid,
    );

    // A second analysis reuses the running engine.
    const again = await runtime.ensure(launch);
    expect(again.apiKey).toBe(engine.apiKey);
    expect(spawnedArgs).toHaveLength(1);
    runtime.done();
    runtime.done();

    await runtime.close();
    await exited(children[0]!);
    expect(runtime.status().state).toBe('stopped');
    expect(existsSync(path.join(dir, ENGINE_PID_FILE))).toBe(false);
  });

  it('waits while a ComfyUI job runs, and the analysis signal ends the wait', async () => {
    const state = { comfyJobs: 1 };
    const runtime = createRuntime(state);
    const control = new AbortController();
    const waiting = runtime.ensure(launch, { signal: control.signal });
    await expect
      .poll(() => runtime.status())
      .toMatchObject({ state: 'waiting_gpu', waitReason: 'comfy' });
    expect(spawnedArgs).toHaveLength(0);
    control.abort();
    await expect(waiting).rejects.toBeInstanceOf(LocalEngineError);

    const second = runtime.ensure(launch);
    await expect.poll(() => runtime.status().state).toBe('waiting_gpu');
    state.comfyJobs = 0;
    await second;
    expect(runtime.status().state).toBe('ready');
    await runtime.close();
    await exited(children[0]!);
  });

  it('runs with experts on the CPU when asked not to wait for a busy GPU', async () => {
    const runtime = createRuntime({ gpu: { ...FULL_GPU, usedMb: 8_000, freeMb: 16_500 } });
    const engine = await runtime.ensure(launch, { withoutWaiting: true });
    expect(engine.mode).toBe('cpu-experts');
    expect(spawnedArgs[0]).toEqual(expect.arrayContaining(['--n-cpu-moe', '12']));
    await runtime.close();
    await exited(children[0]!);
  });

  it('stops a llama-server left by an earlier run when it matches engine.pid', async () => {
    const leftover = spawn(process.execPath, [script, '--port', '0'], { stdio: 'ignore' });
    children.push(leftover);
    writeFileSync(
      path.join(dir, ENGINE_PID_FILE),
      JSON.stringify({
        pid: leftover.pid,
        executable: launch.executable,
        port: 17999,
        startedAt: '',
      }),
    );
    new EngineRuntime({
      stateDir: dir,
      readGpu: async () => FULL_GPU,
      freeRamBytes: () => 0,
      cozyGpuJobs: () => 0,
      idleSeconds: () => 600,
      readCommandLine: async () => `"${launch.executable}" -m model.gguf --port 17999`,
    });
    await exited(leftover);
    await expect.poll(() => existsSync(path.join(dir, ENGINE_PID_FILE))).toBe(false);
  });

  it('aborts waiting_gpu on stop() and restores sleeping on cancelled wake', async () => {
    const state = { comfyJobs: 1 };
    const runtime = createRuntime(state);
    const waiting = expect(runtime.ensure(launch)).rejects.toMatchObject({ code: 'cancelled' });
    await expect.poll(() => runtime.status().state).toBe('waiting_gpu');
    await runtime.stop();
    await waiting;
    expect(runtime.status().state).toBe('stopped');
    state.comfyJobs = 0;
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(spawnedArgs).toHaveLength(0);

    // Start, let it go idle/sleeping, then cancel a waking GPU wait.
    let idle = 600;
    const sleepRuntime = new EngineRuntime({
      stateDir: dir,
      readGpu: async () => FULL_GPU,
      freeRamBytes: () => 64 * 1024 ** 3,
      cozyGpuJobs: () => state.comfyJobs,
      idleSeconds: () => idle,
      pollMs: 20,
      spawnProcess: (_executable, args, env) => {
        spawnedArgs.push(args);
        const child = spawn(process.execPath, [script, ...args], { env, stdio: 'ignore' });
        children.push(child);
        return child;
      },
      readCommandLine: async () => null,
    });
    await sleepRuntime.ensure(launch);
    sleepRuntime.done();
    idle = 0;
    expect(sleepRuntime.status().state).toBe('sleeping');

    state.comfyJobs = 1;
    const wakeControl = new AbortController();
    const waking = expect(
      sleepRuntime.ensure(launch, { signal: wakeControl.signal }),
    ).rejects.toMatchObject({ code: 'cancelled' });
    await expect.poll(() => sleepRuntime.status().state).toBe('waiting_gpu');
    wakeControl.abort();
    await waking;
    expect(sleepRuntime.status().state).toBe('sleeping');

    await sleepRuntime.close();
    await exited(children[0]!);
  });

  it('resolves stop() and rejects ensure() with cancelled when stopped during loading', async () => {
    const slowScript = path.join(dir, 'slow-llama-server.cjs');
    writeFileSync(
      slowScript,
      `
      const http = require('node:http');
      const args = process.argv.slice(2);
      const port = Number(args[args.indexOf('--port') + 1]);
      http.createServer((req, res) => {
        res.writeHead(req.url === '/health' ? 503 : 200);
        res.end();
      }).listen(port, '127.0.0.1');
      `,
    );
    const runtime = new EngineRuntime({
      stateDir: dir,
      readGpu: async () => FULL_GPU,
      freeRamBytes: () => 64 * 1024 ** 3,
      cozyGpuJobs: () => 0,
      idleSeconds: () => 600,
      pollMs: 20,
      spawnProcess: (_executable, args, env) => {
        spawnedArgs.push(args);
        const child = spawn(process.execPath, [slowScript, ...args], { env, stdio: 'ignore' });
        children.push(child);
        return child;
      },
      readCommandLine: async () => null,
    });
    const ensuring = expect(runtime.ensure(launch)).rejects.toMatchObject({ code: 'cancelled' });
    await expect.poll(() => runtime.status().state).toBe('loading');
    await runtime.stop();
    await ensuring;
    expect(runtime.status().state).toBe('stopped');
    await exited(children[0]!);
  });
});
