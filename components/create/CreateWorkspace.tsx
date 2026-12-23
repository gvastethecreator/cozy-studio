import { Button } from '@/components/ui/button';
import '../../styles/create-composer.css';
import type { UseCatalogResult } from '../../hooks/useCatalogPage';
import type { RunProgress } from '../../hooks/useRunProgress';
import React, { Suspense, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { useGenerationDraft } from '../../contexts/GenerationContext';
import { useAnimationEngine } from '../../lib/animation';
import { buildRoutePreloadPlan, type RoutePreloadPlan } from '../../lib/routePreloadBudget';
import { preloadRecipeComponent } from '../../lib/recipeRouteModules';
import { preloadStudioViewportSurface } from '../../lib/studioViewportRouteSurfaces';
import { t } from '../../lib/i18n';
import type { GeneratedImageWithConfig } from '../../types';
import type { RecipePageRuntimeProps } from '../RecipePage';
import { RecipeResultPreview } from '../recipes/RecipeResultPreview';
import { RecipeWorkbenchContext } from '../recipes/recipeWorkbenchContextState';
import type { StudioGenerationDockProps } from '../shell/StudioGenerationDock';

function preloadStudioViewportPlan(plan: RoutePreloadPlan) {
  for (const surface of plan.surfaces) {
    void preloadStudioViewportSurface(surface);
  }
  for (const recipeId of plan.recipeIds) {
    void preloadRecipeComponent(recipeId);
  }
}

// Workspace width of a 2400px window after the rail and gutters.
const ULTRAWIDE_WORKSPACE_WIDTH = 2280;
// The narrowest workspace that shows every column. Below it the composer and the panel share one
// column, so that the Styles column or a workflow's own editor keeps a usable width.
const WIDE_WORKSPACE_WIDTH = { styles: 1520, editor: 1380, default: 1120 };
type CreatePane = 'prompt' | 'workflow' | 'styles';
/** The side panel as one union: expansion and the return pane only exist while styles is open. */
type CreatePaneState =
  | { kind: 'prompt' }
  | { kind: 'workflow' }
  | { kind: 'styles'; expanded: boolean; autoOpened: boolean; returnTo: 'prompt' | 'workflow' };
type CreatePaneAction =
  | { type: 'select'; pane: CreatePane }
  | { type: 'openStyles'; expanded: boolean }
  | { type: 'closeStyles' }
  | { type: 'autoOpenStyles' }
  | { type: 'autoCloseStyles' }
  | { type: 'reset'; state: CreatePaneState };

function createPaneReducer(state: CreatePaneState, action: CreatePaneAction): CreatePaneState {
  switch (action.type) {
    case 'select':
      if (action.pane !== 'styles') return { kind: action.pane };
      // Every manual visit owns the pane: only a fresh ultrawide crossing may close it.
      if (state.kind === 'styles') return { ...state, expanded: false, autoOpened: false };
      return { kind: 'styles', expanded: false, autoOpened: false, returnTo: state.kind };
    case 'openStyles':
      // The return pane is captured when styles opens, never while already inside it.
      if (state.kind === 'styles')
        return { ...state, expanded: action.expanded, autoOpened: false };
      return { kind: 'styles', expanded: action.expanded, autoOpened: false, returnTo: state.kind };
    case 'closeStyles':
      return state.kind === 'styles' ? { kind: state.returnTo } : state;
    case 'autoOpenStyles':
      if (state.kind !== 'prompt') return state;
      return { kind: 'styles', expanded: false, autoOpened: true, returnTo: 'prompt' };
    case 'autoCloseStyles':
      if (state.kind !== 'styles' || !state.autoOpened || state.expanded) return state;
      return { kind: state.returnTo };
    case 'reset':
      return action.state;
  }
}

const WORKFLOW_PANES: readonly CreatePane[] = ['prompt', 'workflow', 'styles'];
const DOCK_PANES: readonly CreatePane[] = ['prompt', 'styles'];
let lastMeasuredWorkspaceWidth: number | null = null;

function readInitialWorkspaceWidth() {
  if (lastMeasuredWorkspaceWidth !== null) return lastMeasuredWorkspaceWidth;
  if (typeof window !== 'undefined' && window.innerWidth > 0) {
    return Math.max(720, window.innerWidth - 72);
  }
  return 1280;
}

const StudioGenerationDockFallback: React.FC = () => (
  <div
    className="create-tool-dock-loading min-h-0 flex-1"
    data-generation-dock-loading="true"
    aria-hidden="true"
  />
);

export interface CreateWorkspaceProps {
  recipePageProps: RecipePageRuntimeProps;
  hasGenerationDock: boolean;
  GenerationDock: React.LazyExoticComponent<React.ComponentType<StudioGenerationDockProps>>;
  generationDockProps: StudioGenerationDockProps;
  onToggleFavorite?: (imageId: string) => void;
  onUseAsSource?: (image: GeneratedImageWithConfig) => void;
  tools?: React.ReactNode;
  workflowControls?: React.ReactNode;
  workflowName?: string;
  /** The workflow has its controls in a dock under the picture: there is no Workflow column. */
  workflowDock?: boolean;
  action?: React.ReactNode;
  stage?: React.ReactNode;
  images?: GeneratedImageWithConfig[];
  history?: UseCatalogResult;
  selectedId?: string | null;
  onSelectId?: (id: string) => void;
  routeKey?: string;
  workspaceTab?: 'configure' | 'preview';
  onNarrowChange?: (narrow: boolean) => void;
  onSidePanelTarget?: (node: HTMLElement | null) => void;
}

export const CreateWorkspace: React.FC<CreateWorkspaceProps> = ({
  recipePageProps,
  hasGenerationDock,
  GenerationDock,
  generationDockProps,
  onToggleFavorite,
  onUseAsSource,
  tools,
  workflowControls,
  workflowName,
  workflowDock = false,
  action,
  stage,
  images,
  history,
  selectedId,
  onSelectId,
  routeKey = 'recipes-list',
  workspaceTab = 'configure',
  onNarrowChange,
  onSidePanelTarget,
}) => {
  const { reduceMotion, animationEngine } = useAnimationEngine();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const [workspaceWidth, setWorkspaceWidth] = useState(readInitialWorkspaceWidth);
  const context = useContext(RecipeWorkbenchContext);
  const [workflowFooterHost, setWorkflowFooterHost] = useState<HTMLDivElement | null>(null);
  const firstPane = workflowName && !workflowDock ? 'workflow' : 'prompt';
  const routeDefaultPaneState = (width: number): CreatePaneState =>
    !workflowDock && firstPane === 'prompt' && width >= ULTRAWIDE_WORKSPACE_WIDTH
      ? { kind: 'styles', expanded: false, autoOpened: true, returnTo: 'prompt' }
      : { kind: firstPane };
  const startsUltrawide =
    !workflowDock && firstPane === 'prompt' && workspaceWidth >= ULTRAWIDE_WORKSPACE_WIDTH;
  const [paneState, dispatchPane] = React.useReducer(
    createPaneReducer,
    workspaceWidth,
    routeDefaultPaneState,
  );
  const pane = paneState.kind;
  const panelExpanded = paneState.kind === 'styles' && paneState.expanded;
  const [editors, setEditors] = useState(0);
  const claimEditorRoom = React.useCallback(() => {
    setEditors((count) => count + 1);
    return () => setEditors((count) => count - 1);
  }, []);
  const [syncedRouteKey, setSyncedRouteKey] = useState(routeKey);
  if (syncedRouteKey !== routeKey) {
    setSyncedRouteKey(routeKey);
    dispatchPane({ type: 'reset', state: routeDefaultPaneState(workspaceWidth) });
  }
  const catalogTrigger = useRef<HTMLElement | null>(null);
  const restoreControlsFocus = React.useCallback(
    (preferred?: HTMLElement | null, fromStyles = false) => {
      requestAnimationFrame(() => {
        if (preferred?.isConnected && !preferred.closest('[hidden], [inert]')) {
          preferred.focus();
          if (preferred !== document.body && document.activeElement === preferred) return;
        }
        const workspace = workspaceRef.current;
        if (!workspace) return;
        const styleControls = workspace.querySelectorAll<HTMLElement>(
          '[data-open-style-catalog], [data-compact-style-selector] [data-add]',
        );
        const promptControls = workspace.querySelectorAll<HTMLElement>(
          '.create-panel-launchers button, [data-pane="prompt"], #create-prompt-input',
        );
        (fromStyles ? [...styleControls, ...promptControls] : [...promptControls, ...styleControls])
          .find((control) => !control.closest('[hidden], [inert]'))
          ?.focus();
      });
    },
    [],
  );
  const openStyles = React.useCallback((expanded = false) => {
    catalogTrigger.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dispatchPane({ type: 'openStyles', expanded });
  }, []);
  const closeStyles = React.useCallback(() => {
    dispatchPane({ type: 'closeStyles' });
    restoreControlsFocus(catalogTrigger.current, true);
  }, [restoreControlsFocus]);
  // With a dock, Prompt and Styles are always two tabs of one column: the picture keeps its room.
  const layout =
    !workflowDock &&
    workspaceWidth >=
      WIDE_WORKSPACE_WIDTH[pane === 'styles' ? 'styles' : editors > 0 ? 'editor' : 'default']
      ? 'wide'
      : workspaceWidth >= 720
        ? 'split'
        : 'single';
  // Ultrawide screens open the Styles column next to the composer, so the canvas does not float
  // in empty space. It opens once per crossing; the person can close it, and leaving ultrawide
  // closes it again only if it opened on its own.
  const ultrawide = layout === 'wide' && workspaceWidth >= ULTRAWIDE_WORKSPACE_WIDTH;
  const wasUltrawide = useRef(startsUltrawide);
  const promptHidden = panelExpanded || (layout !== 'wide' && pane !== 'prompt');
  // With a dock the picture and the composer share one narrow page, without Configure and Preview.
  const singlePane = layout === 'single' && !workflowDock ? workspaceTab : null;
  const tabs = workflowDock ? DOCK_PANES : WORKFLOW_PANES;
  const selectPane = (next: typeof pane) => {
    dispatchPane({ type: 'select', pane: next });
  };
  const selectTab = (event: React.KeyboardEvent, tab: typeof pane) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = tabs.findIndex((item) => item === tab);
    const next =
      event.key === 'Home'
        ? tabs[0]
        : event.key === 'End'
          ? tabs[tabs.length - 1]
          : tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    selectPane(next);
    event.currentTarget.parentElement
      ?.querySelector<HTMLButtonElement>(`[data-pane="${next}"]`)
      ?.focus();
  };
  const stylesOpen = pane === 'styles';
  const hasControlsHost = Boolean(workflowControls && !workflowDock);
  const hasCompactControlsHost = Boolean(tools);
  const workbench = React.useMemo(
    () => ({
      ...context,
      workflowFooterHost,
      claimEditorRoom,
      stylesOpen,
      catalogExpanded: panelExpanded,
      openStyles,
      closeStyles,
      hasControlsHost,
      hasCompactControlsHost,
    }),
    [
      claimEditorRoom,
      closeStyles,
      context,
      hasCompactControlsHost,
      hasControlsHost,
      openStyles,
      panelExpanded,
      stylesOpen,
      workflowFooterHost,
    ],
  );
  useLayoutEffect(() => {
    const element = workspaceRef.current;
    if (!element) return;
    const resize = () => {
      const width = element.clientWidth;
      if (width > 0) {
        lastMeasuredWorkspaceWidth = width;
        setWorkspaceWidth((prev) => (prev === width ? prev : width));
      }
      onNarrowChange?.(width < 720 && !workflowDock);
      const isUltrawideNow = width >= ULTRAWIDE_WORKSPACE_WIDTH;
      if (isUltrawideNow && !wasUltrawide.current) {
        wasUltrawide.current = true;
        if (!workflowDock) dispatchPane({ type: 'autoOpenStyles' });
      } else if (!isUltrawideNow && wasUltrawide.current) {
        wasUltrawide.current = false;
        dispatchPane({ type: 'autoCloseStyles' });
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [onNarrowChange, workflowDock]);
  useEffect(() => {
    const plan = buildRoutePreloadPlan({ routeView: 'recipes', activeRecipe: null });
    const timeoutId = window.setTimeout(() => preloadStudioViewportPlan(plan), plan.delayMs);
    return () => window.clearTimeout(timeoutId);
  }, []);

  return (
    <RecipeWorkbenchContext value={workbench}>
      <div
        ref={workspaceRef}
        className="create-workspace"
        data-route-key={routeKey}
        data-layout={layout}
        data-animation-engine={animationEngine}
        data-reduced-motion={reduceMotion}
        data-catalog-pane={pane !== 'prompt'}
        data-active-pane={pane}
        data-catalog-expanded={panelExpanded}
        data-ultrawide={ultrawide || undefined}
        data-workspace-view={workflowDock ? undefined : workspaceTab}
        data-workflow-dock={workflowDock || undefined}
      >
        <div className="create-tray-stack" inert={singlePane === 'preview'}>
          {workflowName ? (
            <CreatePaneSwitch
              tabs={tabs}
              pane={pane}
              panelExpanded={panelExpanded}
              layout={layout}
              onSelectTab={selectTab}
              onSelectPane={selectPane}
            />
          ) : null}
          <aside
            className={`create-tools studio-surface${tools ? ' workbench-config' : ''}`}
            aria-label={t('create.workspace.toolsLabel')}
            inert={promptHidden}
            aria-hidden={promptHidden}
          >
            {workflowName && !workflowDock && pane !== 'workflow' && (
              <div className="create-panel-launchers">
                <Button
                  variant="ghost"
                  type="button"
                  aria-expanded={false}
                  onClick={() => selectPane('workflow')}
                >
                  {workflowName}
                </Button>
              </div>
            )}
            {hasGenerationDock ? (
              <Suspense fallback={<StudioGenerationDockFallback />}>
                <GenerationDock
                  {...generationDockProps}
                  layout="rail"
                  railTools={tools}
                  railAction={action}
                />
              </Suspense>
            ) : (
              tools
            )}
          </aside>
          <CreateSidePanel
            footerHostRef={pane === 'workflow' && promptHidden ? setWorkflowFooterHost : undefined}
            pane={pane}
            tabs={tabs}
            workflowName={workflowName}
            workflowControls={workflowControls}
            layout={layout}
            panelExpanded={panelExpanded}
            onSelectPane={selectPane}
            onClosePanel={() => {
              selectPane('prompt');
              restoreControlsFocus();
            }}
            onSidePanelTarget={onSidePanelTarget}
          />
        </div>
        {/* Each kind of page has its own stage width: it is another stage, not this one moved. */}
        <section
          key={workflowDock ? 'dock' : workflowName ? 'column' : 'free'}
          className="create-stage studio-well"
          aria-label={t('create.workspace.canvasLabel')}
          inert={panelExpanded || singlePane === 'configure'}
        >
          {stage ?? (
            <CreateResults
              recipePageProps={recipePageProps}
              images={images}
              history={history}
              selectedId={selectedId}
              onSelectId={onSelectId}
              onToggleFavorite={onToggleFavorite}
              onUseAsSource={onUseAsSource}
            />
          )}
        </section>
      </div>
    </RecipeWorkbenchContext>
  );
};

function CreatePaneSwitch({
  tabs,
  pane,
  panelExpanded,
  layout,
  onSelectTab,
  onSelectPane,
}: {
  tabs: readonly CreatePane[];
  pane: CreatePane;
  panelExpanded: boolean;
  layout: 'wide' | 'split' | 'single';
  onSelectTab: (event: React.KeyboardEvent, tab: CreatePane) => void;
  onSelectPane: (pane: CreatePane) => void;
}) {
  return (
    <div
      className="create-pane-switch min-w-0"
      role="tablist"
      aria-label={t('create.workspace.configurePanel')}
      inert={panelExpanded}
      hidden={layout === 'wide'}
    >
      {tabs.map((tab) => (
        <button
          key={tab}
          type="button"
          role="tab"
          data-pane={tab}
          aria-selected={pane === tab}
          tabIndex={pane === tab ? 0 : -1}
          onKeyDown={(event) => onSelectTab(event, tab)}
          onClick={() => onSelectPane(tab)}
        >
          {tab === 'prompt'
            ? 'Prompt'
            : tab === 'workflow'
              ? t('create.workflow.name')
              : t('styleBrowser.title')}
        </button>
      ))}
    </div>
  );
}

function CreateSidePanel({
  footerHostRef,
  pane,
  tabs,
  workflowName,
  workflowControls,
  layout,
  panelExpanded,
  onSelectPane,
  onClosePanel,
  onSidePanelTarget,
}: {
  footerHostRef?: React.Ref<HTMLDivElement>;
  pane: CreatePane;
  tabs: readonly CreatePane[];
  workflowName?: string | null;
  workflowControls?: React.ReactNode;
  layout: 'wide' | 'split' | 'single';
  panelExpanded: boolean;
  onSelectPane: (pane: CreatePane) => void;
  onClosePanel: () => void;
  onSidePanelTarget?: (node: HTMLElement | null) => void;
}) {
  return (
    <div
      className="create-side-panel studio-surface"
      ref={footerHostRef}
      hidden={pane === 'prompt'}
      inert={pane === 'prompt'}
    >
      <div
        className="create-secondary-head"
        hidden={!workflowName || (layout !== 'wide' && !panelExpanded)}
      >
        {workflowName ? (
          <div
            className="create-secondary-tabs min-w-0"
            role="tablist"
            aria-label={t('create.workspace.workflowPanels')}
          >
            {tabs
              .filter((tab) => tab !== 'prompt')
              .map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={pane === tab}
                  tabIndex={pane === tab ? 0 : -1}
                  onKeyDown={(event) => {
                    if (
                      !workflowName ||
                      !tabs.includes('workflow') ||
                      !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
                    )
                      return;
                    event.preventDefault();
                    const next =
                      event.key === 'Home'
                        ? 'workflow'
                        : event.key === 'End'
                          ? 'styles'
                          : tab === 'styles'
                            ? 'workflow'
                            : 'styles';
                    onSelectPane(next);
                    event.currentTarget.parentElement
                      ?.querySelector<HTMLButtonElement>(`[data-pane="${next}"]`)
                      ?.focus();
                  }}
                  data-pane={tab}
                  onClick={() => onSelectPane(tab)}
                >
                  {tab === 'workflow' ? t('create.workflow.name') : t('styleBrowser.title')}
                </button>
              ))}
          </div>
        ) : null}
        <Button
          variant="ghost"
          type="button"
          aria-label={t('create.workspace.closePanel')}
          data-icon-action=""
          className="shrink-0"
          onClick={onClosePanel}
        >
          ×
        </Button>
      </div>
      {workflowName && tabs.includes('workflow') && (
        <div
          className="create-workflow-panel workbench-config custom-scrollbar min-w-0"
          role="tabpanel"
          aria-label={t('create.workflow.controlsLabel', { workflow: workflowName })}
          hidden={pane !== 'workflow'}
          inert={pane !== 'workflow'}
        >
          {workflowControls}
        </div>
      )}
      <div
        ref={onSidePanelTarget}
        className="create-styles-panel"
        role="tabpanel"
        aria-label={t('create.workspace.stylesControls')}
        hidden={pane !== 'styles'}
        inert={pane !== 'styles'}
      />
    </div>
  );
}

export function CreateResults({
  recipePageProps,
  images,
  onToggleFavorite,
  onUseAsSource,
  title,
  history,
  selectedId,
  onSelectId,
  run = null,
}: Pick<
  CreateWorkspaceProps,
  | 'recipePageProps'
  | 'images'
  | 'onToggleFavorite'
  | 'onUseAsSource'
  | 'history'
  | 'selectedId'
  | 'onSelectId'
> & { title?: string; run?: RunProgress | null }) {
  const draft = useGenerationDraft();
  return (
    <RecipeResultPreview
      variant="stage"
      history={history}
      selectedId={selectedId}
      onSelectId={onSelectId}
      images={images ?? recipePageProps.imagesWithConfig}
      reference={draft.generationConfig.attachments[0]}
      onOpen={recipePageProps.openModal}
      onToggleFavorite={onToggleFavorite}
      onUseAsSource={onUseAsSource}
      emptyTitle={title ? t('create.workspace.resultsTitle', { title }) : undefined}
      isGenerating={recipePageProps.isGenerating}
      run={run?.workspaceId === recipePageProps.workspaceId ? run : null}
    />
  );
}
