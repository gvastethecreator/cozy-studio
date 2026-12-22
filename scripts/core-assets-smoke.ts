#!/usr/bin/env bun
/** Build and boot the UI from a temporary checkout with every optional asset pack absent. */
import { cpSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createServer } from 'node:net';

const root = process.cwd();
const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'cozy-studio-core-assets-'));
const isolatedLibraryDir = path.join(tempRoot, '.local', 'library');
const isolatedProfileDir = path.join(tempRoot, '.local', 'profile');
const isolatedExtensionsDir = path.join(isolatedProfileDir, 'Extensions');
const expectedTempPrefix = normalize(path.join(os.tmpdir(), 'cozy-studio-core-assets-'));
if (!normalize(tempRoot).startsWith(expectedTempPrefix)) {
  throw new Error(`Unexpected core asset smoke path: ${tempRoot}`);
}

// Bun loads the checkout's `.env.local` into this process. Keep it, and any Studio or provider
// setting from the shell, out of every child: the scratch Studio must not see the developer's setup.
const DEVELOPER_ENV_KEY =
  /^(STUDIO_|COZY_|VITE_|CODEX_|GROK_|GOOGLE_|GEMINI_|NANO_BANANA_|XAI_|OPENAI_|FAL_|REPLICATE_|COMFY|ANTIGRAVITY_|AGY_|ANTHROPIC_)/i;
const childEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !DEVELOPER_ENV_KEY.test(key)),
);

function normalize(filePath: string) {
  return filePath.replaceAll('\\', '/');
}

function shouldCopy(source: string) {
  const relative = normalize(path.relative(root, source));
  if (!relative) return true;
  if (
    relative === '.git' ||
    relative.startsWith('.git/') ||
    relative === '.scratch' ||
    relative.startsWith('.scratch/') ||
    relative === '.tmp' ||
    relative.startsWith('.tmp/') ||
    relative === 'tmp' ||
    relative.startsWith('tmp/') ||
    relative === '.local' ||
    relative.startsWith('.local/') ||
    relative === 'logs' ||
    relative.startsWith('logs/') ||
    relative.startsWith('.env') ||
    relative === 'dist' ||
    relative.startsWith('dist/') ||
    relative === 'node_modules' ||
    (relative.startsWith('assets/recipes/') &&
      !/^assets\/recipes\/cards\/(?:responsive\/\d+\/)?recipe-styles\.webp$/.test(relative)) ||
    (relative.startsWith('assets/workflow-cards/') &&
      relative !== 'assets/workflow-cards/default.webp') ||
    relative.startsWith('node_modules/')
  ) {
    return false;
  }
  return true;
}

async function findAvailablePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Could not reserve a preview port'));
        return;
      }
      server.close((error) => (error ? reject(error) : resolve(address.port)));
    });
  });
}

async function waitForPreview(url: string, child: ChildProcessWithoutNullStreams) {
  const deadline = Date.now() + 20_000;
  let lastError = 'preview did not respond';

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Preview exited early with code ${child.exitCode}`);
    }
    try {
      const response = await fetch(`${url}/api/health`);
      if (response.ok) {
        const health = (await response.json()) as { ok?: boolean; libraryDir?: string };
        if (health.ok && path.resolve(health.libraryDir ?? '') === isolatedLibraryDir) return;
        lastError = 'Health response did not use the isolated Studio Library';
      } else {
        lastError = `HTTP ${response.status}`;
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await Bun.sleep(100);
  }

  throw new Error(`Preview readiness timed out: ${lastError}`);
}

/** Windows can keep the stopped preview's files locked for a few seconds after taskkill. */
async function removeTempRoot() {
  for (let attempt = 1; ; attempt++) {
    try {
      await rm(tempRoot, { recursive: true, force: true });
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EBUSY' || attempt >= 40) throw error;
      await Bun.sleep(500);
    }
  }
}

async function stopPreview(child: ChildProcessWithoutNullStreams) {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32' && child.pid) {
    const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
    const termination = spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      // taskkill blocks JS while it stops the tree; count only the wait for close.
      await Promise.race([
        closed,
        new Promise<void>((_, reject) => {
          timeout = setTimeout(
            () =>
              reject(
                termination.error ??
                  new Error(
                    `Preview process did not close after termination (taskkill exit ${termination.status}).`,
                  ),
              ),
            2_000,
          );
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
    return;
  }
  child.kill('SIGTERM');
  await Promise.race([
    new Promise<void>((resolve) => child.once('exit', () => resolve())),
    Bun.sleep(2_000),
  ]);
  if (child.exitCode === null) child.kill('SIGKILL');
}

async function runBrowserSmoke(tempDir: string, baseUrl: string) {
  const child = spawn(
    'node',
    [
      path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
      path.join(tempDir, 'scripts', 'core-assets-browser-smoke.ts'),
      `--url=${baseUrl}`,
      `--library-dir=${isolatedLibraryDir}`,
      `--screenshot=${path.join(root, '.scratch', 'screenshots', 'core-assets-smoke', 'library-url.png')}`,
    ],
    {
      cwd: tempDir,
      env: childEnv,
      windowsHide: true,
    },
  );
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += String(chunk);
  });
  child.stderr.on('data', (chunk) => {
    output += String(chunk);
  });

  const exitCode = await new Promise<number | null>((resolve, reject) => {
    const timeoutId = setTimeout(() => resolve(null), 120_000);
    child.once('error', (error) => {
      clearTimeout(timeoutId);
      reject(error);
    });
    child.once('close', (code) => {
      clearTimeout(timeoutId);
      resolve(code);
    });
  });
  if (exitCode === null) {
    await stopPreview(child);
    throw new Error(`Core asset browser smoke timed out.\n${output}`);
  }
  if (exitCode !== 0) {
    throw new Error(`Core asset browser smoke failed with code ${exitCode}.\n${output}`);
  }

  const resultLine = output.split(/\r?\n/).findLast((line) => line.startsWith('{"ok":'));
  if (!resultLine) throw new Error(`Core asset browser smoke returned no result.\n${output}`);
  return JSON.parse(resultLine) as { routes: string[] };
}

let preview: ChildProcessWithoutNullStreams | null = null;
try {
  // Copy the checkout's source inventory, not ignored worktrees or local runtime data.
  const inventory = spawnSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, encoding: 'utf8', windowsHide: true },
  );
  if (inventory.status !== 0) throw new Error('Cannot list source files for the core asset smoke.');
  for (const relative of inventory.stdout.split('\0').filter(Boolean)) {
    const source = path.join(root, relative);
    if (!shouldCopy(source) || !existsSync(source)) continue;
    const destination = path.join(tempRoot, relative);
    mkdirSync(path.dirname(destination), { recursive: true });
    cpSync(source, destination);
  }
  symlinkSync(
    path.join(root, 'node_modules'),
    path.join(tempRoot, 'node_modules'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );

  const result = spawnSync(process.execPath, ['x', 'vp', 'build'], {
    cwd: tempRoot,
    env: { ...childEnv, VITE_STUDIO_API_BASE: '' },
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status !== 0) {
    process.stderr.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    process.exitCode = 1;
  } else {
    const port = await findAvailablePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    // The UI asks the server to download the default starter pack when no style pack exists.
    // The server skips that once this marker is in its install folder (extensionRoutes.ts).
    mkdirSync(isolatedExtensionsDir, { recursive: true });
    writeFileSync(path.join(isolatedExtensionsDir, '.default-pack-offered'), 'core-assets smoke\n');
    preview = spawn(process.execPath, ['apps/local-server/src/index.ts'], {
      cwd: tempRoot,
      env: {
        ...childEnv,
        // Installed extensions, sign-in files and preview caches live under these profile folders.
        // ponytail: macOS resolves them under HOME; isolate HOME too if this smoke runs there.
        LOCALAPPDATA: isolatedProfileDir,
        XDG_DATA_HOME: isolatedProfileDir,
        XDG_STATE_HOME: isolatedProfileDir,
        STUDIO_EXTENSION_INSTALL_DIR: isolatedExtensionsDir,
        STUDIO_SECRET_STORE: 'file',
        STUDIO_LIBRARY_DIR: isolatedLibraryDir,
        STUDIO_IMAGES_DIR: path.join(tempRoot, '.local', 'images'),
        STUDIO_SERVER_PORT: String(port),
        STUDIO_CODEX_WS_PORT: String(port + 1),
        STUDIO_UI_DIST: path.join(tempRoot, 'dist'),
      },
      windowsHide: true,
    });
    let previewOutput = '';
    preview.stdout.on('data', (chunk) => {
      previewOutput += String(chunk);
    });
    preview.stderr.on('data', (chunk) => {
      previewOutput += String(chunk);
    });
    await waitForPreview(baseUrl, preview);
    const extensionsResponse = await fetch(`${baseUrl}/api/extensions`);
    if (!extensionsResponse.ok) {
      throw new Error(`Scratch Studio extension list failed: HTTP ${extensionsResponse.status}`);
    }
    const { extensions } = (await extensionsResponse.json()) as { extensions: unknown[] };
    if (extensions.length > 0) {
      throw new Error(`Scratch Studio found ${extensions.length} extensions; packs must be absent`);
    }
    // Same request the UI sends; it must not start the default starter pack download.
    const defaultPackResponse = await fetch(`${baseUrl}/api/extensions/default-pack`, {
      method: 'POST',
    });
    const defaultPack = defaultPackResponse.ok
      ? ((await defaultPackResponse.json()) as { state?: string })
      : { state: `HTTP ${defaultPackResponse.status}` };
    if (defaultPack.state !== 'skipped') {
      throw new Error(
        `Scratch Studio default pack state is ${defaultPack.state}; expected skipped`,
      );
    }
    let browserResult: { routes: string[] };
    try {
      browserResult = await runBrowserSmoke(tempRoot, baseUrl);
    } catch (error) {
      if (previewOutput.trim()) process.stderr.write(previewOutput);
      throw error;
    }
    console.log(
      JSON.stringify(
        {
          ok: true,
          optionalPacksPresent: false,
          isolatedLibrary: true,
          build: 'vp build',
          browser: 'playwright chromium',
          routes: browserResult.routes,
          assetFailures: 0,
        },
        null,
        2,
      ),
    );
  }
} finally {
  if (preview) await stopPreview(preview);
  await removeTempRoot();
}
