import { Hono, type Context } from 'hono';
import { serverText } from '../../../packages/shared/src/serverMessages';
import type { InputStoreMoveResult } from '../../../packages/shared/src';

import {
  findCatalogDuplicates,
  backfillStorageThumbnails,
  claimMaintenance,
  runningMaintenanceTask,
  type MaintenanceTask,
  compactStorageInlinePayloadFields,
  readStorageMaintenanceAuditInWorker,
  StorageMaintenanceBusyError,
  type CompactStorageMaintenanceOptions,
  type ThumbnailBackfillStorageMaintenanceOptions,
  type CatalogDuplicateScanOptions,
} from './storageMaintenance';
import { getDb } from './db/connection';
import { readInputStoreStatus } from './inputStore';
import { ensureDefaultLibrary } from './libraries';
import { readLibraryGrowth } from './libraryGrowth';
import { pruneToolingLogs } from './toolingLogMaintenance';

export function isMovingInputs() {
  return runningMaintenanceTask() === 'moving_inputs';
}

/** Runs one task under the server lock; a second task gets 409 with the name of the first. */
async function runLocked<T>(
  c: Context,
  task: MaintenanceTask | null,
  run: () => Promise<T>,
): Promise<Response> {
  let release: (() => void) | undefined;
  try {
    release = task ? claimMaintenance(task) : undefined;
  } catch (error) {
    if (error instanceof StorageMaintenanceBusyError) {
      return c.json(
        {
          error: error.message,
          errorText: error.errorText,
          code: 'maintenance_busy',
          task: error.task,
        },
        409,
      );
    }
    throw error;
  }
  try {
    return c.json(await run());
  } catch (error) {
    if (error instanceof StorageMaintenanceBusyError)
      return c.json({ error: error.message, errorText: error.errorText, task: error.task }, 409);
    throw error;
  } finally {
    release?.();
  }
}

// File copies, verification and database work all run off the HTTP thread.
function moveInputsInWorker(libraryDir: string, libraryId: string, dbPath: string) {
  return new Promise<InputStoreMoveResult>((resolve, reject) => {
    const worker = new Worker(new URL('./inputMoveWorker.ts', import.meta.url).href);
    worker.onmessage = (event: MessageEvent<InputStoreMoveResult | null>) => {
      worker.terminate();
      if (event.data) resolve(event.data);
      else reject(new Error('The input move stopped. Retry to finish the remaining files.'));
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error('The input move worker failed.'));
    };
    worker.postMessage({ libraryDir, libraryId, dbPath });
  });
}

interface MaintenanceRoutesDependencies {
  findDuplicates?: (input: CatalogDuplicateScanOptions) => ReturnType<typeof findCatalogDuplicates>;
  readStorageAudit?: typeof readStorageMaintenanceAuditInWorker;
  readGrowth?: () => ReturnType<typeof readLibraryGrowth>;
  compactStorage?: typeof compactStorageInlinePayloadFields;
  backfillThumbnails?: typeof backfillStorageThumbnails;
  pruneLogs?: typeof pruneToolingLogs;
  readInputStore?: () => ReturnType<typeof readInputStoreStatus>;
  moveInputs?: () => Promise<InputStoreMoveResult>;
  /** Why Studio should not be locked out of its database now (running or queued jobs), or null. */
  readBusyJobs?: () => { running: number; queued: number } | null;
}

async function readJsonBody<T>(request: Request): Promise<Partial<T>> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Partial<T>) : {};
  } catch {
    return {};
  }
}

export function createMaintenanceRoutes({
  findDuplicates = (input) => findCatalogDuplicates(getDb(), input),
  readStorageAudit = readStorageMaintenanceAuditInWorker,
  readGrowth = () => readLibraryGrowth(getDb()),
  compactStorage = compactStorageInlinePayloadFields,
  backfillThumbnails = backfillStorageThumbnails,
  pruneLogs = pruneToolingLogs,
  readInputStore = () => readInputStoreStatus(ensureDefaultLibrary().path),
  moveInputs = () => {
    const library = ensureDefaultLibrary();
    return moveInputsInWorker(library.path, library.id, getDb().filename);
  },
  readBusyJobs = () => null,
}: MaintenanceRoutesDependencies = {}) {
  const routes = new Hono();

  routes.post('/catalog/duplicates', async (c) => {
    const body = await readJsonBody<CatalogDuplicateScanOptions>(c.req.raw);
    if (typeof body.workspaceId !== 'string' || !body.workspaceId.trim()) {
      return c.json(
        { error: 'workspaceId is required', errorText: serverText('maintenance.workspace') },
        400,
      );
    }
    if (
      body.hashLimit !== undefined &&
      (!Number.isInteger(body.hashLimit) || body.hashLimit < 1 || body.hashLimit > 50)
    ) {
      return c.json(
        {
          error: 'hashLimit must be an integer from 1 to 50',
          errorText: serverText('maintenance.hashLimit'),
        },
        400,
      );
    }
    if (body.retrySkipped !== undefined && typeof body.retrySkipped !== 'boolean') {
      return c.json(
        {
          error: 'retrySkipped must be a boolean',
          errorText: serverText('maintenance.retrySkipped'),
        },
        400,
      );
    }
    if (body.mode !== undefined && !['exact', 'similar', 'both'].includes(body.mode)) {
      return c.json(
        {
          error: 'mode must be exact, similar or both',
          errorText: serverText('maintenance.scanMode'),
        },
        400,
      );
    }
    const workspaceId = body.workspaceId.trim();
    return runLocked(c, 'scanning', () =>
      findDuplicates({
        workspaceId,
        hashLimit: body.hashLimit,
        ...(body.retrySkipped !== undefined ? { retrySkipped: body.retrySkipped } : {}),
        ...(body.mode !== undefined ? { mode: body.mode } : {}),
      }),
    );
  });

  routes.get('/storage/audit', async (c) => c.json(await readStorageAudit()));

  routes.get('/library/growth', (c) => c.json(readGrowth()));

  routes.post('/storage/compact', async (c) => {
    const body = await readJsonBody<CompactStorageMaintenanceOptions>(c.req.raw);
    const vacuum = body.write === true && body.vacuum === true;
    // VACUUM holds the write lock for its whole run. A job's write would wait on the main thread
    // for up to the 5 s busy timeout and then fail, so VACUUM starts only when no job is active.
    const busyJobs = vacuum ? readBusyJobs() : null;
    if (busyJobs)
      return c.json(
        {
          error: `Compaction with VACUUM is busy: ${busyJobs.running} job(s) running and ${busyJobs.queued} queued; retry when they finish.`,
          errorText: serverText('maintenance.jobsVacuum', busyJobs),
        },
        409,
      );
    return runLocked(c, vacuum ? 'vacuuming' : body.write === true ? 'compacting' : null, () =>
      compactStorage({
        write: body.write === true,
        vacuum: body.vacuum === true,
        confirm: body.confirm ?? null,
      }),
    );
  });

  routes.post('/storage/thumbnails/backfill', async (c) => {
    const body = await readJsonBody<ThumbnailBackfillStorageMaintenanceOptions>(c.req.raw);
    return runLocked(c, body.write === true ? 'backfilling' : null, () =>
      backfillThumbnails({
        write: body.write === true,
        confirm: body.confirm ?? null,
        limit: typeof body.limit === 'number' ? body.limit : undefined,
      }),
    );
  });

  routes.get('/inputs', (c) => c.json(readInputStore()));

  // The user's Move inputs into the Input Store (ADR 0022). Jobs read these files, so it waits
  // until no job is running or queued.
  routes.post('/inputs/move', async (c) => {
    const busyJobs = readBusyJobs();
    if (busyJobs)
      return c.json(
        {
          error: `Moving inputs is busy: ${busyJobs.running} job(s) running and ${busyJobs.queued} queued; retry when they finish.`,
          errorText: serverText('maintenance.jobsMove', busyJobs),
        },
        409,
      );
    return runLocked(c, 'moving_inputs', moveInputs);
  });

  routes.post('/tooling/logs/prune', async (c) => {
    const body = await readJsonBody<{ retainPerTask?: number }>(c.req.raw);
    return c.json(pruneLogs(body.retainPerTask));
  });

  return routes;
}
