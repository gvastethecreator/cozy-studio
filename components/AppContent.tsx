import { ExtensionDock, ExtensionViews } from './extensions/ExtensionSurfaces';
import { RemovedWorkflowsDialog } from './extensions/RemovedWorkflowsDialog';
import { ExtensionComparison } from './extensions/ExtensionComparison';
import type { ImageGenerationConfig } from '../types';
import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { setStoreFeatures } from '../hooks/usePackStore';

import { useStudioShell } from '../hooks/useStudioShell';
import { hasMountedStudioOverlay } from '../lib/studioOverlayVisibility';
import { StudioUpdateGuideHost } from './overlays/StudioSystemOverlays';

import { HeaderToolbar } from './HeaderToolbar';
import { AnimatePresence } from '../lib/gsapMotion';
import { StudioNavigationRail } from './shell/StudioNavigationRail';
import { SupportProjectPage } from './SupportProjectPage';
import { StudioOperationsRail } from './studio/StudioOperationsRail';
import { StudioViewport } from './shell/StudioViewport';
import { ErrorBoundary } from './ErrorBoundary';
import { LazySurfaceFallback } from './ui/LazySurfaceFallback';
import {
  RecipeWorkbenchContext,
  RecipeWorkbenchResultsContext,
  type CanvasCompareChrome,
  createWorkflowPromptStore,
  type GenerateBlockFix,
  type WorkflowAction,
} from './recipes/recipeWorkbenchContextState';
import ToastContainer from './ToastContainer';
import { materializeCatalogEntryImageWithConfig } from '../lib/studioCatalogImageAdapter';
import { ControlTooltips } from './StudioTooltip';
import { getRecipeComposerLayout } from '../lib/recipeModules';
import { getRecipeShellTitle } from '../lib/recipeShellMetadata';
import { extensionViewId, isExtensionView, useCodeExtensions } from '../lib/codeExtensionState';
import { StudioStatusBar } from './shell/StudioStatusBar';
import {
  applyWorkbenchAmbientToDocument,
  workbenchAmbientRootProps,
} from '../lib/workbenchAmbient';
import { useTheme } from '../hooks/useTheme';
import { cn } from '../lib/utils';
import { getLanguage, useT } from '../lib/i18n';

let loadedAppOverlays: typeof import('./AppOverlays') | null = null;
const loadAppOverlays = () =>
  import('./AppOverlays').then((module) => (loadedAppOverlays = module));
const LazyAppOverlays = React.lazy(() =>
  loadAppOverlays().then((module) => ({ default: module.AppOverlays })),
);

/** A suspended first open waits for React's fallback throttle, so render a preloaded chunk directly. */
function AppOverlays(props: React.ComponentProps<typeof LazyAppOverlays>) {
  const [Loaded] = useState(() => loadedAppOverlays?.AppOverlays ?? null);
  return Loaded ? <Loaded {...props} /> : <LazyAppOverlays {...props} />;
}
const CreateWorkspace = React.lazy(() =>
  import('./create/CreateWorkspace').then((module) => ({ default: module.CreateWorkspace })),
);
const CreateResults = React.lazy(() =>
  import('./create/CreateWorkspace').then((module) => ({ default: module.CreateResults })),
);
const ComfyView = React.lazy(() =>
  import('./comfy/ComfyView').then((module) => ({ default: module.ComfyView })),
);
const StudioGenerationDock = React.lazy(() =>
  import('./shell/StudioGenerationDock').then((module) => ({
    default: module.StudioGenerationDock,
  })),
);

const STUDIO_CONTENT_ID = 'studio-content';

/**
 * The first Tab stop: jumps past the navigation rail and header to the current view. A button,
 * not a `#` link, because the hash holds the Studio route.
 */
function SkipToContent() {
  const { t } = useT();
  return (
    <button
      type="button"
      className="studio-skip-link"
      data-tooltip-off=""
      onClick={() => document.getElementById(STUDIO_CONTENT_ID)?.focus()}
    >
      {t('nav.skipToContent')}
    </button>
  );
}

/** The current view's name: the main landmark's label and the start of the tab title. */
function useStudioViewName(routeView: string, isTrashOpen = false) {
  const { t } = useT();
  const extensions = useCodeExtensions();
  if (isTrashOpen) return t('nav.trash');
  if (isExtensionView(routeView)) {
    const extension = extensions.find((item) => extensionViewId(item.id) === routeView);
    return extension ? (extension.rail?.labels[getLanguage()] ?? extension.title) : '';
  }
  switch (routeView) {
    case 'studio':
      return t('nav.library');
    case 'recipes':
    case 'recipe':
      return t('nav.create');
    case 'styles':
      return t('nav.styles');
    case 'jobs':
      return t('nav.jobs');
    case 'comfy':
      return 'ComfyUI';
    default:
      return '';
  }
}

const StudioGenerationDockFallback: React.FC = () => (
  <div
    className="h-[106px] w-full shrink-0 bg-[color:var(--wb-panel)] sm:h-[56px]"
    data-generation-dock-loading="true"
    aria-hidden="true"
  />
);

export const AppContent: React.FC = () => {
  const model = useAppWorkbench();
  return <AppWorkspace model={model} />;
};

function WorkspaceTabs({
  isRecipe,
  isNarrowWorkbench,
  workspaceTab,
  setWorkspaceTab,
}: {
  isRecipe: boolean;
  isNarrowWorkbench: boolean;
  workspaceTab: 'configure' | 'preview';
  setWorkspaceTab: (tab: 'configure' | 'preview') => void;
}) {
  const { t } = useT();
  return (
    <div
      className="workbench-tabs"
      data-narrow={isNarrowWorkbench}
      role="tablist"
      aria-label={isRecipe ? t('app.tabs.workflow') : t('app.tabs.create')}
      onKeyDown={(event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const next =
          event.key === 'Home'
            ? 'configure'
            : event.key === 'End'
              ? 'preview'
              : workspaceTab === 'configure'
                ? 'preview'
                : 'configure';
        setWorkspaceTab(next);
        event.currentTarget
          .querySelector<HTMLButtonElement>(`[data-workspace-tab="${next}"]`)
          ?.focus();
      }}
    >
      <button
        type="button"
        role="tab"
        data-configure-tab
        data-workspace-tab="configure"
        tabIndex={workspaceTab === 'configure' ? 0 : -1}
        aria-selected={workspaceTab === 'configure'}
        onClick={() => setWorkspaceTab('configure')}
      >
        {t('app.tabs.configure')}
      </button>
      <button
        type="button"
        role="tab"
        data-workspace-tab="preview"
        tabIndex={workspaceTab === 'preview' ? 0 : -1}
        aria-selected={workspaceTab === 'preview'}
        onClick={() => setWorkspaceTab('preview')}
      >
        {t('styleCatalog.preview')}
      </button>
    </div>
  );
}

function useAppWorkbench() {
  const shell = useStudioShell();
  const { appearance } = useTheme();
  const isCreate = shell.viewport.routeView === 'recipes';
  const isRecipe = shell.viewport.routeView === 'recipe';
  const isWorkspace = isCreate || isRecipe;
  const [actionTarget, setActionTarget] = useState<HTMLElement | null>(null);
  const [controlsTarget, setControlsTarget] = useState<HTMLElement | null>(null);
  const [overlayTarget, setOverlayTarget] = useState<HTMLElement | null>(null);
  const [sidePanelTarget, setSidePanelTarget] = useState<HTMLElement | null>(null);
  const [compactControls, setCompactControls] = useState<HTMLElement | null>(null);
  const [promptStore] = useState(createWorkflowPromptStore);
  const [primaryAction, setPrimaryAction] = useState<WorkflowAction | null>(null);
  const [generateBlock, setGenerateBlockMessage] = useState<string | null>(null);
  const [generateBlockFix, setGenerateBlockFix] = useState<GenerateBlockFix | null>(null);
  const setGenerateBlock = useCallback(
    (message: string | null, fix: GenerateBlockFix | null = null) => {
      setGenerateBlockMessage(message);
      setGenerateBlockFix(message ? fix : null);
    },
    [],
  );
  const [isNarrowWorkbench, setIsNarrowWorkbench] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<'configure' | 'preview'>('configure');
  const [compare, setCompare] = useState<CanvasCompareChrome>(null);
  const ambient = workbenchAmbientRootProps(appearance);

  useLayoutEffect(() => {
    applyWorkbenchAmbientToDocument(document, appearance);
  }, [appearance]);

  // The image viewer lives in the overlay chunk. Fetch it while idle so the first open does not
  // wait for the module before it can render.
  useEffect(() => {
    const preload = () => void loadAppOverlays().catch(() => undefined);
    if (typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(preload, { timeout: 3000 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timeoutId = window.setTimeout(preload, 1500);
    return () => window.clearTimeout(timeoutId);
  }, []);
  const hasGenerationDock =
    !shell.generationDock.isModalOpen && !shell.generationDock.isUiChromeSuppressed && isWorkspace;
  const activeRecipe = shell.viewport.activeRecipe;
  const workflowImages = shell.viewport.recipePageProps.imagesWithConfig;
  const stageImages = React.useMemo(
    () => shell.history.entries.map(materializeCatalogEntryImageWithConfig),
    [shell.history.entries],
  );
  const hasActiveOverlay = hasMountedStudioOverlay(shell.overlays);

  return {
    shell,
    appearance,
    isCreate,
    isRecipe,
    isWorkspace,
    actionTarget,
    setActionTarget,
    controlsTarget,
    setControlsTarget,
    overlayTarget,
    setOverlayTarget,
    sidePanelTarget,
    setSidePanelTarget,
    compactControls,
    setCompactControls,
    promptStore,
    primaryAction,
    setPrimaryAction,
    generateBlock,
    generateBlockFix,
    setGenerateBlock,
    isNarrowWorkbench,
    setIsNarrowWorkbench,
    workspaceTab,
    setWorkspaceTab,
    compare,
    setCompare,
    ambient,
    hasGenerationDock,
    activeRecipe,
    workflowImages,
    stageImages,
    hasActiveOverlay,
  };
}
type AppWorkbenchModel = ReturnType<typeof useAppWorkbench>;
function AppWorkspace({ model }: { model: AppWorkbenchModel }) {
  const { t } = useT();
  const [workflowIssue, setWorkflowIssue] = useState<string | null>(null);
  const {
    controlsTarget,
    actionTarget,
    overlayTarget,
    sidePanelTarget,
    compactControls,
    promptStore,
    primaryAction,
    setPrimaryAction,
    generateBlock,
    generateBlockFix,
    setGenerateBlock,
    compare,
    setCompare,
    isWorkspace,
    shell,
    workflowImages,
    activeRecipe,
    stageImages,
    ambient,
    isRecipe,
    isNarrowWorkbench,
    workspaceTab,
    setWorkspaceTab,
    hasGenerationDock,
    isCreate,
    hasActiveOverlay,
  } = model;
  const { giftPacks, storeLinks } =
    shell.overlays.systemOverlays.settingsModule.settingsDomain.settings ?? {};
  // The API adds these two settings only to a Studio with a gift address or a store.
  useEffect(
    () =>
      setStoreFeatures({
        gifts: giftPacks !== undefined,
        store: storeLinks !== undefined,
        links: storeLinks ?? false,
      }),
    [giftPacks, storeLinks],
  );
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [upgradeSettled, setUpgradeSettled] = useState(false);
  const finishUpgrade = useCallback(() => setUpgradeSettled(true), []);
  const { onboarding } = shell.overlays.systemOverlays;
  const readyForUpdates = onboarding.isReady && !onboarding.isOffline && !hasActiveOverlay;
  const activeWorkspaceId = shell.headerToolbar.props.activeWorkspaceId;
  const {
    handleLoadRecipe,
    handleGenerate,
    handleDelete,
    handleToggleFavorite,
    handleUseAsSource,
  } = shell.viewport.studioGridProps;
  const { handleEditImage } = shell.overlays.imageOverlays;
  const { recipePageProps } = shell.viewport;
  // Step-based workflows can submit directly before the lazy toolbar mounts.
  const selectionBlock = recipePageProps.activeProviderReadiness?.selectionBlock;
  const history = shell.history;
  const { id: selectedHistoryId, setId: setSelectedHistoryId } = shell.historySelection;
  const latestResultId = workflowImages.find(
    (image) => (image.config.recipeId ?? null) === (activeRecipe ?? null),
  )?.id;
  const imageActions = useMemo(
    () => ({
      workspaceId: activeWorkspaceId,
      onLoadConfig: handleLoadRecipe,
      onRegenerate: (config: ImageGenerationConfig) =>
        handleGenerate(config.prompt, config, { preventModal: true }),
      onEdit: handleEditImage,
      onDelete: handleDelete,
    }),
    [activeWorkspaceId, handleDelete, handleEditImage, handleGenerate, handleLoadRecipe],
  );
  const results = useMemo(
    () => (
      <Suspense fallback={<LazySurfaceFallback label={t('app.loading.results')} />}>
        <CreateResults
          key={`${activeWorkspaceId}:${activeRecipe ?? 'default'}`}
          title={
            activeRecipe
              ? getRecipeShellTitle(activeRecipe, shell.viewport.activeRecipeAliasId)
              : undefined
          }
          recipePageProps={recipePageProps}
          images={stageImages}
          history={history}
          selectedId={selectedHistoryId}
          onSelectId={setSelectedHistoryId}
          run={shell.runProgress}
          onToggleFavorite={handleToggleFavorite}
          onUseAsSource={handleUseAsSource}
        />
      </Suspense>
    ),
    [
      activeRecipe,
      activeWorkspaceId,
      handleToggleFavorite,
      handleUseAsSource,
      history,
      recipePageProps,
      shell.runProgress,
      selectedHistoryId,
      setSelectedHistoryId,
      stageImages,
    ],
  );
  const workbenchResults = useMemo(
    () => ({
      latestResultId,
      results,
    }),
    [latestResultId, results],
  );
  const { createThumbnailPosition, onCreateThumbnailPositionChange } = shell.root;
  const thumbnails = useMemo(
    () => ({ position: createThumbnailPosition, setPosition: onCreateThumbnailPositionChange }),
    [createThumbnailPosition, onCreateThumbnailPositionChange],
  );
  const workbench = useMemo(
    () => ({
      thumbnails,
      controls: controlsTarget,
      action: actionTarget,
      overlay: overlayTarget,
      sidePanel: sidePanelTarget,
      compactControls,
      promptStore,
      primaryAction,
      setPrimaryAction,
      workflowIssue,
      setWorkflowIssue,
      generateBlock: selectionBlock?.message ?? generateBlock,
      generateBlockFix: selectionBlock
        ? {
            short: selectionBlock.short ?? selectionBlock.message,
            action: selectionBlock.action ?? null,
          }
        : generateBlockFix,
      setGenerateBlock,
      compare,
      setCompare,
      history: isWorkspace ? history : undefined,
      imageActions,
    }),
    [
      actionTarget,
      compactControls,
      compare,
      controlsTarget,
      generateBlock,
      generateBlockFix,
      selectionBlock,
      history,
      imageActions,
      isWorkspace,
      overlayTarget,
      primaryAction,
      promptStore,
      workflowIssue,
      setCompare,
      setGenerateBlock,
      setPrimaryAction,
      sidePanelTarget,
      thumbnails,
    ],
  );
  return (
    <RecipeWorkbenchContext value={workbench}>
      <RecipeWorkbenchResultsContext value={workbenchResults}>
        <div
          {...ambient}
          className={cn(
            // `clip`, not `hidden`: a focus inside the ComfyUI frame must never scroll the shell.
            'studio-experience fixed inset-0 font-sans flex flex-col selection:bg-accent-500/35 overflow-clip',
            ambient.className,
          )}
          data-ui-chrome-suppressed={shell.root.isUiChromeSuppressed ? 'true' : 'false'}
          onDragOver={shell.root.onDragOver}
          onDragLeave={shell.root.onDragLeave}
          onDrop={shell.root.onDrop}
        >
          {shell.headerToolbar.isVisible ? <SkipToContent /> : null}
          <ToastContainer />
          <ControlTooltips />

          <div className="studio-shell-layout flex flex-1 min-h-0 min-w-0">
            {shell.headerToolbar.isVisible && (
              <StudioNavigationRail {...shell.headerToolbar.props} workspaceOpen={workspaceOpen} />
            )}
            <div className="flex flex-col flex-1 min-w-0 min-h-0">
              {/* The ComfyUI view has its own strip. */}
              {shell.headerToolbar.isVisible && shell.viewport.routeView !== 'comfy' && (
                <HeaderToolbar
                  {...shell.headerToolbar.props}
                  workspaceOpen={workspaceOpen}
                  setWorkspaceOpen={setWorkspaceOpen}
                />
              )}
              <SupportProjectPage isOpen={shell.support.isOpen} onClose={shell.support.close} />

              <div className="studio-work-area">
                {isWorkspace && (
                  <WorkspaceTabs
                    isRecipe={isRecipe}
                    isNarrowWorkbench={isNarrowWorkbench}
                    workspaceTab={workspaceTab}
                    setWorkspaceTab={setWorkspaceTab}
                  />
                )}
                <AppWorkbench model={model} />

                {hasGenerationDock && !isRecipe && !isCreate ? (
                  <Suspense fallback={<StudioGenerationDockFallback />}>
                    <StudioGenerationDock {...shell.generationDock} />
                  </Suspense>
                ) : null}
              </div>

              {shell.headerToolbar.isVisible ? (
                <StudioStatusBar
                  notifyOnUpdates={
                    shell.overlays.systemOverlays.settingsModule.settingsDomain.settings
                      ?.notifyOnUpdates
                  }
                  giftPacks={giftPacks}
                  providerUsage={shell.headerToolbar.providerUsage}
                  commandCenter={shell.headerToolbar.props.commandCenter}
                  currentView={shell.headerToolbar.props.currentView}
                  activeWorkspace={shell.headerToolbar.props.workspaces.find(
                    (workspace) => workspace.id === shell.headerToolbar.props.activeWorkspaceId,
                  )}
                  isAllWorkspaces={shell.headerToolbar.props.isAllWorkspaces}
                  selectedCount={
                    shell.headerToolbar.props.currentView === 'studio'
                      ? shell.viewport.studioGridProps.selectedImageIds.length
                      : 0
                  }
                  onClearSelection={shell.viewport.studioGridProps.handleDeselectAll}
                  imageHistory={
                    isWorkspace
                      ? shell.history
                      : shell.viewport.routeView === 'studio'
                        ? shell.viewport.studioGridProps.catalog
                        : undefined
                  }
                  isQueueOpen={shell.headerToolbar.props.isQueueOpen}
                  onToggleQueue={shell.headerToolbar.props.onToggleQueue}
                  onOpenOnboarding={shell.headerToolbar.props.onOpenOnboarding}
                  setupReminder={shell.headerToolbar.setupReminder}
                  onOpenSettings={shell.headerToolbar.props.onOpenSettings}
                  runtimeDetails={shell.headerToolbar.runtimeDetails}
                />
              ) : null}
            </div>
          </div>
          {shell.headerToolbar.isVisible ? (
            <>
              <ExtensionComparison
                workspaceId={shell.headerToolbar.props.activeWorkspaceId}
                onToggleFavorite={shell.viewport.studioGridProps.handleToggleFavorite}
              />
              <ExtensionDock
                selectedImageIds={
                  shell.viewport.routeView === 'studio'
                    ? shell.viewport.studioGridProps.selectedImageIds
                    : []
                }
              />
            </>
          ) : null}
          <AnimatePresence>
            {hasActiveOverlay ? <AppOverlayBoundary key="studio-overlays" model={model} /> : null}
          </AnimatePresence>
          {!upgradeSettled && (
            <RemovedWorkflowsDialog ready={readyForUpdates} onSettled={finishUpgrade} />
          )}
          <StudioUpdateGuideHost
            ready={readyForUpdates && upgradeSettled}
            openStudioView={shell.overlays.systemOverlays.openStudioView}
            openSettings={shell.overlays.systemOverlays.settingsModule.open}
          />
        </div>
      </RecipeWorkbenchResultsContext>
    </RecipeWorkbenchContext>
  );
}

function AppWorkbench({ model }: { model: AppWorkbenchModel }) {
  const { t } = useT();
  const {
    isRecipe,
    isCreate,
    isWorkspace,
    workspaceTab,
    shell,
    activeRecipe,
    setIsNarrowWorkbench,
    hasGenerationDock,
    stageImages,
    setSidePanelTarget,
    setControlsTarget,
    setActionTarget,
    setCompactControls,
    setOverlayTarget,
  } = model;
  const routeView = shell.viewport.routeView;
  const extensionViewId = isExtensionView(routeView) ? routeView.slice(4) : null;
  const isComfy = routeView === 'comfy';
  const [hasOpenedComfy, setHasOpenedComfy] = useState(isComfy);
  if (isComfy && !hasOpenedComfy) {
    setHasOpenedComfy(true);
  }
  const viewName = useStudioViewName(routeView, shell.headerToolbar.props.isTrashOpen);
  useEffect(() => {
    document.title = viewName ? `${viewName} · Cozy Studio` : 'Cozy Studio';
  }, [viewName]);

  return (
    <main
      id={STUDIO_CONTENT_ID}
      tabIndex={-1}
      aria-label={viewName || undefined}
      data-workbench={isCreate ? 'create' : routeView === 'studio' ? 'library' : routeView}
      data-jobs-open={shell.headerToolbar.props.isQueueOpen ? 'true' : undefined}
      data-tools-side={shell.root.toolsPanelSide}
      data-jobs-side={shell.root.jobsPanelSide}
      className="studio-workbench relative z-10 flex w-full flex-1 min-h-0 overflow-hidden appearance-none border-none p-0 m-0 bg-transparent outline-none"
      onPointerDownCapture={shell.root.onMainClick}
    >
      {isWorkspace ? (
        <ErrorBoundary fallbackMessage={t('errorBoundary.view')}>
          <Suspense
            fallback={<LazySurfaceFallback label={t('app.loading.workspace')} className="flex-1" />}
          >
            <CreateWorkspace
              key={shell.headerToolbar.props.activeWorkspaceId}
              workspaceTab={workspaceTab}
              onNarrowChange={setIsNarrowWorkbench}
              recipePageProps={shell.viewport.recipePageProps}
              hasGenerationDock={hasGenerationDock}
              GenerationDock={StudioGenerationDock}
              generationDockProps={shell.generationDock}
              onToggleFavorite={shell.viewport.studioGridProps.handleToggleFavorite}
              onUseAsSource={shell.viewport.studioGridProps.handleUseAsSource}
              images={stageImages}
              history={shell.history}
              selectedId={shell.historySelection.id}
              onSelectId={shell.historySelection.setId}
              routeKey={
                isRecipe
                  ? `recipe-${shell.viewport.activeRecipeAliasId ?? activeRecipe ?? 'active'}`
                  : 'recipes-list'
              }
              onSidePanelTarget={setSidePanelTarget}
              workflowName={
                isRecipe && activeRecipe && activeRecipe !== 'styles'
                  ? getRecipeShellTitle(activeRecipe, shell.viewport.activeRecipeAliasId)
                  : undefined
              }
              workflowDock={Boolean(isRecipe && getRecipeComposerLayout(activeRecipe).dock)}
              workflowControls={<div ref={setControlsTarget} className="create-recipe-controls" />}
              stage={<StudioViewport {...shell.viewport} />}
              action={<div className="recipe-primary-action" ref={setActionTarget} />}
              tools={<div ref={setCompactControls} className="create-recipe-controls" />}
            />
          </Suspense>
        </ErrorBoundary>
      ) : !extensionViewId && !isComfy ? (
        <div className="workbench-canvas relative min-w-0 flex-1 overflow-hidden">
          <StudioViewport {...shell.viewport} />
        </div>
      ) : null}
      <ExtensionViews extensionViewId={extensionViewId} />
      {hasOpenedComfy ? (
        <ErrorBoundary fallbackMessage={t('errorBoundary.view')} hidden={!isComfy}>
          <Suspense fallback={null}>
            <ComfyView active={isComfy} />
          </Suspense>
        </ErrorBoundary>
      ) : null}
      <StudioOperationsRail
        {...shell.operationsRail}
        hasGenerationDock={hasGenerationDock}
        suppressed={routeView === 'jobs'}
      />
      <div ref={setOverlayTarget} className="studio-recipe-overlay" />
    </main>
  );
}

function AppOverlayBoundary({ model }: { model: AppWorkbenchModel }) {
  const { t } = useT();
  const { shell } = model;
  return (
    <ErrorBoundary
      fallbackMessage={t('errorBoundary.overlays')}
      onDismiss={() => {
        const { imageOverlays, systemOverlays, confirmationOverlay } = shell.overlays;
        imageOverlays.closeModal();
        imageOverlays.closeEditor();
        systemOverlays.onboarding.close();
        systemOverlays.settingsModule.close();
        confirmationOverlay.closeConfirmation();
      }}
    >
      <Suspense
        fallback={
          <LazySurfaceFallback
            label={t('app.loading.controls')}
            className="pointer-events-none fixed inset-0 z-50 grid place-items-center studio-scrim"
          />
        }
      >
        <AppOverlays controller={shell.overlays} />
      </Suspense>
    </ErrorBoundary>
  );
}
