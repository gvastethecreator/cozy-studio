import { useCatalogImageLinks } from './useCatalogImageLinks';
import { useCodeExtensions } from '../lib/codeExtensionState';
import { useCallback, useMemo, useState, useDeferredValue } from 'react';
import type { RankedQuery } from '../packages/shared/src/catalogRanked';
import type { RuntimeStatusDetails } from '../components/shell/RuntimeStatusPanel';
import { readableJobError } from '../lib/studioJobRetry';

import { buildStudioCommandCenterProjection } from '../lib/commandCenterProjection';
import { isStudioJobVisibleAfterAttentionClear } from '../lib/studioJobsListClear';
import type { HeaderToolbarProps } from '../components/HeaderToolbar';
import type { StudioOverlayController } from '../components/AppOverlays';
import type { RecipePageRuntimeProps } from '../components/RecipePage';
import type { GenerationToolbarRuntimeArgs } from '../components/shell/StudioGenerationDock';
import type { StudioGridSurfaceProps } from '../components/studio/StudioGridSurface';
import type { StudioOperationsRailProps } from '../components/studio/StudioOperationsRail';
import type { JobsViewProps } from '../components/jobs/JobsView';
import type { RecipeAliasId } from '../lib/recipeAliases';
import type { RecipeId } from '../types';
import { useRuntimeLogActions, useToastUi, useWorkspaceState } from '../contexts/GlobalContext';
import {
  useGenerationChrome,
  useGenerationModal,
  useGenerationRun,
  useGenerationShell,
} from '../contexts/GenerationContext';
import { useHashRouter, type AppPageView } from './useHashRouter';
import { providerReferenceLimit } from './useGenerationToolbarConfig';
import { useImageInputSurface } from './useImageInputSurface';
import { useLoadImageRecipe } from './useLoadImageRecipe';
import { useStudioActionConfirmations } from './useStudioActionConfirmations';
import { useStudioActivitySession } from './useStudioActivitySession';
import { useJobsDeepLink } from './useJobsDeepLink';
import { useExtensionOpenRequests, useSavedSettingsRequests } from './useExtensionOpenRequests';
import { useRunProgress, type RunProgress } from './useRunProgress';
import { useStudioOpenRequest } from './useStudioOpenRequest';
import { useStudioCatalogController } from './useCatalog';
import { useCarouselSelection } from './useCarouselSelection';
import { useStudioGallery } from './useStudioGallery';
import { librarySelectionKey } from './useImageManager';
import { useCatalogModalDetailHydration } from './useCatalogModalDetailHydration';
import { useGenerationQueueController } from './useGenerationQueueController';
import { useStudioGenerationActions } from './useStudioGenerationActions';
import { useStudioNavigation } from './useStudioNavigation';
import { buildStudioShellOverlayController } from './useStudioOverlayController';
import { useStudioReset } from './useStudioReset';
import { useStudioRuntime } from './useStudioRuntime';
import { useStudioSettings } from './useStudioSettings';
import { useStudioWebMcp, webMcpRoute } from './useStudioWebMcp';
import { openStudioSettings } from '../lib/studioSettingsDomains';
import { currentActiveHelpers } from './useHelpers';
import {
  formatAntigravityModelLabel,
  type AntigravityModelOption,
} from '../packages/shared/src/antigravityUsage';
import { useAntigravityUsage } from './useAntigravityUsage';
import { summarizeAntigravityUsage } from '../lib/studioDiagnostics';
import { useRepositoryUpdateNotifications } from './useRepositoryUpdateNotifications';
import { useLibraryRepairNotice } from './useLibraryRepairNotice';
import { useSettingsSurface } from './useSettingsSurface';
import { useStudioJobsListClearedAt } from './useStudioJobsListClearedAt';
import { useStudioViewState } from './useStudioViewState';
import { buildGeneratedImageContextAttachment } from './useGenerationConfig';
import { useVaultTransfer } from './useVaultTransfer';
import { useWorkspaceStrip } from './useWorkspaceStrip';
import { usePreferredWorkflow } from './usePreferredWorkflow';
import { selectProviderReadiness } from '../lib/providerReadiness';
import { localizedChatgptUsage } from '../lib/chatgptUsageCopy';
import { GOOGLE_NANO_BANANA_3_MODEL } from '../packages/shared/src/googleImageContract';
import { runWorkspaceSwitchLifecycle } from '../lib/workspaceLifecycle';
import { materializeCatalogEntryImageWithConfig } from '../lib/studioCatalogImageAdapter';
import { resolveStudioCarouselImage } from '../lib/studioCarouselImage';
import type { GeneratedImage, GeneratedImageWithConfig, LogEntry } from '../types';
import {
  CODEX_HTTP_IMAGE_MODEL,
  type CodexExecutionTransport,
} from '../packages/shared/src/codexExecutionContract';
import type { EditableStudioSettings } from '../packages/shared/src/studioSettings';
import type { GenerationProviderCapability } from '../packages/shared/src/providerCapabilities';
import type { SetupReminderChipProps } from '../components/shell/SetupReminderChip';
import { t } from '../lib/i18n';
import { useT } from '../lib/i18n';

const EMPTY_RUNTIME_LOGS: LogEntry[] = [];
const EMPTY_PROVIDERS: GenerationProviderCapability[] = [];

export interface StudioShellController {
  history: ReturnType<typeof useStudioCatalogController>['historyCatalog'];
  historySelection: { id: string | null; setId: (id: string) => void };
  runProgress: RunProgress | null;
  root: {
    toolsPanelSide: EditableStudioSettings['toolsPanelSide'];
    jobsPanelSide: EditableStudioSettings['jobsPanelSide'];
    createThumbnailPosition: EditableStudioSettings['createThumbnailPosition'];
    onCreateThumbnailPositionChange: (
      position: EditableStudioSettings['createThumbnailPosition'],
    ) => void;
    onDragOver: ReturnType<typeof useImageInputSurface>['handleDragOver'];
    onDragLeave: ReturnType<typeof useImageInputSurface>['handleDragLeave'];
    onDrop: ReturnType<typeof useImageInputSurface>['handleDrop'];
    onMainClick: () => void;
    isUiChromeSuppressed: boolean;
  };
  headerToolbar: {
    isVisible: boolean;
    props: HeaderToolbarProps;
    providerUsage: ReturnType<typeof useStudioRuntime>['status']['diagnostics']['providerUsage'];
    runtimeDetails: RuntimeStatusDetails;
    setupReminder: SetupReminderChipProps | null;
  };
  support: {
    isOpen: boolean;
    close: () => void;
  };
  viewport: {
    routeView: AppPageView;
    direction: number;
    activeRecipe: RecipeId | null;
    activeRecipeAliasId: RecipeAliasId | null;
    recipePageProps: RecipePageRuntimeProps;
    studioGridProps: StudioGridSurfaceProps;
    jobsViewProps: JobsViewProps;
    onSelectRecipe: (recipeId: RecipeId, aliasId?: RecipeAliasId | null) => void;
    onReturnToCreate: () => void;
  };
  generationDock: {
    isModalOpen: boolean;
    isUiChromeSuppressed: boolean;
    currentView: AppPageView;
    activeRecipe: RecipeId | null;
    isDragging: boolean;
    toolbarArgs: GenerationToolbarRuntimeArgs;
    onFilesDrop?: (files: File[], replaceId?: string) => void;
  };
  operationsRail: StudioOperationsRailProps;
  overlays: StudioOverlayController;
}

/**
 * Materialize the full Studio Shell from context + runtime seams so AppContent
 * only renders the shell instead of stitching the whole Studio inline.
 */
function useCodexTransports(
  studioSettings: ReturnType<typeof useStudioSettings>,
  activeProviderId: string,
) {
  const codexAvailableTransports = useMemo<readonly CodexExecutionTransport[] | undefined>(() => {
    const preflight = studioSettings.data.providerDomain.runtimePreflight?.providers.find(
      (provider) => provider.providerId === activeProviderId,
    );
    if (!preflight?.availableRuntimeKinds) return undefined;
    return preflight.availableRuntimeKinds.filter(
      (runtimeKind): runtimeKind is CodexExecutionTransport =>
        runtimeKind === 'codex_app_server' || runtimeKind === 'subscription_http',
    );
  }, [studioSettings.data.providerDomain.runtimePreflight, activeProviderId]);

  const codexDefaultTransport: CodexExecutionTransport | undefined =
    codexAvailableTransports?.includes('codex_app_server')
      ? 'codex_app_server'
      : (codexAvailableTransports?.[0] ??
        (studioSettings.data.providerDomain.capabilities?.providers.find(
          (provider) => provider.providerId === 'codex',
        )?.runtimeKind === 'subscription_http'
          ? 'subscription_http'
          : studioSettings.data.providerDomain.capabilities?.providers.some(
                (provider) => provider.providerId === 'codex',
              )
            ? 'codex_app_server'
            : undefined));
  return { codexAvailableTransports, codexDefaultTransport };
}

function historyRecipeFilter(showWorkspaceHistory: boolean | undefined, activeRecipe: RecipeId) {
  if (showWorkspaceHistory !== false) return undefined;
  return activeRecipe === 'styles' ? null : (activeRecipe ?? null);
}

function useShellProviderUsage({
  diagnosticsProviderUsage,
  backendConnected,
  providerCapabilities,
  chatgptCreditSpend,
}: {
  diagnosticsProviderUsage: ReturnType<
    typeof useStudioRuntime
  >['status']['diagnostics']['providerUsage'];
  backendConnected: boolean;
  providerCapabilities: ReturnType<
    typeof useStudioSettings
  >['data']['providerDomain']['capabilities'];
  chatgptCreditSpend: EditableStudioSettings['chatgptCreditSpend'];
}) {
  const { language } = useT(); // the usage wording below is memoized
  const antigravityCanExecute = Boolean(
    providerCapabilities?.providers.find((provider) => provider.providerId === 'antigravity')
      ?.canExecute,
  );
  const { usage: antigravityUsageRaw, isLoading: isLoadingAntigravityUsage } = useAntigravityUsage(
    antigravityCanExecute && backendConnected,
  );
  const chatgptUsageCopy = useMemo(
    () =>
      diagnosticsProviderUsage.chatgpt?.usageStatus
        ? localizedChatgptUsage(diagnosticsProviderUsage.chatgpt.usageStatus, chatgptCreditSpend)
        : null,
    [diagnosticsProviderUsage.chatgpt?.usageStatus, chatgptCreditSpend, language],
  );
  const antigravityUsageSummary = useMemo(
    () =>
      antigravityCanExecute
        ? summarizeAntigravityUsage(
            antigravityUsageRaw,
            backendConnected,
            isLoadingAntigravityUsage,
          )
        : undefined,
    [
      antigravityCanExecute,
      antigravityUsageRaw,
      backendConnected,
      isLoadingAntigravityUsage,
      language,
    ],
  );
  const providerUsage = useMemo(
    () => ({
      ...diagnosticsProviderUsage,
      ...(diagnosticsProviderUsage.chatgpt
        ? { chatgpt: { ...diagnosticsProviderUsage.chatgpt, usageCopy: chatgptUsageCopy } }
        : {}),
      ...(antigravityUsageSummary ? { antigravity: antigravityUsageSummary } : {}),
    }),
    [diagnosticsProviderUsage, chatgptUsageCopy, antigravityUsageSummary],
  );
  return { chatgptUsageCopy, providerUsage };
}

export function useStudioShell(): StudioShellController {
  const { language } = useT();
  const [isSupportOpen, setSupportOpen] = useState(false);
  // Selective subscriptions: workspace + toast + stable log actions only.
  // Runtime log *list* updates must not re-render this shell (log-list hook is overlay-only).
  const {
    workspaces,
    createWorkspace,
    deleteWorkspace,
    renameWorkspace,
    updateWorkspaceAppearance,
    reorderWorkspaces,
    activeWorkspaceId,
    setActiveWorkspace,
    resetWorkspaces,
    libraryFilters,
    setLibraryFilters,
    hasInitialLibraryLink,
  } = useWorkspaceState();
  const catalogQuery = libraryFilters.q;
  const deferredCatalogQuery = useDeferredValue(catalogQuery);
  const { log } = useRuntimeLogActions();
  const { addToast } = useToastUi();
  const resetStudioState = resetWorkspaces;

  const {
    route,
    navigateToStudio,
    navigateToRecipes,
    navigateToRecipe,
    navigateToModule,
    openEditor: openEditorRoute,
    openModal: openModalRoute,
    closeOverlay,
  } = useHashRouter();
  const isCreateRoute = route.view === 'recipes' || route.view === 'recipe';

  const config = useGenerationShell();
  const pipeline = useGenerationRun();
  const { recipe, ui } = useGenerationChrome();
  const modal = useGenerationModal();
  const { id: historySelectedId, select: selectHistoryImage } = useCarouselSelection(
    activeWorkspaceId,
    modal.activeCarouselId,
    modal.isModalOpen && isCreateRoute,
  );
  const viewState = useStudioViewState({ closeOverlay });
  const studioSettings = useStudioSettings({ addToast });
  useLibraryRepairNotice(addToast);
  useRepositoryUpdateNotifications(
    studioSettings.data.settingsDomain.settings?.notifyOnUpdates ?? false,
    addToast,
  );
  usePreferredWorkflow(
    studioSettings.data.settingsDomain.settings?.preferredWorkflow,
    navigateToRecipes,
    navigateToRecipe,
    hasInitialLibraryLink,
  );
  const isTrashScopeActive = route.view === 'studio' && libraryFilters.scope === 'trash';
  // Concepts stay in memory and belong to the Library where the user submitted them.
  const [similarity, setSimilarity] = useState<{
    workspaceId: string;
    query: RankedQuery;
    example?: GeneratedImage;
  } | null>(null);
  const searchEnabled = useCodeExtensions().some(
    (item) => item.state === 'enabled' && item.librarySearch,
  );
  const ranked =
    searchEnabled &&
    !viewState.queue.isOpen &&
    route.view === 'studio' &&
    !libraryFilters.scope &&
    libraryFilters.origin !== 'input' &&
    similarity?.workspaceId === activeWorkspaceId
      ? similarity.query
      : undefined;
  if (similarity && !ranked) setSimilarity(null);
  const {
    activeCatalog,
    similarCatalog,
    historyCatalog,
    workspaceSummaries,
    areWorkspaceSummariesLoaded,
    trashSummary,
    catalogVisualGroupCount,
    queueResults,
    refreshCatalogs,
    deleteCatalogImage,
    deleteCatalogImages,
    restoreCatalogImages,
    purgeCatalogImages,
    toggleCatalogFavorite,
    clearCatalogWorkspace,
    emptyCatalogTrash,
    hydrateCatalogDetail,
  } = useStudioCatalogController({
    ...(route.view === 'studio'
      ? {
          query: deferredCatalogQuery,
          ranked,
          favorites: libraryFilters.favorites,
          unorganized: libraryFilters.unorganized,
          models: libraryFilters.models,
          color: libraryFilters.color,
          collectionId: libraryFilters.collection || undefined,
          sort: libraryFilters.sort,
          scope: isTrashScopeActive
            ? 'trash'
            : libraryFilters.scope === 'all'
              ? 'all'
              : 'workspace',
          trashWorkspaceId: libraryFilters.trashWorkspace,
          origin: libraryFilters.origin ?? 'outputs',
        }
      : { query: '', favorites: false, sort: 'desc' }),
    historyEnabled: isCreateRoute,
    historySelectedId,
    historyRecipeId: historyRecipeFilter(
      studioSettings.data.settingsDomain.settings?.showWorkspaceHistoryInCarousel,
      recipe.activeRecipe,
    ),
    activeWorkspaceId,
    isTrashOpen: isTrashScopeActive,
    addToast,
  });

  // Browser session logs are empty here so log-list updates never invalidate the shell.
  // Overlays that display logs subscribe to the log-list context and merge client-side.
  const jobsList = useStudioJobsListClearedAt(
    studioSettings.data.settingsDomain.settings?.clearReviewJobsOnStartup,
  );
  const jobsAttentionClearedAt = jobsList.attentionClearedAt;
  const studioRuntime = useStudioRuntime({
    logs: EMPTY_RUNTIME_LOGS,
    log,
    addToast,
    // An empty Studio lands on Create, which can redirect before the setup facts have loaded.
    shouldAutoOpen:
      areWorkspaceSummariesLoaded &&
      workspaceSummaries.length === 0 &&
      (route.view === 'studio' || route.view === 'recipes'),
    setup: {
      settings: studioSettings.data.settingsDomain.settings,
      saveSettings: studioSettings.data.settingsDomain.patch,
      providers: studioSettings.data.providerDomain.capabilities?.providers ?? EMPTY_PROVIDERS,
    },
    onCatalogChanged: refreshCatalogs,
  });
  const queueCounts = useMemo(() => {
    const jobs = studioRuntime.activity.studioJobs;
    const quietSince = Date.now() - 30 * 60_000;
    const lastFailed = jobs
      .filter((job) => job.status === 'failed' && job.error)
      .reduce<(typeof jobs)[number] | null>(
        (latest, job) => (!latest || job.updatedAt > latest.updatedAt ? job : latest),
        null,
      );
    const lastFailedMessage = lastFailed ? readableJobError(lastFailed) : null;
    return {
      stuckJobCount: jobs.filter(
        (job) =>
          job.status === 'running' &&
          !job.waitingForSpace &&
          Date.parse(job.updatedAt) < quietSince,
      ).length,
      lastJobError:
        lastFailed && lastFailedMessage
          ? { message: lastFailedMessage, at: lastFailed.updatedAt }
          : null,
      waitingForSpace: jobs.some((job) => job.waitingForSpace),
      activeJobCount: jobs.filter((job) => job.status === 'queued' || job.status === 'running')
        .length,
      reviewJobCount: jobs.filter(
        (job) =>
          job.status === 'needs_review' &&
          isStudioJobVisibleAfterAttentionClear(job.status, job.updatedAt, jobsAttentionClearedAt),
      ).length,
      // Background and agent jobs fail without a toast, so the status bar counts them until Clear.
      failedJobCount: jobs.filter(
        (job) =>
          job.status === 'failed' &&
          isStudioJobVisibleAfterAttentionClear(job.status, job.updatedAt, jobsAttentionClearedAt),
      ).length,
    };
  }, [jobsAttentionClearedAt, studioRuntime.activity.studioJobs, language]);

  const activitySession = useStudioActivitySession({
    studioJobs: studioRuntime.activity.studioJobs,
    addToast,
    isJobsRoute: route.view === 'jobs',
    openJobsRoute: () => navigateToModule('jobs'),
    closeJobsRoute: () => navigateToStudio(),
  });

  const { exportLegacyWorkspaceSnapshot } = useVaultTransfer({
    catalogView: activeCatalog.view,
  });

  useGenerationQueueController({
    hasStarted: pipeline.hasAcceptedRun,
    isQueueOpen: viewState.queue.isOpen,
    setIsQueueOpen: viewState.queue.setIsOpen,
  });

  const { queueLink, clearQueueLink } = useJobsDeepLink({
    isQueueOpen: viewState.queue.isOpen,
    openQueue: () => viewState.queue.setIsOpen(true),
    inspectJob: activitySession.selection.inspectJob,
    addToast,
  });

  const {
    direction,
    currentView,
    handleViewChange,
    handleRecipeSelection,
    handleCloseRecipe,
    applyWorkflowStyle,
    consumePendingWorkflowStyle,
    handleOpenModal,
    handleCloseModal,
  } = useStudioNavigation({
    route,
    activeWorkspaceId,
    recipe: {
      active: recipe.activeRecipe,
      setActive: recipe.setActiveRecipe,
      navigateToRecipes,
      navigateToRecipe,
    },
    modal: {
      isOpen: modal.isModalOpen,
      open: modal.openModal,
      close: modal.closeModal,
      openRoute: openModalRoute,
    },
    editor: {
      image: viewState.editor.image,
      viewer: viewState.editor.viewer,
      isOpen: viewState.editor.isOpen,
      setIsOpen: viewState.editor.setIsOpen,
      closeState: viewState.editor.closeState,
    },
    shell: {
      navigateToStudio,
      navigateToModule,
      closeOverlay,
    },
  });

  const requestedImages = useExtensionOpenRequests({
    isModalOpen: modal.isModalOpen,
    openModal: handleOpenModal,
    addToast,
    setGenerationConfig: config.setGenerationConfig,
    generationConfigRef: config.generationConfigRef,
    maxAttachments: config.maxAttachments,
    openCreate: () => handleViewChange('recipes'),
    openStyles: () => handleViewChange('styles'),
    defaultStyleIntensity: studioSettings.data.settingsDomain.settings?.defaultStyleIntensity,
  });

  const selectedProviderId =
    config.isDraftReady && studioSettings.data.settingsDomain.settings
      ? (config.draftProviderId ?? studioSettings.data.settingsDomain.settings.defaultProviderId)
      : undefined;
  // The initial label is not a selection. Never submit until Settings has supplied the id.
  const activeProviderId = selectedProviderId ?? 'chatgpt';
  const { codexAvailableTransports, codexDefaultTransport } = useCodexTransports(
    studioSettings,
    activeProviderId,
  );
  const { capabilities: providerCapabilities, runtimePreflight: providerRuntimePreflight } =
    studioSettings.data.providerDomain;
  const providerDefaultImageModel =
    activeProviderId === 'chatgpt'
      ? (studioSettings.data.settingsDomain.settings?.providerDefaults.chatgpt?.imageModel ??
        CODEX_HTTP_IMAGE_MODEL)
      : (studioSettings.data.settingsDomain.settings?.providerDefaults[activeProviderId]?.model ??
        providerRuntimePreflight?.providers.find(
          (provider) => provider.providerId === activeProviderId,
        )?.defaultModel);
  const defaultGoogleImageModel =
    studioSettings.data.settingsDomain.settings?.providerDefaults.google?.model ??
    providerRuntimePreflight?.providers.find((provider) => provider.providerId === 'google')
      ?.defaultModel ??
    null;
  const googleCanExecute = Boolean(
    providerCapabilities?.providers.find((provider) => provider.providerId === 'google')
      ?.canExecute,
  );
  const antigravityPreflight = providerRuntimePreflight?.providers.find(
    (provider) => provider.providerId === 'antigravity',
  );
  const antigravityModelOptions = useMemo<AntigravityModelOption[]>(() => {
    if (antigravityPreflight?.availableModelOptions?.length) {
      return antigravityPreflight.availableModelOptions;
    }
    return (antigravityPreflight?.availableModels ?? []).map((id) => ({
      id,
      label: formatAntigravityModelLabel(id),
    }));
  }, [antigravityPreflight?.availableModelOptions, antigravityPreflight?.availableModels]);
  const antigravityDefaultModel =
    studioSettings.data.settingsDomain.settings?.providerDefaults.antigravity?.model ??
    antigravityPreflight?.defaultModel ??
    null;
  const chatgptCreditSpend =
    studioSettings.data.settingsDomain.settings?.chatgptCreditSpend ?? 'ask';
  const { chatgptUsageCopy, providerUsage } = useShellProviderUsage({
    diagnosticsProviderUsage: studioRuntime.status.diagnostics.providerUsage,
    backendConnected: studioRuntime.status.diagnostics.backendConnected,
    providerCapabilities,
    chatgptCreditSpend,
  });
  const activeProviderReadiness = useMemo(
    () => ({
      ...selectProviderReadiness(
        { capabilities: providerCapabilities, runtimePreflight: providerRuntimePreflight },
        selectedProviderId ?? null,
      ),
      usage: activeProviderId === 'chatgpt' ? chatgptUsageCopy : null,
      antigravityExhausted:
        activeProviderId === 'antigravity' &&
        Boolean(providerUsage.antigravity?.limits.length) &&
        Math.min(...providerUsage.antigravity!.limits.map((limit) => limit.availablePercent)) <= 0,
    }),
    [
      providerCapabilities,
      providerRuntimePreflight,
      selectedProviderId,
      activeProviderId,
      chatgptUsageCopy,
      providerUsage.antigravity,
    ],
  );

  const onEditSettled = useCallback(() => {
    viewState.editor.setIsOpen(false);
    viewState.editor.setImage(null);
  }, [viewState.editor.setImage, viewState.editor.setIsOpen]);
  const { isEditingImage, handleGenerate, handleExecuteEdit, handleLoadRecipe, resetGenerationUi } =
    useStudioGenerationActions({
      generationConfigRef: config.generationConfigRef,
      activeWorkspaceId,
      setGenerationConfig: config.setGenerationConfig,
      setRecipeDraft: config.setRecipeDraft,
      updateGenerationConfig: config.updateGenerationConfig,
      executeEdit: pipeline.executeEdit,
      executeGeneration: pipeline.executeGeneration,
      addToast,
      closeModal: handleCloseModal,
      closeOverlay,
      isModalOpen: modal.isModalOpen,
      onRecipeSelection: handleRecipeSelection,
      onViewChange: handleViewChange,
      onEditSettled,
      activeProviderId,
      defaultCodexTransport: codexDefaultTransport,
      defaultGoogleImageModel: defaultGoogleImageModel ?? undefined,
      activeRecipe: recipe.activeRecipe,
      activeProviderReadiness,
    });
  useSavedSettingsRequests(handleLoadRecipe, addToast);
  useStudioOpenRequest('workflow', ({ recipeId }) => handleRecipeSelection(recipeId as RecipeId));

  const { isResettingStudio, resetStudio } = useStudioReset({
    addToast,
    resetStudioState,
    refreshRuntime: studioRuntime.maintenance.refreshRuntime,
    clearGenerationState: resetGenerationUi,
    ui: {
      setActiveRecipe: recipe.setActiveRecipe,
      setToolbarInteraction: ui.setIsInteractingWithToolbar,
      setKeyPopoverOpen: ui.setIsKeyPopoverOpen,
      closeModal: modal.closeModal,
      navigateToStudio,
      clearSelectedJob: activitySession.selection.clearSelectedJob,
      resetViewState: viewState.actions.reset,
    },
  });

  const onWorkspaceDeleted = async (workspaceId: string) => {
    clearWorkspaceSelection(workspaceId);
    await refreshCatalogs();
  };
  const {
    pendingConfirmation,
    closeConfirmation,
    confirmPendingAction,
    requestConfirmation,
    requestClearWorkspace,
    requestDeleteWorkspace,
    requestEmptyTrash,
    requestResetStudio,
  } = useStudioActionConfirmations({
    addToast,
    workspaces,
    clearWorkspace: async (workspaceId) => {
      await clearCatalogWorkspace(workspaceId);
      clearWorkspaceSelection(workspaceId);
    },
    onDeleted: onWorkspaceDeleted,
    deleteWorkspace,
    resetStudio,
    emptyTrash: emptyCatalogTrash,
  });
  const requestEmptyWholeTrash = useCallback(
    (count: number, onEmptied: () => void) => requestEmptyTrash(count, null, onEmptied),
    [requestEmptyTrash],
  );

  const settingsSurfaceModule = useSettingsSurface({
    isOpen: viewState.overlays.settings.isOpen,
    close: viewState.overlays.settings.close,
    open: viewState.overlays.settings.open,
    settingsDomain: studioSettings.data.settingsDomain,
    providerDomain: studioSettings.data.providerDomain,
    outputSourcesDomain: studioSettings.data.outputSourcesDomain,
    maintenanceDomain: studioSettings.data.maintenanceDomain,
    libraryDir: studioRuntime.status.diagnostics.health?.libraryDir ?? null,
    fallbackLibraryDir: studioRuntime.onboarding.health?.libraryDir ?? null,
    onRequestDeleteWorkspace: requestDeleteWorkspace,
    onRequestEmptyTrash: requestEmptyWholeTrash,
    onResetStudio: requestResetStudio,
    isResettingStudio,
  });

  const {
    workspacesWithThumbs,
    handleAddWorkspace,
    handleDeleteWorkspace,
    handleRenameWorkspace,
    handleUpdateWorkspaceAppearance,
  } = useWorkspaceStrip({
    workspaces,
    workspaceSummaries,
    createWorkspace,
    deleteWorkspace,
    renameWorkspace,
    updateWorkspaceAppearance,
    onDeleted: onWorkspaceDeleted,
    addToast,
    onRequestDeleteWorkspace: requestDeleteWorkspace,
  });

  const similarImages = useMemo(
    () => similarCatalog.entries.map(materializeCatalogEntryImageWithConfig),
    [similarCatalog.entries],
  );
  // The viewer opens after the card animation starts. Keep its source through that delay
  // and while the original summary is replaced by a hydrated entry.
  const [similarOrigin, setSimilarOrigin] = useState<GeneratedImageWithConfig | null>(null);
  const viewingSimilar = ranked && similarOrigin && modal.modalImage === similarOrigin;
  const selectionKey = librarySelectionKey(
    activeWorkspaceId,
    route.view === 'studio' ? libraryFilters : { ...libraryFilters, scope: null },
  );

  const {
    allImages,
    imagesWithConfig,
    selectedImageIds,
    selectedImages,
    clearWorkspaceSelection,
    forgetImages,
    handleSelectionChange,
    handleSelectIds,
    handleDelete,
    handleDeleteSelected,
    handleSelectAll,
    handleDeselectAll,
    handleToggleFavorite,
    handleClearWorkspace,
  } = useStudioGallery({
    catalogView: activeCatalog.view,
    similarImages,
    // A complete Trash list is the whole truth: an image it no longer holds cannot stay selected.
    restrictSelectionToLoaded:
      isTrashScopeActive &&
      !activeCatalog.hasMore &&
      !activeCatalog.isLoading &&
      !activeCatalog.error,
    selectionKey,
    deleteImage: deleteCatalogImage,
    deleteImages: deleteCatalogImages,
    toggleImageFavorite: toggleCatalogFavorite,
    clearWorkspace: clearCatalogWorkspace,
    log,
    modalImage: modal.modalImage,
    closeModal: handleCloseModal,
    // Create browses its history, and an extension opens its own list of images.
    viewerFollowsView: !isCreateRoute && !requestedImages,
    onRequestClearWorkspace: requestClearWorkspace,
  });
  const handleDeleteFromViewer = useCallback(
    (imageId: string) => {
      deleteCatalogImage(imageId);
      forgetImages([imageId]);
    },
    [deleteCatalogImage, forgetImages],
  );
  const handleRestoreImages = useCallback(
    async (imageIds: string[]) => {
      const restored = await restoreCatalogImages(imageIds);
      if (restored?.length) forgetImages(restored);
      return restored;
    },
    [forgetImages, restoreCatalogImages],
  );
  const handlePurgeImages = useCallback(
    async (imageIds: string[]) => {
      const purged = await purgeCatalogImages(imageIds);
      if (purged) forgetImages(imageIds);
      return purged;
    },
    [forgetImages, purgeCatalogImages],
  );
  const historyImages = useMemo(
    () => historyCatalog.entries.map(materializeCatalogEntryImageWithConfig),
    [historyCatalog.entries],
  );
  const carouselSource = viewingSimilar
    ? {
        images: similarImages,
        view: similarCatalog.view,
        hydrateDetail: similarCatalog.hydrateDetail,
        list: undefined,
      }
    : requestedImages
      ? {
          images: requestedImages,
          list: undefined,
          view: activeCatalog.view,
          hydrateDetail: hydrateCatalogDetail,
        }
      : !isCreateRoute
        ? {
            images: imagesWithConfig,
            list: activeCatalog,
            view: activeCatalog.view,
            hydrateDetail: hydrateCatalogDetail,
          }
        : {
            images: historyImages,
            list: historyCatalog,
            view: historyCatalog.view,
            hydrateDetail: historyCatalog.hydrateDetail,
          };
  const { images: carouselImages, list: carouselList } = carouselSource;
  const activeCarouselImage = useMemo(
    () =>
      resolveStudioCarouselImage({
        activeCarouselId: modal.activeCarouselId,
        modalImage: modal.modalImage,
        images: carouselImages,
      }),
    [carouselImages, modal.activeCarouselId, modal.modalImage],
  );

  useCatalogImageLinks({
    viewer: modal.isModalOpen ? activeCarouselImage : null,
    closeViewer: handleCloseModal,
    editorId: viewState.editor.isOpen ? viewState.editor.image?.catalogImageId : undefined,
    // Do not reopen the viewer on an image that just left the Library.
    closeEditor: viewState.editor.close,
    example: similarity?.example,
    closeResults: () => setSimilarity(null),
    draft: config.generationConfigRef,
    removeReference: config.handleRemoveAttachment,
    refreshReference: (entry) => {
      const { dataUrl, localPath, sourceUrl } = buildGeneratedImageContextAttachment(
        materializeCatalogEntryImageWithConfig(entry),
      );
      config.setGenerationConfig((current) => ({
        ...current,
        attachments: current.attachments.map((item) =>
          item.catalogImageId === entry.id ? { ...item, dataUrl, localPath, sourceUrl } : item,
        ),
      }));
    },
  });

  useCatalogModalDetailHydration({
    isModalOpen: modal.isModalOpen,
    activeImageId: modal.activeCarouselId,
    catalogById: carouselSource.view.byId,
    hydrateCatalogDetail: carouselSource.hydrateDetail,
    log,
  });

  const { reuseImageSettings, loadRecipeFromCatalogImage, tryLoadRecipeFromDroppedFiles } =
    useLoadImageRecipe({
      activeWorkspaceId,
      generationConfigRef: config.generationConfigRef,
      maxAttachments: config.maxAttachments,
      defaultStyleIntensity: studioSettings.data.settingsDomain.settings?.defaultStyleIntensity,
      handleLoadRecipe,
      addToast,
    });

  const neonCatalog = providerRuntimePreflight?.providers.find(
    (p) => p.providerId === 'neon',
  )?.neonCatalog;
  const handleDroppedImageFiles = useCallback(
    (files: File[], replaceId?: string) => {
      if (replaceId) {
        config.handlePastedFiles(files, replaceId);
        return;
      }
      void tryLoadRecipeFromDroppedFiles(files).then((loaded) => {
        if (loaded) return;
        const limit = providerReferenceLimit(config.generationConfigRef.current, {
          activeProviderId,
          providerDefaultImageModel,
          neonCatalog,
        });
        config.handlePastedFiles(files, undefined, { limit });
      });
    },
    [
      config.handlePastedFiles,
      config.generationConfigRef,
      tryLoadRecipeFromDroppedFiles,
      activeProviderId,
      providerDefaultImageModel,
      neonCatalog,
    ],
  );

  const { isDragging, handleDragOver, handleDragLeave, handleDrop } = useImageInputSurface({
    onFiles: handleDroppedImageFiles,
    onUnsupported: () => addToast(t('create.dropZone.unsupported'), 'warning'),
    enabled: isCreateRoute || route.view === 'studio',
  });

  const handleUseAsReference = useCallback(
    (image: Parameters<typeof config.handleAddToContext>[0]) => {
      config.handleAddToContext(image);
      if (!isCreateRoute) handleViewChange('recipes');
    },
    [config.handleAddToContext, isCreateRoute, handleViewChange],
  );
  const handleUseAsSource = useCallback(
    (image: Parameters<typeof config.handleUseAsSource>[0]) => {
      const wasFull =
        config.generationConfigRef.current.attachments.length >= config.maxAttachments;
      config.handleUseAsSource(image);
      addToast(
        wasFull
          ? t('studio.source.updatedKept', { count: config.maxAttachments - 1 })
          : t('studio.source.updatedFirst'),
        'info',
      );
      if (!isCreateRoute) handleViewChange('recipes');
    },
    [
      config.handleUseAsSource,
      config.generationConfigRef,
      config.maxAttachments,
      addToast,
      isCreateRoute,
      handleViewChange,
    ],
  );

  const handleEditCatalogImage = useCallback(
    (image: GeneratedImageWithConfig) => {
      const attachment = buildGeneratedImageContextAttachment(image);
      // Leave the viewer in browser history while the editor takes its place.
      modal.closeModal();
      viewState.editor.open(attachment, openEditorRoute, modal.isModalOpen ? image : null);
    },
    [modal.closeModal, modal.isModalOpen, viewState.editor.open, openEditorRoute],
  );
  const closeEditor = useCallback(() => {
    const from = viewState.editor.viewer;
    viewState.editor.close();
    if (from) {
      modal.openModal(from);
      openModalRoute();
    }
  }, [modal.openModal, openModalRoute, viewState.editor.close, viewState.editor.viewer]);

  const handleContinueGoogleInteraction = useCallback(
    (
      image: Parameters<typeof buildGeneratedImageContextAttachment>[0] & {
        googleInteractionId?: string | null;
      },
    ) => {
      const interactionId = image.googleInteractionId?.trim();
      if (!interactionId) return;
      recipe.setActiveRecipe(null);
      config.setRecipeDraft(null, {
        ...config.generationConfigRef.current,
        draftProviderId: 'google',
        prompt: '',
        googleImageModel: GOOGLE_NANO_BANANA_3_MODEL,
        googleImageOptions: { previousInteractionId: interactionId },
        recipeId: null,
        recipeParams: null,
        attachments: [],
      });
      handleCloseModal();
      if (!isCreateRoute) handleViewChange('recipes');
      addToast(t('studio.nanoBanana.continueReady'), 'info');
    },
    [
      recipe.setActiveRecipe,
      config.setRecipeDraft,
      config.generationConfigRef,
      handleCloseModal,
      isCreateRoute,
      handleViewChange,
      addToast,
    ],
  );

  const handleUpscaleWithGoogle = useCallback(
    (image: Parameters<typeof buildGeneratedImageContextAttachment>[0]) => {
      const attachment = buildGeneratedImageContextAttachment(image);
      recipe.setActiveRecipe(null);
      config.setRecipeDraft(null, {
        ...config.generationConfigRef.current,
        draftProviderId: 'google',
        prompt: '',
        imageSize: '2K',
        googleImageModel: GOOGLE_NANO_BANANA_3_MODEL,
        googleImageOptions: { operation: 'upscale' },
        recipeId: null,
        recipeParams: null,
        attachments: [attachment],
      });
      handleCloseModal();
      if (!isCreateRoute) handleViewChange('recipes');
      addToast(t('studio.nanoBanana.upscaleLoaded'), 'info');
    },
    [
      recipe.setActiveRecipe,
      config.setRecipeDraft,
      config.generationConfigRef,
      handleCloseModal,
      isCreateRoute,
      handleViewChange,
      addToast,
    ],
  );

  const overlayController = useMemo(
    () =>
      buildStudioShellOverlayController({
        image: {
          modalImage: modal.isModalOpen ? activeCarouselImage : null,
          imagesWithConfig: carouselImages,
          imageList: carouselList,
          viewerKey: modal.openCount,
          activeGenerationConfig: pipeline.activeGenerationConfig,
          closeModal: handleCloseModal,
          handleDelete: handleDeleteFromViewer,
          handleRestore: async (imageId) => (await handleRestoreImages([imageId]))?.length ?? null,
          handlePurge: (imageId) => handlePurgeImages([imageId]),
          handleGenerate,
          handleAddToContext: handleUseAsReference,
          handleEditImage: handleEditCatalogImage,
          handleContinueGoogleInteraction: googleCanExecute
            ? handleContinueGoogleInteraction
            : undefined,
          handleUpscaleWithGoogle: googleCanExecute ? handleUpscaleWithGoogle : undefined,
          handleLoadRecipe: reuseImageSettings,
          handleLoadRecipeFromImage: loadRecipeFromCatalogImage,
          handleToggleFavorite,
          setActiveCarouselId: modal.setActiveCarouselId,
        },
        editor: {
          editorDrafts: viewState.editor.drafts,
          isEditorOpen: viewState.editor.isOpen,
          closeEditor,
          imageToEdit: viewState.editor.image,
          handleExecuteEdit,
          isEditingImage,
          defaultGoogleImageModel,
          activeProviderId,
          providerDefaultImageModel,
        },
        runtime: {
          onboarding: {
            controller: studioRuntime.onboarding,
            openStudioView: (view) => handleViewChange(view),
            chatgptUsage: chatgptUsageCopy,
          },
        },
        activity: {
          selectedJobDetail: activitySession.selection.selectedJobDetail,
          isLoadingSelectedJob: activitySession.selection.isLoadingSelectedJob,
          onInspectJob: activitySession.selection.inspectJob,
          onClearSelectedJob: activitySession.selection.clearSelectedJob,
          onRetryJob: activitySession.selection.retryJob,
        },
        vault: {
          handleExportLegacyWorkspaceSnapshot: exportLegacyWorkspaceSnapshot,
        },
        isSettingsModalOpen: viewState.overlays.settings.isOpen,
        settingsModule: {
          ...settingsSurfaceModule,
        },
        workspace: {
          catalogVisualGroupCount,
          workspaces,
        },
        confirmation: {
          pendingConfirmation,
          closeConfirmation,
          confirmPendingAction,
        },
      }),
    [
      activeCarouselImage,
      modal.isModalOpen,
      carouselImages,
      carouselList,
      modal.openCount,
      imagesWithConfig,
      pipeline.activeGenerationConfig,
      handleCloseModal,
      handleDeleteFromViewer,
      handleRestoreImages,
      handlePurgeImages,
      handleDelete,
      handleGenerate,
      handleUseAsReference,
      handleEditCatalogImage,
      googleCanExecute,
      handleContinueGoogleInteraction,
      handleUpscaleWithGoogle,
      reuseImageSettings,
      loadRecipeFromCatalogImage,
      handleToggleFavorite,
      modal.setActiveCarouselId,
      viewState.editor.isOpen,
      viewState.editor.drafts,
      closeEditor,
      viewState.editor.image,
      handleExecuteEdit,
      isEditingImage,
      defaultGoogleImageModel,
      activeProviderId,
      providerDefaultImageModel,
      studioRuntime.onboarding,
      handleViewChange,
      chatgptUsageCopy,
      activitySession.selection.selectedJobDetail,
      activitySession.selection.isLoadingSelectedJob,
      activitySession.selection.inspectJob,
      activitySession.selection.clearSelectedJob,
      activitySession.selection.retryJob,
      exportLegacyWorkspaceSnapshot,
      viewState.overlays.settings.isOpen,
      settingsSurfaceModule,
      catalogVisualGroupCount,
      workspaces,
      pendingConfirmation,
      closeConfirmation,
      confirmPendingAction,
    ],
  );

  const recipePageProps = useMemo<RecipePageRuntimeProps>(
    () => ({
      workspaceId: activeWorkspaceId,
      handleGenerate,
      isGenerating: pipeline.isGenerating,
      imagesWithConfig,
      openModal: handleOpenModal,
      activeProviderId,
      activeProviderReadiness,
      onApplyWorkflowStyle: applyWorkflowStyle,
      consumePendingWorkflowStyle,
      intentionalStylesV1: Boolean(
        studioSettings.data.settingsDomain.settings?.intentionalStylesV1,
      ),
      defaultStyleIntensity: studioSettings.data.settingsDomain.settings?.defaultStyleIntensity,
      defaultStyleReferenceMode:
        studioSettings.data.settingsDomain.settings?.defaultStyleReferenceMode,
    }),
    [
      activeWorkspaceId,
      handleGenerate,
      pipeline.isGenerating,
      imagesWithConfig,
      handleOpenModal,
      activeProviderId,
      activeProviderReadiness,
      applyWorkflowStyle,
      consumePendingWorkflowStyle,
      studioSettings.data.settingsDomain.settings?.intentionalStylesV1,
      studioSettings.data.settingsDomain.settings?.defaultStyleIntensity,
      studioSettings.data.settingsDomain.settings?.defaultStyleReferenceMode,
    ],
  );

  const libraryDetailsPanel = studioSettings.data.settingsDomain.settings?.libraryDetailsPanel;
  // A view toggle saves quietly, without the "Saved" toast.
  const updateStudioSettings = studioSettings.data.settingsDomain.patch;
  const studioGridProps = useMemo<StudioGridSurfaceProps>(() => {
    return {
      similarity: ranked
        ? {
            query: ranked,
            example: similarity?.example,
            images: similarImages,
            loading: similarCatalog.isLoading,
            error: !!similarCatalog.error,
            retry: () => void similarCatalog.refresh().catch(() => undefined),
            open: (image) => {
              setSimilarOrigin(image);
              handleOpenModal(image);
            },
          }
        : undefined,
      onRankedChange: (query, example) => {
        if (query && JSON.stringify(query) === JSON.stringify(ranked)) {
          void similarCatalog.refresh().catch(() => undefined);
          return;
        }
        if (query) viewState.queue.setIsOpen(false);
        setSimilarity(query ? { workspaceId: activeWorkspaceId, query, example } : null);
      },
      libraryFilters,
      onLibraryFiltersChange: setLibraryFilters,
      onCreate: () => handleViewChange('recipes'),
      activeWorkspaceId,
      activeWorkspaceAccent:
        libraryFilters.scope === 'all'
          ? null
          : (workspacesWithThumbs.find((workspace) => workspace.id === activeWorkspaceId)?.accent ??
            null),
      workspaces: workspacesWithThumbs,
      allImages,
      imagesWithConfig,
      selectedImageIds,
      selectedImages,
      openModal: handleOpenModal,
      handleSelectionChange,
      handleSelectIds,
      handleGenerate,
      handleAddToContext: handleUseAsReference,
      handleUseAsSource,
      handleLoadRecipe: reuseImageSettings,
      handleLoadRecipeFromImage: loadRecipeFromCatalogImage,
      handleDelete,
      handleToggleFavorite,
      activeModalImageId: modal.activeCarouselId,
      handleSelectAll,
      handleDeselectAll,
      // Undo in Trash uses the restore receipt, including rows outside the loaded selection.
      handleDeleteSelected: isTrashScopeActive ? deleteCatalogImages : handleDeleteSelected,
      handleRestoreSelected: handleRestoreImages,
      handlePurgeSelected: handlePurgeImages,
      handleImagesMoved: forgetImages,
      // A Trash filtered to one workspace empties only that workspace.
      handleEmptyTrash: () => {
        const trashWorkspace = libraryFilters.trashWorkspace;
        if (!trashWorkspace) {
          requestEmptyTrash(trashSummary?.totalCount ?? activeCatalog.total);
          return;
        }
        const facet = trashSummary?.workspaces.find(
          (entry) => entry.workspaceId === trashWorkspace,
        );
        requestEmptyTrash(facet?.count ?? activeCatalog.total, {
          id: trashWorkspace,
          name: facet?.name ?? null,
        });
      },
      trashSummary,
      handleClearWorkspace,
      libraryDetailsPanel: libraryDetailsPanel ?? true,
      onLibraryDetailsPanelChange: (next: boolean) =>
        void updateStudioSettings({ libraryDetailsPanel: next }),
      chrome: {
        isModalOpen: modal.isModalOpen,
        isInteractingWithToolbar: ui.isInteractingWithToolbar,
        previewRatio: viewState.preview.ratio,
        generationAspectRatio: config.aspectRatio,
      },
      catalog: {
        total: activeCatalog.total,
        colorPending: activeCatalog.colorPending,
        hasMore: activeCatalog.hasMore,
        isLoading: activeCatalog.isLoading,
        error: activeCatalog.error?.message ?? null,
        loadMore: () => activeCatalog.loadMore(),
        refresh: () => void activeCatalog.refresh(),
        otherWorkspaceImageCount: workspacesWithThumbs.reduce(
          (total, workspace) =>
            workspace.id === activeWorkspaceId ? total : total + (workspace.imageCount ?? 0),
          0,
        ),
      },
    };
  }, [
    workspacesWithThumbs,
    ranked,
    viewState.queue.setIsOpen,
    similarity,
    similarImages,
    similarCatalog.isLoading,
    similarCatalog.error,
    similarCatalog.refresh,
    forgetImages,
    libraryFilters,
    setLibraryFilters,
    handleViewChange,
    modal.isModalOpen,
    allImages,
    imagesWithConfig,
    selectedImageIds,
    selectedImages,
    activeWorkspaceId,
    handleOpenModal,
    handleSelectionChange,
    handleSelectIds,
    handleGenerate,
    handleUseAsReference,
    handleUseAsSource,
    reuseImageSettings,
    loadRecipeFromCatalogImage,
    handleDelete,
    handleToggleFavorite,
    modal.activeCarouselId,
    handleSelectAll,
    handleDeselectAll,
    handleDeleteSelected,
    isTrashScopeActive,
    deleteCatalogImages,
    handleRestoreImages,
    handlePurgeImages,
    requestEmptyTrash,
    trashSummary,
    libraryFilters.trashWorkspace,
    handleClearWorkspace,
    libraryDetailsPanel,
    updateStudioSettings,
    viewState.preview.ratio,
    config.aspectRatio,
    ui.isInteractingWithToolbar,
    activeCatalog.total,
    activeCatalog.hasMore,
    activeCatalog.isLoading,
    activeCatalog.error,
    activeCatalog.loadMore,
    activeCatalog.refresh,
  ]);

  const runProgress = useRunProgress(pipeline.activeRun, studioRuntime.activity.studioJobs);
  const operationsRail = useMemo<StudioOperationsRailProps>(
    () => ({
      isModalOpen: modal.isModalOpen,
      isQueueOpen: viewState.queue.isOpen,
      setIsQueueOpen: viewState.queue.setIsOpen,
      jobsList,
      studioJobs: studioRuntime.activity.studioJobs,
      selectedStudioJobId: activitySession.selection.selectedStudioJobId,
      retryPersistentJob: activitySession.selection.retryJob,
      cancelPersistentJobs: activitySession.selection.cancelJobs,
      onInspectJob: activitySession.selection.inspectJob,
      onOpenJobsView: () => navigateToModule('jobs'),
      queueLink,
      clearQueueLink,
    }),
    [
      modal.isModalOpen,
      viewState.queue.isOpen,
      viewState.queue.setIsOpen,
      jobsList,
      studioRuntime.activity.studioJobs,
      activitySession.selection.selectedStudioJobId,
      activitySession.selection.retryJob,
      activitySession.selection.cancelJobs,
      activitySession.selection.inspectJob,
      navigateToModule,
      queueLink,
      clearQueueLink,
    ],
  );

  const toolbarArgs = useMemo<GenerationToolbarRuntimeArgs>(
    () => ({
      actions: {
        onGenerate: handleGenerate,
        isGenerating: pipeline.isGenerating,
        generationStartTime: pipeline.generationStartTime,
        generationFailure: pipeline.generationFailure,
        runProgress,
      },
      ui: {
        setPreviewRatio: viewState.preview.setRatio,
        setIsInteracting: ui.setIsInteractingWithToolbar,
        isKeyPopoverOpen: ui.isKeyPopoverOpen,
        setIsKeyPopoverOpen: ui.setIsKeyPopoverOpen,
      },
      editor: {
        openEditor: viewState.editor.open,
        openEditorRoute,
      },
      sync: {
        verifyCodexSession: studioRuntime.maintenance.verifyCodexSession,
      },
      provider: {
        activeProviderId,
        neonCatalog,
        antigravityModels: antigravityModelOptions,
        antigravityDefaultModel,
        providerDefaultImageModel,
        commandCenter: buildStudioCommandCenterProjection({
          settings: studioSettings.data.settingsDomain.settings
            ? {
                ...studioSettings.data.settingsDomain.settings,
                defaultProviderId: activeProviderId,
              }
            : null,
          providerCapabilities: studioSettings.data.providerDomain.capabilities,
          providerRuntimePreflight: studioSettings.data.providerDomain.runtimePreflight,
          statusItems: studioRuntime.status.diagnostics.statusItems,
          waitingForSpace: queueCounts.waitingForSpace,
          activeJobCount: queueCounts.activeJobCount,
          reviewJobCount: queueCounts.reviewJobCount,
          failedJobCount: queueCounts.failedJobCount,
          isQueueOpen: viewState.queue.isOpen,
        }),
        onSelectProvider: async (providerId) => {
          config.updateGenerationConfig('draftProviderId', providerId);
        },
        onOpenSettings: viewState.overlays.settings.open,
        codexTransport: codexDefaultTransport,
        codexAvailableTransports,
        activeProviderReadiness,
      },
    }),
    [
      handleGenerate,
      pipeline.isGenerating,
      pipeline.generationStartTime,
      pipeline.generationFailure,
      runProgress,
      viewState.preview.setRatio,
      ui.setIsInteractingWithToolbar,
      ui.isKeyPopoverOpen,
      ui.setIsKeyPopoverOpen,
      viewState.editor.open,
      openEditorRoute,
      studioRuntime.maintenance.verifyCodexSession,
      studioSettings.data.settingsDomain.settings,
      config.updateGenerationConfig,
      studioSettings.data.providerDomain.capabilities,
      studioSettings.data.providerDomain.runtimePreflight,
      activeProviderId,
      providerDefaultImageModel,
      neonCatalog,
      antigravityModelOptions,
      antigravityDefaultModel,
      activeProviderReadiness,
      studioRuntime.status.diagnostics.statusItems,
      studioRuntime.activity.studioJobs,
      queueCounts,
      viewState.queue.isOpen,
      viewState.overlays.settings.open,
      codexAvailableTransports,
      codexDefaultTransport,
    ],
  );

  const isAllWorkspacesScope = libraryFilters.scope === 'all' && currentView === 'studio';
  const handleSelectAllWorkspaces = useCallback(() => {
    setLibraryFilters({
      scope: 'all',
      trashWorkspace: null,
      collection: null,
      ...(libraryFilters.sort === 'deleted_desc' ? { sort: 'desc' as const } : {}),
    });
    if (currentView !== 'studio') handleViewChange('studio');
  }, [currentView, handleViewChange, libraryFilters.sort, setLibraryFilters]);

  const handleOpenTrashView = useCallback(() => {
    setLibraryFilters({
      scope: 'trash',
      trashWorkspace: null,
      collection: null,
      unorganized: false,
      models: false,
      color: null,
      sort: 'deleted_desc',
    });
    if (currentView !== 'studio') handleViewChange('studio');
  }, [currentView, handleViewChange, setLibraryFilters]);

  const handleNavViewChange = useCallback(
    (nextView: HeaderToolbarProps['currentView']) => {
      if (nextView === 'studio' && libraryFilters.scope === 'trash') {
        setLibraryFilters({
          scope: null,
          trashWorkspace: null,
          ...(libraryFilters.sort === 'deleted_desc' ? { sort: 'desc' as const } : {}),
        });
      }
      handleViewChange(nextView);
    },
    [handleViewChange, libraryFilters.scope, libraryFilters.sort, setLibraryFilters],
  );

  const headerToolbarProps = useMemo<HeaderToolbarProps>(
    () => ({
      isGenerating: pipeline.isGenerating,
      workspaces: workspacesWithThumbs,
      activeWorkspaceId,
      isAllWorkspaces: isAllWorkspacesScope,
      onSelectAllWorkspaces: handleSelectAllWorkspaces,
      onSwitchWorkspace: (workspaceId) =>
        runWorkspaceSwitchLifecycle({
          workspaceId,
          currentView,
          setActiveWorkspace,
          onViewChange: handleViewChange,
        }),
      onAddWorkspace: handleAddWorkspace,
      onDeleteWorkspace: handleDeleteWorkspace,
      onRenameWorkspace: handleRenameWorkspace,
      onUpdateWorkspaceAppearance: handleUpdateWorkspaceAppearance,
      onReorderWorkspaces: reorderWorkspaces,
      currentView,
      routeView: route.view,
      onViewChange: handleNavViewChange,
      activeRecipe: recipe.activeRecipe,
      activeRecipeAliasId: route.activeRecipeAliasId,
      onCloseRecipe: handleCloseRecipe,
      onSelectRecipe: handleRecipeSelection,
      onOpenDashboard: () => handleNavViewChange('jobs'),
      onOpenOnboarding: () => studioRuntime.onboarding.open({ step: 'welcome' }),
      onOpenSupport: () => setSupportOpen(true),
      onOpenChat: viewState.overlays.compose.open,
      onOpenTrash: handleOpenTrashView,
      isTrashOpen: isTrashScopeActive,
      trashCount: trashSummary?.totalCount ?? 0,
      onToggleDebug: activitySession.debugPanel.toggle,
      usage: studioRuntime.status.diagnostics.usage,
      commandCenter: buildStudioCommandCenterProjection({
        settings: studioSettings.data.settingsDomain.settings
          ? { ...studioSettings.data.settingsDomain.settings, defaultProviderId: activeProviderId }
          : null,
        providerCapabilities: studioSettings.data.providerDomain.capabilities,
        providerRuntimePreflight: studioSettings.data.providerDomain.runtimePreflight,
        statusItems: studioRuntime.status.diagnostics.statusItems,
        waitingForSpace: queueCounts.waitingForSpace,
        activeJobCount: queueCounts.activeJobCount,
        reviewJobCount: queueCounts.reviewJobCount,
        failedJobCount: queueCounts.failedJobCount,
        isQueueOpen: viewState.queue.isOpen,
      }),
      isQueueOpen: viewState.queue.isOpen,
      onToggleQueue: () => viewState.queue.setIsOpen((previous) => !previous),
      onOpenSettings: viewState.overlays.settings.open,
      onSelectProvider: async (providerId) => {
        config.updateGenerationConfig('draftProviderId', providerId);
      },
    }),
    [
      pipeline.isGenerating,
      route.view,
      currentView,
      handleNavViewChange,
      handleViewChange,
      recipe.activeRecipe,
      route.activeRecipeAliasId,
      handleCloseRecipe,
      handleRecipeSelection,
      studioRuntime.status.diagnostics.usage,
      workspacesWithThumbs,
      activeWorkspaceId,
      isAllWorkspacesScope,
      handleSelectAllWorkspaces,
      handleOpenTrashView,
      isTrashScopeActive,
      setActiveWorkspace,
      handleAddWorkspace,
      handleDeleteWorkspace,
      handleRenameWorkspace,
      handleUpdateWorkspaceAppearance,
      reorderWorkspaces,
      studioRuntime.onboarding.open,
      viewState.overlays.compose.open,
      trashSummary?.totalCount,
      activitySession.debugPanel.toggle,
      activeProviderId,
      studioSettings.data.settingsDomain.settings,
      studioSettings.data.providerDomain.capabilities,
      studioSettings.data.providerDomain.runtimePreflight,
      config.updateGenerationConfig,
      studioRuntime.status.diagnostics.statusItems,
      studioRuntime.activity.studioJobs,
      queueCounts,
      viewState.queue.isOpen,
      viewState.queue.setIsOpen,
      viewState.overlays.settings.open,
    ],
  );

  const handleOpenJobInLibrary = useCallback(
    (job: { workspaceId: string }) => {
      if (job.workspaceId && job.workspaceId !== activeWorkspaceId) {
        setActiveWorkspace(job.workspaceId);
      }
      setLibraryFilters({ scope: null, collection: null, trashWorkspace: null });
      navigateToStudio();
    },
    [activeWorkspaceId, navigateToStudio, setActiveWorkspace, setLibraryFilters],
  );

  // Browser agents see the open page through WebMCP; the tools read these values on each call.
  useStudioWebMcp(studioSettings.data.settingsDomain.settings?.mcpAccess, {
    readState: () => ({
      ...webMcpRoute(route, isTrashScopeActive),
      settingsOpen: viewState.overlays.settings.isOpen,
      activeWorkspace: isAllWorkspacesScope
        ? { id: null, name: 'All workspaces' }
        : {
            id: activeWorkspaceId,
            name: workspaces.find(({ id }) => id === activeWorkspaceId)?.name ?? null,
          },
      library: {
        ranked: ranked ? ('text' in ranked ? 'text' : 'image') : null,
        q: libraryFilters.q,
        collectionId: libraryFilters.collection ?? null,
        origin: libraryFilters.origin ?? 'outputs',
        favorites: libraryFilters.favorites,
        unorganized: libraryFilters.unorganized ?? false,
        models: libraryFilters.models ?? false,
        color: libraryFilters.color ?? null,
        pending:
          currentView !== 'studio' ||
          catalogQuery !== deferredCatalogQuery ||
          activeCatalog.isLoading,
        loadedImageCount:
          currentView !== 'studio' ||
          catalogQuery !== deferredCatalogQuery ||
          activeCatalog.isLoading
            ? null
            : imagesWithConfig.length,
      },
      selectedImageIds: selectedImageIds.slice(0, 100),
      selectedCount: selectedImageIds.length,
      openImageId: modal.isModalOpen ? modal.activeCarouselId : null,
      activeHelpers: (() => {
        const active = currentActiveHelpers();
        return { ids: active.ids.slice(0, 20), pinned: active.pinned };
      })(),
    }),
    navigate: (view, settingsSection) => {
      if (view === 'settings')
        openStudioSettings(settingsSection as Parameters<typeof openStudioSettings>[0]);
      else if (view === 'trash') handleOpenTrashView();
      else
        handleNavViewChange(view === 'library' ? 'studio' : view === 'create' ? 'recipes' : view);
    },
    showLibrary: ({ workspaceId, collectionId, ...filters }) => {
      if (workspaceId && !workspaces.some(({ id }) => id === workspaceId))
        return 'Unknown workspaceId. Use studio_workspaces.';
      setSimilarity(null);
      if (workspaceId && workspaceId !== activeWorkspaceId) setActiveWorkspace(workspaceId);
      setLibraryFilters({
        scope: null,
        trashWorkspace: null,
        ...(collectionId !== undefined && { collection: collectionId }),
        ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== undefined)),
        ...(libraryFilters.sort === 'deleted_desc' && { sort: 'desc' as const }),
      });
      if (currentView !== 'studio') handleViewChange('studio');
      return null;
    },
    selectImages: (mode, imageIds) => {
      if (mode === 'clear') {
        handleDeselectAll();
        return true;
      }
      const loaded = new Set(imagesWithConfig.map(({ id }) => id));
      if (currentView !== 'studio' || !imageIds.every((id) => loaded.has(id))) return false;
      handleSelectIds(imageIds, mode);
      return true;
    },
    openImage: (imageId) => {
      const image = imagesWithConfig.find(({ id }) => id === imageId);
      if (image) handleOpenModal(image);
      return image !== undefined;
    },
    confirm: (request) =>
      new Promise((resolve) =>
        requestConfirmation(
          { ...request, tone: 'accent' },
          () => resolve(true),
          () => resolve(false),
        ),
      ),
  });

  const jobsViewProps = useMemo<JobsViewProps>(
    () => ({
      studioJobs: studioRuntime.activity.studioJobs,
      logs: studioRuntime.activity.mergedLogs,
      queueResults,
      selectedJobId: activitySession.selection.selectedStudioJobId,
      selectedJobDetail: activitySession.selection.selectedJobDetail,
      isLoadingSelectedJob: activitySession.selection.isLoadingSelectedJob,
      onInspectJob: activitySession.selection.inspectJob,
      onClearSelectedJob: activitySession.selection.clearSelectedJob,
      onRetryJob: activitySession.selection.retryJob,
      onCancelJob: activitySession.selection.cancelJob,
      onOpenInLibrary: handleOpenJobInLibrary,
    }),
    [
      studioRuntime.activity.studioJobs,
      studioRuntime.activity.mergedLogs,
      queueResults,
      activitySession.selection.selectedStudioJobId,
      activitySession.selection.selectedJobDetail,
      activitySession.selection.isLoadingSelectedJob,
      activitySession.selection.inspectJob,
      activitySession.selection.clearSelectedJob,
      activitySession.selection.retryJob,
      activitySession.selection.cancelJob,
      handleOpenJobInLibrary,
    ],
  );

  const onMainClick = useCallback(() => {
    ui.setIsInteractingWithToolbar(false);
    ui.setIsKeyPopoverOpen(false);
  }, [ui.setIsInteractingWithToolbar, ui.setIsKeyPopoverOpen]);

  const isUiChromeSuppressed = modal.isModalOpen || viewState.editor.isOpen;

  return useMemo(
    (): StudioShellController => ({
      history: historyCatalog,
      historySelection: { id: historySelectedId, setId: selectHistoryImage },
      runProgress,
      root: {
        toolsPanelSide: studioSettings.data.settingsDomain.settings?.toolsPanelSide ?? 'left',
        jobsPanelSide: studioSettings.data.settingsDomain.settings?.jobsPanelSide ?? 'right',
        createThumbnailPosition:
          studioSettings.data.settingsDomain.settings?.createThumbnailPosition ?? 'right',
        onCreateThumbnailPositionChange: (position) =>
          void updateStudioSettings({ createThumbnailPosition: position }),
        onDragOver: handleDragOver,
        onDragLeave: handleDragLeave,
        onDrop: handleDrop,
        onMainClick,
        isUiChromeSuppressed,
      },
      headerToolbar: {
        isVisible: !isUiChromeSuppressed,
        props: headerToolbarProps,
        providerUsage,
        runtimeDetails: {
          statusItems: studioRuntime.status.diagnostics.statusItems,
          stuckJobCount: queueCounts.stuckJobCount,
          lastJobError: queueCounts.lastJobError,
        },
        setupReminder: studioRuntime.onboarding.reminder && {
          reminder: studioRuntime.onboarding.reminder,
          onOpen: (step) => studioRuntime.onboarding.open(step ? { step } : undefined),
          onHide: studioRuntime.onboarding.hideReminder,
        },
      },
      support: {
        isOpen: isSupportOpen,
        close: () => setSupportOpen(false),
      },
      viewport: {
        routeView: route.view,
        direction,
        activeRecipe: recipe.activeRecipe,
        activeRecipeAliasId: route.activeRecipeAliasId,
        recipePageProps,
        studioGridProps,
        jobsViewProps,
        onSelectRecipe: handleRecipeSelection,
        onReturnToCreate: handleCloseRecipe,
      },
      generationDock: {
        isModalOpen: modal.isModalOpen,
        isUiChromeSuppressed,
        currentView: route.view,
        activeRecipe: recipe.activeRecipe,
        isDragging,
        toolbarArgs,
        onFilesDrop: handleDroppedImageFiles,
      },
      operationsRail,
      overlays: overlayController,
    }),
    [
      historyCatalog,
      historySelectedId,
      selectHistoryImage,
      runProgress,
      libraryFilters,
      setLibraryFilters,
      handleDragOver,
      handleDragLeave,
      handleDrop,
      onMainClick,
      isUiChromeSuppressed,
      headerToolbarProps,
      studioRuntime.onboarding,
      providerUsage,
      studioRuntime.status.diagnostics.statusItems,
      queueCounts.stuckJobCount,
      queueCounts.lastJobError,
      studioSettings.data.settingsDomain.settings,
      updateStudioSettings,
      isSupportOpen,
      route.view,
      direction,
      recipe.activeRecipe,
      route.activeRecipeAliasId,
      recipePageProps,
      studioGridProps,
      jobsViewProps,
      handleRecipeSelection,
      handleCloseRecipe,
      modal.isModalOpen,
      isDragging,
      toolbarArgs,
      handleDroppedImageFiles,
      operationsRail,
      overlayController,
    ],
  );
}
