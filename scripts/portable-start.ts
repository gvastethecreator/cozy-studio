import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import {
  isStudioReadyOutput,
  parseListeningUrl,
  portableServerArgv,
  resolvePortableLibraryDir,
} from './portableLaunch';
import { readBootstrapEnv, resolveStudioDataRoot } from '../apps/local-server/src/config';
import {
  isStalePortableLibraryLine,
  STALE_LINE_ENV,
} from '../apps/local-server/src/libraryLocation';
import { PORTABLE_STUDIO_LIBRARY_FOLDER_NAME } from '../packages/shared/src/onboardingContracts';
import { resolveUiDistDir, uiDistIsReady } from '../apps/local-server/src/uiStaticRoutes';
import { showStudioTrayIcon, type StudioTrayIconOptions } from './studioTrayIcon';
import {
  answeringServer,
  claimLibrary,
  launchLinuxPortable,
  publishPortablePort,
} from './portableLinux';

export interface PortableStartDependencies {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  spawnServer?: (argv: string[], options: { cwd: string; env: NodeJS.ProcessEnv }) => ChildProcess;
  openBrowser?: (url: string) => void;
  waitMs?: (ms: number) => Promise<void>;
  distReady?: (rootDir: string) => boolean;
  forwardOutput?: (chunk: string) => void;
  now?: () => number;
  listenDeadlineMs?: number;
  showTrayIcon?: (options: StudioTrayIconOptions) => void;
}

/**
 * An old path line that the folder beside app/ proves stale is not used for this start. The line
 * stays in .env.local until the server has repaired that folder or the user has answered.
 * Bun loads the file into the environment by itself, so the value in use is compared with the line.
 */
export function dropStaleLibraryLine(envPath: string, appRoot: string, env: NodeJS.ProcessEnv) {
  const pinned = env.STUDIO_LIBRARY_DIR?.trim();
  const beside = path.join(path.dirname(appRoot), PORTABLE_STUDIO_LIBRARY_FOLDER_NAME);
  if (!pinned || !existsSync(envPath)) return;
  const line = readBootstrapEnv(readFileSync(envPath, 'utf8')).STUDIO_LIBRARY_DIR?.trim();
  // A value that differs from the line was set outside the file, and stays.
  if (line !== pinned || !isStalePortableLibraryLine(pinned, beside)) return;
  env.STUDIO_LIBRARY_DIR = beside;
  env[STALE_LINE_ENV] = pinned;
}

export function openLocalBrowser(url: string) {
  const [command, args] =
    process.platform === 'win32'
      ? (['cmd', ['/d', '/c', 'start', '', url]] as const)
      : process.platform === 'darwin'
        ? (['open', [url]] as const)
        : (['xdg-open', [url]] as const);
  const browser = spawn(command, [...args], { detached: true, stdio: 'ignore', windowsHide: true });
  browser.once('error', () => console.warn(`Could not open a browser. Open ${url} manually.`));
  browser.unref();
}

function defaultSpawnServer(argv: string[], options: { cwd: string; env: NodeJS.ProcessEnv }) {
  return spawn(process.execPath, argv, {
    cwd: options.cwd,
    env: options.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** A process that a signal ended has no exit code. */
const hasEnded = (child: ChildProcess) => child.exitCode !== null || child.signalCode != null;

/** The launcher owns its one server until the child exits. */
function forwardSignalsToChild(child: ChildProcess) {
  if (typeof child.kill !== 'function') return () => {};
  let stopping = false;
  const stop = (signal: NodeJS.Signals) => {
    if (stopping || hasEnded(child)) return;
    stopping = child.kill(signal);
  };
  const interrupt = () => stop('SIGINT');
  const terminate = () => stop('SIGTERM');
  const onExit = () => {
    if (!hasEnded(child)) child.kill('SIGKILL');
  };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  process.on('exit', onExit);
  return () => {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
    process.off('exit', onExit);
  };
}

function portableEnvironment(cwd: string, dependencies: PortableStartDependencies) {
  const envPath = path.join(cwd, '.env.local');
  const env = dependencies.env
    ? { ...dependencies.env }
    : {
        ...(existsSync(envPath) ? readBootstrapEnv(readFileSync(envPath, 'utf8')) : {}),
        ...process.env,
      };
  const portable = env.STUDIO_PORTABLE === '1';
  const unpacked = existsSync(path.join(cwd, 'portable.json'));
  if (portable && unpacked && !dependencies.env) dropStaleLibraryLine(envPath, cwd, env);
  env.STUDIO_LIBRARY_DIR = resolvePortableLibraryDir({
    studioLibraryDir: env.STUDIO_LIBRARY_DIR,
    portable,
    unpackRoot: unpacked ? path.dirname(cwd) : cwd,
    homeDefault: path.join(resolveStudioDataRoot(env), 'Library'),
  });
  return { env, unpackedPortable: portable && unpacked };
}

export async function runPortableStart(dependencies: PortableStartDependencies = {}) {
  const cwd = dependencies.cwd ?? path.resolve(import.meta.dirname, '..');
  const { env, unpackedPortable } = portableEnvironment(cwd, dependencies);

  const libraryDir = env.STUDIO_LIBRARY_DIR!;
  const deadline = performance.now() + 35_000;
  for (;;) {
    const release = claimLibrary(libraryDir);
    try {
      const running = await answeringServer(libraryDir);
      if (running || release) {
        const started = await openOrStart(dependencies, cwd, env, unpackedPortable, running);
        if (release && started.child?.pid) started.child.once('exit', release);
        else release?.();
        return started;
      }
    } catch (error) {
      release?.();
      throw error;
    }
    if (performance.now() >= deadline)
      throw new Error('Studio is opening this Library. Wait a moment and open it again.');
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

async function openOrStart(
  dependencies: PortableStartDependencies,
  cwd: string,
  env: NodeJS.ProcessEnv,
  unpackedPortable: boolean,
  running?: string,
) {
  const libraryDir = env.STUDIO_LIBRARY_DIR!;
  const open = env.STUDIO_PORTABLE_BACKGROUND !== '1' && env.STUDIO_PORTABLE_RESTART !== '1';
  if (running) {
    console.log(`Cozy Studio is already open: ${running}`);
    if (open) (dependencies.openBrowser ?? openLocalBrowser)(running);
    return { url: running, libraryDir, child: null };
  }

  const distDir = resolveUiDistDir(env, cwd);
  const distReady = dependencies.distReady ?? uiDistIsReady;
  if (!distReady(distDir)) {
    if (unpackedPortable) {
      throw new Error(
        'The portable interface is missing. Extract the complete ZIP into a new folder and open the Cozy Studio launcher there. Keep your existing data folder.',
      );
    }
    throw new Error(
      'Build the UI first with `bun run build`. Portable start serves dist/ from one local-server process.',
    );
  }

  const child = (dependencies.spawnServer ?? defaultSpawnServer)(portableServerArgv(), {
    cwd,
    env,
  });
  let spawnError: Error | null = null;
  child.once('error', (error) => {
    spawnError = error;
  });
  const stopForwardingSignals = forwardSignalsToChild(child);
  child.once('exit', stopForwardingSignals);

  const startup: { url: string | null; ready: boolean } = { url: null, ready: false };
  const forward =
    dependencies.forwardOutput ??
    ((chunk: string) => {
      process.stdout.write(chunk);
    });
  // Latch complete stdout lines before a burst of unrelated logs can displace them.
  // A null fragment skips the rest of a line too long to be a startup message.
  let fragment: string | null = '';
  child.stdout?.on('data', (chunk) => {
    const text = String(chunk);
    forward(text);
    if (startup.ready) return;
    const lines = text.split('\n');
    const tail = lines.pop()!;
    for (const line of lines) {
      if (fragment !== null) {
        const complete = fragment + line;
        if (!startup.url) startup.url = parseListeningUrl(complete);
        else if (isStudioReadyOutput(complete)) {
          startup.ready = true;
          fragment = null;
          return;
        }
      }
      fragment = '';
    }
    fragment = fragment !== null && fragment.length + tail.length <= 4096 ? fragment + tail : null;
  });
  child.stderr?.on('data', (chunk) => forward(String(chunk)));

  try {
    const waitMs =
      dependencies.waitMs ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
    const now = dependencies.now ?? (() => performance.now());
    const deadline = now() + (dependencies.listenDeadlineMs ?? 30_000);
    while (!startup.url && now() < deadline) {
      if (spawnError) throw spawnError;
      if (hasEnded(child)) throw new Error('local-server exited before it started listening.');
      await waitMs(100);
    }
    const { url } = startup;
    if (!url) {
      throw new Error(
        'Studio timed out waiting for a listening URL. Reopen Studio. If it happens again, check the startup messages above.',
      );
    }

    if (hasEnded(child)) throw new Error('local-server exited during startup.');
    // The Windows tray icon Start goes through the root launcher so updates keep applying;
    // in a repo checkout it is the plain start script.
    (dependencies.showTrayIcon ?? showStudioTrayIcon)({
      flavor: 'portable',
      url: `${url}/`,
      healthUrl: `${url}/api/health`,
      cwd,
      start: unpackedPortable
        ? ['cmd.exe', '/d', '/c', 'Cozy Studio.bat']
        : ['bun', 'run', 'start'],
      startCwd: unpackedPortable ? path.dirname(cwd) : cwd,
    });

    // The page shows the progress from here on, so it opens before Studio is ready.
    if (child.pid) {
      try {
        child.once('exit', publishPortablePort(libraryDir, child.pid, url));
      } catch {
        console.warn('Could not save the local address for reopening this Library.');
      }
    }
    if (open) {
      (dependencies.openBrowser ?? openLocalBrowser)(url);
    }
    // No limit: a large database takes as long as it takes. An exit before this rolls an update back.
    while (!startup.ready) {
      if (spawnError) throw spawnError;
      if (hasEnded(child)) throw new Error('local-server exited before it was ready.');
      await waitMs(100);
    }
    if (spawnError) throw spawnError;
    if (hasEnded(child)) throw new Error('local-server exited during startup.');
    const pendingUpdate = path.join(cwd, '.update-pending');
    if (existsSync(pendingUpdate)) unlinkSync(pendingUpdate);
    return { url, libraryDir: env.STUDIO_LIBRARY_DIR, child };
  } catch (error) {
    stopForwardingSignals();
    if (!hasEnded(child) && typeof child.kill === 'function') child.kill();
    throw error;
  }
}

if (import.meta.main) {
  try {
    if (process.argv[2] === '--linux-launch') {
      const { env } = portableEnvironment(process.cwd(), {});
      await launchLinuxPortable(
        process.argv[3]!,
        process.argv.slice(4),
        env.STUDIO_LIBRARY_DIR!,
        openLocalBrowser,
      );
    } else {
      const started = await runPortableStart();
      const { child } = started;
      if (child) {
        if (!hasEnded(child)) await new Promise((resolve) => child.once('exit', resolve));
        process.exitCode = child.exitCode ?? 1;
      }
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
