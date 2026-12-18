import { getCodexWsUrl } from '../config';
import { readCodexRuntimeDoctor } from '../providers/codex/codexRuntimeDoctor';
import { resolveCodexInvocationForExecutable } from '../providers/codex/codexExecutable';
import { resolveLibraryPath } from '../library';
import { log } from '../logger';
import { appendRotatingLog } from '../rotatingLog';
import { terminateOwnedProcessTree } from '../ownedProcessTree';
import type { AppServerEnsureReason } from '../../../../packages/shared/src';

export interface ProcessInfo {
  pid: number | null;
  status: 'running' | 'stopped' | 'error';
  lastExitCode: number | null;
  lastExitAt: string | null;
  lastEnsureAt: string | null;
  lastEnsureReason: AppServerEnsureReason | null;
  lastStartError: string | null;
  lastInvocation: string[] | null;
  lastStartAt: string | null;
}

export class AppServerStartError extends Error {
  readonly causeValue: unknown;

  constructor(message: string, causeValue: unknown) {
    super(message);
    this.name = 'AppServerStartError';
    this.causeValue = causeValue;
  }
}

let appServerProcess: ReturnType<typeof Bun.spawn> | null = null;
let stopping: Promise<void> | null = null;
const diagnostics: Omit<ProcessInfo, 'status'> = {
  pid: null,
  lastExitCode: null,
  lastExitAt: null,
  lastEnsureAt: null,
  lastEnsureReason: null,
  lastInvocation: null,
  lastStartAt: null,
  lastStartError: null,
};

export function isAppServerRunning() {
  return appServerProcess !== null && appServerProcess.exitCode === null;
}

export function getAppServerDiagnostics() {
  return {
    ...diagnostics,
    lastInvocation: diagnostics.lastInvocation ? [...diagnostics.lastInvocation] : null,
  };
}

export async function ensureAppServer(reason: AppServerEnsureReason = 'session') {
  while (stopping) await stopping;
  diagnostics.lastEnsureAt = new Date().toISOString();
  diagnostics.lastEnsureReason = reason;

  if (process.env.STUDIO_ASSUME_APP_SERVER_RUNNING === '1') {
    diagnostics.lastStartError = null;
    diagnostics.lastStartAt = diagnostics.lastStartAt || new Date().toISOString();
    diagnostics.lastInvocation = diagnostics.lastInvocation || ['existing app-server'];
    return;
  }

  if (isAppServerRunning()) return;

  const runtimeDoctor = readCodexRuntimeDoctor();
  if (!runtimeDoctor.canRunJobs) {
    diagnostics.pid = null;
    diagnostics.lastStartError = runtimeDoctor.recommendedAction;
    log('error', 'app-server', runtimeDoctor.recommendedAction);
    throw new AppServerStartError(runtimeDoctor.recommendedAction, runtimeDoctor);
  }

  const logPath = resolveLibraryPath('logs', 'app-server.log');
  const invocation = resolveCodexInvocationForExecutable(runtimeDoctor.selectedExecutable, [
    'app-server',
    '--listen',
    getCodexWsUrl(),
  ]);
  diagnostics.lastInvocation = invocation;
  diagnostics.lastStartError = null;
  diagnostics.lastStartAt = new Date().toISOString();
  diagnostics.lastExitCode = null;
  diagnostics.lastExitAt = null;

  try {
    appServerProcess = Bun.spawn(invocation, {
      stdout: 'pipe',
      stderr: 'pipe',
      stdin: 'ignore',
      env: process.env,
      windowsVerbatimArguments: process.platform === 'win32' && invocation[0] === 'cmd.exe',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diagnostics.pid = null;
    diagnostics.lastStartError = message;
    log('error', 'app-server', `Failed to start codex app-server: ${message}`);
    throw new AppServerStartError(`Failed to start codex app-server: ${message}`, error);
  }

  const processHandle = appServerProcess;
  diagnostics.pid = processHandle.pid ?? null;

  const pipeOutput = async (stream: ReadableStream<Uint8Array> | null) => {
    if (!stream) return;
    const reader = stream.getReader();
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      appendRotatingLog(logPath, Buffer.from(chunk.value).toString('utf8'));
    }
  };
  if (processHandle.stdout instanceof ReadableStream) void pipeOutput(processHandle.stdout);
  if (processHandle.stderr instanceof ReadableStream) void pipeOutput(processHandle.stderr);

  log(
    'info',
    'app-server',
    `Started codex app-server on ${getCodexWsUrl()} with ${invocation.join(' ')} (pid ${processHandle.pid})`,
  );
  void processHandle.exited.then((code) => {
    log('warn', 'app-server', `codex app-server exited with code ${code}`);
    // Only the live supervised process owns the diagnostics: the late exit of
    // a replaced process must not wipe the pid of its successor.
    if (appServerProcess === processHandle) {
      appServerProcess = null;
      diagnostics.pid = null;
      diagnostics.lastExitCode = code;
      diagnostics.lastExitAt = new Date().toISOString();
    }
  });
}

export async function stopAppServer() {
  if (stopping) return stopping;
  if (!appServerProcess) return;
  const currentProcess = appServerProcess;
  appServerProcess = null;
  diagnostics.pid = null;

  // Do not reuse the port until both tree termination and child exit have settled.
  stopping = Promise.all([terminateOwnedProcessTree(currentProcess), currentProcess.exited])
    .then(([, code]) => {
      diagnostics.lastExitCode = code;
      diagnostics.lastExitAt = new Date().toISOString();
    })
    .finally(() => {
      stopping = null;
    });
  return stopping;
}
