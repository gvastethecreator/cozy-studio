import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'node:child_process';
import {
  closeSync,
  fstatSync,
  mkdirSync,
  openSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { resolveStudioDataRoot } from '../apps/local-server/src/config';
import {
  readStudioServerDiscovery,
  removeStudioServerDiscovery,
  writeStudioServerDiscovery,
} from '../apps/local-server/src/serverDiscovery';
import { version } from '../package.json';
import { portableStudioUrl } from './portableLaunch';

// The MCP discovery file can belong to another Library. This is only a hint,
// never a lock. The running server must confirm the folder before we use it.
function libraryPath(library: string) {
  let folder = path.resolve(library);
  try {
    folder = realpathSync.native(folder);
  } catch {
    // The startup page can be waiting for a disconnected drive.
  }
  return process.platform === 'win32' ? folder.toLowerCase() : folder;
}

function discovery(library: string) {
  const key = createHash('sha256').update(libraryPath(library)).digest('hex');
  return path.join(resolveStudioDataRoot(), 'instances', key);
}

// File locks belong to the launcher process and vanish even on an unclean exit.
export function claimLibrary(library: string) {
  const dir = discovery(library);
  mkdirSync(dir, { recursive: true });
  const lock = new DatabaseSync(path.join(dir, 'launcher.sqlite'));
  try {
    lock.exec('BEGIN EXCLUSIVE');
    return () => lock.close();
  } catch (error) {
    lock.close();
    if ((error as { errcode?: number }).errcode !== 5) throw error; // SQLITE_BUSY
    return null;
  }
}

export function publishPortablePort(library: string, pid: number, url: string) {
  const dir = discovery(library);
  const stale = readStudioServerDiscovery(dir);
  if (stale) removeStudioServerDiscovery(dir, stale.pid);
  writeStudioServerDiscovery(dir, {
    port: Number(new URL(url).port),
    pid,
    startedAt: new Date().toISOString(),
    version,
  });
  return () => removeStudioServerDiscovery(dir, pid);
}

function desktopEntry(launcher: string, install: boolean) {
  const dir = path.join(resolveStudioDataRoot(), '..', 'applications');
  const file = path.join(dir, 'cozy-studio.desktop');
  if (!install) {
    rmSync(file, { force: true });
    console.log(`Removed ${file}`);
    return;
  }
  if (/[\r\n]/.test(launcher)) throw new Error('Move Studio to a path without line breaks.');
  // Desktop entries decode string escapes before parsing quoted Exec arguments.
  const exec = launcher
    .replace(/["`$\\]/g, '\\$&')
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '%%');
  const icon = path.join(path.dirname(launcher), 'app/tray/icon.png').replaceAll('\\', '\\\\');
  mkdirSync(dir, { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(
    temp,
    [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Cozy Studio',
      'Terminal=false',
      `Exec=/bin/bash "${exec}"`,
      `Icon=${icon}`,
      'Categories=Graphics;',
      '',
    ].join('\n'),
    { flag: 'wx' },
  );
  renameSync(temp, file);
  console.log(`Installed ${file}`);
}

async function probeServer(library: string, cwd?: string) {
  const server = readStudioServerDiscovery(discovery(library));
  if (!server || server.port < 1 || server.port > 65535) return;
  const url = portableStudioUrl(server.port);
  try {
    const response = await fetch(`${url}/api/health`, {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    const body = (await response.json()) as {
      ok?: boolean;
      libraryDir?: string;
      runtime?: { cwd?: string };
      libraryLocation?: string;
    };
    if (
      response.ok &&
      body.ok &&
      typeof body.libraryDir === 'string' &&
      (body.runtime?.cwd || body.libraryLocation) &&
      (!cwd || body.runtime?.cwd === cwd || body.libraryLocation) &&
      libraryPath(library) === libraryPath(body.libraryDir)
    ) {
      if (body.libraryLocation) return { url };
      const updates = await fetch(`${url}/api/updates`, {
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!updates.ok) return;
      const { instanceId, phase } = (await updates.json()) as {
        instanceId: string;
        phase: string;
      };
      if (instanceId && phase) return { url, instanceId, phase };
    }
  } catch {
    // The progress page hands its port to the full server during startup.
  }
}

// A restart keeps the same Library and often the same port. As in the updater,
// only a different instance can confirm that the hand-off finished. A download can take
// minutes and its page shows the progress, so it opens at once.
export async function answeringServer(library: string, cwd?: string) {
  const deadline = performance.now() + 35_000;
  let server = await probeServer(library, cwd);
  let retiring: string | undefined;
  if (!server) return;
  for (;;) {
    if (server?.phase === 'restarting') retiring = server.instanceId;
    if (server && (!retiring || server.instanceId !== retiring)) return server.url;
    if (performance.now() >= deadline)
      throw new Error('Studio is restarting. Wait a moment and open it again.');
    await new Promise((resolve) => setTimeout(resolve, 250));
    server = await probeServer(library, cwd);
  }
}

export async function launchLinuxPortable(
  launcher: string,
  args: string[],
  library: string,
  open: (url: string) => void,
) {
  const cwd = process.cwd();
  if (args.length === 1 && args[0] === '--stop') {
    const url = await answeringServer(library, cwd);
    if (!url) throw new Error('No Studio is answering for this folder.');
    const response = await fetch(`${url}/api/updates/stop`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    const result = (await response.json()) as { stopping?: boolean; error?: string };
    if (!response.ok || !result.stopping) throw new Error(result.error ?? 'Could not stop Studio.');
    console.log('Stopping Cozy Studio.');
    return;
  }
  if (
    args.length === 1 &&
    ['--install-desktop-entry', '--remove-desktop-entry'].includes(args[0]!)
  ) {
    return desktopEntry(launcher, args[0] === '--install-desktop-entry');
  }
  if (args.length)
    throw new Error('Use --foreground, --stop, --install-desktop-entry or --remove-desktop-entry.');
  if (!path.isAbsolute(library)) throw new Error('STUDIO_LIBRARY_DIR must be absolute.');
  const running = await answeringServer(library);
  if (running) {
    console.log(`Cozy Studio: ${running}`);
    open(running);
    return;
  }
  const log = path.join(library, 'logs', 'portable.log');
  mkdirSync(path.dirname(log), { recursive: true });
  const fd = openSync(log, 'a+', 0o600);
  try {
    const start = fstatSync(fd).size;
    // setsid makes the root launcher the session leader. It owns the lock until
    // Stop, including the gap between the old and new servers on exit 75.
    const child = spawn('setsid', ['/bin/bash', launcher, '--foreground'], {
      cwd: path.dirname(launcher),
      env: { ...process.env, STUDIO_PORTABLE_BACKGROUND: '1', STUDIO_PORTABLE_NONINTERACTIVE: '1' },
      stdio: ['ignore', fd, fd],
    });
    let failure: Error | undefined;
    child.once('error', (error) => {
      failure = error;
    });
    child.unref();
    const deadline = performance.now() + 35_000;
    while (performance.now() < deadline) {
      if (failure) throw failure;
      // 73 means the other launcher holds the folder lock. Wait for its server.
      const url = await answeringServer(library);
      if (url) {
        console.log(`Cozy Studio: ${url}`);
        open(url);
        return;
      }
      if (child.signalCode || (child.exitCode !== null && child.exitCode !== 73)) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const end = fstatSync(fd).size;
    const tail = Buffer.alloc(Math.max(0, Math.min(end - start, 4096)));
    readSync(fd, tail, 0, tail.length, end - tail.length);
    throw new Error(`Cozy Studio did not answer.\n${tail.toString().trim()}`);
  } catch (error) {
    throw new Error(`${error instanceof Error ? error.message : String(error)}\nLog: ${log}`);
  } finally {
    closeSync(fd);
  }
}
