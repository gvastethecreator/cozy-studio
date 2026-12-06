import React, { Suspense, lazy, memo, useCallback, useEffect, useId, useState } from 'react';
import {
  WorkbenchSplitHandle,
  useWorkbenchPanelSize,
} from '../../../components/ui/WorkbenchSplitHandle';
import { IconSparkles, IconList, IconGrid, IconTerminal, IconCamera } from './Icons';
import { SessionImage } from './SessionImage';
import { ImageOverlayLayers } from './ImageOverlayLayers';
import {
  handleMediaUpload,
  measureSessionImage,
  performAnalysis,
  useSessionProviderId,
} from '../store';
import { useCurrentSession } from '../store/currentSession';
import { useAnalysisStore } from '../store/analysisStore';
import { useSettingsStore } from '../store/settingsStore';
import { useUIStore } from '../store/uiStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { analysisBlockReason } from '../store/analysisReason';
import { analysisProviderName } from '../store/providerName';
import { ImageGeneratorCard } from './ImageGeneratorCard';
import { MediaUploader } from './MediaUploader';
import { AnalysisClientSelector, useProviderCapabilities } from './AnalysisClientsSettings';
import {
  providerReadyForAnalysis,
  ollamaModelFor,
  loadProviderCapabilities,
  visualTransportIsAutomatic,
} from '../domain/analysis/providers';
import { inspectVisualClients } from '../services/visualAnalysisClient';
import { Button } from './ui/Button';
import { useT } from '../../../lib/i18n';
import { AnalysisErrorBanner, NewSessionConfirm } from './AnalysisFlowNotices';
import { PromptFormat, type PromptStyle } from '../types';

const VideoFormatPicker = lazy(() =>
  import('./VideoFormatPicker').then((module) => ({ default: module.VideoFormatPicker })),
);
const AnalysisExchangePanel = lazy(() =>
  import('./AnalysisExchangePanel').then((module) => ({ default: module.AnalysisExchangePanel })),
);

// V4: the written report is drawn after the first paint, from chunks of its own.
const TechnicalSheet = lazy(() =>
  import('./TechnicalSheet').then((module) => ({ default: module.TechnicalSheet })),
);
const AnalysisReport = lazy(() =>
  import('./AnalysisReport').then((module) => ({ default: module.AnalysisReport })),
);
const ElementsSection = lazy(() =>
  import('./ElementsSection').then((module) => ({ default: module.ElementsSection })),
);

/** The overlay reads the boxes, the composition and the id: a save of anything else skips it. */
const ReferenceOverlay = memo(
  ImageOverlayLayers,
  (previous, next) =>
    previous.session === next.session ||
    (previous.session.id === next.session.id &&
      previous.session.visualAnalysis === next.session.visualAnalysis &&
      previous.session.elements === next.session.elements),
);

interface ImageAnalysisViewProps {
  resultsLayout: 'grid' | 'list';
  setResultsLayout: (layout: 'grid' | 'list') => void;
}

// The report column is resizable on wide screens; narrower screens stack it above the prompts.
const REPORT_MIN_WIDTH = 320;
const REPORT_DEFAULT_WIDTH = 440;
const REPORT_MAX_WIDTH = 680;

/** Shown for a moment while the report sections load. */
const ReportFallback = ({ label }: { label: string }) => (
  <div role="status" aria-label={label} className="h-24 animate-pulse rounded-xl bg-app-inset" />
);

let lastAgentCheck = 0;
/** Checking is read-only but starts a few processes, so a recent result is reused. */
const AGENT_CHECK_REUSE_MS = 60_000;

const ImageAnalysisContent: React.FC<ImageAnalysisViewProps> = ({
  resultsLayout,
  setResultsLayout,
}) => {
  const reportId = useId();
  const [reportWidth, setReportWidth] = useWorkbenchPanelSize(
    'prompt-wizard-report',
    REPORT_DEFAULT_WIDTH,
  );
  const reportSize = Math.min(REPORT_MAX_WIDTH, Math.max(REPORT_MIN_WIDTH, reportWidth));
  // V3: each value comes from the one store that owns it, so a save or a tick of the analysis
  // does not wake the whole view.
  const currentSession = useCurrentSession();
  const updateSession = useWorkspaceStore((state) => state.handleUpdateSession);
  const updateInspectorState = useWorkspaceStore((state) => state.updateInspectorState);
  const isAnalyzing = useAnalysisStore((state) => state.isAnalyzing);
  const ollamaModel = useSettingsStore((state) => state.globalSettings.ollamaModel);
  const setSessionProvider = useUIStore((state) => state.setSessionProvider);
  const toggleInspector = useUIStore((state) => state.toggleInspector);
  const isInspectorOpen = useUIStore((state) => state.isInspectorOpen);
  const { t } = useT();
  const capabilities = useProviderCapabilities();
  const providerId = useSessionProviderId(currentSession?.id);
  const [checking, setChecking] = useState(false);
  const sessionId = currentSession?.id;
  const needsMeasure = !!currentSession?.media && !currentSession.measured;

  // Older sessions have no measure yet. Measure once when they are opened.
  useEffect(() => {
    if (needsMeasure && currentSession)
      void measureSessionImage(currentSession.id, currentSession.media);
  }, [needsMeasure, currentSession?.id]);

  // The agents are checked when a session opens, so Analyze already knows its answer.
  const checkAgents = (force: boolean) => {
    if (!force && capabilities.length > 0 && Date.now() - lastAgentCheck < AGENT_CHECK_REUSE_MS)
      return () => undefined;
    let live = true;
    lastAgentCheck = Date.now();
    setChecking(true);
    void loadProviderCapabilities(() => inspectVisualClients()).finally(() => {
      if (live) setChecking(false);
    });
    return () => {
      live = false;
    };
  };
  useEffect(() => {
    if (!sessionId) return;
    return checkAgents(false);
  }, [sessionId]);

  // The cards are `memo`: these handlers keep their identity, so a save repaints only its card.
  const updatePrompt = useCallback(
    (id: string, content: string, target: 't2i' | 'i2i', expectedContent: string) =>
      updateSession((prev) => ({
        ...prev,
        results: prev.results.map((r) => {
          if (r.id !== id) return r;
          const current =
            target === 't2i' ? r.contentT2I || r.content || '' : r.contentI2I || r.content || '';
          if (current !== expectedContent)
            throw new Error(t('promptWizard.analysis.view.promptChanged'));
          // An edited prompt survives a new analysis.
          const editedAt = Date.now();
          return target === 't2i'
            ? { ...r, content, contentT2I: content, editedAt }
            : { ...r, contentI2I: content, editedAt };
        }),
      })),
    [updateSession, t],
  );
  const deletePrompt = useCallback(
    (id: string) =>
      void updateSession((prev) => ({
        ...prev,
        results: prev.results.filter((r) => r.id !== id),
      })),
    [updateSession],
  );
  const toggleSelect = useCallback(
    (id: string) =>
      void updateSession((prev) => ({
        ...prev,
        results: prev.results.map((r) => (r.id === id ? { ...r, isSelected: !r.isSelected } : r)),
      })),
    [updateSession],
  );
  const toggleFavorite = useCallback(
    (id: string) =>
      void updateSession((prev) => ({
        ...prev,
        results: prev.results.map((r) => (r.id === id ? { ...r, isFavorite: !r.isFavorite } : r)),
      })),
    [updateSession],
  );

  if (!currentSession) return null;

  const results = currentSession.results;
  const uploadedMedia = currentSession.media || null;
  const providerReady = providerReadyForAnalysis(providerId, capabilities);
  const modelMissing =
    providerId === 'ollama' &&
    providerReady &&
    !ollamaModelFor(
      ollamaModel,
      capabilities.find((capability) => capability.id === 'ollama'),
    );
  const ready = providerReady && !modelMissing;
  const agentName = analysisProviderName(providerId, capabilities);
  const blocked = analysisBlockReason(providerId, capabilities, {
    checking,
    agentName,
    modelMissing,
  });
  const inspectorState = currentSession.inspectorState;
  const videoSelected = inspectorState?.formats[0] === PromptFormat.VIDEO;
  const automatic = visualTransportIsAutomatic(providerId);
  const analyze = () => {
    const state = currentSession.inspectorState;
    if (!state) return;
    void performAnalysis({
      ...state,
      count: state.promptCount,
      formats: state.formats as PromptFormat[],
      styles: state.styles as PromptStyle[],
    });
  };
  const analysisControls = (
    <div className="space-y-4">
      <AnalysisClientSelector
        value={providerId}
        disabled={isAnalyzing}
        // The choice belongs to this session. The default in Settings does not change.
        onChange={(value) => setSessionProvider(currentSession.id, value)}
      />
      {videoSelected && inspectorState && (
        <Suspense fallback={null}>
          <VideoFormatPicker
            value={inspectorState.video}
            onChange={(video) => updateInspectorState({ video })}
          />
        </Suspense>
      )}
      {automatic ? (
        <>
          <p
            role={blocked ? 'status' : undefined}
            className="text-sm leading-relaxed text-app-muted"
          >
            {blocked ? t(blocked.key, blocked.params) : t('promptWizard.analysis.view.ready')}
            {blocked && !checking && (
              <>
                {' '}
                <button
                  type="button"
                  className="text-app-accent underline underline-offset-2"
                  onClick={() => setSessionProvider(currentSession.id, 'manual')}
                >
                  {t('promptWizard.flow.reason.useManual')}
                </button>
              </>
            )}
          </p>
          <Button
            className="w-full"
            size="lg"
            onClick={analyze}
            disabled={!ready || isAnalyzing}
            isLoading={isAnalyzing}
            loadingText={t('promptWizard.analysis.view.analyzing')}
            icon={<IconSparkles className="h-4 w-4" />}
          >
            {currentSession.isAnalyzed
              ? t('promptWizard.analysis.view.analyzeAgain')
              : t('promptWizard.analysis.view.analyze')}
          </Button>
          {!providerReady && (
            <Button
              variant="secondary"
              className="w-full"
              isLoading={checking}
              onClick={() => checkAgents(true)}
            >
              {t('promptWizard.analysis.view.checkAgents')}
            </Button>
          )}
        </>
      ) : (
        <Suspense fallback={null}>
          <AnalysisExchangePanel />
        </Suspense>
      )}
      <Button
        variant="ghost"
        className="w-full"
        onClick={toggleInspector}
        aria-pressed={isInspectorOpen}
      >
        {isInspectorOpen
          ? t('promptWizard.analysis.view.closeOptions')
          : t('promptWizard.analysis.view.openOptions')}
      </Button>
    </div>
  );

  // --- ESTADO 1: INGESTA ---
  if (!uploadedMedia) {
    return (
      <div className="relative flex h-full flex-1 flex-col overflow-hidden bg-app-surface animate-fade-in">
        <div className="wizard-content">
          <div className="flex w-full max-w-4xl flex-col">
            <div className="mb-4 flex items-center gap-3">
              <div className="wizard-action-icon">
                <IconCamera className="h-5 w-5 text-app-accent" />
              </div>
              <div>
                <h2 className="wizard-heading">{t('promptWizard.analysis.view.ingestTitle')}</h2>
                <p className="mt-1 text-sm text-app-muted">
                  {t('promptWizard.analysis.view.ingestBody')}
                </p>
              </div>
            </div>
            <div className="min-h-0 flex-1">
              <MediaUploader
                onUpload={handleMediaUpload}
                currentMedia={null}
                variant="fill"
                showPreview={false}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- ESTADO 2: PREPARACIÓN ---
  if (!currentSession.isAnalyzed) {
    return (
      <div className="h-full w-full flex-1 overflow-y-auto bg-app-surface p-5 sm:p-8">
        <div className="mx-auto flex min-h-full max-w-5xl flex-col gap-8 xl:flex-row xl:items-start">
          <figure className="min-w-0 flex-1">
            <figcaption className="mb-4 text-sm font-medium text-app-text">
              {t('promptWizard.analysis.view.referenceCaption')}
            </figcaption>
            <div className="flex min-h-48 items-center justify-center studio-well wizard-card p-3 sm:min-h-80">
              <SessionImage
                src={uploadedMedia.previewUrl}
                className="h-full max-h-[46vh] w-full object-contain"
                alt={t('promptWizard.analysis.view.referenceAlt')}
              />
            </div>
            <p className="mt-3 truncate text-xs text-app-muted">
              {t('promptWizard.analysis.view.savedLine', { name: currentSession.name })}
            </p>
          </figure>
          <div className="w-full space-y-5 xl:w-80 xl:shrink-0">
            <div>
              <h2 className="text-xl font-semibold text-app-text">
                {t('promptWizard.analysis.view.prepTitle')}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-app-muted">
                {t('promptWizard.analysis.view.prepBody')}
              </p>
            </div>
            {analysisControls}
            <p className="border-t border-app-line pt-4 text-xs leading-relaxed text-app-muted">
              {t('promptWizard.analysis.view.prepFooter')}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // --- ESTADO 3: WORKSTATION (Doble Panel Seamless) ---
  const showTechnicalReport = currentSession.inspectorState?.generateTechnicalReport ?? true;

  return (
    <div className="flex-1 flex min-h-0 flex-col xl:flex-row bg-app-surface w-full h-full overflow-hidden relative animate-fade-in">
      {/* PANEL IZQUIERDO: REPORTE (Seamless Border) */}
      {showTechnicalReport && (
        <div
          id={reportId}
          style={{ '--wizard-report-width': `${reportSize}px` } as React.CSSProperties}
          className="w-full max-h-[40dvh] xl:max-h-none xl:w-[var(--wizard-report-width)] flex-shrink-0 flex flex-col bg-app-surface border-r border-app-line overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-app-line bg-app-surface backdrop-blur-md flex items-center gap-3">
            <IconTerminal className="w-4 h-4 text-app-muted" />
            <h3 className="text-xs font-black text-app-muted uppercase tracking-[0.2em]">
              {t('promptWizard.analysis.view.reportTitle')}
            </h3>
          </div>
          <div className="flex-1 overflow-y-auto custom-scrollbar p-6">
            {/* The box has the image's exact size, so the layer maps 0–1000 directly. */}
            <figure className="mb-6 flex justify-center xl:sticky xl:-top-6 xl:z-10 xl:-mx-6 xl:-mt-6 xl:border-b xl:border-app-line xl:bg-app-surface xl:px-6 xl:pt-6 xl:pb-4">
              <div className="relative inline-block overflow-hidden rounded-xl border border-app-line bg-app-inset">
                <SessionImage
                  src={uploadedMedia.previewUrl}
                  className="block max-h-[40vh] w-auto max-w-full"
                  alt={t('promptWizard.analysis.view.analyzedAlt')}
                />
                <ReferenceOverlay session={currentSession} />
              </div>
            </figure>
            <Suspense
              fallback={<ReportFallback label={t('promptWizard.analysis.view.reportTitle')} />}
            >
              <TechnicalSheet session={currentSession} />
              <AnalysisReport
                content={currentSession.technicalAnalysis || ''}
                visualAnalysis={currentSession.visualAnalysis}
                sceneComposition={currentSession.sceneComposition}
              />
              <ElementsSection session={currentSession} />
            </Suspense>
            <details className="mt-5 border-t border-app-line pt-4">
              <summary className="mb-4 cursor-pointer text-sm text-app-text">
                {t('promptWizard.analysis.view.reanalyze')}
              </summary>
              {analysisControls}
            </details>
          </div>
        </div>
      )}
      {showTechnicalReport && (
        <div className="hidden xl:flex">
          <WorkbenchSplitHandle
            label={t('promptWizard.analysis.view.reportResize')}
            controls={reportId}
            size={reportSize}
            minSize={REPORT_MIN_WIDTH}
            maxSize={REPORT_MAX_WIDTH}
            defaultSize={REPORT_DEFAULT_WIDTH}
            onResize={setReportWidth}
          />
        </div>
      )}

      {/* PANEL DERECHO: GENERACIONES */}
      <div className="flex-1 flex min-h-0 flex-col min-w-0 bg-app-surface">
        <div className="px-4 py-4 sm:px-8 border-b border-app-line bg-app-surface backdrop-blur-md flex flex-wrap gap-3 justify-between items-center sticky top-0 z-20">
          <div className="flex items-center gap-4">
            <IconSparkles className="w-4 h-4 text-app-accent" />
            <h3 className="text-xs font-black text-app-text uppercase tracking-[0.2em]">
              {t('promptWizard.analysis.view.promptsTitle')}
            </h3>
            <span className="text-xs font-mono text-app-muted bg-app-surface px-2 rounded-sm">
              {results.length}
            </span>
          </div>
          <div className="flex gap-4">
            <div className="flex bg-app-surface p-1 rounded-xl">
              <button
                onClick={() => setResultsLayout('grid')}
                type="button"
                aria-label={t('promptWizard.analysis.view.gridLayout')}
                aria-pressed={resultsLayout === 'grid'}
                className={`p-2 rounded-lg ${resultsLayout === 'grid' ? 'bg-app-surface text-app-text' : 'text-app-muted hover:text-app-text'}`}
              >
                <IconGrid className="w-4 h-4" />
              </button>
              <button
                onClick={() => setResultsLayout('list')}
                type="button"
                aria-label={t('promptWizard.analysis.view.listLayout')}
                aria-pressed={resultsLayout === 'list'}
                className={`p-2 rounded-lg ${resultsLayout === 'list' ? 'bg-app-surface text-app-text' : 'text-app-muted hover:text-app-text'}`}
              >
                <IconList className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-8">
          <p className="mb-5 text-sm text-app-muted">
            {t('promptWizard.analysis.view.promptsHint')}
          </p>
          {!showTechnicalReport && (
            <details className="mb-5">
              <summary className="mb-4 cursor-pointer text-sm text-app-text">
                {t('promptWizard.analysis.view.reanalyze')}
              </summary>
              {analysisControls}
            </details>
          )}
          <div
            className={`grid gap-8 ${resultsLayout === 'grid' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}
          >
            {results.map((p) => {
              // Video results use the same card: it opens on its Video tab.
              return (
                <ImageGeneratorCard
                  key={p.id}
                  prompt={p}
                  originalMedia={uploadedMedia}
                  onUpdate={updatePrompt}
                  onDelete={deletePrompt}
                  onToggleSelect={toggleSelect}
                  onToggleFavorite={toggleFavorite}
                  layout={resultsLayout === 'list' ? 'horizontal' : 'vertical'}
                />
              );
            })}
          </div>
          <div className="h-40" />
        </div>
      </div>
    </div>
  );
};

export const ImageAnalysisView: React.FC<ImageAnalysisViewProps> = (props) => (
  <>
    <AnalysisErrorBanner />
    <ImageAnalysisContent {...props} />
    <NewSessionConfirm />
  </>
);
