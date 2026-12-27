import { listCustomProviderRecords } from './providers/custom/customProviderStore';
import { resolveCodexExecutable } from './providers/codex/codexExecutable';
import { createMcpRoutes } from './mcpRoutes';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { delimiter, relative, resolve } from 'node:path';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { routePath } from 'hono/route';
import { trackRequest } from './eventLoopMonitor';
import { createLibraryArchiveRoutes } from './libraryArchiveRoutes';
import { LOCAL_EXTENSION_BODY_LIMIT } from './localExtensionInstall';
import {
  getCodexWsUrl,
  getEnvLocalPath,
  getSettings,
  hasEnvLocalFile,
  resolveStudioDataRoot,
} from './config';
import studioPackage from '../../../package.json';
import {
  createCheckingCodexRuntimeReport,
  loadCodexRuntimeDoctor,
  readCodexRuntimeDoctor,
} from './providers/codex/codexRuntimeDoctor';
import { isCodexHttpCredentialReady } from './auth/tokens';
import {
  grokOnboardingFactsFromDoctor,
  loadGrokRuntimeDoctor,
  readGrokRuntimeDoctor,
  type GrokRuntimeDoctorReport,
} from './providers/grok/grokRuntimeDoctor';
import {
  loadAntigravityRuntimeDoctor,
  readAntigravityRuntimeDoctor,
  refreshAntigravityRuntimeDoctor,
  type AntigravityRuntimeDoctorReport,
} from './providers/antigravity/antigravityRuntimeDoctor';
import {
  clearAntigravityUsageCache,
  readAntigravityUsageStatus as readLiveAntigravityUsageStatus,
} from './providers/antigravity/antigravityUsage';
import { createCatalogCommands } from './catalogCommands';
import { createCatalogRoutes } from './catalogRoutes';
import { libraryRanker } from './libraryRanker';
import { SEARCH_ID, searchFile } from './catalogIndex';
import { suggestCatalogImageNames } from './catalogRename';
import { createRecipeContextResolver } from './cozyRecipeBuilder';
import { listCatalogTagNames } from './catalogTags';
import { createImageConversionRoutes } from './imageConversionRoutes';
import { createImageRecipeRoutes, listCatalogImagesBySize } from './imageRecipeRoutes';
import {
  moveCatalogImageFile,
  registerReferenceInput,
  updateCatalogImageFileSize,
} from './catalog';
import {
  applyWorkspaceFolders,
  moveImageToWorkspace,
  renameWorkspaceWithFolder,
  type WorkspaceFolderLayout,
} from './workspaceFolders';
import {
  createFileMoveOperation,
  discardEmptyFileMoveOperation,
  undoFileMoveOperation,
} from './catalogFileMoves';
import { createDefaultCatalogStore, type StudioCatalogStore } from './catalogStore';
import { listAssets } from './db/assets';
import { listLogs } from './db/events';
import {
  createJob,
  getJob,
  getJobStatus,
  listRunJobs,
  readRunStep,
  listJobSummaries,
  markReviewJobFailed,
  readJobsSummary,
  readOpenJobCounts,
  requeueJob,
  updateJobFinalPrompt,
} from './db/jobs';
import { getDb } from './db/connection';
import { readCollectionFolderName, readCollectionFolderNames } from './catalogCollections';
import {
  applyCollectionFolderMoves,
  planCollectionFolderMoves,
  readCollectionFolderMembers,
  removeEmptyCollectionFolders,
  renameCollectionWithFolder,
  setFolderCollection,
  syncCollectionFolderFiles,
  type CollectionFolderMembers,
} from './collectionFolders';
import type { SubscriptionAuthUpdatedEventPayload } from '../../../packages/shared/src/subscriptionAuth';
import type { ProviderCredentialsUpdatedEventPayload } from '../../../packages/shared/src/workerContracts';
import { readProviderCapabilities } from './providerCapabilities';
import {
  FIRST_PROVIDER_PENDING,
  FIRST_LANGUAGE_PENDING,
  getSettingValue,
  setSettingValue,
} from './db/settings';
import {
  ensureDefaultWorkspace,
  getWorkspace,
  listWorkspaces,
  updateWorkspaceInDb,
} from './db/workspaces';
import { workspaceOutputSlugMap } from './outputOrganization';
import { sanitizeEditableStudioSettingsPatch } from '../../../packages/shared/src/studioSettings';
import { validateOutputTemplate } from '../../../packages/shared/src/outputLayout';
import { getCurrentEventRevision, publishEvent, subscribeEvents } from './events';
import { initStudio } from './init';
import {
  inspectLibrary,
  resolveLibraryPath,
  resolvePublicLibraryPath,
  toPublicAssetUrl,
} from './library';
import {
  ensureDefaultLibrary,
  listLibraries,
  registerOutputDirectory,
  getLibrary,
  resolvePublicLibraryAssetRequest,
} from './libraries';
import { log } from './logger';
import {
  readEditableStudioSettings,
  updateEditableStudioSettings,
  type StudioSettingsStorage,
} from './studioSettingsStore';
import { createWorkerController, type WorkerController, type WorkerStatus } from './worker';
import { resolveJobCatalogContext } from './workerCatalogContext';
import { resolveWorkerRuntimeTarget } from './workerRouting';
import {
  ensureAppServer,
  getAppServerDiagnostics,
  isAppServerRunning,
  stopAppServer,
} from './codex/processSupervisor';
import { getCodexModelCatalog } from './codex/modelCatalog';
import { getAccountSession, readFreshChatgptUsageStatus } from './codex/chatgptAccountHttp';
import { embedMetadata } from './metadataEmbedder';
import { getJobDetail } from './jobDetails';
import {
  hydrateSourceSpecAssetPaths,
  processReferences,
  type ProcessedReference,
  ReferenceProcessingError,
} from './referenceManager';
import { importStudioReference, importStudioReferenceFile } from './referenceImport';
import { createWorkspaceRoutes, type WorkspaceRoutesDependencies } from './workspaceRoutes';
import { resetStudioData } from './reset';
import {
  buildLibraryAssetHeaders,
  ensureThumbnailVariant,
  resolveAssetCacheSeconds,
  resolveThumbnailMaxEdge,
} from './libraryAssetVariants';
import { createProviderRuntimeSnapshotReader } from './providerRuntimeSnapshot';
import { resolveBootstrapProviderExecutionOptions } from './providers/providerExecutionDefaults';
import { createOutputSourceRoutes } from './outputSourceRoutes';
import { createProviderRoutes } from './providerRoutes';
import { createComfyStatusRoutes, readComfyConnectionFor } from './comfyStatusRoutes';
import { createComfyModelDownloads } from './comfyModelDownloads';
import { createSettingsRoutes } from './settingsRoutes';
import { createAgentConnectRoutes } from './agentConnectRoutes';
import { createSystemRoutes } from './systemRoutes';
import { createSubscriptionAuthRoutes } from './auth/authRoutes';
import { createCodexRoutes } from './codexRoutes';
import { createLibrariesRoutes, type LibrariesRoutesDependencies } from './librariesRoutes';

import { createJobRoutes } from './jobRoutes';
import { createPersistentJobIntake } from './persistentJobIntake';
import type { RunActionServices } from './extensions/host/workflowActions';
import { createWorkflowOutputCapture } from './extensions/host/workflowOutputCapture';
import { createLibrarySave } from './extensions/host/librarySave';
import { createWildcardRoutes } from './wildcards/routes';
import { createExtensionWildcardReader } from './wildcards/extensionLists';
import { createWildcardIndex } from './wildcards/index';
import { createWildcardUsageStore } from './wildcards/usage';
import { createHelperIndex } from './helpers/index';
import { createHelperRoutes } from './helpers/routes';
import { createExtensionHelperReader } from './helpers/sources';
import { createPresetFactsReader } from './helpers/presetFacts';
import { openFolder } from './openContainingFolder';
import { jobBatchStore } from './db/jobBatches';
import { readChatgptCreditCosts } from './db/chatgptCredits';
import { createAssetLogRoutes } from './assetLogRoutes';
import type { StudioStorage } from './studioStorage';
import { createRuntimeRoutes } from './runtimeRoutes';
import { LIBRARY_REPAIR_NOTICE_KEY } from './libraryLocation';
import { createLibraryLocationRoutes } from './libraryLocationRoutes';
import type { LibraryRepairNotice } from '../../../packages/shared/src/libraryLocation';
import { createStudioControlRoutes } from './studioControlRoutes';
import { createRepositoryUpdates } from './repositoryUpdates';
import { createReleaseShowcases } from './releaseShowcase';
import { createReleaseUpdates, studioAppRoot } from './releaseUpdates';
import { readExternalOutputSourceRegistry } from './outputSources';
import { createRepositoryUpdateRoutes } from './repositoryUpdateRoutes';
import { listRecoverableJobs } from './db/jobs';
import { createMaintenanceRoutes, isMovingInputs } from './maintenanceRoutes';
import { isStorageVacuumRunning, runningMaintenanceTask } from './storageMaintenance';
import { createEventStreamRoutes } from './eventStreamRoutes';
import { createLibraryRoutes } from './libraryRoutes';
import { createReferenceRoutes } from './referenceRoutes';
import { registerDraftInputs } from './draftInputs';
import { createUserStyleRoutes } from './userStyleRoutes';
import { createSavedStyleMixRoutes } from './savedStyleMixRoutes';
import { createWorkflowLabelStore } from './workflowLabelStore';
import { createExtensionHubStore, type ExtensionHubStore } from './extensionHubStore';
import { createExtensionRoutes } from './extensionRoutes';
import { acceptStoreSettings, resolveStoreConfig, showStoreSettings } from './store/config';
import { StoreError } from './store/errors';
import { createStoreAgentDoor } from './store/agent';
import { createGiftService } from './store/gift';
import { createStoreService } from './store/service';
import { createStoreRoutes } from './storeRoutes';
import { createExtensionCatalogBackend } from './extensions/host/catalogBackend';
import { createExtensionHost } from './extensions/host/extensionHost';
import { createCredentialBroker } from './extensions/host/credentialBroker';
import { createExtensionProviderRegistry } from './providers/extension';
import { getProviderAdapter, withExtensionProviders } from './providers/registry';
import { createExternalGenerationProvider } from './providers/externalProvider';
import { createExtensionPromptBackends } from './extensions/host/promptBackends';
import { createExtensionProxyRoutes } from './extensions/host/proxyRoutes';
import { createExtensionHostRoutes } from './extensions/host/routes';
import { createComfyLauncher } from './extensions/host/comfyLauncher';
import {
  checkExtensionWorkflowIntake,
  instructionWorkflow,
} from './extensions/host/workflowIntake';
import { createExtensionRuntimeManager } from './extensions/host/runtime/manager';
import { createExtensionTrustStore, type ExtensionTrustStore } from './extensions/host/trustStore';
import { createExtensionProviderSecrets } from './extensions/host/providerSecrets';
import { getProviderSecretStore } from './providers/secretStore';
import { createStyleAuthoringRoutes } from './styleAuthoringRoutes';
import { createAnalysisChatgptAccess } from './analysisChatgpt';
import { createAnalysisJobIntake } from './analysisJobIntake';
import { createAnalysisClients } from './analysisClients';
import {
  createGitHubExtensionSourceClient,
  OFFICIAL_CODE_EXTENSIONS,
  resolveRemoteExtensionSources,
  type ExtensionSourceClient,
} from './extensionSources';
import {
  createExtensionStore,
  resolveExtensionInstallDir,
  resolveExtensionSources,
  type ExtensionStore,
} from './extensionStore';
import { createWorkflowRunReconciler } from './workflowRunReconciler';
import { createStudioReadinessLifecycle } from './studioReadinessLifecycle';
import { createSqliteUserStyleStore } from './sqliteUserStyles';
import { createSqliteSavedStyleMixStore } from './sqliteSavedStyleMixes';
import { createLocalApiSecurityMiddleware } from './localApiSecurity';
import { createUiStaticHandler, resolveUiDistDir, uiDistIsReady } from './uiStaticRoutes';
import type {
  AppServerEnsureReason,
  ChatgptUsageStatus,
  CodexModelCatalogResponse,
  Job,
  LocalCodexSessionResponse,
} from '../../../packages/shared/src';
import {
  serverText,
  storageErrorCode,
  withServerText,
} from '../../../packages/shared/src/serverMessages';
import { outputTemplateText } from '../../../packages/shared/src/outputLayout';

export interface StudioAppInstance {
  app: Hono;
  config: ReturnType<typeof getSettings>;
  initResult: ReturnType<typeof initStudio>;
  worker: WorkerStatus;
  workerController: WorkerController;
  /** Repairs workflow runs at startup, before recoverable jobs are scheduled. */
  reconcileWorkflowRuns(recoverableJobs: Job[]): Promise<void>;
  shutdown(): Promise<void>;
}

export interface StudioJobStore {
  createJob: typeof createJob;
  updateJobFinalPrompt: typeof updateJobFinalPrompt;
  requeueJob: typeof requeueJob;
  markReviewJobFailed: typeof markReviewJobFailed;
  getJob: typeof getJob;
  getJobStatus: typeof getJobStatus;
  listRunJobs?: typeof listRunJobs;
  readRunStep?: typeof readRunStep;
  listJobSummaries: typeof listJobSummaries;
  readJobsSummary: typeof readJobsSummary;
}

export interface StudioAssetStore {
  listAssets: typeof listAssets;
}

export interface StudioLogStore {
  listLogs: typeof listLogs;
}

const defaultJobStore: StudioJobStore = {
  createJob,
  updateJobFinalPrompt,
  requeueJob,
  markReviewJobFailed,
  getJob,
  getJobStatus,
  listRunJobs,
  readRunStep,
  listJobSummaries,
  readJobsSummary,
};
const defaultAssetStore: StudioAssetStore = { listAssets };
const defaultLogStore: StudioLogStore = { listLogs };

export interface CreateStudioAppOptions {
  runInit?: boolean;
  restart?: () => void;
  /** Shuts the process down like SIGINT, for POST /api/updates/stop. */
  stop?: () => void;
  /** The Library disk's free space and the database's size and schema, for GET /api/health. */
  readStorage?: () => StudioStorage;
  /** Fetch origin/main once at startup so the UI and agents learn about updates on open. */
  checkUpdatesOnStart?: boolean;
  /** The interactive server offers disabled workflows on a new installation only. */
  offerDefaultWorkflows?: boolean;
  dependencies?: {
    readLocalCodexSession?: () => Promise<LocalCodexSessionResponse>;
    readChatgptUsageStatus?: () => Promise<ChatgptUsageStatus>;
    readAntigravityUsageStatus?: (options?: {
      force?: boolean;
    }) => Promise<import('../../../packages/shared/src').AntigravityUsageStatus>;
    readCodexModelCatalog?: () => Promise<CodexModelCatalogResponse>;
    readCodexRuntimeDoctor?: typeof readCodexRuntimeDoctor;
    readGrokRuntimeDoctor?: () => GrokRuntimeDoctorReport;
    readAntigravityRuntimeDoctor?: () => AntigravityRuntimeDoctorReport;
    ensureAppServer?: (reason?: AppServerEnsureReason) => void;
    stopAppServer?: typeof stopAppServer;
    getAppServerDiagnostics?: typeof getAppServerDiagnostics;
    isAppServerRunning?: typeof isAppServerRunning;
    allowedOrigins?: string[];
    uiDistDir?: string | null;
    libraryRoutes?: Partial<LibrariesRoutesDependencies>;
    workspaceRoutes?: Partial<WorkspaceRoutesDependencies>;
    catalogStore?: StudioCatalogStore;
    jobStore?: StudioJobStore;
    assetStore?: StudioAssetStore;
    logStore?: StudioLogStore;
    extensionStore?: ExtensionStore;
    extensionSourceClient?: ExtensionSourceClient;
    extensionHubStore?: ExtensionHubStore;
    extensionTrustStore?: ExtensionTrustStore;
    settingsStorage?: StudioSettingsStorage;
    worker?: Pick<
      WorkerController,
      | 'cancelQueuedOrRunningJob'
      | 'enqueueJob'
      | 'getWorkerStatus'
      | 'resetWorkerState'
      | 'shutdown'
    >;
    logger?: typeof log;
  };
}

export async function createStudioApp(
  options: CreateStudioAppOptions = {},
): Promise<StudioAppInstance> {
  const initResult = options.runInit === false ? null : initStudio();
  const databasePath = initResult && resolveLibraryPath('library.sqlite');
  const app = new Hono();
  app.use('*', async (c, next) => {
    const finish = trackRequest(`${c.req.method} ${routePath(c, -1)}`);
    await next().finally(finish);
    const storageError = storageErrorCode(c.error);
    if (storageError)
      c.res = c.json(
        {
          error:
            storageError === 'storage.unavailable'
              ? 'Check the drive and retry.'
              : 'Not enough space. Free space and retry.',
          errorText: serverText(storageError),
        },
        storageError === 'storage.unavailable' ? 503 : 507,
      );
  });
  const readLocalCodexSession = options.dependencies?.readLocalCodexSession ?? getAccountSession;
  const readCodexModelCatalog = options.dependencies?.readCodexModelCatalog ?? getCodexModelCatalog;
  const readChatgptUsageStatus =
    options.dependencies?.readChatgptUsageStatus ?? readFreshChatgptUsageStatus;
  const readCodexRuntimeDoctorFn =
    options.dependencies?.readCodexRuntimeDoctor ?? readCodexRuntimeDoctor;
  const readGrokRuntimeDoctorFn =
    options.dependencies?.readGrokRuntimeDoctor ?? readGrokRuntimeDoctor;
  const readAntigravityRuntimeDoctorFn =
    options.dependencies?.readAntigravityRuntimeDoctor ?? readAntigravityRuntimeDoctor;
  const loadCodexRuntimeDoctorFn = options.dependencies?.readCodexRuntimeDoctor
    ? async () => readCodexRuntimeDoctorFn()
    : loadCodexRuntimeDoctor;
  const loadGrokRuntimeDoctorFn = options.dependencies?.readGrokRuntimeDoctor
    ? async () => readGrokRuntimeDoctorFn()
    : loadGrokRuntimeDoctor;
  const loadAntigravityRuntimeDoctorFn = options.dependencies?.readAntigravityRuntimeDoctor
    ? async () => readAntigravityRuntimeDoctorFn()
    : loadAntigravityRuntimeDoctor;
  const ensureLocalAppServer = options.dependencies?.ensureAppServer ?? ensureAppServer;
  const stopLocalAppServer = options.dependencies?.stopAppServer ?? stopAppServer;
  const readAppServerDiagnostics =
    options.dependencies?.getAppServerDiagnostics ?? getAppServerDiagnostics;
  const isLocalAppServerRunning = options.dependencies?.isAppServerRunning ?? isAppServerRunning;
  const readiness = createStudioReadinessLifecycle({
    isAppServerRunning: isLocalAppServerRunning,
    readLocalCodexSession,
    probeCodexRuntime: options.dependencies?.readCodexRuntimeDoctor
      ? async () => readCodexRuntimeDoctorFn()
      : undefined,
  });
  const jobStore = options.dependencies?.jobStore ?? defaultJobStore;
  const assetStore = options.dependencies?.assetStore ?? defaultAssetStore;
  const logStore = options.dependencies?.logStore ?? defaultLogStore;
  const catalogStore = options.dependencies?.catalogStore ?? (await createDefaultCatalogStore());
  const userStyleStore = createSqliteUserStyleStore();
  const savedStyleMixStore = createSqliteSavedStyleMixStore();
  const extensionStore =
    options.dependencies?.extensionStore ?? createExtensionStore(resolveExtensionSources());
  const storeConfig = resolveStoreConfig();
  const appLogger = options.dependencies?.logger ?? log;
  // Code extensions (ADR 0016): each enabled one runs in its own process, started on first use.
  const extensionDataRoot = resolveStudioDataRoot();
  /** Running ComfyUI jobs; a local model engine never loads next to one. */
  const runningGpuJobs = () =>
    Number(
      (
        getDb()
          .query(
            "SELECT COUNT(*) AS n FROM jobs WHERE status = 'running' AND provider_id = 'comfy'",
          )
          .get() as { n: number } | null
      )?.n ?? 0,
    );
  const libraryRoots = () => [
    getSettings().libraryDir,
    ...listLibraries().map((entry) => entry.path),
  ];
  // Model runtimes of code extensions (ADR 0016 → ctx.runtime): files outside ExtensionData, so an
  // extension cannot replace the engine Studio runs.
  const extensionRuntime = createExtensionRuntimeManager({
    defaultFolder: resolve(extensionDataRoot, 'ExtensionRuntime'),
    stateDir: resolve(extensionDataRoot, 'ExtensionSettings'),
    protectedRoots: () => [...libraryRoots(), resolve(extensionDataRoot, 'ExtensionData')],
    gpuJobs: runningGpuJobs,
    publishEvent,
    log: (level, message) => appLogger(level, 'extensions', message),
  });
  const extensionTrust = options.dependencies?.extensionTrustStore ?? createExtensionTrustStore();
  // ComfyUI installs that core detection found, started for a `comfy.launch` extension (API 1.6.0).
  const comfyLauncher = createComfyLauncher({
    readInstalls: async () =>
      (await readComfyConnectionFor(settingsStorage, ensureDefaultLibrary().path, false))
        .comfyInstalls,
    trust: extensionTrust,
    logsDir: (id) => resolve(extensionDataRoot, 'ExtensionData', id, 'logs'),
    stateDir: resolve(extensionDataRoot, 'ExtensionSettings'),
    activeJobs: () =>
      Number(
        (
          getDb()
            .query("SELECT COUNT(*) AS n FROM jobs WHERE status IN ('queued', 'running')")
            .get() as { n: number } | null
        )?.n ?? 0,
      ),
    comfyJobs: () => {
      const comfy = new Set<string>([
        'comfy',
        ...listCustomProviderRecords()
          .filter(({ descriptor }) => descriptor.kind === 'comfy-workflow')
          .map(({ descriptor }) => descriptor.id),
      ]);
      const rows = getDb()
        .query("SELECT provider_id AS id FROM jobs WHERE status IN ('queued', 'running')")
        .all() as { id: string }[];
      return rows.filter((row) => comfy.has(row.id)).length;
    },
    publishEvent,
    log: (level, message) => appLogger(level, 'extensions', message),
  });

  const extensionCatalog = createExtensionCatalogBackend({
    getCatalogImage: (id) => catalogStore.getCatalogImage(id),
    // Defined below with the folder layout; called only after startup.
    syncCollectionFolders: (imageIds) => syncCollectionFolders(imageIds),
  });
  const analysisChat = createAnalysisChatgptAccess({
    readSettings: () => readEditableStudioSettings(settingsStorage),
    readUsageStatus: readChatgptUsageStatus,
  });
  const extensionHost = createExtensionHost({
    analysis: createAnalysisJobIntake(
      createAnalysisClients(resolve(extensionDataRoot, 'agents.json'), analysisChat),
    ),
    store: extensionStore,
    installDir: resolveExtensionInstallDir(),
    dataDir: resolve(extensionDataRoot, 'ExtensionData'),
    settingsDir: resolve(extensionDataRoot, 'ExtensionSettings'),
    runtime: extensionRuntime,
    comfy: comfyLauncher,
    trust: extensionTrust,
    official: OFFICIAL_CODE_EXTENSIONS,
    listRunJobs: jobStore.listRunJobs,
    workflowLabels: createWorkflowLabelStore(resolve(extensionDataRoot, 'workflow-labels.json')),
    runActions: () => runActions,
    librarySave: createLibrarySave({
      getDb,
      readLibraryContext: (workspaceId) => readLibraryContext(workspaceId),
      publishEvent,
    }),
    runMigration: {
      outputRoots: () => [
        ...listLibraries()
          .filter((entry) => entry.kind === 'output')
          .map((entry) => entry.path),
        ...readExternalOutputSourceRegistry(settingsStorage).sources.map((source) => source.path),
      ],
      library: () => ensureDefaultLibrary(),
      drain: (): Promise<void> => workflowRuns.drain(),
      busy: (recipeId) =>
        !!getDb()
          .query(`
        SELECT 1 FROM jobs WHERE recipe_id = ?
        AND status IN ('queued', 'running', 'needs_review')
        AND CASE WHEN json_valid(source_spec_json) THEN json_type(source_spec_json,'$.metadata.extensionRun') IS NULL ELSE 1 END
        LIMIT 1`)
          .get(recipeId),
      getDb,
      language: () => readEditableStudioSettings(settingsStorage).language,
    },
    catalog: extensionCatalog,
    studioVersion: studioPackage.version,
    publishEvent,
    subscribeEvents,
    log: (level, message) => appLogger(level, 'extensions', message),
    // Defined below with the wildcard and helper indexes; called only after startup.
    prompts: () => extensionPrompts,
  });
  const extensionSecrets = createExtensionProviderSecrets(
    extensionTrust,
    extensionHost,
    getProviderSecretStore(),
  );
  await extensionSecrets.load();
  const extensionProviders = createExtensionProviderRegistry({
    host: extensionHost,
    secrets: extensionSecrets,
    catalog: extensionCatalog,
    getJob: jobStore.getJob,
    broker: createCredentialBroker({
      store: extensionSecrets,
      audit: (event) => appLogger('info', 'extensions', JSON.stringify(event)),
    }),
  });
  await extensionProviders.refresh();
  const settingsStorage = options.dependencies?.settingsStorage ?? {
    getSetting: getSettingValue,
    setSetting: setSettingValue,
  };
  const workerController =
    options.dependencies?.worker ??
    createWorkerController({
      logger: appLogger,
      readEditableStudioSettings,
      resolveJobCatalogContext,
      resolveWorkerRuntimeTarget: (job) =>
        withExtensionProviders(extensionProviders.list, () => resolveWorkerRuntimeTarget(job)),
      createExternalProvider: () =>
        createExternalGenerationProvider({ extensions: extensionProviders.list }),
      resolveRecipeContext: createRecipeContextResolver({
        getWorkspaceName: (id) => getWorkspace(id)?.name ?? null,
        listStylePackVersions: async () =>
          Object.fromEntries(
            (await extensionStore.list()).extensions.flatMap(({ manifest }) =>
              manifest.kind === 'style-pack' ? [[manifest.stylePack.id, manifest.version]] : [],
            ),
          ),
        findWorkflow: (recipeId) => extensionHost.findWorkflow(recipeId),
      }),
    });
  // Workspace folders apply while workspace is the first output folder level.
  const readWorkspaceFolderLayout = (): WorkspaceFolderLayout | null => {
    const settings = readEditableStudioSettings(settingsStorage);
    if (settings.outputOrganization.subfolderTokens[0] !== 'workspace') return null;
    const output = settings.outputDirectoryId ? getLibrary(settings.outputDirectoryId) : null;
    if (!output) return null;
    return {
      libraryId: output.id,
      rootPath: output.path,
      slugs: workspaceOutputSlugMap(listWorkspaces()),
      collectionFolders: readCollectionFolderNames(getDb()),
    };
  };
  const collectionFolderMoves = {
    getImage: (id: string) => catalogStore.getCatalogImage(id),
    moveFile: (id: string, targetPath: string, operationId: string) =>
      moveCatalogImageFile(id, targetPath, { operationId }),
    createOperation: (workspaceId: string) =>
      createFileMoveOperation('collection-folders', workspaceId),
    discardOperation: discardEmptyFileMoveOperation,
  };
  // Organizing never fails because a file could not move; the file stays and the log says why.
  const syncCollectionFolders = (
    imageIds: readonly string[],
    formerFolder?: CollectionFolderMembers,
  ) => {
    try {
      const result = syncCollectionFolderFiles(imageIds, {
        layout: readWorkspaceFolderLayout(),
        ...collectionFolderMoves,
        formerFolder,
      });
      for (const failure of result.failed)
        log(
          'warn',
          'catalog',
          `Could not move image ${failure.id} to its collection folder: ${failure.message}`,
        );
      // Open windows tell the user; the collection change itself stands.
      if (result.failed.length)
        publishEvent('catalog.batch_changed', {
          action: 'organize',
          changedCount: 0,
          scope: { kind: 'all' },
          fileMoveFailures: result.failed.length,
        });
    } catch (error) {
      log(
        'error',
        'catalog',
        `Collection folder sync failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };
  const chooseFolderCollection = (imageId: string, collectionId: string) => {
    const before = getDb()
      .query('SELECT folder_collection_id FROM catalog_images WHERE id = ?')
      .get(imageId) as { folder_collection_id: string | null } | null;
    if (!before || !setFolderCollection(imageId, collectionId)) return null;
    const result = syncCollectionFolderFiles([imageId], {
      layout: readWorkspaceFolderLayout(),
      ...collectionFolderMoves,
    });
    // The file stayed, so the Folder Collection that names its folder stays too.
    if (result.failed.length)
      getDb()
        .query('UPDATE catalog_images SET folder_collection_id = ? WHERE id = ?')
        .run(before.folder_collection_id, imageId);
    return result;
  };
  const checkRestoreDuplicates = () =>
    readEditableStudioSettings(settingsStorage).duplicateImports.sameWorkspace !== 'import';
  const catalogCommands = createCatalogCommands({
    listCatalogImageIds: (...args) => catalogStore.listCatalogImageIds(...args),
    getCatalogImage: (id) => catalogStore.getCatalogImage(id),
    updateCatalogImage: (id, patch, operationId) => {
      const { workspaceId } = patch;
      if (workspaceId === undefined) return catalogStore.updateCatalogImage(id, patch);
      return moveImageToWorkspace(
        id,
        { ...patch, workspaceId },
        {
          layout: readWorkspaceFolderLayout(),
          getImage: (imageId) => catalogStore.getCatalogImage(imageId),
          updateImage: (imageId, update, originalPath) =>
            catalogStore.updateCatalogImage(
              imageId,
              update,
              operationId ? { operationId, originalPath } : undefined,
            ),
          moveFile: moveCatalogImageFile,
        },
      );
    },
    softDeleteCatalogImage: (...args) => catalogStore.softDeleteCatalogImage(...args),
    restoreCatalogImage: (...args) => catalogStore.restoreCatalogImage(...args),
    purgeCatalogImage: (...args) => catalogStore.purgeCatalogImage(...args),
    publishEvent,
    // With the duplicate import policy set to import anyway, a restore never waits on a live copy.
    findRestoreDuplicate: (id) =>
      checkRestoreDuplicates() ? catalogStore.findRestoreDuplicate(id) : null,
  });

  app.use(
    '*',
    createLocalApiSecurityMiddleware({ allowedOrigins: options.dependencies?.allowedOrigins }),
  );

  app.use('/api/*', async (c, next) =>
    withExtensionProviders(extensionProviders.list, async () => {
      if (c.req.method === 'GET' && c.req.path === '/api/providers')
        await extensionProviders.refresh();
      try {
        await next();
        // A pack can replace the same version or uncover a local copy with the same id.
        if (
          c.res.ok &&
          (c.req.path === '/api/extensions/install-local' ||
            c.req.path === '/api/extensions/install' ||
            (c.req.method === 'DELETE' && c.req.path.startsWith('/api/extensions/')))
        ) {
          await Promise.all([wildcardIndex.refresh(true), helperIndex.refresh(true)]);
        }
      } finally {
        if (
          c.req.method !== 'GET' &&
          (/^\/api\/ext-host\/extensions\/[^/]+(?:\/(?:enable|disable|reload))?$/.test(
            c.req.path,
          ) ||
            c.req.path.startsWith('/api/extensions/') ||
            /^\/api\/providers\/[^/]+\/secrets\/[^/]+$/.test(c.req.path))
        )
          await extensionProviders.refresh();
      }
    }),
  );
  let activeMutations = 0;
  const standardBodyLimit = bodyLimit({ maxSize: LOCAL_EXTENSION_BODY_LIMIT });
  app.use('/api/*', (c, next) =>
    c.req.path === '/api/workspaces/import' ? next() : standardBodyLimit(c, next),
  );
  const updateOptions = {
    // Animated "what's new" scenes of an available release, cached beside the other app data.
    showcases: createReleaseShowcases({
      cacheDir: resolve(resolveStudioDataRoot(), 'cache', 'update-showcase'),
      log: (message) => appLogger('warn', 'updates', message),
    }),
    // Scenes can arrive after the check; the page hears about it through the event stream.
    onShowcase: () => publishEvent('update.status', updates.status()),
    restart: options.restart,
    activeWork: () => ({ operations: activeMutations, jobs: listRecoverableJobs().length }),
  };
  const portable = existsSync(resolve(studioAppRoot, 'portable.json'))
    ? {
        folder: resolve(studioAppRoot, '..'),
        launcher:
          process.platform === 'win32'
            ? 'Cozy Studio.bat'
            : process.platform === 'darwin'
              ? 'Cozy Studio.command'
              : 'Cozy Studio.sh',
      }
    : null;
  const updates = portable
    ? createReleaseUpdates({
        ...updateOptions,
        getProtectedRoots: () => [
          getSettings().libraryDir,
          ...listLibraries().map((library) => library.path),
          ...readExternalOutputSourceRegistry(settingsStorage).sources.map((source) => source.path),
          ...(process.env.STUDIO_EXTENSION_SOURCES?.split(delimiter).some(Boolean)
            ? resolveExtensionSources()
            : [resolveExtensionInstallDir()]),
        ],
      })
    : createRepositoryUpdates({
        ...updateOptions,
        getChannel: () => readEditableStudioSettings(settingsStorage).updateChannel,
      });
  // Failures (offline, not a Git checkout) stay in the update status; startup never waits.
  if (options.checkUpdatesOnStart) void updates.check();
  const updateBlockedMessage =
    'Studio update is incomplete. Finish it in Settings before continuing.';
  const trackMutation = async <T>(run: () => Promise<T>) => {
    activeMutations += 1;
    try {
      return await run();
    } finally {
      activeMutations -= 1;
    }
  };
  const inputMoveMessage = 'Studio is moving inputs. Retry when the move finishes.';
  const maintenanceLockPaths = new Set([
    '/api/maintenance/storage/compact',
    '/api/maintenance/storage/thumbnails/backfill',
    '/api/maintenance/inputs/move',
    '/api/maintenance/catalog/duplicates',
  ]);
  const guardMutation = <T>(run: () => Promise<T>) => {
    if (isMovingInputs())
      throw withServerText(new Error(inputMoveMessage), serverText('maintenance.move'));
    if (updates.blocksMutations())
      throw withServerText(new Error(updateBlockedMessage), serverText('update.incomplete'));
    return trackMutation(run);
  };
  app.use('/api/*', async (c, next) => {
    // Reset closes and deletes the database; any other call would reopen it mid-wipe.
    if (
      runningMaintenanceTask() === 'resetting' &&
      c.req.path !== '/api/studio/reset' &&
      !(c.req.path.startsWith('/api/updates') && ['GET', 'HEAD'].includes(c.req.method))
    ) {
      return c.json(
        {
          error: 'Studio is resetting. Retry in a few seconds.',
          errorText: serverText('maintenance.reset'),
          code: 'studio_resetting',
        },
        503,
        { 'Retry-After': '5' },
      );
    }
    return next();
  });
  app.use('/api/*', async (c, next) => {
    // MCP calls forward each mutation back through app.request, which passes this guard again.
    if (
      ['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) ||
      c.req.path.startsWith('/api/updates') ||
      c.req.path === '/api/mcp/call'
    ) {
      return next();
    }
    // SQLite can still have open handles after the data drive disappears.
    if (databasePath && !existsSync(databasePath))
      return c.json(
        {
          error: 'The Studio database is unavailable. Reconnect the data drive and restart Studio.',
          errorText: serverText('library.offline'),
        },
        503,
      );
    if (updates.blocksMutations())
      return c.json(
        { error: updateBlockedMessage, errorText: serverText('update.incomplete') },
        503,
      );
    // These routes take the maintenance lock themselves and answer 409 with the running task.
    const takesMaintenanceLock = maintenanceLockPaths.has(c.req.path);
    if (isMovingInputs() && !takesMaintenanceLock)
      return c.json({ error: inputMoveMessage, errorText: serverText('maintenance.move') }, 503);
    if (c.req.path === '/api/maintenance/inputs/move' && activeMutations > 0)
      return c.json(
        {
          error: 'Wait for active writes to finish before moving inputs.',
          errorText: serverText('maintenance.writes'),
        },
        409,
      );
    // VACUUM holds the database write lock; a write would stop the whole server until it ends.
    if (isStorageVacuumRunning() && !takesMaintenanceLock) {
      return c.json(
        {
          error: 'Studio is compacting its database. Retry in a few seconds.',
          errorText: serverText('maintenance.compact'),
          code: 'storage_compacting',
        },
        503,
        { 'Retry-After': '20' },
      );
    }
    await trackMutation(next);
  });
  app.route('/api/updates', createRepositoryUpdateRoutes(updates, options.stop));

  app.route(
    '/api',
    createRuntimeRoutes({
      portable,
      readSettings: getSettings,
      inspectLibrary,
      readCodexRuntimeDoctor: readCodexRuntimeDoctorFn,
      getCodexWsUrl,
      getEnvLocalPath,
      hasEnvLocalFile,
      ensureAppServer: ensureLocalAppServer,
      readAppServerDiagnostics,
      isAppServerRunning: isLocalAppServerRunning,
      readWorkerStatus: () => workerController.getWorkerStatus(),
      readiness,
      readGrokOnboardingFacts: () => grokOnboardingFactsFromDoctor(readGrokRuntimeDoctorFn()),
      readEditableSettings: () => readEditableStudioSettings(settingsStorage),
      readStorage: options.readStorage,
      readOpenJobCounts: () => readOpenJobCounts(),
    }),
  );

  app.route('/api/auth', createSubscriptionAuthRoutes());
  app.route('/api/system', createSystemRoutes());
  app.route(
    '/api/library-location',
    createLibraryLocationRoutes({
      readNotice: () => {
        const value = getSettingValue(LIBRARY_REPAIR_NOTICE_KEY);
        return value ? (JSON.parse(value) as LibraryRepairNotice) : null;
      },
      dismissNotice: () =>
        void getDb().query('DELETE FROM settings WHERE key = ?').run(LIBRARY_REPAIR_NOTICE_KEY),
    }),
  );
  app.route('/api/agents', createAgentConnectRoutes());
  app.route(
    '/api/style-authoring',
    createStyleAuthoringRoutes({
      readSettings: () => readEditableStudioSettings(settingsStorage),
    }),
  );

  app.route(
    '/api/settings',
    createSettingsRoutes({
      // The page learns here whether there is a store or a gift address, without another request.
      readSettings: () => ({
        ...showStoreSettings(storeConfig, readEditableStudioSettings(settingsStorage)),
        ...(settingsStorage.getSetting(FIRST_LANGUAGE_PENDING) && { initialLanguagePending: true }),
      }),
      updateSettings: (patch, initialLanguage) => {
        const input = sanitizeEditableStudioSettingsPatch(patch);
        const pending = settingsStorage.getSetting(FIRST_LANGUAGE_PENDING);
        if (initialLanguage && (!input.language || !pending)) {
          return showStoreSettings(storeConfig, readEditableStudioSettings(settingsStorage));
        }
        const rawTemplate = (patch as { outputOrganization?: { fileNameTemplate?: string } })
          .outputOrganization?.fileNameTemplate;
        if (rawTemplate !== undefined) {
          const error = validateOutputTemplate(rawTemplate);
          if (error) throw withServerText(new Error(error), outputTemplateText(rawTemplate));
        }
        const destination =
          input.outputDirectory === undefined
            ? undefined
            : input.outputDirectory
              ? registerOutputDirectory(input.outputDirectory)
              : null;
        const updatedAt = new Date().toISOString();
        const save = () =>
          updateEditableStudioSettings(
            settingsStorage,
            acceptStoreSettings(storeConfig, patch as object),
            updatedAt,
            destination,
          );
        const next =
          (input.language && pending) ||
          (input.defaultProviderId && settingsStorage.getSetting(FIRST_PROVIDER_PENDING))
            ? getDb().transaction(() => {
                const saved = save();
                if (input.language)
                  settingsStorage.setSetting(FIRST_LANGUAGE_PENDING, '', updatedAt);
                if (input.defaultProviderId)
                  settingsStorage.setSetting(FIRST_PROVIDER_PENDING, '', updatedAt);
                return saved;
              })()
            : save();
        // Open pages reload their settings; the event carries no setting values.
        publishEvent('settings.updated', { updatedAt: next.updatedAt });
        return showStoreSettings(storeConfig, next);
      },
    }),
  );

  // A connection is an explicit action. A status read or an existing installation
  // must never select a provider. Consume the choice even when it is ChatGPT.
  function connectedProvider(id: string) {
    if (id === 'codex' || id === 'dry_run' || !settingsStorage.getSetting(FIRST_PROVIDER_PENDING))
      return;
    const settings = readEditableStudioSettings(settingsStorage);
    const { providers } = readProviderCapabilities(settings);
    const chatgpt = providers.find((p) => p.providerId === 'chatgpt');
    // The Antigravity refresh route already checked its live CLI report.
    if (id !== 'antigravity' && !providers.some((p) => p.providerId === id && p.canExecute)) return;
    const updatedAt = new Date().toISOString();
    getDb().transaction(() => {
      if (
        id !== 'chatgpt' &&
        chatgpt?.subscriptionAuthState === 'logged_out' &&
        !chatgpt.canExecute &&
        settings.defaultProviderId === 'chatgpt'
      ) {
        updateEditableStudioSettings(settingsStorage, { defaultProviderId: id }, updatedAt);
      }
      settingsStorage.setSetting(FIRST_PROVIDER_PENDING, '', updatedAt);
    })();
    publishEvent('settings.updated', { updatedAt });
  }
  const unsubscribeFirstProvider = subscribeEvents((event) => {
    if (event.type === 'auth.updated') {
      const auth = event.payload as SubscriptionAuthUpdatedEventPayload;
      if (auth.status === 'logged_in' && auth.source === 'sign_in')
        connectedProvider(
          auth.providerId === 'codex'
            ? 'chatgpt'
            : auth.providerId === 'xai'
              ? 'grok'
              : auth.providerId,
        );
    } else if (event.type === 'provider.credentials_updated') {
      const credentials = event.payload as ProviderCredentialsUpdatedEventPayload;
      if (credentials.ready && !getProviderAdapter(credentials.providerId)?.apiKey?.test)
        connectedProvider(credentials.providerId);
    }
  });

  const readProviderRuntimeSnapshot = createProviderRuntimeSnapshotReader({
    readSettings: () => readEditableStudioSettings(settingsStorage),
    readCodexRuntime: (settled) => {
      const snapshot = readiness.readSnapshot();
      // Fresh snapshot: the shared truth every surface reports. Past it, the doctor cache
      // answers the last report at once and re-probes in the background, so the read waits
      // only for the first probe and never on a stale CLI call.
      return settled
        ? snapshot.freshness === 'fresh' && snapshot.codexRuntime
          ? snapshot.codexRuntime
          : loadCodexRuntimeDoctorFn()
        : (snapshot.codexRuntime ?? createCheckingCodexRuntimeReport());
    },
    readGrokRuntime: (settled) => (settled ? loadGrokRuntimeDoctorFn() : readGrokRuntimeDoctorFn()),
    readAntigravityRuntime: (settled) =>
      settled ? loadAntigravityRuntimeDoctorFn() : readAntigravityRuntimeDoctorFn(),
  });

  const readAntigravityUsageStatus =
    options.dependencies?.readAntigravityUsageStatus ??
    (async (usageOptions?: { force?: boolean }) => {
      const runtime = await loadAntigravityRuntimeDoctorFn();
      if (!runtime.canRunJobs) {
        return {
          available: false,
          checkedAt: new Date().toISOString(),
          tightestPercentLeft: null,
          tightestWindowLabel: null,
          resetsAt: null,
          buckets: [],
          remainingCredits: null,
          upgradeUri: null,
          error: null,
        };
      }
      return readLiveAntigravityUsageStatus(usageOptions);
    });
  const readComfyConnectionNow = () =>
    readComfyConnectionFor(settingsStorage, ensureDefaultLibrary().path, true);
  app.route(
    '/api/providers',
    createProviderRoutes({
      onConnected: connectedProvider,
      extensionSecrets,
      providerPresets: extensionHost,
      // A new preset provider points at the running ComfyUI, else the URL saved in Settings.
      readComfyServerUrl: async () => (await readComfyConnectionNow()).comfy.server.url,
      readProviderRuntimeSnapshot,
      readChatgptUsageStatus,
      readChatgptCreditSpend: () => readEditableStudioSettings(settingsStorage).chatgptCreditSpend,
      readChatgptCreditCosts: () => readChatgptCreditCosts(),
      readAntigravityUsageStatus,
      refreshAntigravityRuntime: async () => {
        clearAntigravityUsageCache();
        if (!options.dependencies?.readAntigravityRuntimeDoctor) {
          await refreshAntigravityRuntimeDoctor();
        }
      },
    }),
  );

  // Model files for ComfyUI providers: downloaded only after the user's click in the setup dialog.
  const comfyModelDownloads = createComfyModelDownloads({
    readLibraryDir: () => ensureDefaultLibrary().path,
    readInstalls: async () => (await readComfyConnectionNow()).comfyInstalls,
    presets: extensionHost,
    readServerUrl: async () => (await readComfyConnectionNow()).comfy.server.url,
    publishEvent,
    log: (level, message) => appLogger(level, 'comfy', message),
  });
  app.route(
    '/api/comfy',
    createComfyStatusRoutes({
      readConnection: readComfyConnectionNow,
      presets: extensionHost,
      downloads: comfyModelDownloads,
      openFolder,
      launcher: extensionHost,
    }),
  );

  app.route(
    '/api/output-sources',
    createOutputSourceRoutes({
      settingsStorage,
      readSettings: () => readEditableStudioSettings(settingsStorage),
      readDefaultLibrary: ensureDefaultLibrary,
      readDatabase: () => getDb(),
      registerCatalogImage: (input) => catalogStore.registerCatalogImage(input),
      ensureThumbnailVariant,
      publishEvent,
    }),
  );

  app.route(
    '/api/codex',
    createCodexRoutes({
      readCodexModelCatalog,
      readLocalCodexSession,
    }),
  );

  app.route(
    '/api/studio',
    createStudioControlRoutes({
      resetStudioData: (worker) =>
        resetStudioData(worker, {
          file: searchFile(),
          stop: () => extensionHost.stopServer(SEARCH_ID),
        }),
      worker: workerController,
    }),
  );

  app.route(
    '/api/maintenance',
    createMaintenanceRoutes({
      readBusyJobs: () => {
        const { activeWorkerCount, queuedJobs } = workerController.getWorkerStatus();
        return activeWorkerCount > 0 || queuedJobs > 0
          ? { running: activeWorkerCount, queued: queuedJobs }
          : null;
      },
    }),
  );
  const storeDependencies = {
    config: storeConfig,
    extensionStore,
    installDir: resolveExtensionInstallDir(),
    // A download outlives its request, and an agent's call skips the guard above, so the swap asks
    // for the same permission as every other write.
    guard: <T>(run: () => Promise<T>) => {
      if (
        isMovingInputs() ||
        updates.blocksMutations() ||
        isStorageVacuumRunning() ||
        runningMaintenanceTask() === 'resetting'
      )
        throw new StoreError('busy', 'Studio is busy with an update or maintenance.');
      return trackMutation(run);
    },
  };
  const store = createStoreService(storeDependencies);
  const gift = createGiftService({
    ...storeDependencies,
    settings: () => readEditableStudioSettings(settingsStorage),
  });
  app.route('/api/store', createStoreRoutes(store, gift));
  const storeDoor = createStoreAgentDoor({ store, gift });
  app.route(
    '/api/extensions',
    createExtensionRoutes({
      store: extensionStore,
      remote: {
        client: options.dependencies?.extensionSourceClient ?? createGitHubExtensionSourceClient(),
        sources: resolveRemoteExtensionSources(),
        installDir: resolveExtensionInstallDir(),
        hub: options.dependencies?.extensionHubStore ?? createExtensionHubStore(),
      },
      defaultPackId: process.env.STUDIO_DEFAULT_STYLE_PACK?.trim() || undefined,
      offerDefaultWorkflows: options.offerDefaultWorkflows,
      code: {
        isCompatible: (manifest) => extensionHost.compatibility(manifest),
        afterInstall: (id, provenance, newWorkflow) =>
          extensionHost.repinAfterInstall(id, provenance, newWorkflow),
      },
    }),
  );
  app.route(
    '/api/ext-host',
    createExtensionHostRoutes(extensionHost, extensionRuntime, comfyLauncher),
  );
  app.route('/api/ext', createExtensionProxyRoutes(extensionHost, extensionRuntime));
  app.route(
    '/api/styles',
    createUserStyleRoutes({
      store: userStyleStore,
      publishEvent,
    }),
  );
  app.route(
    '/api/styles/mixes',
    createSavedStyleMixRoutes({
      store: savedStyleMixStore,
      publishEvent,
    }),
  );

  const readLibraryContext = (workspaceId?: string, collection?: string | null) => {
    const library = ensureDefaultLibrary();
    const settings = readEditableStudioSettings(settingsStorage);
    const destination = settings.outputDirectoryId ? getLibrary(settings.outputDirectoryId) : null;
    if (settings.outputDirectoryId && !destination)
      throw new Error(
        'The selected output directory is no longer registered. Choose it again in Settings.',
      );
    // A workspace with collection folders files a new image under its collection (ADR 0018).
    const collectionFolder =
      collection &&
      destination &&
      settings.outputOrganization.subfolderTokens[0] === 'workspace' &&
      getWorkspace(workspaceId ?? 'default')?.collectionFolders
        ? readCollectionFolderName(getDb(), workspaceId ?? 'default', collection)
        : undefined;
    return {
      libraryId: library.id,
      rootPath: library.path,
      output: destination ? { libraryId: destination.id, rootPath: destination.path } : undefined,
      outputOrganization: structuredClone(settings.outputOrganization),
      workspaceSlug: workspaceOutputSlugMap(listWorkspaces()).get(workspaceId ?? 'default'),
      ...(collectionFolder && { collectionFolder }),
      sourceRoots: listLibraries().map((entry) => ({
        rootPath: entry.path,
        outputOnly: entry.kind === 'output',
      })),
    };
  };

  const workflowRuns = createWorkflowRunReconciler({
    extension: extensionHost.runs.participant,
    getJob: (jobId) => jobStore.getJob(jobId),
    logger: appLogger,
    publishEvent,
  });
  const unsubscribeWorkflowRuns = subscribeEvents(workflowRuns.onStudioEvent);

  // Wildcard lists (ADR 0021): the user's own in the Studio Data Folder, plus the lists installed
  // style packs and enabled code extensions declare. Resolved at job intake.
  const wildcardIndex = createWildcardIndex({
    readDataFolder: () => ensureDefaultLibrary().path,
    extensions: createExtensionWildcardReader({
      store: extensionStore,
      codeFiles: () => extensionHost.wildcardFiles(),
    }),
    readSettings: () => readEditableStudioSettings(settingsStorage).wildcards,
    usage: createWildcardUsageStore(),
  });
  app.route(
    '/api/wildcards',
    createWildcardRoutes({
      index: wildcardIndex,
      openFolder,
      readImportRoots: () => readEditableStudioSettings(settingsStorage).mcpAllowedImportRoots,
    }),
  );

  // Helpers (ADR 0021): the user's SKILL.md folders, pack and extension helpers, and one core
  // helper. Read only; matched by applied styles, workflow and lists.
  const helperIndex = createHelperIndex({
    readDataFolder: () => ensureDefaultLibrary().path,
    extensions: createExtensionHelperReader({
      store: extensionStore,
      codeFiles: () => extensionHost.helperFiles(),
    }),
    presets: createPresetFactsReader(extensionStore),
    workflowHelpers: async (recipeId) => {
      const listing = await extensionHost.findWorkflow(recipeId);
      return listing?.enabled ? (listing.workflow.helpers ?? []) : [];
    },
    readSettings: () => readEditableStudioSettings(settingsStorage).helpers,
  });
  app.route('/api/helpers', createHelperRoutes({ index: helperIndex, openFolder }));

  // `ctx.wildcards` and `ctx.helpers` of code extensions (Extension API 1.5.0).
  const extensionPrompts = createExtensionPromptBackends({
    wildcards: wildcardIndex,
    helpers: helperIndex,
  });

  const jobDependencies: Parameters<typeof createJobRoutes>[0] = {
    listJobs: (query) => jobStore.listJobSummaries(query),
    readJobsSummary: () => jobStore.readJobsSummary(),
    getJob: (jobId) => jobStore.getJob(jobId),
    getJobStatus: (jobId) => jobStore.getJobStatus(jobId),
    getJobDetail,
    requeueJob: (jobId, expected) => jobStore.requeueJob(jobId, undefined, expected),
    markReviewJobFailed: (jobId) => jobStore.markReviewJobFailed(jobId),
    batchStore: jobBatchStore,
    cancelQueuedOrRunningJob: (jobId) => workerController.cancelQueuedOrRunningJob(jobId),
    ensureDefaultWorkspaceId: () => ensureDefaultWorkspace()?.id ?? 'default',
    createJobId: () => randomUUID(),
    createJob: (input) =>
      jobStore.createJob({
        id: input.id,
        workspaceId: input.workspaceId,
        kind: input.kind,
        providerId: input.providerId,
        sourceSpec: input.sourceSpec,
        prompt: input.prompt,
        execution: input.execution,
        libraryContext: input.libraryContext,
      }),
    updateJobFinalPrompt: (jobId, finalPrompt) => jobStore.updateJobFinalPrompt(jobId, finalPrompt),
    processReferences: (prompt, references, libraryDir, options) =>
      options
        ? processReferences(prompt, references ?? [], libraryDir, options)
        : processReferences(prompt, references ?? [], libraryDir),
    hydrateSourceSpecAssetPaths: (
      sourceSpec,
      references,
      persistedRefs,
      libraryDir,
      libraryContext,
    ) =>
      hydrateSourceSpecAssetPaths(
        sourceSpec,
        references ?? [],
        persistedRefs as ProcessedReference[],
        libraryDir,
        libraryContext?.libraryId,
      ),
    readLibraryDir: () => ensureDefaultLibrary().path,
    readLibraryContext,
    readEditableSettings: () => readEditableStudioSettings(settingsStorage),
    readWorkspaceTagNames: (workspaceId) => listCatalogTagNames(workspaceId),
    resolveBootstrapExecution: (providerId) =>
      resolveBootstrapProviderExecutionOptions(
        providerId,
        process.env,
        providerId === 'grok' ? { grokRuntime: readGrokRuntimeDoctorFn() } : {},
      ),
    readGrokAvailableModels: () => readGrokRuntimeDoctorFn().availableModels,
    readChatgptUsageStatus,
    readCodexTransportAvailability: () => ({
      codex_app_server: readCodexRuntimeDoctorFn().canRunJobs,
      subscription_http: isCodexHttpCredentialReady(),
    }),
    // A Job waits for its own provider's runtime report instead of a checking report.
    resolveProviderExecutionBlocker: async (providerId) =>
      (await readProviderRuntimeSnapshot({ settledFor: [providerId] })).blockerFor(providerId),
    isReferenceProcessingError: (error): error is ReferenceProcessingError =>
      error instanceof ReferenceProcessingError,
    publishEvent,
    logJobCreated: (kind, jobId) => appLogger('info', 'api', `Job created: ${kind}`, jobId),
    enqueueJob: (job) => workerController.enqueueJob(job),
    instructionsFor: (id, spec) => instructionWorkflow(extensionHost, id, spec),
    checkExtensionWorkflow: (spec, workspaceId, model) =>
      checkExtensionWorkflowIntake(extensionHost, spec, workspaceId, model),
    getEditSource: (id) => catalogStore.getCatalogImage(id),
    readRunStep: jobStore.readRunStep,
    runRetryGuard: extensionHost.runs.retryGuard,
    onJobsAccepted: (jobs) => workflowRuns.jobsAccepted(jobs),
    wildcards: wildcardIndex,
  };
  const intake = createPersistentJobIntake(jobDependencies);
  const runActions: RunActionServices = {
    getJob: jobDependencies.getJob,
    intake,
    batches: jobBatchStore,
    capture: createWorkflowOutputCapture({
      getDb,
      readLibraryContext: (workspaceId) => readLibraryContext(workspaceId),
      publishEvent,
    }),
  };
  app.route('/api/jobs', createJobRoutes(jobDependencies, intake));

  app.route(
    '/api/references',
    createReferenceRoutes({
      registerDraftInputs: (input) => registerDraftInputs(getDb(), input),
      createHandoffId: () => `handoff-${randomUUID()}`,
      processReferences,
      readLibraryDir: () => ensureDefaultLibrary().path,
      toPublicAssetUrl: (filePath) => {
        const library = ensureDefaultLibrary();
        return toPublicAssetUrl(filePath, { libraryId: library.id, rootPath: library.path });
      },
      isReferenceProcessingError: (error): error is ReferenceProcessingError =>
        error instanceof ReferenceProcessingError,
      registerReferenceInput: async (input) => {
        const image = await registerReferenceInput(input);
        // A refresh, not a new-output notice: Inputs are not new work of the workspace.
        if (image) publishEvent('catalog.updated', image);
        return image;
      },
    }),
  );

  app.route(
    '/api',
    createAssetLogRoutes({
      listAssets: () => assetStore.listAssets(),
      listLogs: (filter) => logStore.listLogs(filter),
    }),
  );

  const libraryRouteDependencies: LibrariesRoutesDependencies = {
    listLibraries,
    ...options.dependencies?.libraryRoutes,
  };
  app.route('/api/libraries', createLibrariesRoutes(libraryRouteDependencies));

  app.route(
    '/api/catalog',
    createCatalogRoutes({
      rankedSearch: libraryRanker(extensionHost),
      catalogStore,
      catalogCommands,
      checkRestoreDuplicates,
      embedMetadata,
      getJob,
      updateCatalogImageFileSize,
      publishEvent,
      applyWorkspaceFolders: async () => {
        const operationId = createFileMoveOperation('workspace-folders', null);
        // Layout and image list read when the queued turn starts, not while the request waits.
        const result = await applyWorkspaceFolders(
          () => {
            const layout = readWorkspaceFolderLayout();
            return layout ? { layout, images: catalogStore.listLiveFolderImages() } : null;
          },
          (id, targetPath) => moveCatalogImageFile(id, targetPath, { operationId }),
        );
        discardEmptyFileMoveOperation(operationId);
        return result && { ...result, operationId: result.movedCount ? operationId : null };
      },
      syncCollectionFolders,
      chooseFolderCollection,
      renameCollection: (collectionId, patch) =>
        renameCollectionWithFolder(collectionId, patch.name, {
          layout: readWorkspaceFolderLayout(),
          rename: () => catalogStore.updateCollection(collectionId, patch),
          moveFile: collectionFolderMoves.moveFile,
          createOperation: (workspaceId) =>
            createFileMoveOperation('collection-rename', workspaceId),
          discardOperation: discardEmptyFileMoveOperation,
        }),
      readCollectionFolderMembers: (collectionId) => readCollectionFolderMembers(collectionId),
      undoFileMoves: (operationId) => {
        // The layout read belongs to the queued undo run, not to the waiting request: a workspace
        // rename in between would leave the slugs stale otherwise.
        let layout: WorkspaceFolderLayout | null | undefined;
        return undoFileMoveOperation(operationId, {
          moveFile: (id, targetPath, undoId) =>
            moveCatalogImageFile(id, targetPath, { operationId: undoId }),
          // A folder that the undo emptied goes away; the Workspace Folder stays.
          afterMove: (vacatedPath: string) => {
            if (layout === undefined) layout = readWorkspaceFolderLayout();
            if (!layout || relative(layout.rootPath, vacatedPath).startsWith('..')) return;
            removeEmptyCollectionFolders(vacatedPath, layout);
          },
        });
      },
      suggestImageNames: (imageIds) => suggestCatalogImageNames(extensionHost, imageIds),
      previewCollectionFolders: (workspaceId) =>
        planCollectionFolderMoves(workspaceId, { layout: readWorkspaceFolderLayout() }),
      applyCollectionFolders: (workspaceId) =>
        applyCollectionFolderMoves(workspaceId, {
          readLayout: readWorkspaceFolderLayout,
          moveFile: collectionFolderMoves.moveFile,
          createOperation: (id) => createFileMoveOperation('collection-folders-apply', id),
          discardOperation: discardEmptyFileMoveOperation,
        }),
    }),
  );

  app.route(
    '/api/catalog',
    createImageConversionRoutes({
      catalogStore,
      getLibrary,
      getJob,
      readLibraryContext,
      readLibraryDir: () => ensureDefaultLibrary().path,
      publishEvent,
    }),
  );

  app.route(
    '/api/catalog',
    createImageRecipeRoutes({
      getCatalogImage: (id) => catalogStore.getCatalogImage(id),
      listCatalogImagesBySize,
    }),
  );

  app.route(
    '/api/mcp',
    createMcpRoutes({
      request: async (path, init) => app.request(path, init),
      readSettings: () => readEditableStudioSettings(settingsStorage),
      publishEvent,
      extensionHost,
      storeDoor,
      importReference: (input) =>
        guardMutation(() => {
          const library = ensureDefaultLibrary();
          return importStudioReference(input, {
            database: getDb(),
            library: { id: library.id, path: library.path },
          });
        }),
      importReferenceFile: (input, allowedRoots) =>
        guardMutation(() => {
          const library = ensureDefaultLibrary();
          return importStudioReferenceFile(input, allowedRoots, {
            database: getDb(),
            library: { id: library.id, path: library.path },
          });
        }),
    }),
  );

  app.route(
    '/api/workspaces',
    createLibraryArchiveRoutes({
      publishEvent,
      installedStylePackIds: async () =>
        new Set(
          (await extensionStore.list()).extensions.flatMap(({ manifest }) =>
            manifest.kind === 'style-pack' ? [manifest.stylePack.id] : [],
          ),
        ),
    }),
  );
  app.route(
    '/api/workspaces',
    createWorkspaceRoutes({
      onWorkspaceChanged: (change) => publishEvent('workspace.changed', change),
      trashWorkspaceImages: (workspaceId) =>
        catalogCommands.archiveByFilter({ workspaceId, isDeleted: false }),
      updateCatalogWorkspace: (id, patch) =>
        renameWorkspaceWithFolder(id, patch, {
          layout: readWorkspaceFolderLayout(),
          outputRoot: (() => {
            const { outputDirectoryId } = readEditableStudioSettings(settingsStorage);
            return (outputDirectoryId && getLibrary(outputDirectoryId)?.path) || null;
          })(),
          listWorkspaces,
          listLiveImages: (workspaceId) => catalogStore.listLiveFolderImages(workspaceId),
          updateWorkspace: (workspaceId, update) =>
            updateWorkspaceInDb(getDb(), workspaceId, update),
          moveFile: (imageId, targetPath, operationId) =>
            moveCatalogImageFile(imageId, targetPath, { operationId }),
          createOperation: (workspaceId) =>
            createFileMoveOperation('workspace-rename', workspaceId),
          discardOperation: discardEmptyFileMoveOperation,
        }),
      ...options.dependencies?.workspaceRoutes,
    }),
  );

  app.route(
    '/api',
    createEventStreamRoutes({
      subscribeEvents,
      readEventRevision: getCurrentEventRevision,
      readMcpAccess: () => readEditableStudioSettings(settingsStorage).mcpAccess,
    }),
  );

  app.route(
    '/',
    createLibraryRoutes({
      resolvePublicLibraryPath,
      resolvePublicLibraryAssetRequest,
      ensureThumbnailVariant: (file, options) => {
        const row = getDb()
          .query<{ thumbnail_path: string | null }, [string]>(
            'SELECT thumbnail_path FROM catalog_images WHERE file_path = ? LIMIT 1',
          )
          .get(file);
        return ensureThumbnailVariant(file, { ...options, catalogThumbnail: row?.thumbnail_path });
      },
      buildLibraryAssetHeaders,
      resolveAssetCacheSeconds,
      resolveThumbnailMaxEdge,
      logger: appLogger,
    }),
  );

  const uiDistDir =
    options.dependencies?.uiDistDir === undefined
      ? resolveUiDistDir()
      : options.dependencies.uiDistDir;
  if (uiDistDir && uiDistIsReady(uiDistDir)) {
    app.on(['GET', 'HEAD'], '*', createUiStaticHandler({ rootDir: uiDistDir }));
  }

  void readiness.refresh({ reason: 'startup' }).catch((error) => {
    appLogger(
      'warn',
      'runtime',
      `Studio Readiness startup refresh failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  });
  // Start the first Grok and Antigravity probes now, so later requests find a report.
  readGrokRuntimeDoctorFn();
  readAntigravityRuntimeDoctorFn();

  let shutdownPromise: Promise<void> | null = null;

  return {
    app,
    config: getSettings(),
    initResult: initResult ?? ({} as ReturnType<typeof initStudio>),
    worker: workerController.getWorkerStatus(),
    workerController,
    reconcileWorkflowRuns: (recoverableJobs) => workflowRuns.recover(recoverableJobs),
    shutdown() {
      if (!shutdownPromise) {
        shutdownPromise = (async () => {
          extensionProviders.close();
          readiness.dispose();
          unsubscribeWorkflowRuns();
          unsubscribeFirstProvider();
          const results = await Promise.allSettled([
            Promise.resolve()
              .then(() => workerController.shutdown())
              .finally(() => workflowRuns.drain()),
            Promise.resolve().then(() => stopLocalAppServer()),
            extensionHost.shutdown(),
          ]);
          const failures = results.flatMap((result) =>
            result.status === 'rejected' ? [result.reason] : [],
          );
          if (failures.length > 0) {
            throw new AggregateError(failures, 'Studio shutdown did not complete cleanly.');
          }
        })();
      }
      return shutdownPromise;
    },
  };
}
