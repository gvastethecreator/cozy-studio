import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { getSettings, resolveStudioDataRoot } from './config';
import { resolveLibraryPath } from './library';
import { listRecoverableJobs } from './db/jobs';
import { createStudioApp } from './appFactory';
import {
  readLibraryLanguage,
  readyLibraryFolder,
  noteRetiredLine,
  removeLibraryLine,
  samePath,
  STALE_LINE_ENV,
} from './libraryLocation';
import { createLibraryHoldApp } from './libraryLocationHold';
import { runLibraryWorker } from './libraryLocationRun';
import { getProviderSecretStore } from './providers/secretStore';
import {
  listCustomProviderSecretNames,
  listProviderSecretNames,
} from './providers/providerSecretStatus';
import {
  providerDispatchHeld,
  recoverStartupQueue,
  scheduleRecoverableJobs,
} from './providerDispatchHold';
import { log } from './logger';
import { startEventLoopMonitor } from './eventLoopMonitor';
import { serveWithPortFallback } from './portUtils';
import { COMFY_START_TIMEOUT_SECONDS } from '../../../packages/shared/src/extensionApi/comfyLauncher';
import { beginSignalShutdown, shutdownStudioServer } from './serverShutdown';
import { STUDIO_RESTART_EXIT_CODE } from '../../../packages/shared/src/repositoryUpdates';
import { LOCAL_EXTENSION_BODY_LIMIT } from './localExtensionInstall';
import { LIBRARY_ARCHIVE_MAX_BYTES } from '../../../packages/shared/src/libraryArchive';
import { MIN_BUN_VERSION } from './imagePipeline';
import {
  isStudioServerDiscoveryEnabled,
  removeStudioServerDiscovery,
  writeStudioServerDiscovery,
} from './serverDiscovery';
import { readStudioStorage } from './studioStorage';
import { getDb } from './db/connection';
import studioPackage from '../../../package.json';

export { createStudioApp } from './appFactory';

/**
 * Listens at once with the small app of the data folder, while a child process repairs, updates or
 * asks. Returns when the folder is ready; `release` closes the small app.
 */
async function prepareLibrary(opened: string) {
  const { promise, resolve } = Promise.withResolvers<string>();
  // The portable launcher restores the previous app when an update cannot start.
  const updating = existsSync(path.join(process.cwd(), '.update-pending'));
  const hold = createLibraryHoldApp({
    opened,
    language: readLibraryLanguage(opened),
    run: (choice, onStep) => runLibraryWorker(opened, choice, onStep),
    onReady: (result) => resolve(result.folder),
    onFailed: updating
      ? (question) => {
          console.error(
            `Cozy Studio could not update its data folder: ${question.error?.detail ?? question.error?.code}`,
          );
          process.exit(1);
        }
      : undefined,
  });
  const { server, port } = serveWithPortFallback({
    hostname: '127.0.0.1',
    port: getSettings().serverPort,
    fetch: (req: Request) => hold.fetch(req),
    onPortConflict,
  });
  const dataRoot = resolveStudioDataRoot();
  if (isStudioServerDiscoveryEnabled(process.env)) {
    try {
      writeStudioServerDiscovery(dataRoot, {
        port,
        pid: process.pid,
        startedAt: new Date().toISOString(),
        version: studioPackage.version,
      });
    } catch {
      // Agents then find Studio on its default port only.
    }
  }
  // The portable launcher opens the browser when it reads this line, and waits for "ready".
  console.log(`Cozy Studio local-server listening on http://127.0.0.1:${port}`);
  console.log('[library] Working on the data folder. The Studio page shows the progress.');
  hold.begin();
  const folder = await promise;
  return {
    folder,
    port,
    release: async () => {
      // Let the page read the answer before the connection closes.
      await Bun.sleep(800);
      await server.stop(true);
    },
  };
}

/** The launcher did not use this old path line; drop it once the folder is settled elsewhere. */
function retireStaleLine(folder: string) {
  const line = process.env[STALE_LINE_ENV];
  delete process.env[STALE_LINE_ENV];
  if (!line || samePath(line, folder)) return;
  try {
    removeLibraryLine(path.join(process.cwd(), '.env.local'), line);
    console.log('[library] The data folder moved with Studio. Removed the old path line.');
  } catch (error) {
    log('warn', 'server', `Could not remove the old data folder line: ${String(error)}`);
    try {
      noteRetiredLine(folder, line);
    } catch (noteError) {
      log('warn', 'server', `Could not note the old data folder line: ${String(noteError)}`);
    }
  }
}

/** A managed launcher outside the portable ZIP calls one port, so Studio must not take another. */
function onPortConflict(attemptedPort: number, nextPort: number) {
  if (process.env.STUDIO_MANAGED_RESTART === '1' && process.env.STUDIO_PORTABLE !== '1') {
    throw new Error(
      `Studio backend port ${attemptedPort} is already in use. Close the conflicting server and restart Studio. The managed launcher must keep its configured API port.`,
    );
  }
  if (process.env.STUDIO_PORTABLE === '1' && attemptedPort === getSettings().serverPort)
    console.warn(`Port ${attemptedPort} is busy. Use the Studio address printed below.`);
  log('warn', 'server', `Port ${attemptedPort} is in use; attempting next port ${nextPort}...`);
}

if (import.meta.main) {
  if (Bun.semver.order(Bun.version, MIN_BUN_VERSION) < 0) {
    console.error(
      `Cozy Studio needs Bun ${MIN_BUN_VERSION} or later; this is Bun ${Bun.version}. Run \`bun upgrade\` and start Studio again.`,
    );
    process.exit(1);
  }
  const dataRoot = resolveStudioDataRoot();
  let shutdownPromise: Promise<void> | null = null;
  // Also covers a failed boot or portable rollback before the full server takes over.
  process.once('exit', () => {
    if (!isStudioServerDiscoveryEnabled(process.env)) return;
    try {
      removeStudioServerDiscovery(dataRoot);
    } catch {}
  });
  let shutdownTask: () => Promise<void> = async () => {};
  const shutdown = () => {
    if (!shutdownPromise) shutdownPromise = shutdownTask();
    return shutdownPromise;
  };
  const stopProcess = () => {
    void beginSignalShutdown({
      shutdown,
      exit: (code) => process.exit(code),
      reportError: (error) => {
        console.error(
          `Cozy Studio shutdown failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      },
    });
  };
  // Signals arrive during data-folder work too, long before the full server can shut down.
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, stopProcess);

  // Saved Provider Secrets load once, so readiness checks can read them synchronously.
  await getProviderSecretStore()
    .load(listProviderSecretNames())
    .catch(() => log('warn', 'server', 'Saved provider keys could not be read.'));
  // Before anything opens the database. A normal start only looks; anything more goes to a child.
  const opened = getSettings().libraryDir;
  const readyFolder = readyLibraryFolder(opened);
  const prepared = readyFolder === null ? await prepareLibrary(opened) : null;
  const folder = prepared?.folder ?? readyFolder!;
  if (folder !== opened) process.env.STUDIO_LIBRARY_DIR = folder;
  let studio: Awaited<ReturnType<typeof createStudioApp>>;
  try {
    retireStaleLine(folder);
    studio = await createStudioApp({
      checkUpdatesOnStart: true,
      offerDefaultWorkflows: true,
      restart:
        process.env.STUDIO_MANAGED_RESTART === '1'
          ? () => {
              // Restart even when shutdown fails or times out: after an update the old code must not
              // keep running, and the next start recovers any job still marked running.
              void beginSignalShutdown({
                shutdown,
                exit: () => process.exit(STUDIO_RESTART_EXIT_CODE),
                reportError: (error) =>
                  console.error('Studio restart did not shut down cleanly:', error),
              });
            }
          : undefined,
      stop: () => stopProcess(),
      readStorage: () => readStudioStorage(getSettings().libraryDir, getDb()),
    });
    // Custom providers load with the database, so their saved keys load after it.
    await getProviderSecretStore()
      .load(listCustomProviderSecretNames())
      .catch(() => log('warn', 'server', 'Saved custom provider keys could not be read.'));
  } finally {
    await prepared?.release();
  }
  const configuredPort = prepared?.port ?? getSettings().serverPort;
  const hostname = '127.0.0.1';

  const { server, port: boundPort } = serveWithPortFallback({
    hostname,
    port: configuredPort,
    maxRequestBodySize: Math.max(LOCAL_EXTENSION_BODY_LIMIT, LIBRARY_ARCHIVE_MAX_BYTES + 64 * 1024),
    onPortConflict,
    fetch(req: Request, server: any) {
      const pathname = new URL(req.url).pathname;
      if (
        pathname === '/api/events' ||
        pathname === '/api/agent/events' ||
        // A file operation may be waiting behind another one even with a one-image payload.
        /^\/api\/output-sources\/[^/]+\/(files|import)$/.test(pathname) ||
        (req.method !== 'GET' &&
          (pathname.startsWith('/api/catalog/') ||
            pathname.startsWith('/api/workspaces/') ||
            pathname.startsWith('/api/references'))) ||
        pathname === '/api/maintenance/storage/audit' ||
        pathname === '/api/maintenance/inputs/move' ||
        // Waits while the user browses the OS folder dialog; the picker has its own timeout.
        pathname === '/api/system/pick-folder' ||
        /^\/api\/workspaces\/[^/]+\/export$/.test(pathname)
      ) {
        server.timeout(req, 0);
      } else if (req.method === 'GET' && pathname === '/api/providers/antigravity/usage') {
        // Two sequential CLI probes can each take ten seconds.
        server.timeout(req, 30);
      }

      return studio.app.fetch(req, {
        waitForCatalogFiles: () => server.timeout(req, 0),
        waitForComfyStart: () => server.timeout(req, COMFY_START_TIMEOUT_SECONDS),
      });
    },
  });

  log(
    'info',
    'server',
    `Local server listening on http://${hostname}:${boundPort}. Library: ${studio.config.libraryDir}`,
  );

  console.log(`Cozy Studio local-server listening on http://${hostname}:${boundPort}`);
  console.log('Cozy Studio local-server ready');
  const marker = path.join(dataRoot, `stall-${boundPort}.txt`);
  try {
    const labels = readFileSync(marker, 'utf8').split('\n');
    unlinkSync(marker);
    // Never relay arbitrary file contents to the log.
    const known = new Set(studio.app.routes.map(({ method, path }) => `${method} ${path}`));
    const requests = labels.filter((label) => known.has(label));
    if (requests.length)
      log(
        'warn',
        'server',
        `Requests open during a previous event loop stall: ${requests.join('; ')}`,
      );
  } catch {
    // Normally there is no marker.
  }
  const monitor = startEventLoopMonitor(
    (lagMs, requests) =>
      log(
        'warn',
        'server',
        `The event loop was blocked for ${lagMs} ms; requests waited that long. ${
          requests.length > 0
            ? `Requests during it: ${requests.join('; ')}.`
            : 'No request overlapped it, so background work (worker or timers) held it.'
        }`,
      ),
    marker,
  );

  if (isStudioServerDiscoveryEnabled(process.env)) {
    try {
      const owner = writeStudioServerDiscovery(dataRoot, {
        port: boundPort,
        pid: process.pid,
        startedAt: new Date().toISOString(),
        version: studioPackage.version,
      });
      if (owner.pid !== process.pid)
        log(
          'warn',
          'server',
          `Another Studio (pid ${owner.pid}, port ${owner.port}) owns the server discovery file, so MCP clients keep using it. Set STUDIO_SERVER_DISCOVERY=off for proof or test servers.`,
        );
    } catch (error) {
      log('warn', 'server', `Could not write the server discovery file: ${String(error)}`);
    }
  }

  // The signal handlers were installed before the data-folder work. Now that the full server
  // exists, the same handlers shut it down through this replacement task.
  shutdownTask = async () => {
    // A file left behind names an ended process, which readers skip.
    try {
      removeStudioServerDiscovery(dataRoot);
    } catch {}
    monitor.stop();
    await shutdownStudioServer({
      stopHttpServer: () => server.stop(true),
      stopStudio: () => studio.shutdown(),
    });
  };

  const held = providerDispatchHeld();
  const recoverableJobs = held
    ? listRecoverableJobs()
    : recoverStartupQueue(getDb(), resolveLibraryPath('library.sqlite'));
  // Runs repair from durable job state before any recovered job can settle.
  await studio.reconcileWorkflowRuns(recoverableJobs);
  const recovery = scheduleRecoverableJobs(
    recoverableJobs,
    (job) => studio.workerController.enqueueJob(job),
    held,
  );
  if (recovery.held > 0) {
    log(
      'info',
      'worker',
      `Provider dispatch is held. Left ${recovery.held} queued/running job(s) unscheduled.`,
    );
  } else if (recovery.scheduled > 0) {
    log(
      'info',
      'worker',
      `Recovered ${recovery.scheduled} queued/running job(s) from the local database.`,
    );
  }
}
