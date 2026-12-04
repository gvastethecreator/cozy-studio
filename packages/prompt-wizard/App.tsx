import React, {
  lazy,
  Suspense,
  useState,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useCallback,
} from 'react';
import { WelcomeScreen } from './components/WelcomeScreen';
import { AppHeader } from './components/AppHeader';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LocalLibraryGate } from './components/LocalLibraryGate';
import { AppProvider, useAppStore } from './contexts/AppContext';
import { markLibraryReady, watchLibraryRevision } from './services/storage';
import { SessionMode } from './types';
import { IconLoader, IconSparkles } from './components/Icons';
import { AnimatePresence, motion } from 'motion/react';
import {
  WorkbenchSplitHandle,
  useWorkbenchPanelSize,
} from '../../components/ui/WorkbenchSplitHandle';
import { useTheme } from '../../hooks/useTheme';
import { HalfMoon, SunLight } from 'iconoir-react';
import { runViewTransition } from './utils/viewTransition';
import { useWorkspaceStore } from './store/workspaceStore';
import { navigateWizard, readWizardNavigation, requiresSession } from './store/navigation';

const ImageModal = lazy(() =>
  import('./components/ImageModal').then((module) => ({ default: module.ImageModal })),
);
const WorkspaceRail = lazy(() =>
  import('./components/WorkspaceRail').then((module) => ({ default: module.WorkspaceRail })),
);
const ExpertConsultationView = lazy(() =>
  import('./components/ExpertConsultationView').then((module) => ({
    default: module.ExpertConsultationView,
  })),
);
const AssetGalleryView = lazy(() =>
  import('./components/AssetGalleryView').then((module) => ({ default: module.AssetGalleryView })),
);
const TrashView = lazy(() =>
  import('./components/TrashView').then((module) => ({ default: module.TrashView })),
);
const WorkspaceDashboard = lazy(() =>
  import('./components/WorkspaceDashboard').then((module) => ({
    default: module.WorkspaceDashboard,
  })),
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((module) => ({ default: module.SettingsModal })),
);
const StyleDrawer = lazy(() =>
  import('./components/StyleDrawer').then((module) => ({ default: module.StyleDrawer })),
);
const Inspector = lazy(() =>
  import('./components/Inspector').then((module) => ({ default: module.Inspector })),
);
const ImageAnalysisView = lazy(() =>
  import('./components/ImageAnalysisView').then((module) => ({
    default: module.ImageAnalysisView,
  })),
);
const VideoAnalysisView = lazy(() =>
  import('./components/VideoAnalysisView').then((module) => ({
    default: module.VideoAnalysisView,
  })),
);
const AssetExtractionView = lazy(() =>
  import('./components/AssetExtractionView').then((module) => ({
    default: module.AssetExtractionView,
  })),
);
const AnalysisOverlay = lazy(() =>
  import('./components/AnalysisOverlay').then((module) => ({ default: module.AnalysisOverlay })),
);
const ShortcutsHelp = lazy(() =>
  import('./components/ShortcutsHelp').then((module) => ({ default: module.ShortcutsHelp })),
);
const WizardStyleCatalog = lazy(() => import('../../components/prompt-wizard/WizardStyleCatalog'));

const ViewFallback = () => (
  <div
    className="grid h-full min-h-48 flex-1 place-items-center bg-app-base"
    role="status"
    aria-live="polite"
  >
    <div className="flex items-center gap-3 text-app-muted">
      <IconLoader className="h-4 w-4 animate-spin text-brand-300" />
      Preparando herramienta…
    </div>
  </div>
);

const ModalFallback = () => (
  <div
    className="fixed inset-0 z-[220] grid place-items-center studio-scrim"
    role="status"
    aria-live="polite"
  >
    <div className="flex items-center gap-3 studio-dialog px-4 py-3">
      <IconLoader className="h-4 w-4 animate-spin text-brand-300" />
      Abriendo…
    </div>
  </div>
);

const DOCKED_LAYOUT_MIN_WIDTH = 768;
const WORKSPACE_RAIL_WIDTH = 64;
const SPLIT_HANDLE_WIDTH = 12;
const CANVAS_MIN_WIDTH = 360;
const INSPECTOR_MIN_WIDTH = 280;
const INSPECTOR_DEFAULT_WIDTH = 340;
const INSPECTOR_MAX_WIDTH = 520;

const MainLayout = ({ active, standalone }: { active: boolean; standalone: boolean }) => {
  const {
    activeWorkspaceId,
    currentSession,
    isAnalyzing,
    stopAnalysis,
    loadingProgress,
    analysisLogs,
    metrics,
    viewMode,
    isInspectorOpen,
    setIsInspectorOpen,
    toasts,
    globalSettings,
    settingsError,
    updateGlobalSettings,
    updateInspectorState,
    addToast,
  } = useAppStore();

  const [activeDrawerMode, setActiveDrawerMode] = useState<
    'formats' | 'styles' | 'refinement' | null
  >(null);
  const [resultsLayout, setResultsLayout] = useState<'grid' | 'list'>('list');
  const [showSettings, setShowSettings] = useState(false);
  const [catalogSessionId, setCatalogSessionId] = useState<string | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [fullScreenImage, setFullScreenImage] = useState<{ url: string; sourceId: string } | null>(
    null,
  );
  const { appearance, cycleTheme, toggleAppearance } = useTheme();
  const appearanceLabel = appearance === 'light' ? 'Cambiar a Carbon' : 'Cambiar a Paper';
  const appearanceAction = standalone && (
    <button
      type="button"
      onClick={toggleAppearance}
      aria-label={appearanceLabel}
      title={appearanceLabel}
      className="studio-ghost-control"
    >
      {appearance === 'light' ? (
        <HalfMoon className="size-4" aria-hidden="true" />
      ) : (
        <SunLight className="size-4" aria-hidden="true" />
      )}
    </button>
  );
  const inspectorId = useId();
  const [layoutWidth, setLayoutWidth] = useState(() => window.innerWidth);
  const [preferredInspectorWidth, setPreferredInspectorWidth] = useWorkbenchPanelSize(
    'prompt-wizard-inspector',
    INSPECTOR_DEFAULT_WIDTH,
  );
  const dockInspector = layoutWidth >= DOCKED_LAYOUT_MIN_WIDTH;
  const railWidth = dockInspector && activeWorkspaceId ? WORKSPACE_RAIL_WIDTH : 0;
  const inspectorMaxWidth = Math.max(
    INSPECTOR_MIN_WIDTH,
    Math.min(INSPECTOR_MAX_WIDTH, layoutWidth - railWidth - SPLIT_HANDLE_WIDTH - CANVAS_MIN_WIDTH),
  );
  const inspectorWidth = Math.max(
    INSPECTOR_MIN_WIDTH,
    Math.min(inspectorMaxWidth, preferredInspectorWidth),
  );

  const mainScrollRef = useRef<HTMLElement>(null);
  const layoutRef = useRef<HTMLDivElement>(null);
  const openingToolRef = useRef(false);

  useLayoutEffect(() => {
    const layout = layoutRef.current;
    if (!active || !layout) return;
    const measure = () => {
      if (layout.clientWidth > 0) setLayoutWidth(layout.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(layout);
    return () => observer.disconnect();
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '/') {
        e.preventDefault();
        setShowShortcuts((prev) => !prev);
      }
    };
    const root = layoutRef.current?.closest('.prompt-wizard');
    root?.addEventListener('keydown', handleKeyDown as EventListener);
    return () => root?.removeEventListener('keydown', handleKeyDown as EventListener);
  }, [active]);

  useEffect(() => {
    if (isAnalyzing && mainScrollRef.current) mainScrollRef.current.style.overflow = 'hidden';
    else if (mainScrollRef.current) mainScrollRef.current.style.overflow = '';
  }, [isAnalyzing]);

  useEffect(() => {
    setActiveDrawerMode(null);
  }, [viewMode, activeWorkspaceId]);

  const openTool = async (view: SessionMode) => {
    const navigation = readWizardNavigation();
    if (!requiresSession(view) || currentSession) {
      runViewTransition(() => navigateWizard({ ...navigation, view }));
      return;
    }
    if (!navigation.project || openingToolRef.current || isAnalyzing) return;
    openingToolRef.current = true;
    try {
      const session = await useWorkspaceStore.getState().createNewSession(view);
      const current = readWizardNavigation();
      if (!session || current.project !== navigation.project || current.view !== navigation.view)
        return;
      runViewTransition(() => navigateWizard({ project: navigation.project, session, view }));
    } catch {
      addToast('No se pudo crear la sesión. Inténtalo de nuevo.', 'error');
    } finally {
      openingToolRef.current = false;
    }
  };

  useEffect(() => {
    if (!currentSession && requiresSession(viewMode)) navigateWizard(readWizardNavigation());
  }, [currentSession, viewMode]);

  const isInspectorVisible = [SessionMode.ANALYZER, SessionMode.EXTRACTOR].includes(viewMode);
  const showHeader = !!activeWorkspaceId || viewMode === SessionMode.TRASH;

  useEffect(() => {
    if (isInspectorVisible && !dockInspector) setIsInspectorOpen(false);
  }, [dockInspector, isInspectorVisible, setIsInspectorOpen, viewMode]);

  const handleStyleToggle = (id: string) => {
    if (!currentSession?.inspectorState) return;
    const state = currentSession.inspectorState;
    if (activeDrawerMode === 'formats') {
      updateInspectorState({ formats: [id] });
      setActiveDrawerMode(null);
    } else if (activeDrawerMode === 'styles') {
      const styles = state.styles.includes(id)
        ? state.styles.filter((s) => s !== id)
        : [...state.styles, id];
      updateInspectorState({ styles });
    } else if (activeDrawerMode === 'refinement') {
      const current = state.customInstructions || '';
      const parts = current
        .split(',')
        .map((p) => p.trim())
        .filter((p) => p);
      const exists = parts.some((p) => p.toLowerCase() === id.toLowerCase());
      const next = exists
        ? parts.filter((p) => p.toLowerCase() !== id.toLowerCase()).join(', ')
        : [...parts, id].join(', ');
      updateInspectorState({ customInstructions: next });
    }
  };

  return (
    <div
      ref={layoutRef}
      className="flex h-full w-full text-app-text overflow-hidden selection:bg-brand-500/30 relative bg-app-base"
    >
      {settingsError && (
        <p
          role="alert"
          className="absolute left-4 top-4 z-[210] max-w-md rounded-xl border border-red-500/40 bg-red-950/90 px-4 py-3 text-sm text-red-100"
        >
          {settingsError}
        </p>
      )}

      {active && catalogSessionId && catalogSessionId === currentSession?.id && (
        <Suspense fallback={<ModalFallback />}>
          <WizardStyleCatalog
            onClose={() => setCatalogSessionId(null)}
            onApply={(directions, signal) =>
              useWorkspaceStore.getState().updateSessionById(
                catalogSessionId,
                (session) => {
                  if (!session.inspectorState)
                    throw new Error('La sesión ya no admite notas de análisis.');
                  const current = session.inspectorState.customInstructions ?? '';
                  const customInstructions = current.includes(directions)
                    ? current
                    : [current, directions].filter(Boolean).join('\n\n');
                  return {
                    ...session,
                    inspectorState: { ...session.inspectorState, customInstructions },
                  };
                },
                true,
                signal,
              )
            }
          />
        </Suspense>
      )}
      <AnimatePresence>
        {active && showSettings && (
          <Suspense fallback={<ModalFallback />}>
            <SettingsModal
              settings={globalSettings}
              onUpdate={updateGlobalSettings}
              onClose={() => setShowSettings(false)}
            />
          </Suspense>
        )}
        {active && showShortcuts && (
          <Suspense fallback={<ModalFallback />}>
            <ShortcutsHelp isOpen={showShortcuts} onClose={() => setShowShortcuts(false)} />
          </Suspense>
        )}

        <div className="flex-1 flex flex-col h-full overflow-hidden relative">
          {showHeader && (
            <AppHeader
              onSwitchMode={(view) => void openTool(view)}
              onToggleSettings={() => setShowSettings(true)}
              onToggleShortcuts={() => setShowShortcuts(true)}
              onCycleTheme={cycleTheme}
              appearanceAction={appearanceAction}
            />
          )}

          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
              {!activeWorkspaceId && viewMode !== SessionMode.TRASH ? (
                <WelcomeScreen
                  onShowSettings={() => setShowSettings(true)}
                  appearanceAction={appearanceAction}
                />
              ) : (
                <div className="relative flex h-full min-w-0 w-full overflow-hidden">
                  {railWidth > 0 && (
                    <div className="relative z-[80] shrink-0" style={{ width: railWidth }}>
                      <Suspense fallback={null}>
                        <WorkspaceRail />
                      </Suspense>
                    </div>
                  )}

                  {isInspectorVisible && (
                    <Suspense fallback={null}>
                      <Inspector
                        id={inspectorId}
                        width={dockInspector ? inspectorWidth : undefined}
                        hideEmptyUploader={dockInspector && viewMode === SessionMode.ANALYZER}
                        onOpenDrawer={setActiveDrawerMode}
                        onOpenStyleCatalog={() => setCatalogSessionId(currentSession?.id ?? null)}
                      />
                      {dockInspector && isInspectorOpen && (
                        <WorkbenchSplitHandle
                          label="Ajustar ancho del inspector de Prompt Wizard"
                          controls={inspectorId}
                          size={inspectorWidth}
                          minSize={INSPECTOR_MIN_WIDTH}
                          maxSize={inspectorMaxWidth}
                          defaultSize={INSPECTOR_DEFAULT_WIDTH}
                          onResize={setPreferredInspectorWidth}
                        />
                      )}
                    </Suspense>
                  )}

                  <main
                    ref={mainScrollRef}
                    className={`relative z-[50] min-w-0 flex-1 overflow-y-auto bg-app-base custom-scrollbar transition-opacity ${isAnalyzing ? 'pointer-events-none opacity-60' : ''}`}
                  >
                    <ErrorBoundary>
                      <Suspense fallback={<ViewFallback />}>
                        {viewMode === SessionMode.SESSIONS ? (
                          <WorkspaceDashboard />
                        ) : viewMode === SessionMode.ANALYZER && currentSession ? (
                          <ImageAnalysisView
                            resultsLayout={resultsLayout}
                            setResultsLayout={setResultsLayout}
                            onViewImage={(url, id) => setFullScreenImage({ url, sourceId: id })}
                          />
                        ) : viewMode === SessionMode.VIDEO_ANALYZER && currentSession ? (
                          <VideoAnalysisView
                            resultsLayout={resultsLayout}
                            setResultsLayout={setResultsLayout}
                          />
                        ) : viewMode === SessionMode.EXTRACTOR && currentSession ? (
                          <AssetExtractionView />
                        ) : viewMode === SessionMode.LABORATORY ? (
                          <ExpertConsultationView />
                        ) : viewMode === SessionMode.GALLERY ? (
                          <AssetGalleryView
                            onViewImage={(url) => setFullScreenImage({ url, sourceId: 'gallery' })}
                          />
                        ) : viewMode === SessionMode.TRASH ? (
                          <TrashView />
                        ) : null}
                      </Suspense>
                    </ErrorBoundary>
                  </main>

                  {active && isAnalyzing && (
                    <Suspense fallback={null}>
                      <AnalysisOverlay
                        progress={loadingProgress}
                        logs={analysisLogs}
                        metrics={metrics}
                        sessionName={currentSession?.name}
                        mediaPreview={currentSession?.media?.previewUrl}
                        onDismiss={stopAnalysis}
                      />
                    </Suspense>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {active && activeDrawerMode && (
          <Suspense fallback={null}>
            <StyleDrawer
              offset={
                dockInspector
                  ? railWidth + (isInspectorOpen ? inspectorWidth + SPLIT_HANDLE_WIDTH : 0)
                  : undefined
              }
              mode={activeDrawerMode}
              selectedItems={
                activeDrawerMode === 'formats'
                  ? currentSession?.inspectorState?.formats || []
                  : activeDrawerMode === 'styles'
                    ? currentSession?.inspectorState?.styles || []
                    : []
              }
              customInstructions={currentSession?.inspectorState?.customInstructions}
              onToggle={handleStyleToggle}
              onClose={() => setActiveDrawerMode(null)}
            />
          </Suspense>
        )}

        {active && fullScreenImage && (
          <Suspense fallback={<ModalFallback />}>
            <ImageModal
              imageUrl={fullScreenImage.url}
              sourceId={fullScreenImage.sourceId}
              onClose={() => setFullScreenImage(null)}
            />
          </Suspense>
        )}
      </AnimatePresence>

      <div
        className="pointer-events-none fixed inset-x-4 bottom-4 z-[200] space-y-3 sm:left-auto sm:right-6 sm:w-auto"
        aria-live="polite"
        aria-atomic="false"
      >
        <AnimatePresence>
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role="status"
              className={`pointer-events-auto flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-2xl supports-[backdrop-filter]:backdrop-blur-xl ${toast.type === 'error' ? 'bg-red-950/90 border-red-500/40 text-red-100' : toast.type === 'info' ? 'bg-blue-950/90 border-blue-500/40 text-blue-100' : 'bg-emerald-950/90 border-brand-500/40 text-brand-100'}`}
            >
              <div
                className={`h-2 w-2 rounded-full ${toast.type === 'error' ? 'bg-red-400' : toast.type === 'info' ? 'bg-blue-400' : 'bg-brand-400'}`}
              ></div>
              <span>{toast.message}</span>
            </div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
};

const LibraryShell = ({ active, standalone }: { active: boolean; standalone: boolean }) => {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const disconnected = () => setReady(false);
    window.addEventListener('vpa-local-disconnected', disconnected);
    return () => window.removeEventListener('vpa-local-disconnected', disconnected);
  }, []);
  useEffect(() => {
    if (!ready) return undefined;
    return watchLibraryRevision();
  }, [ready]);
  const onReady = useCallback(() => {
    markLibraryReady();
    setReady(true);
  }, []);
  if (!ready) return <LocalLibraryGate onReady={onReady} />;
  return (
    <AppProvider standalone={standalone}>
      <LibraryContent active={active} standalone={standalone} />
    </AppProvider>
  );
};

const LibraryContent = ({ active, standalone }: { active: boolean; standalone: boolean }) => {
  const hydrating = useWorkspaceStore((state) => state.isHydrating);
  return hydrating ? <ViewFallback /> : <MainLayout active={active} standalone={standalone} />;
};

const App = ({ active = true, standalone = false }: { active?: boolean; standalone?: boolean }) => (
  <LibraryShell active={active} standalone={standalone} />
);
export default App;
