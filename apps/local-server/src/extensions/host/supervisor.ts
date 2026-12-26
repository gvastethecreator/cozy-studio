import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { Subprocess } from 'bun';
import { CatalogOrganizeConflict } from '../../../../../packages/shared/src/catalogCollections';
import type { CodeExtensionProcessState } from '../../../../../packages/shared/src/extensionApi/api';
import { STUDIO_EXTENSION_API_VERSION } from '../../../../../packages/shared/src/extensionApi/manifest';
import {
  EXTENSION_CHILD_ENV,
  type ChildToHostMessage,
  type ExtensionCtxMethod,
  type ExtensionRunCall,
  type ExtensionErrorCode,
  type ExtensionEventSubscription,
  type HostToChildMessage,
  type StudioEventForExtension,
} from '../../../../../packages/shared/src/extensionApi/protocol';
import { ComfyLaunchError } from './comfyLauncher';
import { COMFY_START_TIMEOUT_SECONDS } from '../../../../../packages/shared/src/extensionApi/comfyLauncher';
import { RuntimeError } from './runtime/errors';
import {
  createProviderChannel,
  type ProviderInvocation,
  type ProviderResult,
} from './providerExecution';

// One code extension's child process (ADR 0016 → Isolation): lazy start, idle stop, a restart
// budget, deadlines on every call and a process-tree stop on every OS.

export class ExtensionHostError extends Error {
  readonly code: ExtensionErrorCode;
  readonly status: 400 | 403 | 404 | 408 | 409 | 413 | 503 | 504;
  /** A failed tool's own error code, passed on to the agent. */
  readonly reason: string | null;
  constructor(
    code: ExtensionErrorCode,
    message: string,
    status: ExtensionHostError['status'],
    reason: string | null = null,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ExtensionHostError';
    this.code = code;
    this.status = status;
    this.reason = reason;
  }
}

export interface SupervisorOptions {
  id: string;
  version: string;
  root: string;
  serverEntry: string;
  /** The extension's data folder, passed only with the `storage` permission. */
  dataDir: string | null;
  permissions: readonly string[];
  /** Still owned by the same enabled host entry after an async start or backoff. */
  isEnabled?: () => boolean;
  /** Runs a `ctx` call in Studio; the host checks permissions before it does anything. */
  handleCtx(
    method: ExtensionCtxMethod,
    args: unknown[],
    isCurrent: () => boolean,
  ): Promise<unknown>;
  /** Forwards Studio events of one family; returns an unsubscribe, or throws without permission. */
  subscribe(
    pattern: ExtensionEventSubscription,
    forward: (event: StudioEventForExtension) => void,
  ): () => void;
  log(level: 'info' | 'warn' | 'error', message: string): void;
  /** Runs before each start of the child, such as a host data migration. */
  beforeStart?(): Promise<void>;
  /** Runs after each stop of the child, such as stopping its model engine. */
  afterStop?(): Promise<void>;
  /** Revoke process-bound grants on crashes as well as clean exits. */
  onExit?(): void;
  /** Runs when crashes used up the restart budget, such as stopping the ComfyUI it started. */
  onFailed?(): void;
  idleMs?: number;
  readyTimeoutMs?: number;
  stopTimeoutMs?: number;
  restartWindowMs?: number;
  maxRestarts?: number;
  runnerPath?: string;
}

export interface ExtensionSupervisor {
  state(): CodeExtensionProcessState;
  lastError(): string | null;
  pid(): number | null;
  /** A lease for this child only. A restart must invalidate an outstanding run action. */
  currentProcess(): () => boolean;
  /** Starts the child when needed and returns its loopback port and bearer token. */
  ensureReady(): Promise<{ port: number; token: string }>;
  touch(): void;
  callTool(name: string, args: unknown, timeoutMs?: number, action?: string): Promise<unknown>;
  /** Runs a workflow's `buildSpec` in the child (API 1.3.0). */
  buildWorkflowSpec(recipeId: string, input: unknown, timeoutMs?: number): Promise<unknown>;
  runCallback(recipeId: string, call: ExtensionRunCall): Promise<unknown>;
  setRunJobActive(jobId: string, active: boolean): void;
  /** Runs `comfyLauncher.start` in the child (API 1.6.0); it may wait for ComfyUI's first answer. */
  callLauncher(input: { installId?: string }, timeoutMs?: number): Promise<unknown>;
  /** Only the worker may bind a verified provider and approved job to this process. */
  executeProvider(invocation: ProviderInvocation): Promise<ProviderResult>;
  /** Marks a crash seen by the proxy, such as a refused connection. */
  stop(): Promise<void>;
  /** Clears the failed state so the next request may start the child again. */
  resetFailures(): void;
}

const DEFAULT_RUNNER = fileURLToPath(new URL('./childRunner.ts', import.meta.url));
// The child gets only these OS variables, plus its own COZY_EXT_* values.
const PASSED_ENV = [
  'PATH',
  'Path',
  'PATHEXT',
  'SystemRoot',
  'SYSTEMROOT',
  'windir',
  'ComSpec',
  'TEMP',
  'TMP',
  'TMPDIR',
  'HOME',
  'USERPROFILE',
  'LANG',
  'LC_ALL',
  'TZ',
] as const;

export function createExtensionSupervisor(options: SupervisorOptions): ExtensionSupervisor {
  const idleMs = options.idleMs ?? 5 * 60_000;
  const readyTimeoutMs = options.readyTimeoutMs ?? 15_000;
  const stopTimeoutMs = options.stopTimeoutMs ?? 3_000;
  const restartWindowMs = options.restartWindowMs ?? 5 * 60_000;
  const maxRestarts = options.maxRestarts ?? 3;

  let processState: CodeExtensionProcessState = 'stopped';
  let lastError: string | null = null;
  let child: Subprocess | null = null;
  let ready: Promise<{ port: number; token: string }> | null = null;
  let stopping: Promise<void> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let crashes: number[] = [];
  let nextCallId = 0;
  const activeRunJobs = new Set<string>();
  const pendingTools = new Map<
    string,
    {
      resolve: (value: unknown) => void;
      reject: (error: Error) => void;
      processing?: (active: boolean) => void;
    }
  >();
  const unsubscribes: (() => void)[] = [];

  const sendToChild = (message: HostToChildMessage) => {
    try {
      child?.send(message);
    } catch {
      /* The child is gone; its exit handler settles pending calls. */
    }
  };
  const dedicatedProvider = options.permissions.includes('providers.contribute');
  const providers = createProviderChannel({
    id: options.id,
    permissions: options.permissions,
    enabled: () => dedicatedProvider && !stopping && options.isEnabled?.() === true,
    ready: ensureReady,
    send: sendToChild,
  });

  let activeAnalysisCalls = 0;
  const touch = () => {
    if (idleTimer) clearTimeout(idleTimer);
    if (activeRunJobs.size) return;
    idleTimer = setTimeout(() => {
      if (processState === 'running') {
        if (pendingTools.size || providers.busy() || activeAnalysisCalls) return touch();
        options.log('info', 'idle; stopping');
        void stop();
      }
    }, idleMs);
    idleTimer.unref?.();
  };

  const recentCrashes = () => {
    const since = Date.now() - restartWindowMs;
    crashes = crashes.filter((at) => at >= since);
    return crashes.length;
  };

  const unavailable = (message: string) =>
    new ExtensionHostError('extension_unavailable', message, 503);

  /** One IPC call with a deadline; tool calls and workflow spec builds share it. */
  async function callChild(
    label: string,
    timeoutMs: number,
    message: (callId: string) => HostToChildMessage,
  ) {
    await ensureReady();
    if (stopping || !child || options.isEnabled?.() === false)
      throw unavailable('Extension stopped.');
    const callId = `t${++nextCallId}`;
    const request = message(callId);
    const exporting =
      request.type === 'run' &&
      request.call.method === 'operate' &&
      request.call.input.action === 'export';
    return new Promise<unknown>((resolve, reject) => {
      const expire = () => {
        clear();
        pendingTools.delete(callId);
        reject(
          new ExtensionHostError(
            'deadline_exceeded',
            exporting
              ? 'Export could not be confirmed. Check the saved run before retrying.'
              : `${label} did not answer within ${Math.round(timeoutMs / 1000)}s`,
            504,
          ),
        );
      };
      // An export awaits Studio's image processor. Only charge the child for its own time,
      // and keep the MCP request deadline even if the host or the child stalls.
      let depth = 0;
      let remaining = timeoutMs;
      let started = performance.now();
      let timer = setTimeout(expire, remaining);
      const deadline = exporting ? setTimeout(expire, 120_000) : undefined;
      const clear = () => {
        clearTimeout(timer);
        clearTimeout(deadline);
      };
      pendingTools.set(callId, {
        processing: exporting
          ? (active) => {
              if (active) {
                if (++depth !== 1) return;
                clearTimeout(timer);
                remaining -= performance.now() - started;
              } else if (--depth === 0) {
                started = performance.now();
                timer = setTimeout(expire, Math.max(0, remaining));
              }
            }
          : undefined,
        resolve: (value) => {
          clear();
          resolve(value);
        },
        reject: (error) => {
          clear();
          reject(error);
        },
      });
      sendToChild(request);
    });
  }

  function settleAfterExit(reason: string) {
    providers.stop();
    for (const unsubscribe of unsubscribes.splice(0)) unsubscribe();
    for (const pending of pendingTools.values()) pending.reject(unavailable(reason));
    pendingTools.clear();
    child = null;
    ready = null;
    options.onExit?.();
  }

  async function killTree(target: Subprocess) {
    if (process.platform === 'win32') {
      // Windows has no process groups: kill the child and every process it started.
      Bun.spawnSync(['taskkill', '/PID', String(target.pid), '/T', '/F'], {
        stdout: 'ignore',
        stderr: 'ignore',
      });
    } else {
      target.kill('SIGTERM');
      const exited = await Promise.race([
        target.exited.then(() => true),
        Bun.sleep(stopTimeoutMs).then(() => false),
      ]);
      if (!exited) target.kill('SIGKILL');
    }
    await Promise.race([target.exited, Bun.sleep(stopTimeoutMs)]);
  }

  function start(): Promise<{ port: number; token: string }> {
    const token = randomBytes(32).toString('base64url');
    processState = 'starting';
    lastError = null;
    let stderrTail = '';
    const env: Record<string, string> = {};
    for (const key of PASSED_ENV) {
      const value = process.env[key];
      if (value !== undefined) env[key] = value;
    }
    Object.assign(env, {
      [EXTENSION_CHILD_ENV.id]: options.id,
      [EXTENSION_CHILD_ENV.root]: options.root,
      [EXTENSION_CHILD_ENV.entry]: options.serverEntry,
      [EXTENSION_CHILD_ENV.token]: token,
      [EXTENSION_CHILD_ENV.dataDir]: options.dataDir ?? '',
      [EXTENSION_CHILD_ENV.permissions]: options.permissions.join(','),
      [EXTENSION_CHILD_ENV.apiVersion]: STUDIO_EXTENSION_API_VERSION,
      [EXTENSION_CHILD_ENV.version]: options.version,
      NODE_ENV: 'production',
    });

    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (message: string) => {
        if (settled) return;
        settled = true;
        lastError = message;
        reject(unavailable(message));
      };
      const proc = Bun.spawn([process.execPath, options.runnerPath ?? DEFAULT_RUNNER], {
        // Not the extension folder: on Windows a process's working folder cannot be deleted, so a
        // dev rebuild or an update could not replace it while the child runs.
        cwd: tmpdir(),
        env,
        stdin: 'ignore',
        stdout: 'ignore',
        stderr: dedicatedProvider ? 'ignore' : 'pipe',
        serialization: 'advanced',
        ipc(raw) {
          if (child !== proc) return;
          const message = raw as ChildToHostMessage;
          switch (message.type) {
            case 'ready':
              if (settled) return;
              settled = true;
              processState = 'running';
              touch();
              resolve({ port: message.port, token });
              return;
            case 'fatal':
              if (dedicatedProvider) return fail('Provider extension could not start.');
              options.log('error', message.message);
              fail(message.message);
              return;
            case 'log':
              if (!dedicatedProvider) options.log(message.level, message.message);
              return;
            case 'provider.result':
              providers.result(message.callId, message.result);
              return;
            case 'tool-result': {
              const pending = pendingTools.get(message.callId);
              if (!pending) return;
              pendingTools.delete(message.callId);
              if (message.ok) pending.resolve(message.value);
              else
                pending.reject(
                  new ExtensionHostError(
                    message.error.code,
                    message.error.message,
                    message.error.status ?? 409,
                    message.error.reason ?? null,
                    message.error.details,
                  ),
                );
              return;
            }
            case 'ctx': {
              // A long run (tagging hundreds of images) works through ctx calls, not routes.
              touch();
              // A new child starts numbering its calls from one again. Never deliver a previous
              // process's pixels or errors to a later call that happens to have the same id.
              const reply = (answer: HostToChildMessage) => {
                if (child === proc) sendToChild(answer);
              };
              const operation =
                message.method === 'credentials.status' || message.method === 'credentials.fetch'
                  ? providers.credential(message.method, message.args ?? [])
                  : dedicatedProvider
                    ? Promise.reject(unavailable('A provider can only use its credential broker.'))
                    : options.handleCtx(
                        message.method,
                        message.args ?? [],
                        () => child === proc && !stopping,
                      );
              if (message.method === 'images.process' && message.exportId) {
                const id = message.exportId;
                const pending = pendingTools.get(id);
                if (pending?.processing) {
                  pending.processing(true);
                  const finished = () => pendingTools.get(id)?.processing?.(false);
                  void operation.then(finished, finished);
                }
              }
              if (message.method === 'analysis.run') {
                activeAnalysisCalls++;
                const finished = () => {
                  activeAnalysisCalls--;
                };
                void operation.then(finished, finished);
              }
              operation.then(
                (value) => reply({ type: 'ctx-result', callId: message.callId, ok: true, value }),
                (error: unknown) =>
                  reply({
                    type: 'ctx-result',
                    callId: message.callId,
                    ok: false,
                    error: {
                      code: error instanceof ExtensionHostError ? error.code : 'tool_failed',
                      message: dedicatedProvider
                        ? 'Provider request refused.'
                        : error instanceof Error
                          ? error.message
                          : String(error),
                      // A newer organize change blocks an undo: the extension can say so.
                      ...(error instanceof CatalogOrganizeConflict
                        ? { reason: 'newer_change', status: 409 as const }
                        : {}),
                      // `not_installed`, `gpu_busy`: the extension can tell the user what to do.
                      ...(error instanceof RuntimeError || error instanceof ComfyLaunchError
                        ? { reason: error.code, status: 409 as const }
                        : {}),
                    },
                  }),
              );
              return;
            }
            case 'subscribe':
              if (dedicatedProvider || stopping) return;
              try {
                unsubscribes.push(
                  options.subscribe(message.pattern, (event) =>
                    sendToChild({ type: 'event', event }),
                  ),
                );
              } catch (error) {
                options.log('warn', error instanceof Error ? error.message : String(error));
              }
              return;
          }
        },
      });
      child = proc;
      void (async () => {
        if (dedicatedProvider) return;
        const decoder = new TextDecoder();
        for await (const chunk of proc.stderr as ReadableStream<Uint8Array>) {
          stderrTail = (stderrTail + decoder.decode(chunk)).slice(-2000);
        }
      })().catch(() => undefined);
      // Only a child that never said `ready` is killed; a started child keeps running.
      const timer = setTimeout(() => {
        if (settled) return;
        fail(`did not start within ${Math.round(readyTimeoutMs / 1000)}s`);
        void killTree(proc);
      }, readyTimeoutMs);
      void proc.exited.then((code) => {
        clearTimeout(timer);
        const expected = stopping !== null;
        if (child === proc) settleAfterExit(`exited with code ${code}`);
        if (expected) {
          // A stop during startup must answer the request that waits for `ready`.
          if (!settled) {
            settled = true;
            reject(unavailable('Extension stopped.'));
          }
          return;
        }
        crashes.push(Date.now());
        const detail = stderrTail.trim().split('\n').slice(-3).join(' ').slice(0, 500);
        // A start that already failed (timeout, `fatal`) named its cause; the exit code adds nothing.
        if (!settled || processState === 'running')
          lastError = `exited with code ${code}${detail ? `: ${detail}` : ''}`;
        options.log('error', `crashed: ${lastError}`);
        processState = recentCrashes() > maxRestarts ? 'failed' : 'stopped';
        if (processState === 'failed') options.onFailed?.();
        fail(lastError ?? 'exited');
      });
    });
  }

  async function ensureReady() {
    if (stopping) await stopping;
    if (processState === 'failed')
      throw new ExtensionHostError(
        'extension_failed',
        `stopped after ${maxRestarts} restarts in ${Math.round(restartWindowMs / 60_000)} minutes${lastError ? ` (${lastError})` : ''}. Reload it in Settings → Extensions.`,
        503,
      );
    if (!ready) {
      const count = recentCrashes();
      // Backoff after a crash: 0.5 s, 1 s, 2 s.
      ready = (async () => {
        if (count > 0) await Bun.sleep(Math.min(500 * 2 ** (count - 1), 4000));
        if (options.isEnabled?.() === false) throw unavailable('Extension stopped.');
        await options.beforeStart?.();
        if (options.isEnabled?.() === false) throw unavailable('Extension stopped.');
        return start();
      })().catch((error: unknown) => {
        ready = null;
        throw error;
      });
    }
    const value = await ready;
    touch();
    return value;
  }

  async function stop() {
    if (stopping) return stopping;
    providers.stop();
    for (const unsubscribe of unsubscribes.splice(0)) unsubscribe();
    const target = child;
    if (!target) {
      if (processState !== 'failed') processState = 'stopped';
      return;
    }
    stopping = (async () => {
      sendToChild({ type: 'stop' });
      const exited = await Promise.race([
        target.exited.then(() => true),
        Bun.sleep(stopTimeoutMs).then(() => false),
      ]);
      if (!exited) await killTree(target);
      if (child === target) settleAfterExit('stopped');
      if (processState !== 'failed') processState = 'stopped';
      await options
        .afterStop?.()
        .catch((error: unknown) =>
          options.log(
            'warn',
            `after stop: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
    })().finally(() => {
      stopping = null;
      if (idleTimer) clearTimeout(idleTimer);
    });
    return stopping;
  }

  return {
    state: () => (child === null && processState === 'running' ? 'stopped' : processState),
    lastError: () => lastError,
    pid: () => child?.pid ?? null,
    currentProcess() {
      const current = child;
      return () => !!current && child === current && !stopping;
    },
    ensureReady,
    executeProvider: (invocation) => providers.execute(invocation),
    touch,
    callTool: (name, args, timeoutMs = 30_000, action) =>
      callChild(name, timeoutMs, (callId) => ({ type: 'tool', callId, name, args, action })),
    buildWorkflowSpec: (recipeId, input, timeoutMs = 10_000) =>
      callChild(recipeId, timeoutMs, (callId) => ({ type: 'workflow', callId, recipeId, input })),
    runCallback: (recipeId, call) =>
      callChild(recipeId, 10_000, (callId) => ({ type: 'run', callId, recipeId, call })),
    setRunJobActive(jobId, active) {
      if (active) activeRunJobs.add(jobId);
      else activeRunJobs.delete(jobId);
      touch();
    },
    callLauncher: (input, timeoutMs = COMFY_START_TIMEOUT_SECONDS * 1000) =>
      callChild('comfyLauncher.start', timeoutMs, (callId) => ({
        type: 'launcher',
        callId,
        input,
      })),
    stop,
    resetFailures() {
      crashes = [];
      lastError = null;
      if (processState === 'failed') processState = 'stopped';
    },
  };
}
