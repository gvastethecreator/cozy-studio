// The `llama-server` process (plan 6.2, 6.4): started by the first local analysis, on 127.0.0.1 with
// a free port and a new API key each start, one model at a time. It sleeps after idle on its own
// (`--sleep-idle-seconds`) and stops on "Release GPU", when the module turns off and at shutdown.
// It never loads while the GPU lacks room and never stops a Cozy job to make room.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import type { LocalModelEntry, LocalModelId } from './catalog';
import { planGpuRoom, ramNeededBytes, runCommand, type EngineMode, type GpuInfo } from './hardware';

export type LocalEngineErrorCode =
  | 'unsupported'
  | 'engine_missing'
  | 'model_missing'
  | 'no_memory'
  | 'start_failed'
  | 'crashed'
  | 'cancelled';

const MESSAGES: Record<LocalEngineErrorCode, string> = {
  unsupported: 'This computer cannot run the local model.',
  engine_missing: 'The local engine is not installed.',
  model_missing: 'No local model is installed.',
  no_memory: 'There is not enough free memory to load the local model.',
  start_failed: 'The local engine did not start.',
  crashed: 'The local engine stopped unexpectedly.',
  cancelled: 'The wait for the local engine was cancelled.',
};

export class LocalEngineError extends Error {
  constructor(readonly code: LocalEngineErrorCode) {
    super(MESSAGES[code]);
    this.name = 'LocalEngineError';
  }
}

export type EngineRuntimeState =
  | 'stopped'
  | 'waiting_gpu'
  | 'loading'
  | 'ready'
  | 'sleeping'
  | 'failed';

export type GpuWaitReason = 'comfy' | 'vram';

export interface EngineRuntimeStatus {
  state: EngineRuntimeState;
  modelId?: LocalModelId;
  mode?: EngineMode;
  waitReason?: GpuWaitReason;
  pid?: number;
  error?: LocalEngineErrorCode;
}

export interface EngineLaunch {
  executable: string;
  modelPath: string;
  mmprojPath: string;
  model: LocalModelEntry;
}

export interface EnsureOptions {
  signal?: AbortSignal;
  /** "Analyze without waiting": run with experts on the CPU instead of waiting for the GPU. */
  withoutWaiting?: boolean;
  onState?: (status: EngineRuntimeStatus) => void;
}

export interface EngineConnection {
  baseUrl: string;
  apiKey: string;
  mode: EngineMode;
}

export interface EngineRuntimeDeps {
  /** Folder of `engine.pid` (the Wizard's data folder). */
  stateDir: string;
  readGpu: () => Promise<GpuInfo | null>;
  freeRamBytes: () => number;
  /** Running Cozy jobs that use the local GPU (ComfyUI), read only. */
  cozyGpuJobs: () => number;
  idleSeconds: () => number;
  onChange?: (status: EngineRuntimeStatus) => void;
  log?: (level: 'info' | 'warn', message: string) => void;
  /** Test seam: starts the process. */
  spawnProcess?: (executable: string, args: string[], env: NodeJS.ProcessEnv) => ChildProcess;
  /** Test seam: the command line of a live process, or null. */
  readCommandLine?: (pid: number) => Promise<string | null>;
  pollMs?: number;
}

export const ENGINE_PID_FILE = 'engine.pid';
const STOP_GRACE_MS = 10_000;

/** The recommended flags of plan 6.3; the port, key and placement flags are added per start. */
export function engineArgs(
  launch: EngineLaunch,
  port: number,
  idleSeconds: number,
  extra: string[],
) {
  return [
    '-m',
    launch.modelPath,
    '--mmproj',
    launch.mmprojPath,
    '-ngl',
    '999',
    '-fa',
    'on',
    '-np',
    '2',
    '-c',
    '49152',
    '-ot',
    'per_layer_token_embd=CPU',
    '--sleep-idle-seconds',
    String(idleSeconds),
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--no-webui',
    ...extra,
  ];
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

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new LocalEngineError('cancelled'));
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new LocalEngineError('cancelled'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

async function defaultCommandLine(pid: number): Promise<string | null> {
  if (process.platform === 'win32') {
    const shell = path.join(
      process.env.SystemRoot ?? 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    );
    const { stdout, code } = await runCommand(
      shell,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `(Get-CimInstance Win32_Process -Filter 'ProcessId=${Math.trunc(pid)}').CommandLine`,
      ],
      15_000,
    );
    return code === 0 && stdout.trim() ? stdout.trim() : null;
  }
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' ').trim() || null;
  } catch {
    const { stdout, code } = await runCommand('ps', ['-o', 'args=', '-p', String(pid)], 5_000);
    return code === 0 && stdout.trim() ? stdout.trim() : null;
  }
}

/** Stops a process and its children; resolves when the stop command has run. */
async function killTree(pid: number): Promise<void> {
  if (process.platform === 'win32') {
    const taskkill = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
    await runCommand(taskkill, ['/PID', String(pid), '/T', '/F'], STOP_GRACE_MS);
    return;
  }
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    /* already gone */
  }
}

interface PidRecord {
  pid: number;
  executable: string;
  port: number;
  startedAt: string;
}

export class EngineRuntime {
  private child: ChildProcess | null = null;
  private exited: Promise<void> = Promise.resolve();
  private launchKey = '';
  private connection: EngineConnection | null = null;
  private starting: Promise<EngineConnection> | null = null;
  private inFlight = 0;
  private lastActivity = 0;
  private stopping = false;
  private activeAbort: AbortController | null = null;
  private stopPromise: Promise<void> | null = null;
  private current: EngineRuntimeStatus = { state: 'stopped' };
  private readonly cleanup: Promise<void>;
  private readonly closed = new AbortController();

  constructor(private readonly deps: EngineRuntimeDeps) {
    // A hard stop of Cozy can leave the model loaded: stop that process before anything else.
    this.cleanup = this.stopStaleProcess().catch(() => undefined);
  }

  status(): EngineRuntimeStatus {
    if (
      this.current.state === 'ready' &&
      this.inFlight === 0 &&
      this.lastActivity > 0 &&
      Date.now() - this.lastActivity >= this.deps.idleSeconds() * 1000
    )
      return { ...this.current, state: 'sleeping' };
    return { ...this.current };
  }

  /** Starts or wakes the engine for `launch` and returns how to reach it. Call `done()` after use. */
  async ensure(launch: EngineLaunch, given: EnsureOptions = {}): Promise<EngineConnection> {
    await this.cleanup;
    const options: EnsureOptions = {
      ...given,
      signal: AbortSignal.any([this.closed.signal, ...(given.signal ? [given.signal] : [])]),
    };
    if (options.signal!.aborted) throw new LocalEngineError('cancelled');
    const key = `${launch.executable}\n${launch.modelPath}\n${launch.mmprojPath}`;
    if (this.starting && this.launchKey === key) return this.hold(await this.starting);
    if (this.connection && this.launchKey === key && this.child) {
      const status = this.status();
      if (status.state === 'ready') return this.hold(this.connection);
      if (status.state === 'sleeping' && this.connection.mode === 'gpu') {
        // Waking takes the VRAM back: check for room the same way a start does.
        const wakeAbort = new AbortController();
        this.activeAbort = wakeAbort;
        const wakeSignal = AbortSignal.any([options.signal!, wakeAbort.signal]);
        try {
          const room = await this.waitForRoom(
            launch.model,
            { ...options, signal: wakeSignal },
            true,
          );
          if (room.mode === 'gpu') return this.hold(this.connection);
        } catch (error) {
          if (this.child && !this.stopping && this.current.state === 'waiting_gpu') {
            this.setStatus({
              state: 'ready',
              modelId: launch.model.id,
              mode: this.connection.mode,
              pid: this.child.pid,
            });
          }
          throw error;
        } finally {
          if (this.activeAbort === wakeAbort) this.activeAbort = null;
        }
      } else if (status.state === 'sleeping') {
        return this.hold(this.connection);
      }
    }
    await this.stop();
    this.launchKey = key;
    this.starting = this.start(launch, options);
    try {
      return this.hold(await this.starting);
    } finally {
      this.starting = null;
    }
  }

  /** The analysis that called `ensure()` finished; the idle clock starts again. */
  done(): void {
    this.inFlight = Math.max(0, this.inFlight - 1);
    this.lastActivity = Date.now();
  }

  /** Module off or shutdown: ends every wait and stops the process. */
  async close(): Promise<void> {
    this.closed.abort();
    await this.cleanup;
    await this.starting?.catch(() => undefined);
    await this.stop();
  }

  private async killChild(child: ChildProcess | null): Promise<void> {
    if (child?.pid) await killTree(child.pid);
    if (child) await Promise.race([this.exited, wait(STOP_GRACE_MS)]);
    if (this.child === child) {
      this.child = null;
      this.connection = null;
    }
    await rm(path.join(this.deps.stateDir, ENGINE_PID_FILE), { force: true }).catch(
      () => undefined,
    );
  }

  /** Stops the process ("Release GPU", module off, shutdown). Files stay where they are. */
  async stop(): Promise<void> {
    if (this.stopPromise) return this.stopPromise;
    this.activeAbort?.abort();
    const child = this.child;
    const pendingStart = this.starting;
    if (!child && !pendingStart) {
      if (this.current.state !== 'stopped') this.setStatus({ state: 'stopped' });
      return;
    }
    this.stopping = true;
    this.stopPromise = (async () => {
      try {
        await this.killChild(child);
        await pendingStart?.catch(() => undefined);
      } finally {
        this.child = null;
        this.connection = null;
        this.stopping = false;
        this.inFlight = 0;
        await rm(path.join(this.deps.stateDir, ENGINE_PID_FILE), { force: true }).catch(
          () => undefined,
        );
        this.setStatus({ state: 'stopped' });
        this.stopPromise = null;
      }
    })();
    return this.stopPromise;
  }

  private hold(connection: EngineConnection): EngineConnection {
    this.inFlight += 1;
    this.lastActivity = Date.now();
    return connection;
  }

  private setStatus(status: EngineRuntimeStatus) {
    this.current = status;
    try {
      this.deps.onChange?.(this.status());
    } catch {
      /* A listener never breaks the engine. */
    }
  }

  private log(level: 'info' | 'warn', message: string) {
    try {
      this.deps.log?.(level, `local engine: ${message}`);
    } catch {
      /* Logging never fails the engine. */
    }
  }

  /** Waits until the GPU has room, or returns the CPU-experts placement when asked not to wait. */
  private async waitForRoom(
    model: LocalModelEntry,
    options: EnsureOptions,
    waking = false,
  ): Promise<{ mode: EngineMode; args: string[] }> {
    let announced = false;
    for (;;) {
      const room = planGpuRoom(
        model,
        await this.deps.readGpu().catch(() => null),
        this.deps.cozyGpuJobs(),
      );
      if (room.fits) {
        if (announced) this.setStatus({ ...this.current, state: waking ? 'ready' : 'loading' });
        return room;
      }
      if (options.withoutWaiting && room.cpuExperts)
        return { mode: 'cpu-experts', args: room.cpuExperts };
      if (!announced) {
        announced = true;
        const status: EngineRuntimeStatus = {
          state: 'waiting_gpu',
          modelId: model.id,
          waitReason: room.reason,
        };
        this.setStatus(waking ? { ...this.current, ...status } : status);
        options.onState?.(this.status());
      }
      await wait(this.deps.pollMs ?? 3_000, options.signal);
    }
  }

  private async start(
    launch: EngineLaunch,
    givenOptions: EnsureOptions,
  ): Promise<EngineConnection> {
    if (!existsSync(launch.executable)) throw new LocalEngineError('engine_missing');
    if (!existsSync(launch.modelPath) || !existsSync(launch.mmprojPath))
      throw new LocalEngineError('model_missing');
    if (this.deps.freeRamBytes() < ramNeededBytes(launch.model))
      throw new LocalEngineError('no_memory');
    const startAbort = new AbortController();
    this.activeAbort = startAbort;
    const signal = AbortSignal.any([
      ...(givenOptions.signal ? [givenOptions.signal] : []),
      startAbort.signal,
    ]);
    const options: EnsureOptions = { ...givenOptions, signal };
    try {
      let room: { mode: EngineMode; args: string[] };
      try {
        room = await this.waitForRoom(launch.model, options);
      } catch (error) {
        this.setStatus({ state: 'stopped' });
        throw error;
      }
      if (signal.aborted) {
        this.setStatus({ state: 'stopped' });
        throw new LocalEngineError('cancelled');
      }

      const port = await freePort();
      const apiKey = randomBytes(24).toString('base64url');
      const args = engineArgs(launch, port, this.deps.idleSeconds(), room.args);
      // The key goes by environment, not argv, so other processes' command-line views do not show
      // it. Inherited LLAMA_* settings could change the flags above; they are dropped.
      const env: NodeJS.ProcessEnv = Object.fromEntries(
        Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith('LLAMA_')),
      );
      env.LLAMA_API_KEY = apiKey;
      const child = this.deps.spawnProcess
        ? this.deps.spawnProcess(launch.executable, args, env)
        : spawn(launch.executable, args, {
            cwd: path.dirname(launch.executable),
            env,
            shell: false,
            windowsHide: true,
            stdio: ['ignore', 'ignore', 'pipe'],
          });
      this.child = child;
      // llama-server logs a lot on stderr; drain it so the pipe never fills. Nothing is kept: the
      // log may name the request.
      child.stderr?.resume();
      let exitCode: number | null = null;
      this.exited = new Promise((resolve) => {
        child.once('exit', (code) => {
          exitCode = code;
          resolve();
        });
        child.once('error', () => resolve());
      });
      void this.exited.then(() => {
        if (this.child !== child) return;
        this.child = null;
        this.connection = null;
        void rm(path.join(this.deps.stateDir, ENGINE_PID_FILE), { force: true }).catch(
          () => undefined,
        );
        if (!this.stopping && this.current.state !== 'loading') {
          this.log('warn', `stopped unexpectedly (exit ${exitCode ?? 'unknown'})`);
          this.setStatus({ state: 'failed', modelId: launch.model.id, error: 'crashed' });
        }
      });
      if (child.pid) {
        const record: PidRecord = {
          pid: child.pid,
          executable: launch.executable,
          port,
          startedAt: new Date().toISOString(),
        };
        await mkdir(this.deps.stateDir, { recursive: true });
        await writeFile(path.join(this.deps.stateDir, ENGINE_PID_FILE), JSON.stringify(record));
      }
      this.setStatus({
        state: 'loading',
        modelId: launch.model.id,
        mode: room.mode,
        pid: child.pid,
      });
      options.onState?.(this.status());
      this.log('info', `loading ${launch.model.id} (${room.mode}) on port ${port}`);

      const baseUrl = `http://127.0.0.1:${port}`;
      const startedAt = Date.now();
      try {
        for (;;) {
          if (signal.aborted) throw new LocalEngineError('cancelled');
          if (this.child !== child) throw new LocalEngineError('start_failed');
          try {
            const response = await fetch(`${baseUrl}/health`, {
              signal: AbortSignal.any([AbortSignal.timeout(2_000), signal]),
            });
            await response.body?.cancel().catch(() => undefined);
            if (signal.aborted) throw new LocalEngineError('cancelled');
            if (response.ok) break;
          } catch (error) {
            if (error instanceof LocalEngineError && error.code === 'cancelled') throw error;
            /* Not listening yet. */
          }
          await wait(this.deps.pollMs ?? 500, signal);
        }
      } catch (error) {
        await this.killChild(child);
        if (error instanceof LocalEngineError && error.code === 'cancelled') {
          if (!this.stopping) this.setStatus({ state: 'stopped' });
          throw error;
        }
        this.setStatus({ state: 'failed', modelId: launch.model.id, error: 'start_failed' });
        throw new LocalEngineError('start_failed');
      }
      if (signal.aborted || this.child !== child) throw new LocalEngineError('cancelled');
      this.connection = { baseUrl, apiKey, mode: room.mode };
      this.setStatus({ state: 'ready', modelId: launch.model.id, mode: room.mode, pid: child.pid });
      this.log('info', `ready in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
      return this.connection;
    } finally {
      if (this.activeAbort === startAbort) this.activeAbort = null;
    }
  }

  /** Stops a `llama-server` left by an earlier run when it still matches its `engine.pid`. */
  private async stopStaleProcess(): Promise<void> {
    const file = path.join(this.deps.stateDir, ENGINE_PID_FILE);
    if (!existsSync(file)) return;
    let record: PidRecord | null = null;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<PidRecord>;
      if (
        typeof parsed.pid === 'number' &&
        Number.isInteger(parsed.pid) &&
        parsed.pid > 0 &&
        typeof parsed.executable === 'string' &&
        typeof parsed.port === 'number'
      )
        record = parsed as PidRecord;
    } catch {
      /* A damaged file only gets removed. */
    }
    if (record && processAlive(record.pid)) {
      const commandLine = await (this.deps.readCommandLine ?? defaultCommandLine)(record.pid);
      const normalized = commandLine?.replaceAll('"', '').toLowerCase() ?? '';
      if (
        normalized.includes(record.executable.toLowerCase()) &&
        normalized.includes(`--port ${record.port}`)
      ) {
        this.log('info', `stopping the engine left by an earlier run (pid ${record.pid})`);
        await killTree(record.pid);
      }
    }
    await rm(file, { force: true });
  }
}
