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
  ExtensionRuntimeStatus,
} from '../../../../../../packages/shared/src/extensionApi/runtime';
import { processMark } from '../processMark';
import { engineEnvironment, readGraphicsMemory } from './download';
import { RuntimeError } from './errors';

export interface EngineLaunch {
  executable: string;
  modelPath: string;
  mmprojPath: string;
  cpuExperts?: boolean;
  requiredMiB?: number;
  modelId: string;
}

export interface EngineOptions {
  /** `<id>.engine.pid`: lets the next Studio stop an engine a crash left behind. */
  pidFile: string;
  /** Running ComfyUI jobs (read only); the engine never loads next to one. */
  gpuJobs: () => number;
  readMemory?: typeof readGraphicsMemory;
  log: (level: 'info' | 'warn', message: string) => void;
  onChange: () => void;
  idleSeconds?: number;
  gpuWaitMs?: number;
  loadTimeoutMs?: number;
  pollMs?: number;
  /** Test seam: starts the engine process. */
  spawnProcess?: (executable: string, args: string[], env: Record<string, string>) => ChildProcess;
}

const POLL_MS = 2_000;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new RuntimeError('cancelled'));
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new RuntimeError('cancelled'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function waitForChildExit(child: ChildProcess, timeoutMs = 5_000): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  const ac = new AbortController();
  const exited = new Promise<void>((resolve) => {
    const done = () => {
      ac.abort();
      resolve();
    };
    child.once('exit', done);
    child.once('error', done);
  });
  return Promise.race([exited, sleep(timeoutMs, ac.signal).catch(() => undefined)]);
}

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

/**
 * Stops an engine a previous Studio left running after a crash. The pid alone is not enough: the
 * record also holds the process start time, so a pid another program got later is never stopped.
 */
export function stopStaleEngine(pidFile: string) {
  try {
    const record = JSON.parse(readFileSync(pidFile, 'utf8')) as { pid?: number; mark?: string };
    if (!record.pid || !record.mark) return;
    if (processMark(record.pid) === record.mark) killTree(record.pid);
  } catch {
    /* no record */
  }
}

type EnginePhase =
  | { state: 'stopped' }
  | {
      state: 'waiting_gpu';
      wait: NonNullable<ExtensionRuntimeStatus['process']['wait']>;
      modelId: string;
      launchKey: string;
      abort: AbortController;
      promise: Promise<ExtensionRuntimeConnection>;
    }
  | {
      state: 'loading';
      modelId: string;
      launchKey: string;
      child: ChildProcess | null;
      abort: AbortController;
      promise: Promise<ExtensionRuntimeConnection>;
    }
  | {
      state: 'ready';
      modelId: string;
      launchKey: string;
      child: ChildProcess;
      connection: ExtensionRuntimeConnection;
    }
  | { state: 'stopping'; modelId: string | null; promise: Promise<void> }
  | { state: 'failed'; modelId: string | null; error: ExtensionRuntimeErrorCode };

export class EngineProcess {
  private phase: EnginePhase = { state: 'stopped' };

  constructor(private readonly options: EngineOptions) {}

  get state(): ExtensionRuntimeProcessState {
    return this.phase.state === 'stopping' ? 'stopped' : this.phase.state;
  }

  get wait() {
    return this.phase.state === 'waiting_gpu' ? this.phase.wait : undefined;
  }

  get modelId(): string | null {
    return 'modelId' in this.phase ? this.phase.modelId : null;
  }

  get error(): ExtensionRuntimeErrorCode | null {
    return this.phase.state === 'failed' ? this.phase.error : null;
  }

  private setPhase(phase: EnginePhase) {
    this.phase = phase;
    this.options.onChange();
  }

  async start(launch: EngineLaunch): Promise<ExtensionRuntimeConnection> {
    const key = `${launch.executable}\n${launch.modelPath}\n${launch.mmprojPath}\n${Boolean(launch.cpuExperts)}`;
    while (this.phase.state !== 'stopped' && this.phase.state !== 'failed') {
      if (
        (this.phase.state === 'waiting_gpu' || this.phase.state === 'loading') &&
        this.phase.launchKey === key
      ) {
        return this.phase.promise;
      }
      if (this.phase.state === 'ready' && this.phase.launchKey === key) {
        return this.phase.connection;
      }
      await this.stop();
    }
    const abort = new AbortController();
    const comfy = this.options.gpuJobs() > 0;
    const waitForGpu = comfy || launch.requiredMiB !== undefined;
    const promise = this.launch(launch, key, abort, waitForGpu);
    this.setPhase(
      waitForGpu
        ? {
            state: 'waiting_gpu',
            modelId: launch.modelId,
            launchKey: key,
            abort,
            promise,
            wait: {
              reason: comfy ? 'comfy' : 'vram',
              requiredMiB: launch.requiredMiB ?? null,
              freeMiB: null,
            },
          }
        : {
            state: 'loading',
            modelId: launch.modelId,
            launchKey: key,
            child: null,
            abort,
            promise,
          },
    );
    return promise;
  }

  private async launch(
    launch: EngineLaunch,
    launchKey: string,
    abort: AbortController,
    waitForGpu: boolean,
  ): Promise<ExtensionRuntimeConnection> {
    try {
      if (waitForGpu) {
        const waitUntil = Date.now() + (this.options.gpuWaitMs ?? 15 * 60_000);
        const pollMs = this.options.pollMs ?? POLL_MS;
        while (true) {
          if (abort.signal.aborted) throw new RuntimeError('cancelled');
          const requiredMiB = launch.requiredMiB ?? null;
          const memory =
            requiredMiB && !this.options.gpuJobs()
              ? await (this.options.readMemory ?? readGraphicsMemory)(
                  launch.executable,
                  abort.signal,
                )
              : null;
          if (abort.signal.aborted) throw new RuntimeError('cancelled');
          const comfy = this.options.gpuJobs() > 0;
          const freeMiB = memory?.freeMiB ?? null;
          if (!comfy && (requiredMiB === null || (freeMiB !== null && freeMiB >= requiredMiB)))
            break;
          if (this.phase.state === 'waiting_gpu' && this.phase.abort === abort) {
            const reason = comfy ? 'comfy' : 'vram';
            if (this.phase.wait.freeMiB !== freeMiB || this.phase.wait.reason !== reason)
              this.setPhase({ ...this.phase, wait: { reason, freeMiB, requiredMiB } });
          }
          if (Date.now() > waitUntil) {
            this.setPhase({ state: 'failed', modelId: launch.modelId, error: 'gpu_busy' });
            throw new RuntimeError('gpu_busy');
          }
          await sleep(pollMs, abort.signal);
        }
        if (abort.signal.aborted) throw new RuntimeError('cancelled');
        if (this.phase.state === 'waiting_gpu' && this.phase.abort === abort) {
          this.setPhase({
            state: 'loading',
            modelId: launch.modelId,
            launchKey,
            child: null,
            abort,
            promise: this.phase.promise,
          });
        }
      }
      const port = await freePort();
      if (abort.signal.aborted) throw new RuntimeError('cancelled');
      const apiKey = randomBytes(24).toString('base64url');
      const env = engineEnvironment(launch.executable);
      const args = [
        '-m',
        launch.modelPath,
        '--mmproj',
        launch.mmprojPath,
        ...(launch.cpuExperts ? ['--cpu-moe'] : []),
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
      ];
      const child = this.options.spawnProcess
        ? this.options.spawnProcess(launch.executable, args, env)
        : spawn(launch.executable, args, {
            cwd: os.tmpdir(),
            env,
            windowsHide: true,
            detached: process.platform !== 'win32',
            stdio: ['ignore', 'ignore', 'pipe'],
          });
      if (abort.signal.aborted) {
        if (child.pid) killTree(child.pid);
        throw new RuntimeError('cancelled');
      }
      if (this.phase.state === 'loading' && this.phase.abort === abort) {
        this.setPhase({
          state: 'loading',
          modelId: launch.modelId,
          launchKey,
          child,
          abort,
          promise: this.phase.promise,
        });
      }
      let tail = '';
      child.stderr?.on('data', (chunk: Buffer) => (tail = (tail + chunk.toString()).slice(-1500)));
      const exited = new Promise<number | null>((resolve) => {
        child.once('exit', resolve);
        child.once('error', () => resolve(null));
      });
      void exited.then((code) => {
        const current = this.phase;
        if (current.state === 'stopping' || abort.signal.aborted) return;
        if ((current.state !== 'loading' && current.state !== 'ready') || current.child !== child) {
          return;
        }
        void rm(this.options.pidFile, { force: true }).catch(() => undefined);
        this.options.log(
          'warn',
          `model engine exited with code ${code}: ${tail.split('\n').slice(-3).join(' ')}`,
        );
        this.setPhase({
          state: 'failed',
          modelId: launch.modelId,
          error: current.state === 'loading' ? 'start_failed' : 'crashed',
        });
      });
      // Without a start time the record could not tell this engine from a reused pid; keep none.
      const mark = child.pid ? processMark(child.pid) : null;
      if (child.pid && mark)
        await writeFile(
          this.options.pidFile,
          JSON.stringify({ pid: child.pid, mark, executable: launch.executable, port }),
        ).catch(() => undefined);
      const baseUrl = `http://127.0.0.1:${port}`;
      const deadline = Date.now() + (this.options.loadTimeoutMs ?? 180_000);
      for (;;) {
        if (abort.signal.aborted) throw new RuntimeError('cancelled');
        if (this.phase.state !== 'loading' || this.phase.child !== child) {
          throw new RuntimeError('start_failed');
        }
        const healthy = await fetch(`${baseUrl}/health`, {
          signal: AbortSignal.any([AbortSignal.timeout(2_000), abort.signal]),
        }).then(
          (response) => response.ok,
          () => false,
        );
        if (abort.signal.aborted) throw new RuntimeError('cancelled');
        if (healthy) break;
        if (Date.now() > deadline) {
          if (child.pid) {
            killTree(child.pid);
            await waitForChildExit(child);
          }
          await rm(this.options.pidFile, { force: true }).catch(() => undefined);
          this.setPhase({ state: 'failed', modelId: launch.modelId, error: 'start_failed' });
          throw new RuntimeError('start_failed', 'load timeout');
        }
        await sleep(500, abort.signal);
      }
      if (abort.signal.aborted || this.phase.state !== 'loading' || this.phase.child !== child) {
        throw new RuntimeError('cancelled');
      }
      const connection: ExtensionRuntimeConnection = { baseUrl, apiKey, modelId: launch.modelId };
      this.setPhase({
        state: 'ready',
        modelId: launch.modelId,
        launchKey,
        child,
        connection,
      });
      this.options.log('info', `model engine ready with ${launch.modelId}`);
      return connection;
    } catch (error) {
      if (abort.signal.aborted) throw error;
      if (
        (this.phase.state === 'waiting_gpu' || this.phase.state === 'loading') &&
        this.phase.abort === abort
      ) {
        this.setPhase({
          state: 'failed',
          modelId: launch.modelId,
          error: error instanceof RuntimeError ? error.code : 'start_failed',
        });
      }
      throw error;
    }
  }

  async stop(): Promise<void> {
    if (this.phase.state === 'stopped') return;
    if (this.phase.state === 'failed') {
      this.setPhase({ state: 'stopped' });
      return;
    }
    if (this.phase.state === 'stopping') return this.phase.promise;

    const current = this.phase;
    const child = 'child' in current ? current.child : null;
    if ('abort' in current) current.abort.abort();

    const stopWork = (async () => {
      try {
        if (child?.pid) {
          killTree(child.pid);
          await waitForChildExit(child);
        }
        if ('promise' in current) await current.promise.catch(() => undefined);
      } finally {
        await rm(this.options.pidFile, { force: true }).catch(() => undefined);
        this.setPhase({ state: 'stopped' });
      }
    })();

    this.setPhase({ state: 'stopping', modelId: current.modelId, promise: stopWork });
    return stopWork;
  }
}
