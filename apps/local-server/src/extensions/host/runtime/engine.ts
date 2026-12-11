// One `llama-server` per code extension (ADR 0016 → `ctx.runtime`): Studio starts it from the
// verified engine folder on 127.0.0.1 with a free port and a new API key each start, with a
// scrubbed environment. It frees its memory after idle on its own (`--sleep-idle-seconds`), and
// Studio stops the whole process tree when the extension stops, is turned off or Studio exits.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type {
  ExtensionRuntimeConnection,
  ExtensionRuntimeErrorCode,
  ExtensionRuntimeProcessState,
} from '../../../../../../packages/shared/src/extensionApi/runtime';
import { RuntimeError } from './errors';

export interface EngineLaunch {
  executable: string;
  modelPath: string;
  mmprojPath: string;
  modelId: string;
}

export interface EngineOptions {
  /** `<id>.engine.pid`: lets the next Studio stop an engine a crash left behind. */
  pidFile: string;
  /** Running ComfyUI jobs (read only); the engine never loads next to one. */
  gpuJobs: () => number;
  log: (level: 'info' | 'warn', message: string) => void;
  onChange: () => void;
  idleSeconds?: number;
  gpuWaitMs?: number;
  loadTimeoutMs?: number;
}

const POLL_MS = 2_000;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => (port ? resolve(port) : reject(new Error('no port'))));
    });
  });
}

/** Stops a process and everything it started, on every OS. */
export function killTree(pid: number) {
  if (process.platform === 'win32') {
    spawnSync(
      path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'),
      ['/PID', String(pid), '/T', '/F'],
      { windowsHide: true },
    );
    return;
  }
  try {
    // The engine starts in its own process group: signal the group.
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
}

/** The image name of a live process, or null; enough to tell our engine from a reused pid. */
function processName(pid: number): string | null {
  if (process.platform === 'win32') {
    const result = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    const match = /^"([^"]+)"/.exec(result.stdout ?? '');
    return match?.[1] ?? null;
  }
  const result = spawnSync('ps', ['-o', 'comm=', '-p', String(pid)], { encoding: 'utf8' });
  return result.status === 0 ? path.basename(result.stdout.trim()) || null : null;
}

/** Stops an engine a previous Studio left running after a crash. */
export function stopStaleEngine(pidFile: string) {
  try {
    const record = JSON.parse(readFileSync(pidFile, 'utf8')) as {
      pid?: number;
      executable?: string;
    };
    if (!record.pid || !record.executable) return;
    if (processName(record.pid)?.toLowerCase() === path.basename(record.executable).toLowerCase())
      killTree(record.pid);
  } catch {
    /* no record */
  }
}

export class EngineProcess {
  private child: ChildProcess | null = null;
  private launchKey = '';
  private connection: ExtensionRuntimeConnection | null = null;
  private starting: Promise<ExtensionRuntimeConnection> | null = null;
  private stopping = false;
  state: ExtensionRuntimeProcessState = 'stopped';
  modelId: string | null = null;
  error: ExtensionRuntimeErrorCode | null = null;

  constructor(private readonly options: EngineOptions) {}

  private set(state: ExtensionRuntimeProcessState, error: ExtensionRuntimeErrorCode | null = null) {
    this.state = state;
    this.error = error;
    this.options.onChange();
  }

  async start(launch: EngineLaunch): Promise<ExtensionRuntimeConnection> {
    const key = `${launch.executable}\n${launch.modelPath}\n${launch.mmprojPath}`;
    if (this.starting && this.launchKey === key) return this.starting;
    if (this.connection && this.child && this.launchKey === key && this.state === 'ready')
      return this.connection;
    await this.stop();
    this.launchKey = key;
    this.starting = this.launch(launch).finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private async launch(launch: EngineLaunch): Promise<ExtensionRuntimeConnection> {
    this.modelId = launch.modelId;
    const waitUntil = Date.now() + (this.options.gpuWaitMs ?? 15 * 60_000);
    while (this.options.gpuJobs() > 0) {
      if (this.state !== 'waiting_gpu') this.set('waiting_gpu');
      if (Date.now() > waitUntil) {
        this.set('failed', 'gpu_busy');
        throw new RuntimeError('gpu_busy');
      }
      await Bun.sleep(POLL_MS);
    }
    this.set('loading');
    const port = await freePort();
    const apiKey = randomBytes(24).toString('base64url');
    const engineDir = path.dirname(launch.executable);
    const env: Record<string, string> = {
      PATH: engineDir,
      TEMP: os.tmpdir(),
      TMP: os.tmpdir(),
      TMPDIR: os.tmpdir(),
    };
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
    if (process.platform === 'linux') env.LD_LIBRARY_PATH = engineDir;
    const child = spawn(
      launch.executable,
      [
        '-m',
        launch.modelPath,
        '--mmproj',
        launch.mmprojPath,
        '-ngl',
        '999',
        '-c',
        '8192',
        '-np',
        '1',
        '--host',
        '127.0.0.1',
        '--port',
        String(port),
        '--api-key',
        apiKey,
        '--no-webui',
        '--sleep-idle-seconds',
        String(this.options.idleSeconds ?? 300),
      ],
      {
        cwd: os.tmpdir(),
        env,
        windowsHide: true,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'ignore', 'pipe'],
      },
    );
    this.child = child;
    let tail = '';
    child.stderr?.on('data', (chunk: Buffer) => (tail = (tail + chunk.toString()).slice(-1500)));
    const exited = new Promise<number | null>((resolve) => child.once('exit', resolve));
    void exited.then((code) => {
      if (this.child !== child) return;
      this.child = null;
      this.connection = null;
      // stop() removes the file itself; a second rm of the same path at once can fail on Windows.
      if (this.stopping) return;
      void rm(this.options.pidFile, { force: true }).catch(() => undefined);
      this.options.log(
        'warn',
        `model engine exited with code ${code}: ${tail.split('\n').slice(-3).join(' ')}`,
      );
      this.set('failed', this.state === 'loading' ? 'start_failed' : 'crashed');
    });
    if (child.pid)
      await writeFile(
        this.options.pidFile,
        JSON.stringify({ pid: child.pid, executable: launch.executable, port }),
      ).catch(() => undefined);
    const baseUrl = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + (this.options.loadTimeoutMs ?? 180_000);
    for (;;) {
      if (this.child !== child) throw new RuntimeError('start_failed');
      const healthy = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(2_000) }).then(
        (response) => response.ok,
        () => false,
      );
      if (healthy) break;
      if (Date.now() > deadline) {
        await this.stop();
        this.set('failed', 'start_failed');
        throw new RuntimeError('start_failed', 'load timeout');
      }
      await Bun.sleep(500);
    }
    this.connection = { baseUrl, apiKey, modelId: launch.modelId };
    this.set('ready');
    this.options.log('info', `model engine ready with ${launch.modelId}`);
    return this.connection;
  }

  async stop() {
    const child = this.child;
    this.connection = null;
    if (!child?.pid) {
      if (this.state !== 'failed') this.state = 'stopped';
      return;
    }
    this.stopping = true;
    try {
      const exited = new Promise((resolve) => child.once('exit', resolve));
      killTree(child.pid);
      await Promise.race([exited, Bun.sleep(5_000)]);
    } finally {
      this.child = null;
      this.stopping = false;
      await rm(this.options.pidFile, { force: true }).catch(() => undefined);
      this.set('stopped');
    }
  }
}
