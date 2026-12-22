import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { processMark as defaultProcessMark } from './processMark';
import {
  COMFY_INSTALL_ID_PATTERN,
  COMFY_LAUNCH_IDLE_MINUTES,
  COMFY_LAUNCH_PROFILES,
  COMFY_LAUNCHER_EVENT,
  COMFY_START_TIMEOUT_SECONDS,
  type ComfyLaunchErrorCode,
  type ComfyLaunchGrantRequest,
  type ComfyLaunchProfile,
  type ComfyLaunchStateResponse,
  type ComfyLauncherSummary,
  type ComfyStartFailure,
  type ExtensionComfyInstall,
  type ExtensionComfyInstallFlavor,
  type ExtensionComfyOpenResult,
  type ExtensionComfyServer,
  type ExtensionComfyStartResult,
} from '../../../../../packages/shared/src/extensionApi/comfyLauncher';
import { serverText, type ServerText } from '../../../../../packages/shared/src/serverMessages';
import type { ComfyInstallCandidate } from '../../../../../packages/shared/src/outputSources';
import { isPathInside } from '../../pathContainment';
import type { ExtensionTrustStore } from './trustStore';

// The ComfyUI launcher behind `comfy.launch` (ADR 0016 → Amendment: ComfyUI launcher). The host
// owns every process: the extension names an opaque install id and one allowlisted profile, and the
// host builds the command line from core detection. No shell, loopback only, a scrubbed environment,
// and a stop only for processes this host started, with their whole tree. A server stops when it
// is idle, when its grant is revoked, when its extension is turned off or removed, and when Studio
// exits. After a crash the next start stops what was left running.

const MESSAGES: Record<ComfyLaunchErrorCode, string> = {
  unknown_install: 'Studio did not detect that ComfyUI install.',
  argument_refused:
    'The launcher takes only an install id, a profile (default, lowvram or cpu) and idle minutes.',
  path_refused: 'A file the launcher needs is outside the install folder.',
  python_not_found: 'The install has no Python of its own (python_embeded or venv).',
  not_owned: 'Studio did not start that ComfyUI for this extension.',
  busy: 'Studio is already starting a ComfyUI.',
  start_failed: 'ComfyUI did not start.',
  desktop_not_found: 'Studio did not find the Comfy Desktop app.',
  request_not_found: 'That request is gone. Ask again.',
  launcher_unavailable: 'No enabled extension starts ComfyUI.',
};
const STATUS: Record<ComfyLaunchErrorCode, 400 | 403 | 404 | 409 | 503> = {
  unknown_install: 404,
  argument_refused: 400,
  path_refused: 403,
  python_not_found: 409,
  not_owned: 403,
  busy: 409,
  start_failed: 503,
  desktop_not_found: 404,
  request_not_found: 404,
  launcher_unavailable: 404,
};

const LAUNCH_TEXTS: Record<ComfyLaunchErrorCode, ServerText> = {
  unknown_install: serverText('comfyLaunch.unknown_install'),
  argument_refused: serverText('comfyLaunch.argument_refused'),
  path_refused: serverText('comfyLaunch.path_refused'),
  python_not_found: serverText('comfyLaunch.noPython'),
  not_owned: serverText('comfyLaunch.not_owned'),
  busy: serverText('comfyLaunch.busy'),
  start_failed: serverText('comfyLaunch.failed'),
  desktop_not_found: serverText('comfyLaunch.desktop_not_found'),
  request_not_found: serverText('comfyLaunch.request_not_found'),
  launcher_unavailable: serverText('comfyLaunch.launcher_unavailable'),
};

export function comfyLaunchErrorText(code: string) {
  return Object.hasOwn(LAUNCH_TEXTS, code) ? LAUNCH_TEXTS[code as ComfyLaunchErrorCode] : undefined;
}

export class ComfyLaunchError extends Error {
  readonly status: 400 | 403 | 404 | 409 | 503;
  constructor(
    readonly code: ComfyLaunchErrorCode,
    detail?: string,
    readonly text = LAUNCH_TEXTS[code],
  ) {
    super(detail ? `${MESSAGES[code]} ${detail}` : MESSAGES[code]);
    this.name = 'ComfyLaunchError';
    this.status = STATUS[code];
  }
}

/** ComfyUI's default port first, so a provider on `127.0.0.1:8188` finds the server it started. */
const PREFERRED_PORTS = Array.from({ length: 12 }, (_, index) => 8188 + index);
/** Studio's own ports; a started ComfyUI never takes them. */
const STUDIO_PORTS = new Set([17222, 17223]);
/** The environment a started ComfyUI gets: OS basics, no Studio secret or `.env.local` value. */
const PASSED_ENV = [
  'PATH',
  'Path',
  'PATHEXT',
  'SystemRoot',
  'SYSTEMROOT',
  'SystemDrive',
  'windir',
  'ComSpec',
  'TEMP',
  'TMP',
  'TMPDIR',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMDATA',
  'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE',
  'LANG',
  'LC_ALL',
  'TZ',
] as const;
const LOG_TAIL_BYTES = 2000;

export interface LaunchedProcess {
  pid: number;
  exited: Promise<unknown>;
  readonly exitCode?: number | null;
  readonly signalCode?: NodeJS.Signals | number | null;
}

export interface LaunchExtension {
  id: string;
  title: string;
}

export interface ComfyLauncherOptions {
  /** Core detection (ADR 0017 → A), without probing servers. */
  readInstalls(): Promise<ComfyInstallCandidate[]>;
  trust: ExtensionTrustStore;
  /** `ExtensionData/<id>/logs`: the host writes the server log there. */
  logsDir(extensionId: string): string;
  /** Private host folder with one `<handle>.comfyui.pid` per started server (macOS and Linux). */
  stateDir: string;
  /** Queued and running Studio jobs; a server never stops idle while one runs. */
  activeJobs(): number;
  /** The queued and running jobs that use ComfyUI; the user's Stop asks first when there are any. */
  comfyJobs?(): number;
  publishEvent(type: string, payload: unknown): void;
  log(level: 'info' | 'warn' | 'error', message: string): void;
  platform?: NodeJS.Platform;
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  /** Runs one executable with an argv list (never a shell). */
  spawn?: (
    argv: string[],
    options: { cwd: string; env: Record<string, string>; logFile: string },
  ) => LaunchedProcess;
  /** Stops a process and every process it started. */
  killTree?: (pid: number) => void;
  processMark?: (pid: number) => string | null;
  isPortFree?: (port: number) => Promise<boolean>;
  /** The Comfy Desktop app, or null; opened with no arguments. */
  desktopApp?: () => string | null;
  openApp?: (app: string) => void;
  healthTimeoutMs?: number;
  healthIntervalMs?: number;
  stopTimeoutMs?: number;
  idleCheckMs?: number;
}

interface Running extends ExtensionComfyServer {
  extensionId: string;
  process: LaunchedProcess;
  lastActive: number;
  held?: boolean;
  stopping?: Promise<boolean>;
  cleanupOnly?: boolean;
}

interface LaunchPlan {
  executable: string;
  script: string;
  cwd: string;
}

interface PendingStart {
  extensionId: string;
  installId: unknown;
  controller: AbortController;
  server?: Running;
  since?: string;
  /** Set once this attempt spawned a process that writes a log. */
  logFile?: string;
  stoppedByUser?: boolean;
}

export interface ComfyLauncher {
  installs(ext: LaunchExtension): Promise<ExtensionComfyInstall[]>;
  start(
    ext: LaunchExtension,
    installId: unknown,
    options: unknown,
  ): Promise<ExtensionComfyStartResult>;
  openDesktop(ext: LaunchExtension, installId: unknown): Promise<ExtensionComfyOpenResult>;
  status(ext: LaunchExtension, handle: unknown): ExtensionComfyServer | null;
  /** Whether a ComfyUI that this extension started has not answered yet. */
  isStarting(extensionId: string): boolean;
  /** The user's Stop of such a start. */
  cancelStart(extensionId: string): Promise<void>;
  stop(ext: LaunchExtension, handle: unknown): Promise<void>;
  /** Every server of one extension, as when it is turned off, removed or failed. */
  stopAll(extensionId: string): Promise<void>;
  servers(extensionId: string): ComfyLauncherSummary['servers'];
  startingSince(extensionId: string): string | null;
  failure(extensionId: string): ComfyStartFailure | null;
  /** The log of that failed start; null when it spawned nothing. Only for the server's use. */
  failureLog(extensionId: string): string | null;
  /** The user opened this server's interface: no idle stop until it stops or Studio closes. */
  hold(handle: string): void;
  /** The user's Stop. `busy` when ComfyUI has work and `force` was not set. */
  userStop(handle: string, force: boolean): Promise<'stopped' | 'busy'>;
  state(titles: Map<string, string>): Promise<ComfyLaunchStateResponse>;
  pendingRequest(extensionId: string): ComfyLaunchGrantRequest | null;
  allow(requestId: string): Promise<void>;
  dismiss(requestId: string): void;
  revoke(extensionId: string, installId: string): Promise<void>;
  shutdown(): Promise<void>;
}

const installIdOf = (candidate: ComfyInstallCandidate) =>
  `ci_${createHash('sha256').update(candidate.id).digest('hex').slice(0, 16)}`;

const isFile = (file: string) => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

function defaultSpawn(
  argv: string[],
  options: { cwd: string; env: Record<string, string>; logFile: string },
): LaunchedProcess {
  const fd = openSync(options.logFile, 'w');
  try {
    return Bun.spawn(argv, {
      cwd: options.cwd,
      env: options.env,
      stdin: 'ignore',
      stdout: fd,
      stderr: fd,
      windowsHide: true,
      detached: process.platform !== 'win32',
    });
  } finally {
    closeSync(fd);
  }
}

function defaultKillTree(pid: number) {
  if (!Number.isSafeInteger(pid) || pid <= 1) throw new Error('Invalid ComfyUI process id.');
  if (process.platform === 'win32') {
    const taskkill = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
    const result = Bun.spawnSync([taskkill, '/PID', String(pid), '/T', '/F'], {
      stdout: 'ignore',
      stderr: 'ignore',
      windowsHide: true,
      timeout: 5_000,
    });
    if (!result.success) throw new Error('taskkill failed');
    return;
  }
  // defaultSpawn starts a private POSIX session. Only signal that child's group.
  process.kill(-pid, 'SIGKILL');
}

function defaultIsPortFree(port: number) {
  return new Promise<boolean>((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen({ host: '127.0.0.1', port, exclusive: true }, () =>
      server.close(() => resolve(true)),
    );
  });
}

function defaultDesktopApp(platform: NodeJS.Platform, env: Record<string, string | undefined>) {
  const candidates =
    platform === 'win32'
      ? env.LOCALAPPDATA
        ? [path.join(env.LOCALAPPDATA, 'Programs', 'Comfy Desktop', 'Comfy Desktop.exe')]
        : []
      : platform === 'darwin'
        ? ['/Applications/Comfy Desktop.app']
        : [];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function defaultOpenApp(app: string) {
  // Desktop owns the server it starts; Studio neither waits for nor stops this process.
  const argv = app.endsWith('.app') ? ['open', '-a', app] : [app];
  Bun.spawn(argv, { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore', windowsHide: true });
}

/** Where a detected install keeps its Python and `main.py`, checked against the install folder. */
function scriptOf(root: string) {
  const nested = path.join(root, 'ComfyUI', 'main.py');
  return isFile(nested) ? nested : path.join(root, 'main.py');
}

function planOf(install: ComfyInstallCandidate, platform: NodeJS.Platform): LaunchPlan {
  const root = path.resolve(install.root);
  const python = platform === 'win32' ? ['Scripts', 'python.exe'] : ['bin', 'python'];
  let executable: string | null = null;
  const script = scriptOf(root);
  if (path.dirname(script) !== root) {
    // Portable: python_embeded next to the ComfyUI folder.
    const embedded = path.join(
      root,
      'python_embeded',
      platform === 'win32' ? 'python.exe' : 'python',
    );
    if (isFile(embedded)) executable = embedded;
  } else {
    // Git: a venv inside the checkout. Studio never falls back to a Python on PATH.
    executable =
      ['venv', '.venv']
        .map((folder) => path.join(root, folder, ...python))
        .find((candidate) => isFile(candidate)) ?? null;
  }
  if (!isFile(script)) throw new ComfyLaunchError('python_not_found', 'main.py is missing.');
  if (!executable) throw new ComfyLaunchError('python_not_found');
  // A venv's python may link to a system Python; its folder must still be the install's own.
  if (!isPathInside(root, script) || !isPathInside(root, path.dirname(executable)))
    throw new ComfyLaunchError('path_refused');
  return { executable, script, cwd: root };
}

const flavorOf = (install: ComfyInstallCandidate): ExtensionComfyInstallFlavor | null => {
  if (install.flavor === 'desktop') return 'desktop';
  if (install.flavor === 'portable' || install.flavor === 'git') return install.flavor;
  if (install.flavor === 'manual')
    return isFile(path.join(install.root, 'ComfyUI', 'main.py')) ? 'portable' : 'git';
  return null;
};

export function createComfyLauncher(options: ComfyLauncherOptions): ComfyLauncher {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const fetchFn = options.fetch ?? fetch;
  const spawn = options.spawn ?? defaultSpawn;
  const killTree = options.killTree ?? defaultKillTree;
  const processMark = options.processMark ?? defaultProcessMark;
  const isPortFree = options.isPortFree ?? defaultIsPortFree;
  const desktopApp = options.desktopApp ?? (() => defaultDesktopApp(platform, env));
  const openApp = options.openApp ?? defaultOpenApp;
  // Studio gives a start request COMFY_START_TIMEOUT_SECONDS; the margin covers the work around
  // this wait, so the launcher's own answer arrives first. A cold first start takes over 2 minutes.
  const healthTimeoutMs = options.healthTimeoutMs ?? (COMFY_START_TIMEOUT_SECONDS - 5) * 1000;
  const healthIntervalMs = options.healthIntervalMs ?? 500;

  const running = new Map<string, Running>();
  const requests = new Map<string, ComfyLaunchGrantRequest>();
  let starting: PendingStart | null = null;
  const failures = new Map<string, { failure: ComfyStartFailure; logFile: string | null }>();
  let closed = false;

  const changed = (extensionId: string) =>
    options.publishEvent(COMFY_LAUNCHER_EVENT, { extensionId });
  const summary = (server: Running): ExtensionComfyServer => ({
    handle: server.handle,
    installId: server.installId,
    url: server.url,
    profile: server.profile,
    startedAt: server.startedAt,
    idleMinutes: server.idleMinutes,
  });

  const pidFileOf = (handle: string) => path.join(options.stateDir, `${handle}.comfyui.pid`);

  function recordServer(handle: string, pid: number) {
    // Windows ends a started server together with Studio, also after a crash.
    if (platform === 'win32') return;
    const mark = processMark(pid);
    const studioMark = processMark(process.pid);
    if (!mark || !studioMark) return;
    try {
      mkdirSync(options.stateDir, { recursive: true });
      writeFileSync(
        pidFileOf(handle),
        JSON.stringify({ pid, mark, studio: { pid: process.pid, mark: studioMark } }),
      );
    } catch {
      /* Only a crash needs the record. */
    }
  }

  /** Stops the servers a crashed Studio left running, and only those. */
  function stopStaleServers() {
    if (platform === 'win32' || !existsSync(options.stateDir)) return;
    for (const name of readdirSync(options.stateDir)) {
      if (!name.endsWith('.comfyui.pid')) continue;
      const file = path.join(options.stateDir, name);
      try {
        const { pid, mark, studio } = JSON.parse(readFileSync(file, 'utf8'));
        // Another Studio that still runs keeps its server.
        if (studio.pid !== process.pid && processMark(studio.pid) === studio.mark) continue;
        if (mark && processMark(pid) === mark) {
          killTree(pid);
          options.log('info', `stopped a ComfyUI that an earlier Studio left running (pid ${pid})`);
        }
      } catch {
        /* A broken record names no process; one that just exited needs no stop. */
      }
      rmSync(file, { force: true });
    }
  }
  stopStaleServers();

  async function detected() {
    const installs = await options.readInstalls();
    return installs.flatMap((install) => {
      const flavor = flavorOf(install);
      return flavor ? [{ install, flavor, installId: installIdOf(install) }] : [];
    });
  }

  async function find(installId: unknown) {
    if (typeof installId !== 'string' || !COMFY_INSTALL_ID_PATTERN.test(installId))
      throw new ComfyLaunchError('unknown_install');
    const entry = (await detected()).find((item) => item.installId === installId);
    if (!entry) throw new ComfyLaunchError('unknown_install');
    return entry;
  }

  async function serverScript(url: string, signal: AbortSignal) {
    try {
      const response = await fetchFn(`${url}/system_stats`, { signal, redirect: 'error' });
      if (!response.ok) return null;
      const body = (await response.json()) as { system?: { argv?: unknown } } | null;
      const script = Array.isArray(body?.system?.argv) ? body.system.argv[0] : null;
      return typeof script === 'string' ? script : null;
    } catch {
      return null;
    }
  }

  /** Never infer a server's working directory from Studio's directory or a shared port. */
  async function answering(install: ComfyInstallCandidate, signal?: AbortSignal) {
    const ports = [...new Set([...(install.portHints ?? []), ...PREFERRED_PORTS])];
    const expected = scriptOf(install.root);
    let ambiguous = false;
    for (const port of ports) {
      signal?.throwIfAborted();
      const url = `http://127.0.0.1:${port}`;
      const timeout = AbortSignal.timeout(400);
      const script = await serverScript(url, signal ? AbortSignal.any([signal, timeout]) : timeout);
      if (!script) continue;
      if (!path.isAbsolute(script)) {
        if (path.basename(script).toLowerCase() === 'main.py') ambiguous = true;
      } else if (path.relative(expected, script) === '' && isPathInside(install.root, script)) {
        return { url, ambiguous: false };
      }
    }
    return { url: null, ambiguous };
  }

  async function pickPort() {
    for (const port of PREFERRED_PORTS) if (await isPortFree(port)) return port;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const port = await new Promise<number>((resolve, reject) => {
        const server = createServer();
        server.once('error', reject);
        server.listen({ host: '127.0.0.1', port: 0 }, () => {
          const address = server.address();
          const picked = typeof address === 'object' && address ? address.port : 0;
          server.close(() => resolve(picked));
        });
      });
      if (port && !STUDIO_PORTS.has(port)) return port;
    }
    throw new ComfyLaunchError('start_failed', 'No free loopback port.');
  }

  function askGrant(ext: LaunchExtension, entry: Awaited<ReturnType<typeof find>>) {
    const existing = [...requests.values()].find(
      (request) => request.extensionId === ext.id && request.installId === entry.installId,
    );
    if (existing) return existing;
    const request: ComfyLaunchGrantRequest = {
      id: `cgr_${randomUUID()}`,
      extensionId: ext.id,
      extensionTitle: ext.title,
      installId: entry.installId,
      label: entry.install.label,
      flavor: entry.flavor,
      root: entry.install.root,
      requestedAt: new Date().toISOString(),
    };
    requests.set(request.id, request);
    options.log('info', `[${ext.id}] asks to start ComfyUI at ${entry.install.label}`);
    changed(ext.id);
    return request;
  }

  const grantMessage = (ext: LaunchExtension) =>
    `The user allows ${ext.title} to start this ComfyUI in Settings → Extensions (or in Create), once per install.`;

  function readOptions(value: unknown) {
    if (value === undefined || value === null)
      return { profile: 'default' as const, idleMinutes: 15 };
    if (typeof value !== 'object' || Array.isArray(value))
      throw new ComfyLaunchError('argument_refused');
    const input = value as Record<string, unknown>;
    if (Object.keys(input).some((key) => key !== 'profile' && key !== 'idleMinutes'))
      throw new ComfyLaunchError('argument_refused');
    const profile = input.profile ?? 'default';
    if (typeof profile !== 'string' || !Object.hasOwn(COMFY_LAUNCH_PROFILES, profile))
      throw new ComfyLaunchError('argument_refused');
    const idleMinutes = input.idleMinutes ?? COMFY_LAUNCH_IDLE_MINUTES.default;
    if (
      typeof idleMinutes !== 'number' ||
      !Number.isInteger(idleMinutes) ||
      idleMinutes < COMFY_LAUNCH_IDLE_MINUTES.min ||
      idleMinutes > COMFY_LAUNCH_IDLE_MINUTES.max
    )
      throw new ComfyLaunchError('argument_refused');
    return { profile: profile as ComfyLaunchProfile, idleMinutes };
  }

  const logTail = (file: string) => {
    try {
      const text = readFileSync(file, 'utf8');
      return text.slice(-LOG_TAIL_BYTES).trim();
    } catch {
      return '';
    }
  };

  // Reserve the launch before even looking up the install.
  async function withStart<T>(
    ext: LaunchExtension,
    installId: unknown,
    run: (entry: Awaited<ReturnType<typeof find>>, attempt: PendingStart) => T | Promise<T>,
  ): Promise<T> {
    if (closed) throw new ComfyLaunchError('launcher_unavailable');
    if (starting) throw new ComfyLaunchError('busy');
    const attempt: PendingStart = {
      extensionId: ext.id,
      installId,
      controller: new AbortController(),
      since: new Date().toISOString(),
    };
    starting = attempt;
    changed(ext.id);
    failures.delete(ext.id);
    try {
      const entry = await find(installId);
      attempt.controller.signal.throwIfAborted();
      return await run(entry, attempt);
    } catch (error) {
      // Only the server log gets an unexpected error: it can hold paths.
      if (!(error instanceof ComfyLaunchError))
        options.log('error', `[${ext.id}] could not start ComfyUI: ${String(error)}`);
      const failure =
        error instanceof ComfyLaunchError ? error : new ComfyLaunchError('start_failed');
      if (!attempt.stoppedByUser) recordFailure(ext.id, failure, attempt.logFile);
      throw failure;
    } finally {
      starting = null;
      changed(ext.id);
    }
  }

  function recordFailure(extensionId: string, error: ComfyLaunchError, spawnedLog?: string) {
    const logFile = spawnedLog && existsSync(spawnedLog) ? spawnedLog : null;
    let failure: ComfyStartFailure;
    if (error.code === 'python_not_found')
      failure = { message: MESSAGES.python_not_found, text: serverText('comfyLaunch.noPython') };
    else if (error.code === 'start_failed' || error.code === 'path_refused')
      failure = {
        message: MESSAGES[error.code],
        text: error.text,
      };
    else return;
    failures.set(extensionId, {
      failure: logFile ? { ...failure, log: true } : failure,
      logFile,
    });
  }

  async function cancelStart(
    why: string,
    extensionId?: string,
    installId?: string,
    byUser = false,
  ) {
    const attempt = starting;
    if (
      !attempt ||
      (extensionId && attempt.extensionId !== extensionId) ||
      (installId && attempt.installId !== installId)
    )
      return;
    if (byUser) attempt.stoppedByUser = true;
    attempt.controller.abort(new ComfyLaunchError('launcher_unavailable'));
    if (attempt.server) await stopServer(attempt.server, why);
  }

  async function requestExit(child: LaunchedProcess): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // The exit callback may still be queued. Never retry a signal against an exited PID.
      if (child.exitCode == null && child.signalCode == null) killTree(child.pid);
      return await Promise.race([
        child.exited.then(() => true),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), options.stopTimeoutMs ?? 5_000);
        }),
      ]);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async function stopServer(server: Running, why: string): Promise<boolean> {
    if (server.stopping) return server.stopping;
    if (starting?.server === server) {
      // A cancelled launch still needs an owner after withStart releases its reservation.
      delete starting.server;
      server.cleanupOnly = true;
      running.set(server.handle, server);
    } else if (running.get(server.handle) !== server) return true;
    server.stopping = requestExit(server.process);
    const stopped = await server.stopping;
    delete server.stopping;
    if (stopped) {
      options.log('info', `[${server.extensionId}] stopped the ComfyUI it started (${why})`);
    } else {
      options.log('error', `[${server.extensionId}] could not confirm ComfyUI stopped (${why})`);
      changed(server.extensionId);
    }
    return stopped;
  }

  async function launch(
    ext: LaunchExtension,
    entry: Awaited<ReturnType<typeof find>>,
    attempt: PendingStart,
    profile: ComfyLaunchProfile,
    idleMinutes: number,
  ): Promise<ExtensionComfyStartResult> {
    const plan = planOf(entry.install, platform);
    const port = await pickPort();
    const { signal } = attempt.controller;
    signal.throwIfAborted();
    const childEnv: Record<string, string> = { PYTHONUNBUFFERED: '1' };
    for (const key of PASSED_ENV) {
      const value = env[key];
      if (value !== undefined) childEnv[key] = value;
    }
    // Fixed: no shell and no caller text; only the profile flags come from an allowlist.
    const argv = [
      plan.executable,
      '-s',
      plan.script,
      '--listen',
      '127.0.0.1',
      '--port',
      String(port),
      '--disable-auto-launch',
      ...COMFY_LAUNCH_PROFILES[profile],
    ];
    const logsDir = options.logsDir(ext.id);
    mkdirSync(logsDir, { recursive: true });
    const logFile = path.join(logsDir, 'comfyui.log');
    let child: LaunchedProcess;
    try {
      child = spawn(argv, { cwd: plan.cwd, env: childEnv, logFile });
    } catch (error) {
      // A damaged or missing program never ran, so there is no log to open.
      options.log('error', `[${ext.id}] could not run ComfyUI's program: ${String(error)}`);
      throw new ComfyLaunchError(
        'start_failed',
        'Its program could not run.',
        serverText('comfyLaunch.program'),
      );
    }
    attempt.logFile = logFile;
    const url = `http://127.0.0.1:${port}`;
    const server: Running = {
      handle: `cs_${randomUUID()}`,
      installId: entry.installId,
      url,
      profile,
      startedAt: new Date().toISOString(),
      idleMinutes,
      extensionId: ext.id,
      process: child,
      lastActive: Date.now(),
    };
    attempt.server = server;
    recordServer(server.handle, child.pid);
    changed(ext.id);
    let exited = false;
    void child.exited.then(() => {
      exited = true;
      rmSync(pidFileOf(server.handle), { force: true });
      if (attempt.server === server) delete attempt.server;
      if (running.delete(server.handle)) {
        if (!server.stopping) options.log('warn', `[${ext.id}] the ComfyUI it started exited`);
        changed(ext.id);
      }
    });
    options.log(
      'info',
      `[${ext.id}] starting ComfyUI ${entry.install.label} on ${url} (pid ${child.pid})`,
    );
    const deadline = Date.now() + healthTimeoutMs;
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      if (exited) break;
      const script = await serverScript(url, AbortSignal.any([signal, AbortSignal.timeout(1_000)]));
      if (script === plan.script && !signal.aborted && !exited) {
        delete attempt.server;
        server.lastActive = Date.now();
        running.set(server.handle, server);
        changed(ext.id);
        return { state: 'running', handle: server.handle, url, attached: false };
      }
      signal.throwIfAborted();
      await Bun.sleep(healthIntervalMs);
    }
    await stopServer(server, exited ? 'exited during start' : 'no health answer');
    const tail = logTail(logFile);
    throw new ComfyLaunchError(
      'start_failed',
      exited
        ? `It exited.${tail ? ` Log tail: ${tail}` : ''}`
        : `No answer within ${Math.round(healthTimeoutMs / 1000)} s.`,
      exited
        ? serverText('comfyLaunch.exited')
        : serverText('comfyLaunch.noAnswer', { seconds: Math.round(healthTimeoutMs / 1000) }),
    );
  }

  /** ComfyUI's own queue, which also holds what the user runs in its interface. */
  async function queueBusy(url: string) {
    try {
      const response = await fetchFn(`${url}/queue`, {
        signal: AbortSignal.timeout(2_000),
        redirect: 'error',
      });
      if (!response.ok) return false;
      const body = (await response.json()) as {
        queue_running?: unknown[];
        queue_pending?: unknown[];
      } | null;
      return Boolean(body?.queue_running?.length || body?.queue_pending?.length);
    } catch {
      return false;
    }
  }

  let checking = false;
  async function checkIdle() {
    for (const server of running.values()) {
      if (server.cleanupOnly) {
        void stopServer(server, 'cancelled launch');
        continue;
      }
      if (server.held) continue;
      if (options.activeJobs() > 0 || (await queueBusy(server.url))) server.lastActive = Date.now();
      // The user may have opened its interface, or a job arrived, while ComfyUI answered.
      else if (
        !server.held &&
        options.activeJobs() === 0 &&
        Date.now() - server.lastActive >= server.idleMinutes * 60_000
      )
        void stopServer(server, `idle ${server.idleMinutes} min`);
    }
  }
  const idleTimer = setInterval(() => {
    if (checking) return;
    checking = true;
    void checkIdle().finally(() => {
      checking = false;
    });
  }, options.idleCheckMs ?? 30_000);
  idleTimer.unref?.();

  const owned = (ext: LaunchExtension, handle: unknown) => {
    const server = typeof handle === 'string' ? running.get(handle) : undefined;
    if (!server || server.extensionId !== ext.id) throw new ComfyLaunchError('not_owned');
    return server;
  };

  const servers = (extensionId: string) =>
    [...running.values()]
      .filter((server) => !server.cleanupOnly && server.extensionId === extensionId)
      .map((server) => ({ ...summary(server), ...(server.held ? { held: true } : {}) }));

  async function stopAll(extensionId: string) {
    for (const [id, request] of requests)
      if (request.extensionId === extensionId) requests.delete(id);
    await Promise.all([
      cancelStart('extension turned off', extensionId),
      ...[...running.values()]
        .filter((server) => server.extensionId === extensionId)
        .map((server) => stopServer(server, 'extension turned off')),
    ]);
  }

  const isStarting = (extensionId: string) => starting?.extensionId === extensionId;

  return {
    isStarting,
    cancelStart: (extensionId) => cancelStart('stopped by the user', extensionId, undefined, true),
    startingSince: (extensionId) =>
      starting?.extensionId === extensionId ? (starting.since ?? null) : null,
    failure: (extensionId) => failures.get(extensionId)?.failure ?? null,
    failureLog: (extensionId) => failures.get(extensionId)?.logFile ?? null,
    hold(handle) {
      const server = running.get(handle);
      if (!server) throw new ComfyLaunchError('not_owned');
      if (server.held) return;
      server.held = true;
      changed(server.extensionId);
    },
    async userStop(handle, force) {
      const server = running.get(handle);
      if (!server) throw new ComfyLaunchError('not_owned');
      if (
        !force &&
        ((options.comfyJobs?.() ?? options.activeJobs()) > 0 || (await queueBusy(server.url)))
      )
        return 'busy';
      if (!(await stopServer(server, 'stopped by the user')))
        throw new Error(
          'Studio could not confirm that ComfyUI stopped. Check its status and retry.',
        );
      changed(server.extensionId);
      return 'stopped';
    },
    async installs(ext) {
      const grants = options.trust.comfyGrants(ext.id);
      return Promise.all(
        (await detected()).map(async ({ install, flavor, installId }) => {
          const own = [...running.values()].find((server) => server.installId === installId);
          let startable = false;
          if (flavor !== 'desktop')
            try {
              planOf(install, platform);
              startable = true;
            } catch {
              startable = false;
            }
          const url = own
            ? own.cleanupOnly
              ? null
              : own.url
            : starting?.installId === installId
              ? null
              : (await answering(install)).url;
          return {
            installId,
            label: install.label,
            flavor,
            version: install.version ?? null,
            granted: Boolean(grants[installId]),
            startable,
            running: url
              ? { url, owner: own?.extensionId === ext.id ? 'extension' : 'other' }
              : null,
          } satisfies ExtensionComfyInstall;
        }),
      );
    },
    async start(ext, installId, rawOptions) {
      const { profile, idleMinutes } = readOptions(rawOptions);
      let pending: PendingStart | undefined;
      return withStart<ExtensionComfyStartResult>(ext, installId, async (entry, attempt) => {
        pending = attempt;
        if (entry.flavor === 'desktop')
          return {
            state: 'user_action_required',
            reason: 'desktop',
            requestId: null,
            message:
              'Comfy Desktop starts its own server: call openDesktop, then the user clicks Launch in Desktop.',
          };
        if (!options.trust.comfyGrants(ext.id)[entry.installId]) {
          const request = askGrant(ext, entry);
          return {
            state: 'user_action_required',
            reason: 'grant',
            requestId: request.id,
            message: grantMessage(ext),
          };
        }
        const own = [...running.values()].find((server) => server.installId === entry.installId);
        if (own) {
          if (own.stopping || own.cleanupOnly) throw new ComfyLaunchError('busy');
          if (own.extensionId === ext.id) own.lastActive = Date.now();
          return {
            state: 'running',
            handle: own.extensionId === ext.id ? own.handle : null,
            url: own.url,
            attached: own.extensionId !== ext.id,
          };
        }
        const { signal } = attempt.controller;
        const { url, ambiguous } = await answering(entry.install, signal);
        signal.throwIfAborted();
        if (url) return { state: 'running', handle: null, url, attached: true };
        if (ambiguous)
          throw new ComfyLaunchError(
            'start_failed',
            'A running ComfyUI reported a relative path. Check its URL before starting another server.',
          );
        return launch(ext, entry, attempt, profile, idleMinutes);
      }).catch((error: unknown) => {
        // The user's Stop is an answer, not a failure, also for a start the extension's panel began.
        if (pending?.stoppedByUser) return { state: 'stopped' as const };
        throw error;
      });
    },
    async openDesktop(ext, installId) {
      return withStart<ExtensionComfyOpenResult>(ext, installId, (entry) => {
        if (entry.flavor !== 'desktop') throw new ComfyLaunchError('unknown_install');
        if (!options.trust.comfyGrants(ext.id)[entry.installId]) {
          const request = askGrant(ext, entry);
          return {
            state: 'user_action_required',
            reason: 'grant',
            requestId: request.id,
            message: grantMessage(ext),
          };
        }
        const app = desktopApp();
        if (!app) throw new ComfyLaunchError('desktop_not_found');
        openApp(app);
        options.log('info', `[${ext.id}] opened Comfy Desktop`);
        return { state: 'opened' };
      });
    },
    status(ext, handle) {
      try {
        return summary(owned(ext, handle));
      } catch {
        return null;
      }
    },
    async stop(ext, handle) {
      if (!(await stopServer(owned(ext, handle), 'stop')))
        throw new Error(
          'Studio could not confirm that ComfyUI stopped. Check its status and retry.',
        );
    },
    stopAll,
    servers,
    async state(titles) {
      const byInstall = new Map((await detected()).map((entry) => [entry.installId, entry]));
      const ids = new Set([
        ...titles.keys(),
        ...[...running.values()].map((server) => server.extensionId),
      ]);
      return {
        requests: [...requests.values()],
        extensions: [...ids].map((extensionId) => ({
          extensionId,
          title: titles.get(extensionId) ?? extensionId,
          grants: Object.entries(options.trust.comfyGrants(extensionId)).map(
            ([installId, grant]) => ({
              installId,
              label: grant.label,
              root: byInstall.get(installId)?.install.root ?? null,
              grantedAt: grant.grantedAt,
            }),
          ),
          servers: servers(extensionId),
          starting: isStarting(extensionId),
        })),
      };
    },
    pendingRequest: (extensionId) =>
      [...requests.values()].find((request) => request.extensionId === extensionId) ?? null,
    async allow(requestId) {
      const request = requests.get(requestId);
      if (!request) throw new ComfyLaunchError('request_not_found');
      requests.delete(requestId);
      if (!options.trust.get(request.extensionId)?.enabled)
        throw new ComfyLaunchError('launcher_unavailable');
      options.trust.grantComfy(request.extensionId, request.installId, {
        label: request.label,
        grantedAt: new Date().toISOString(),
      });
      options.log('info', `[${request.extensionId}] may start ComfyUI at ${request.label}`);
      changed(request.extensionId);
    },
    dismiss(requestId) {
      const request = requests.get(requestId);
      if (!request) throw new ComfyLaunchError('request_not_found');
      requests.delete(requestId);
      changed(request.extensionId);
    },
    async revoke(extensionId, installId) {
      options.trust.revokeComfy(extensionId, installId);
      await Promise.all([
        cancelStart('grant revoked', extensionId, installId),
        ...[...running.values()]
          .filter((server) => server.extensionId === extensionId && server.installId === installId)
          .map((server) => stopServer(server, 'grant revoked')),
      ]);
      changed(extensionId);
    },
    async shutdown() {
      closed = true;
      clearInterval(idleTimer);
      requests.clear();
      await Promise.all([
        cancelStart('Studio exit'),
        ...[...running.values()].map((server) => stopServer(server, 'Studio exit')),
      ]);
    },
  };
}
