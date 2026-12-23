import { existsSync, rmSync } from 'node:fs';
import { getSubscriptionAuthController } from './auth/controller';
import { getGoogleCredentialsStore } from './auth/googleCredentials';
import { getSettings } from './config';
import { stopAppServer } from './codex/processSupervisor';
import { migrateDb } from './db/migrations';
import { closeDb } from './db/connection';
import { ensureDefaultWorkspace } from './db/workspaces';
import { LIBRARY_FOLDERS, ensureLibrary, resolveLibraryPath } from './library';
import { ensureDefaultLibrary } from './libraries';
import { log } from './logger';
import { loadCustomProviders } from './providers/custom/customProviderStore';
import { closeRotatingLogs } from './rotatingLog';
import { claimMaintenance } from './storageMaintenance';

const LIBRARY_RESET_TARGETS = ['library.sqlite', ...LIBRARY_FOLDERS] as const;

interface SearchIndex {
  file: string;
  stop(): Promise<void>;
}

export async function resetStudioData(
  worker: { resetWorkerState(): Promise<void> },
  search: SearchIndex,
) {
  // One lock for all Library maintenance; the API answers 503 to other routes until it ends.
  const release = claimMaintenance('resetting');
  try {
    return await wipeStudioData(worker, search);
  } finally {
    release();
  }
}

async function wipeStudioData(worker: { resetWorkerState(): Promise<void> }, search: SearchIndex) {
  await worker.resetWorkerState();
  await stopAppServer();
  await Promise.all([
    getSubscriptionAuthController().logout('codex'),
    getSubscriptionAuthController().logout('xai'),
    getSubscriptionAuthController().logout('google'),
  ]);
  try {
    getGoogleCredentialsStore().clear('all');
  } catch {
    // Best effort: preserve reset completion if credentials store is absent or unwritable.
  }
  // The server holds this Library's SQLite index open outside the Library on Windows.
  await search.stop();
  rmSync(search.file, { force: true });
  closeDb();
  closeRotatingLogs();

  for (const target of LIBRARY_RESET_TARGETS) {
    const targetPath = resolveLibraryPath(target);
    if (existsSync(targetPath)) {
      rmSync(targetPath, { recursive: true, force: true });
    }
  }

  ensureLibrary();
  migrateDb();
  // The new database has no added providers; without this the server lists them until it restarts.
  loadCustomProviders();
  ensureDefaultLibrary();
  const defaultWorkspace = ensureDefaultWorkspace();
  const settings = getSettings();
  const defaultWorkspaceId = defaultWorkspace?.id ?? 'default';

  log(
    'warn',
    'reset',
    `Studio reset complete. Library recreated at ${settings.libraryDir}. Default workspace: ${defaultWorkspaceId}`,
  );

  return {
    ok: true,
    resetAt: new Date().toISOString(),
    libraryDir: settings.libraryDir,
    defaultWorkspaceId,
  };
}
