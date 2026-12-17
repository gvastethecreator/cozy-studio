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

export async function runPortableStart(dependencies: PortableStartDependencies = {}) {
  const cwd = dependencies.cwd ?? path.resolve(import.meta.dirname, '..');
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
    unpackRoot: existsSync(path.join(cwd, 'portable.json')) ? path.dirname(cwd) : cwd,
    homeDefault: path.join(resolveStudioDataRoot(env), 'Library'),
  });

  const distDir = resolveUiDistDir(env, cwd);
  const distReady = dependencies.distReady ?? uiDistIsReady;
  if (!distReady(distDir)) {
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

  let combined = '';
  const forward =
    dependencies.forwardOutput ??
    ((chunk: string) => {
      process.stdout.write(chunk);
    });
  child.stdout?.on('data', (chunk) => {
    const text = String(chunk);
    combined += text;
    forward(text);
  });
  child.stderr?.on('data', (chunk) => {
    const text = String(chunk);
    combined += text;
    forward(text);
  });

  const waitMs =
    dependencies.waitMs ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  const now = dependencies.now ?? Date.now;
  const deadline = now() + (dependencies.listenDeadlineMs ?? 30_000);
  let url: string | null = null;
  while (now() < deadline) {
    if (spawnError) throw spawnError;
    url = parseListeningUrl(combined);
    if (url) break;
    if (hasEnded(child)) {
      throw new Error('local-server exited before it started listening.');
    }
    await waitMs(100);
  }
  if (!url) {
    child.kill();
    throw new Error('local-server did not report a listening URL before the deadline.');
  }

  // The Windows tray icon Start goes through the root launcher so updates keep applying;
  // in a repo checkout it is the plain start script.
  const unpackedPortable = portable && unpacked;
  (dependencies.showTrayIcon ?? showStudioTrayIcon)({
    flavor: 'portable',
    url: `${url}/`,
    healthUrl: `${url}/api/health`,
    cwd,
    start: unpackedPortable ? ['cmd.exe', '/d', '/c', 'Cozy Studio.bat'] : ['bun', 'run', 'start'],
    startCwd: unpackedPortable ? path.dirname(cwd) : cwd,
  });

  // The page shows the progress from here on, so it opens before Studio is ready.
  if (env.STUDIO_PORTABLE_RESTART !== '1') {
    (dependencies.openBrowser ?? openLocalBrowser)(url);
  }
  // No limit: a large database takes as long as it takes. An exit before this rolls an update back.
  while (!isStudioReadyOutput(combined)) {
    if (spawnError) throw spawnError;
    if (hasEnded(child)) throw new Error('local-server exited before it was ready.');
    await waitMs(100);
  }
  const pendingUpdate = path.join(cwd, '.update-pending');
  if (existsSync(pendingUpdate)) unlinkSync(pendingUpdate);
  return { url, libraryDir: env.STUDIO_LIBRARY_DIR, child };
}

if (import.meta.main) {
  try {
    const started = await runPortableStart();
    if (!hasEnded(started.child)) {
      await new Promise((resolve) => started.child.once('exit', resolve));
    }
    process.exitCode = started.child.exitCode ?? 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
