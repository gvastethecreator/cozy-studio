import { getSettings, resolveStudioDataRoot } from './config';
import { listRecoverableJobs } from './db/jobs';
import { createStudioApp } from './appFactory';
import { getProviderSecretStore } from './providers/secretStore';
import {
  listCustomProviderSecretNames,
  listProviderSecretNames,
} from './providers/providerSecretStatus';
import { providerDispatchHeld, scheduleRecoverableJobs } from './providerDispatchHold';
import { log } from './logger';
import { startEventLoopMonitor, trackRequest } from './eventLoopMonitor';
import { serveWithPortFallback } from './portUtils';
import { COMFY_START_TIMEOUT_SECONDS } from '../../../packages/shared/src/extensionApi/comfyLauncher';
import { getPromptWizardRequestIdleTimeout } from '../../../packages/prompt-wizard/domain/analysis/limits';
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

if (import.meta.main) {
  if (Bun.semver.order(Bun.version, MIN_BUN_VERSION) < 0) {
    console.error(
      `Cozy Studio needs Bun ${MIN_BUN_VERSION} or later; this is Bun ${Bun.version}. Run \`bun upgrade\` and start Studio again.`,
    );
    process.exit(1);
  }
  // Saved Provider Secrets load once, so readiness checks can read them synchronously.
  await getProviderSecretStore()
    .load(listProviderSecretNames())
    .catch(() => log('warn', 'server', 'Saved provider keys could not be read.'));
  const studio = await createStudioApp({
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
  const configuredPort = getSettings().serverPort;
  const hostname = '127.0.0.1';

  const { server, port: boundPort } = serveWithPortFallback({
    hostname,
    port: configuredPort,
    maxRequestBodySize: Math.max(LOCAL_EXTENSION_BODY_LIMIT, LIBRARY_ARCHIVE_MAX_BYTES + 64 * 1024),
    onPortConflict(attemptedPort, nextPort) {
      if (process.env.STUDIO_MANAGED_RESTART === '1' && process.env.STUDIO_PORTABLE !== '1') {
        throw new Error(
          `Studio backend port ${attemptedPort} is already in use. Close the conflicting server and restart Studio. The managed launcher must keep its configured API port.`,
        );
      }
      log('warn', 'server', `Port ${attemptedPort} is in use; attempting next port ${nextPort}...`);
    },
    fetch(req: Request, server: any) {
      const pathname = new URL(req.url).pathname;
      if (
        pathname === '/api/events' ||
        pathname === '/api/agent/events' ||
        pathname === '/api/workspaces/import' ||
        pathname === '/api/maintenance/storage/audit' ||
        // Waits while the user browses the OS folder dialog; the picker has its own timeout.
        pathname === '/api/system/pick-folder' ||
        /^\/api\/workspaces\/[^/]+\/export$/.test(pathname)
      ) {
        server.timeout(req, 0);
      } else {
        const timeout = getPromptWizardRequestIdleTimeout(req.method, pathname);
        if (timeout !== undefined) server.timeout(req, timeout);
      }

      const finished = trackRequest(`${req.method} ${pathname.slice(0, 120)}`);
      return Promise.resolve(
        studio.app.fetch(req, {
          waitForComfyStart: () => server.timeout(req, COMFY_START_TIMEOUT_SECONDS),
        }),
      ).finally(finished);
    },
  });

  log(
    'info',
    'server',
    `Local server listening on http://${hostname}:${boundPort}. Library: ${studio.config.libraryDir}`,
  );

  console.log(`Cozy Studio local-server listening on http://${hostname}:${boundPort}`);
  startEventLoopMonitor((lagMs, requests) =>
    log(
      'warn',
      'server',
      `The event loop was blocked for ${lagMs} ms; requests waited that long. ${
        requests.length > 0
          ? `Requests during it: ${requests.join('; ')}.`
          : 'No request overlapped it, so background work (worker or timers) held it.'
      }`,
    ),
  );

  const dataRoot = resolveStudioDataRoot();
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

  let shutdownPromise: Promise<void> | null = null;
  const shutdown = () => {
    if (!shutdownPromise) {
      // A file left behind names an ended process, which readers skip.
      try {
        removeStudioServerDiscovery(dataRoot);
      } catch {}
      shutdownPromise = shutdownStudioServer({
        stopHttpServer: () => server.stop(true),
        stopStudio: () => studio.shutdown(),
      });
    }
    return shutdownPromise;
  };

  // SIGINT, SIGTERM and POST /api/updates/stop. Exit code 0 also ends the dev launcher.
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
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, stopProcess);

  const recoverableJobs = listRecoverableJobs();
  // Runs repair from durable job state before any recovered job can settle.
  await studio.reconcileWorkflowRuns(recoverableJobs);
  const recovery = scheduleRecoverableJobs(
    recoverableJobs,
    (job) => studio.workerController.enqueueJob(job),
    providerDispatchHeld(),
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
