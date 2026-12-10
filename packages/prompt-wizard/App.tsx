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
import { AnalyzeBatchConfirm } from './components/AnalyzeBatchConfirm';
import { AppProvider, useAppStore } from './contexts/AppContext';
import { watchLibraryRevision } from './services/storage';
import { SessionMode } from './types';
import { IconLoader } from './components/Icons';
import {
  WIZARD_ANALYZE_EVENT,
  WIZARD_ORGANIZE_EVENT,
  takePendingWizardBatch,
  takePendingWizardOrganizerBatch,
  takePendingWizardSource,
} from '../../lib/catalogImageDrag';
import { useT } from '../../lib/i18n';
import { addToastToStore } from '../../contexts/toastStore';
import { ToastUiProvider } from '../../contexts/ToastUiContext';
import ToastContainer from '../../components/ToastContainer';
import { startAnalysisWithCatalogImage, startAnalysisWithFile } from './store/intake';
import { useUIStore } from './store/uiStore';
import {
  WorkbenchSplitHandle,
  useWorkbenchPanelSize,
} from '../../components/ui/WorkbenchSplitHandle';
import { useTheme } from '../../hooks/useTheme';
import { IconMoonFilled as HalfMoon, IconSunFilled as SunLight } from '@tabler/icons-react';
import { runViewTransition } from './utils/viewTransition';
import { useWorkspaceStore } from './store/workspaceStore';
import { navigateWizard, readWizardNavigation, requiresSession } from './store/navigation';

const WorkspaceRail = lazy(() =>
  import('./components/WorkspaceRail').then((module) => ({ default: module.WorkspaceRail })),
);
const TrashView = lazy(() =>
  import('./components/TrashView').then((module) => ({ default: module.TrashView })),
);
const WorkspaceDashboard = lazy(() =>
  import('./components/WorkspaceDashboard').then((module) => ({
    default: module.WorkspaceDashboard,
  })),
);
const Inspector = lazy(() =>
  import('./components/Inspector').then((module) => ({ default: module.Inspector })),
);
const ImageAnalysisView = lazy(() =>
  import('./components/ImageAnalysisView').then((module) => ({
    default: module.ImageAnalysisView,
  })),
);
const PromptArchiveView = lazy(() =>
  import('./components/PromptArchiveView').then((module) => ({
    default: module.PromptArchiveView,
  })),
);
const BatchGenerateBar = lazy(() =>
  import('./components/BatchGenerateBar').then((module) => ({
    default: module.BatchGenerateBar,
  })),
);
const ShortcutsHelp = lazy(() =>
  import('./components/ShortcutsHelp').then((module) => ({ default: module.ShortcutsHelp })),
);
const OrganizerSheet = lazy(() =>
  import('./components/OrganizerSheet').then((module) => ({ default: module.OrganizerSheet })),
);
const WizardStyleCatalog = lazy(() => import('../../components/prompt-wizard/WizardStyleCatalog'));

const ViewFallback = () => {
  const { t } = useT();
  return (
    <div
      className="grid h-full min-h-48 flex-1 place-items-center bg-app-base"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3 text-app-muted">
        <IconLoader className="h-4 w-4 animate-spin text-brand-300" />
        {t('promptWizard.shell.loadingTool')}
      </div>
    </div>
  );
};

const ModalFallback = () => {
  const { t } = useT();
  return (
    <div
      className="fixed inset-0 z-[220] grid place-items-center studio-scrim"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3 studio-dialog px-4 py-3">
        <IconLoader className="h-4 w-4 animate-spin text-brand-300" />
        {t('promptWizard.shell.opening')}
      </div>
    </div>
  );
};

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
    viewMode,
    isInspectorOpen,
    setIsInspectorOpen,
    toasts,
    settingsError,
    addToast,
  } = useAppStore();

  const [resultsLayout, setResultsLayout] = useState<'grid' | 'list'>('list');
  const [catalogSessionId, setCatalogSessionId] = useState<string | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const isOrganizerOpen = useUIStore((state) => state.isOrganizerOpen);
  const { t } = useT();
  const { appearance, toggleAppearance } = useTheme();
  const appearanceLabel =
    appearance === 'light'
      ? t('promptWizard.shell.appearance.toCarbon')
      : t('promptWizard.shell.appearance.toPaper');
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
      addToast(t('promptWizard.shell.sessionCreateFailed'), 'error');
    } finally {
      openingToolRef.current = false;
    }
  };

  useEffect(() => {
    if (!currentSession && requiresSession(viewMode)) navigateWizard(readWizardNavigation());
  }, [currentSession, viewMode]);

  const isInspectorVisible = viewMode === SessionMode.ANALYZER;

  // Prompt Wizard messages show in Cozy's toast list, not in a second one.
  useEffect(() => {
    if (toasts.length === 0) return;
    for (const toast of toasts) {
      addToastToStore(toast.message, toast.type, toast.type === 'error' ? 12000 : 5000);
      useUIStore.getState().removeToast(toast.id);
    }
  }, [toasts]);

  useEffect(() => {
    if (isInspectorVisible && !dockInspector) setIsInspectorOpen(false);
  }, [dockInspector, isInspectorVisible, setIsInspectorOpen, viewMode]);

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
                    throw new Error(t('promptWizard.shell.sessionNoNotes'));
                  const current = session.inspectorState.customInstructions ?? '';
                  const customInstructions = current.includes(directions)
                    ? current
                    : [current, directions].filter(Boolean).join('\n\n');
                  return {
                    ...session,
                    inspectorState: { ...session.inspectorState, customInstructions },
                  };
                },
                signal,
              )
            }
          />
        </Suspense>
      )}
      <>
        {active && isOrganizerOpen && (
          <Suspense fallback={<ModalFallback />}>
            <OrganizerSheet />
          </Suspense>
        )}
        {active && showShortcuts && (
          <Suspense fallback={<ModalFallback />}>
            <ShortcutsHelp isOpen={showShortcuts} onClose={() => setShowShortcuts(false)} />
          </Suspense>
        )}

        <div className="flex-1 flex flex-col h-full overflow-hidden relative">
          <AppHeader
            onSwitchMode={(view) => void openTool(view)}
            onToggleShortcuts={() => setShowShortcuts(true)}
            appearanceAction={appearanceAction}
          />

          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
              {!activeWorkspaceId && viewMode !== SessionMode.TRASH ? (
                <WelcomeScreen active={active} />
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
                        onOpenStyleCatalog={() => setCatalogSessionId(currentSession?.id ?? null)}
                      />
                      {dockInspector && isInspectorOpen && (
                        <WorkbenchSplitHandle
                          label={t('promptWizard.shell.inspectorResize')}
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
                    className="relative z-[50] min-w-0 flex-1 overflow-y-auto bg-app-base custom-scrollbar"
                  >
                    <ErrorBoundary>
                      <Suspense fallback={<ViewFallback />}>
                        {viewMode === SessionMode.SESSIONS ? (
                          <WorkspaceDashboard />
                        ) : viewMode === SessionMode.ANALYZER && currentSession ? (
                          <ImageAnalysisView
                            resultsLayout={resultsLayout}
                            setResultsLayout={setResultsLayout}
                          />
                        ) : viewMode === SessionMode.PROMPTS ? (
                          <PromptArchiveView />
                        ) : viewMode === SessionMode.TRASH ? (
                          <TrashView />
                        ) : null}
                        {viewMode === SessionMode.ANALYZER && currentSession && (
                          <BatchGenerateBar />
                        )}
                      </Suspense>
                    </ErrorBoundary>
                  </main>
                </div>
              )}
            </div>
          </div>
        </div>
      </>
    </div>
  );
};

const LibraryShell = ({ active, standalone }: { active: boolean; standalone: boolean }) => {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!ready) return undefined;
    return watchLibraryRevision();
  }, [ready]);
  const onReady = useCallback(() => {
    setReady(true);
  }, []);
  if (!ready) return <LocalLibraryGate onReady={onReady} />;
  return (
    <AppProvider standalone={standalone}>
      <LibraryContent active={active} standalone={standalone} />
    </AppProvider>
  );
};

/**
 * A Library image or a Create reference sent to Prompt Wizard opens a session. A Library
 * selection asks first (`onAnalyzeBatch`), then is analyzed one image at a time.
 */
function useCatalogHandoff(enabled: boolean, onAnalyzeBatch: (imageIds: string[]) => void) {
  const onAnalyzeBatchRef = useRef(onAnalyzeBatch);
  useEffect(() => {
    onAnalyzeBatchRef.current = onAnalyzeBatch;
  }, [onAnalyzeBatch]);
  useEffect(() => {
    if (!enabled) return undefined;
    const run = () => {
      const source = takePendingWizardSource();
      if (source) {
        void fetch(source.dataUrl)
          .then((res) => {
            if (!res.ok) throw new Error(`Reference load failed (${res.status}).`);
            return res.blob();
          })
          .then((blob) => {
            const file = new File([blob], source.name || 'reference.png', {
              type: blob.type || 'image/png',
            });
            return startAnalysisWithFile(file);
          })
          .catch((error: unknown) =>
            addToastToStore(error instanceof Error ? error.message : String(error), 'error', 12000),
          );
        return;
      }
      const organize = takePendingWizardOrganizerBatch();
      if (organize.workspaceId) {
        useUIStore.getState().openOrganizer([], organize.workspaceId);
        return;
      }
      if (organize.imageIds.length > 0) {
        useUIStore.getState().openOrganizer(organize.imageIds);
        return;
      }
      const { imageIds, analyze } = takePendingWizardBatch();
      if (imageIds.length === 0) return;
      if (analyze) {
        onAnalyzeBatchRef.current(imageIds);
        return;
      }
      void startAnalysisWithCatalogImage(imageIds[0]).catch((error: unknown) =>
        addToastToStore(error instanceof Error ? error.message : String(error), 'error', 12000),
      );
    };
    run();
    window.addEventListener(WIZARD_ANALYZE_EVENT, run);
    window.addEventListener(WIZARD_ORGANIZE_EVENT, run);
    return () => {
      window.removeEventListener(WIZARD_ANALYZE_EVENT, run);
      window.removeEventListener(WIZARD_ORGANIZE_EVENT, run);
    };
  }, [enabled]);
}

const LibraryContent = ({ active, standalone }: { active: boolean; standalone: boolean }) => {
  const hydrating = useWorkspaceStore((state) => state.isHydrating);
  const [analyzeBatch, setAnalyzeBatch] = useState<string[] | null>(null);
  useCatalogHandoff(!hydrating, setAnalyzeBatch);
  if (hydrating) return <ViewFallback />;
  return (
    <>
      <MainLayout active={active} standalone={standalone} />
      {analyzeBatch && (
        <AnalyzeBatchConfirm imageIds={analyzeBatch} onClose={() => setAnalyzeBatch(null)} />
      )}
    </>
  );
};

const App = ({ active = true, standalone = false }: { active?: boolean; standalone?: boolean }) =>
  standalone ? (
    // Inside Cozy the shell already shows toasts; the standalone page has no Cozy shell.
    <ToastUiProvider>
      <LibraryShell active={active} standalone />
      <ToastContainer />
    </ToastUiProvider>
  ) : (
    <LibraryShell active={active} standalone={false} />
  );
export default App;
