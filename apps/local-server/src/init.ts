import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getSettings, loadDotEnvLocal, resolveDefaultImagesDir, serializeEnvPath } from './config';
import { getSettingValue, setSettingValue } from './db/settings';
import { EDITABLE_STUDIO_SETTINGS_KEY, updateEditableStudioSettings } from './studioSettingsStore';
import { migrateDb } from './db/migrations';
import {
  isPortableDefaultLibrary,
  isUninitializedDatabase,
  settleLibraryLocation,
} from './libraryLocation';
import { LIBRARY_LOCATION_WAITING_MESSAGE } from '../../../packages/shared/src/libraryLocation';
import { getDb } from './db/connection';
import { loadCustomProviders } from './providers/custom/customProviderStore';
import { ensureDefaultWorkspace } from './db/workspaces';
import { ensureLibrary, resolveLibraryPath } from './library';
import { ensureDefaultLibrary, listLibraries, registerOutputDirectory } from './libraries';
import { log } from './logger';
import { recoverArchiveImports } from './archiveJournal';
import { recoverCatalogFileMoves } from './catalogFileMoves';
import { resolveExtensionInstallDir } from './extensionStore';
import { captureRemovedWorkflows } from './removedWorkflows';
import { hasWorkflowUsage } from './workflowModuleUsage';
import { markNewWorkflowInstallation } from './workflowOffers';

/**
 * Repairs a moved data folder before anything writes to it. A copy needs the user's answer, which
 * the server asks for before it comes here.
 */
function openSettledLibrary() {
  const location = settleLibraryLocation(getSettings().libraryDir);
  if (location.waiting) throw new Error(LIBRARY_LOCATION_WAITING_MESSAGE);
  if (location.folder !== getSettings().libraryDir)
    process.env.STUDIO_LIBRARY_DIR = location.folder;
}

export function initStudio() {
  loadDotEnvLocal();
  openSettledLibrary();
  ensureLibrary();
  const fresh = isUninitializedDatabase(getSettings().libraryDir);
  if (fresh) markNewWorkflowInstallation(resolveExtensionInstallDir());
  migrateDb();
  // A standalone init can create or rewrite settings before the server starts.
  const storage = { getSetting: getSettingValue, setSetting: setSettingValue };
  getDb()
    .transaction(() => {
      captureRemovedWorkflows(storage, fresh, (ids) =>
        hasWorkflowUsage(ids, {
          db: getDb(),
          libraryDirs: [getSettings().libraryDir, ...listLibraries().map((entry) => entry.path)],
        }),
      );
    })
    .immediate();
  loadCustomProviders(getDb());
  recoverArchiveImports(getDb(), ensureDefaultLibrary());
  const defaultWorkspace = ensureDefaultWorkspace();
  // A file move that a crash interrupted goes back to the path its catalog row names.
  const moves = recoverCatalogFileMoves();
  if (moves.rolledBack)
    log('warn', 'catalog', `Put back ${moves.rolledBack} file move(s) that a stop interrupted.`);
  for (const move of moves.unresolved)
    log(
      'error',
      'catalog',
      `Could not put back the file of image ${move.imageId}. Check ${move.fromPath} and ${move.toPath}.`,
    );
  const envPath = path.resolve(process.cwd(), '.env.local');
  const codexVersion = null;

  if (!existsSync(envPath)) {
    const settings = getSettings();
    // A portable install finds the data folder beside app/ by itself, so it can be moved.
    const portableDefault = isPortableDefaultLibrary(settings.libraryDir, process.cwd());
    writeFileSync(
      envPath,
      [
        ...(portableDefault ? [] : [`STUDIO_LIBRARY_DIR=${serializeEnvPath(settings.libraryDir)}`]),
        `STUDIO_SERVER_PORT=${settings.serverPort}`,
        `STUDIO_CODEX_WS_PORT=${settings.codexWsPort}`,
        `VITE_STUDIO_API_BASE=http://127.0.0.1:${settings.serverPort}`,
        `STUDIO_MAX_CONCURRENT_JOBS=${settings.workerLimits.global}`,
        ...Object.entries(settings.workerLimits.providers).map(
          ([provider, limit]) => `STUDIO_MAX_CONCURRENT_${provider.toUpperCase()}_JOBS=${limit}`,
        ),
        `CODEX_IMAGEGEN_MODEL=${settings.codexImagegenModel}`,
        `CODEX_IMAGEGEN_REASONING_EFFORT=${settings.codexImagegenReasoningEffort}`,
        '',
      ].join('\n'),
      'utf8',
    );
  }

  // A new Studio Library sends images to Pictures/Cozy Studio; onboarding can pick another folder.
  // Tests use temporary libraries and never touch the real Pictures folder.
  const testRun = Boolean(process.env.VITEST) && !process.env.STUDIO_IMAGES_DIR;
  if (!testRun && getSettingValue(EDITABLE_STUDIO_SETTINGS_KEY) === null) {
    const destination = registerOutputDirectory(resolveDefaultImagesDir());
    updateEditableStudioSettings(storage, {}, new Date().toISOString(), destination);
  }

  const workspaceId = defaultWorkspace?.id ?? 'default';
  const message = `Studio initialized. Default workspace: ${workspaceId}. Runtime readiness refresh scheduled.`;

  log('info', 'init', message);
  writeFileSync(
    resolveLibraryPath('logs', 'init.log'),
    `${new Date().toISOString()} ${message}\n`,
    { flag: 'a' },
  );

  return {
    settings: getSettings(),
    defaultWorkspaceId: workspaceId,
    codexVersion,
  };
}
