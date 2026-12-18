import React, { Suspense, lazy, memo, useCallback, useEffect, useMemo, useState } from 'react';
import { IconCamera, IconGrid, IconList, IconSparkles, IconX as IconCancel } from './Icons';
import { SessionImage } from './SessionImage';
import { WizardMascot } from './chat/WizardMascot';
import { ImageOverlayLayers, type OverlayLayerKey } from './ImageOverlayLayers';
import {
  analysisParamsFor,
  handleMediaUpload,
  measureSessionImage,
  performAnalysis,
  useSessionProviderId,
} from '../store';
import { useCurrentSession } from '../store/currentSession';
import { analysisPhaseLabel, formatBytes, useAnalysisStore } from '../store/analysisStore';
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
import { buildMeasuredImageMaps, type PixelMapsResult } from '../lib/measure/maps';
import { ElapsedClock } from './ElapsedClock';
import { Button } from './ui/Button';
import { formatPercent, useT } from '../../../lib/i18n';
import { EmptyState } from '../../../components/EmptyState';
import { AnalysisErrorBanner, NewSessionConfirm } from './AnalysisFlowNotices';
import { PromptFormat } from '../types';

const VideoFormatPicker = lazy(() =>
  import('./VideoFormatPicker').then((module) => ({ default: module.VideoFormatPicker })),
);
const AnalysisExchangePanel = lazy(() =>
  import('./AnalysisExchangePanel').then((module) => ({ default: module.AnalysisExchangePanel })),
);
const BreakdownBoard = lazy(() =>
  import('./report/BreakdownBoard').then((module) => ({ default: module.BreakdownBoard })),
);
const ElementsSection = lazy(() =>
  import('./ElementsSection').then((module) => ({ default: module.ElementsSection })),
);
const CompareWithReference = lazy(() =>
  import('./CompareWithReference').then((module) => ({ default: module.CompareWithReference })),
);

const ReferenceOverlay = memo(ImageOverlayLayers);

type ReportTab = 'breakdown' | 'prompts' | 'pieces' | 'compare' | 'chat';

const WizardChatPanel = lazy(() =>
  import('./chat/WizardChatPanel').then((loaded) => ({ default: loaded.WizardChatPanel })),
);
/** Page requests count down, so they never meet the dock's (`chatPanelState` counts up). */
let pageChatNonce = 0;
type BitmapMode = 'none' | 'notan3' | 'notan5' | 'edges' | 'palette';

/** The phases an analysis really reports (`AnalysisPhase`), in order. */
const LIVE_STEPS = ['preparing', 'starting', 'thinking', 'writing'] as const;

/** 102 s → 1:42. */
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.max(0, Math.round(seconds) % 60)).padStart(2, '0')}`;

/** Sessions measured before `facts` existed are measured again once per page load. */
const remeasured = new Set<string>();

interface ImageAnalysisViewProps {
  resultsLayout: 'grid' | 'list';
  setResultsLayout: (layout: 'grid' | 'list') => void;
}

const ReportFallback = ({ label }: { label: string }) => (
  <div role="status" aria-label={label} className="h-32 animate-pulse rounded-xl bg-app-inset" />
);

let lastAgentCheck = 0;
const AGENT_CHECK_REUSE_MS = 60_000;

const ImageAnalysisContent: React.FC<ImageAnalysisViewProps> = ({
  resultsLayout,
  setResultsLayout,
}) => {
  const currentSession = useCurrentSession();
  const updateSession = useWorkspaceStore((state) => state.handleUpdateSession);
  const updateInspectorState = useWorkspaceStore((state) => state.updateInspectorState);
  const isAnalyzing = useAnalysisStore((state) => state.isAnalyzing);
  const analysisSessionId = useAnalysisStore((state) => state.analysisSessionId);
  const analysisPhase = useAnalysisStore((state) => state.phase);
  const analysisEngine = useAnalysisStore((state) => state.engine);
  const skipWait = useAnalysisStore((state) => state.skipWait);
  const analysisAgentName = useAnalysisStore((state) => state.agentName);
  const analysisDeadlineMs = useAnalysisStore((state) => state.deadlineMs);
  const sentImage = useAnalysisStore((state) => state.sentImage);
  const stopAnalysis = useAnalysisStore((state) => state.stopAnalysis);
  const ollamaModel = useSettingsStore((state) => state.globalSettings.ollamaModel);
  const setSessionProvider = useUIStore((state) => state.setSessionProvider);
  const toggleInspector = useUIStore((state) => state.toggleInspector);
  const isInspectorOpen = useUIStore((state) => state.isInspectorOpen);
  const { t } = useT();
  const capabilities = useProviderCapabilities();
  const providerId = useSessionProviderId(currentSession?.id);
  const [checking, setChecking] = useState(false);

  const [activeTab, setActiveTab] = useState<ReportTab>('breakdown');
  // The chat beside the report starts with the session's image as its chip.
  const chatImageId = currentSession?.media?.catalogImageId;
  const chatRequest = useMemo(
    () => ({ context: { imageIds: chatImageId ? [chatImageId] : [] }, nonce: --pageChatNonce }),
    [chatImageId],
  );
  const [promptFilter, setPromptFilter] = useState<'all' | 't2i' | 'i2i' | 'video'>('all');
  const [overlayLayers, setOverlayLayers] = useState<Record<OverlayLayerKey, boolean>>({
    thirds: false,
    golden: false,
    diagonals: false,
    cross: false,
    focal: false,
    guides: false,
    weight: false,
    boxes: false,
  });
  const [bitmapMode, setBitmapMode] = useState<BitmapMode>('none');
  const [highlightedHex, setHighlightedHex] = useState<string | null>(null);
  const [maps, setMaps] = useState<PixelMapsResult | null>(null);

  const sessionId = currentSession?.id;
  const previewUrl = currentSession?.media?.previewUrl;
  // A session measured before `facts` existed lacks them; the browser measure adds them.
  const needsMeasure =
    !!currentSession?.media &&
    (!currentSession.measured ||
      (!currentSession.measured.facts && !remeasured.has(currentSession.id)));

  useEffect(() => {
    if (needsMeasure && currentSession) {
      if (currentSession.measured) remeasured.add(currentSession.id);
      void measureSessionImage(currentSession.id, currentSession.media);
    }
  }, [needsMeasure, currentSession]);

  useEffect(() => {
    let active = true;
    setMaps(null);
    setBitmapMode('none');
    setHighlightedHex(null);
    if (!previewUrl) return undefined;
    void buildMeasuredImageMaps(previewUrl)
      .then((res) => {
        if (active) setMaps(res);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [previewUrl, sessionId]);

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

  const heroBitmapUrl = useMemo(() => {
    if (!maps || bitmapMode === 'none') return null;
    if (bitmapMode === 'notan3') return maps.notan3Url;
    if (bitmapMode === 'notan5') return maps.notan5Url;
    if (bitmapMode === 'edges') return maps.edgesUrl;
    if (bitmapMode === 'palette' && highlightedHex) return maps.highlightColorUrl(highlightedHex);
    return null;
  }, [bitmapMode, highlightedHex, maps]);

  if (!currentSession) return null;

  const isAnalyzingThis = isAnalyzing && analysisSessionId === currentSession.id;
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
    void performAnalysis(analysisParamsFor(state));
  };
  const analysisControls = (
    <div className="space-y-4">
      <AnalysisClientSelector
        value={providerId}
        disabled={isAnalyzing}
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
          {/* While the check runs, the agent selector and the Check button already say so. */}
          {!(blocked && checking) && (
            <p
              role={blocked ? 'status' : undefined}
              className="text-sm leading-relaxed text-app-muted"
            >
              {blocked ? t(blocked.key, blocked.params) : t('promptWizard.analysis.view.ready')}
              {blocked && (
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
          )}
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
        </>
      ) : (
        <Suspense fallback={null}>
          <AnalysisExchangePanel />
        </Suspense>
      )}
      {/* One primary action; the rest are compact secondary actions on one row. */}
      <div className="flex flex-wrap items-center gap-2">
        {automatic && !providerReady && (
          <Button
            variant="secondary"
            size="sm"
            isLoading={checking}
            onClick={() => checkAgents(true)}
          >
            {t('promptWizard.analysis.view.checkAgents')}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={toggleInspector} aria-pressed={isInspectorOpen}>
          {isInspectorOpen
            ? t('promptWizard.analysis.view.closeOptions')
            : t('promptWizard.analysis.view.openOptions')}
        </Button>
      </div>
    </div>
  );

  // --- STATE 1: INGESTA ---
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

  // --- STATE 2: PREPARATION (not yet analyzed and not currently analyzing this session) ---
  if (!currentSession.isAnalyzed && !isAnalyzingThis) {
    return (
      <div className="h-full w-full flex-1 overflow-y-auto bg-app-surface p-5 sm:p-8">
        <div className="mx-auto flex min-h-full max-w-6xl flex-col gap-8 xl:flex-row xl:items-start">
          <figure className="min-w-0 flex-1 space-y-3">
            <figcaption className="text-sm font-medium text-app-text">
              {t('promptWizard.analysis.view.referenceCaption')}
            </figcaption>
            <div className="flex min-h-48 items-center justify-center studio-well wizard-card p-3 sm:min-h-80">
              <SessionImage
                src={uploadedMedia.previewUrl}
                className="h-full max-h-[52vh] w-full object-contain"
                alt={t('promptWizard.analysis.view.referenceAlt')}
              />
            </div>
            {currentSession.measured?.palette.length ? (
              <div className="flex items-center gap-1.5">
                {currentSession.measured.palette.slice(0, 8).map((item) => (
                  <span
                    key={item.hex}
                    title={`${item.hex} (${formatPercent(item.area_pct, { maximumFractionDigits: 1 })})`}
                    className="h-4 flex-1 rounded border border-app-line"
                    style={{ backgroundColor: item.hex }}
                  />
                ))}
              </div>
            ) : null}
            <p className="truncate text-xs text-app-muted">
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

  // --- STATE 3: VISUAL REPORT BOARD (Sticky Hero + Breakdown / Prompts / Pieces / Compare) ---
  const filteredResults =
    promptFilter === 'all'
      ? results
      : results.filter((item) =>
          promptFilter === 't2i'
            ? Boolean(item.contentT2I || item.content)
            : promptFilter === 'i2i'
              ? Boolean(item.contentI2I)
              : Boolean(item.contentVideo),
        );

  const comparable = results.filter((item) => item.cozyGenerations?.at(-1)?.catalogImageIds.length);

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-app-surface lg:flex-row">
      {/* LEFT STICKY HERO: narrower on a tablet so the board keeps room, wider on a large screen
          so the picture uses the height it has. */}
      <aside className="flex w-full shrink-0 flex-col gap-3 border-b border-app-line bg-app-surface p-4 lg:w-[30%] lg:min-w-[260px] lg:max-w-[660px] lg:border-b-0 lg:border-r lg:overflow-y-auto xl:w-[40%] xl:min-w-[340px] min-[2400px]:max-w-[960px] custom-scrollbar">
        <div className="relative flex items-center justify-center overflow-hidden rounded-xl border border-app-line bg-app-inset">
          <div className="relative inline-block max-w-full">
            <SessionImage
              src={uploadedMedia.previewUrl}
              className="block max-h-[52vh] w-auto max-w-full lg:max-h-[calc(100vh-18rem)]"
              alt={t('promptWizard.analysis.view.analyzedAlt')}
            />
            <ReferenceOverlay
              session={currentSession}
              layers={overlayLayers}
              onLayersChange={setOverlayLayers}
              bitmapUrl={heroBitmapUrl}
            />
            {isAnalyzingThis && <div className="wizard-scan-line" aria-hidden="true" />}
          </div>
        </div>

        {/* Hero interactive bitmap & composition controls */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(
            [
              ['none', t('promptWizard.report.original')],
              ['notan3', t('promptWizard.report.notan3')],
              ['notan5', t('promptWizard.report.notan5')],
              ['edges', t('promptWizard.report.jump.edges')],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => {
                setBitmapMode(mode);
                setHighlightedHex(null);
              }}
              aria-pressed={bitmapMode === mode}
              className={`rounded border px-2 py-1 text-[11px] ${
                bitmapMode === mode
                  ? 'border-transparent bg-accent-tint text-app-text'
                  : 'border-app-line bg-app-inset text-app-muted hover:text-app-text'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Palette strip under hero: click swatch to highlight pixels */}
        {currentSession.measured?.palette.length ? (
          <div className="flex items-center gap-1">
            {currentSession.measured.palette.slice(0, 8).map((swatch) => {
              const active = bitmapMode === 'palette' && highlightedHex === swatch.hex;
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  onClick={() => {
                    if (active) {
                      setBitmapMode('none');
                      setHighlightedHex(null);
                    } else {
                      setBitmapMode('palette');
                      setHighlightedHex(swatch.hex);
                    }
                  }}
                  title={t('promptWizard.report.highlight', {
                    hex: swatch.hex,
                    percent: swatch.area_pct,
                  })}
                  aria-pressed={active}
                  className={`h-5 flex-1 rounded border transition-transform ${
                    active
                      ? 'scale-105 border-white ring-2 ring-[color:var(--wb-accent)]'
                      : 'border-app-line'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                />
              );
            })}
          </div>
        ) : null}

        {/* Live Step Rail shown inline during active analysis without blocking UI */}
        {isAnalyzingThis && (
          <div
            role="status"
            aria-live="polite"
            className="space-y-2 rounded-xl border border-[color:var(--wb-accent)]/40 bg-app-inset p-3 text-xs"
          >
            <div className="flex items-center gap-2">
              <WizardMascot
                size={96}
                state={
                  analysisEngine
                    ? 'waiting'
                    : analysisPhase === 'writing'
                      ? 'answering'
                      : 'thinking'
                }
              />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 font-semibold break-words text-app-text">
                    {analysisEngine
                      ? t(`promptWizard.flow.engine.${analysisEngine}`)
                      : analysisPhase
                        ? analysisPhaseLabel(analysisPhase, analysisAgentName)
                        : t('promptWizard.analysis.view.analyzing')}
                  </span>
                  <span className="text-app-muted">
                    <ElapsedClock />
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {LIVE_STEPS.map((step) => {
                    const currentIdx = analysisPhase
                      ? LIVE_STEPS.indexOf(analysisPhase as (typeof LIVE_STEPS)[number])
                      : 0;
                    const stepIdx = LIVE_STEPS.indexOf(step);
                    const done = stepIdx < currentIdx;
                    const active = stepIdx === currentIdx;
                    return (
                      <span
                        key={step}
                        className={`min-w-0 rounded px-1.5 py-0.5 text-xs break-words ${
                          active
                            ? 'bg-[color:var(--wb-accent)] text-primary-foreground font-semibold'
                            : done
                              ? 'bg-app-surface text-app-text'
                              : 'text-app-muted'
                        }`}
                      >
                        {analysisPhaseLabel(step, analysisAgentName)}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
            {sentImage && (
              <div className="text-xs text-app-muted">
                {t('promptWizard.flow.log.image', {
                  sent: formatBytes(sentImage.sentBytes),
                  original: formatBytes(sentImage.originalBytes),
                  size:
                    sentImage.width && sentImage.height
                      ? `${sentImage.width}×${sentImage.height} px · `
                      : '',
                })}
              </div>
            )}
            {analysisDeadlineMs > 0 && (
              <div className="text-xs text-app-muted">
                {t('promptWizard.flow.overlay.limit', {
                  limit: clock(analysisDeadlineMs / 1000),
                })}
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={stopAnalysis}>
                <IconCancel className="size-3.5" /> {t('promptWizard.analysis.overlay.cancel')}
              </Button>
              {skipWait && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={skipWait}
                  title={t('promptWizard.flow.engine.skipWaitHint')}
                >
                  {t('promptWizard.flow.engine.skipWait')}
                </Button>
              )}
            </div>
          </div>
        )}

        <details className="mt-auto border-t border-app-line pt-3">
          <summary className="cursor-pointer text-xs font-medium text-app-muted hover:text-app-text">
            {t('promptWizard.analysis.view.reanalyze')}
          </summary>
          <div className="mt-3">{analysisControls}</div>
        </details>
      </aside>

      {/* RIGHT CONTENT BOARD */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-app-surface">
        <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-app-line bg-app-surface px-4 py-2.5 sm:px-6">
          <div
            role="tablist"
            aria-label={t('promptWizard.report.navigation')}
            className="wizard-scroll-fade flex max-w-full items-center gap-1 overflow-x-auto"
          >
            {(
              [
                ['breakdown', t('promptWizard.report.breakdown')],
                ['prompts', t('promptWizard.report.promptCount', { count: results.length })],
                [
                  'pieces',
                  t('promptWizard.report.pieceCount', {
                    count: currentSession.elements?.length ?? 0,
                  }),
                ],
                ['compare', t('promptWizard.report.compare')],
                ['chat', t('promptWizard.chat.title')],
              ] as const
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={activeTab === tabId}
                onClick={() => setActiveTab(tabId)}
                className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === tabId
                    ? 'bg-[color:var(--wb-segment-selected)] text-app-text'
                    : 'text-app-muted hover:text-app-text'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === 'prompts' && (
            <div className="flex items-center gap-2">
              <div className="flex rounded-lg border border-app-line bg-app-inset p-0.5 text-xs">
                {(['all', 't2i', 'i2i', 'video'] as const).map((filter) => (
                  <button
                    key={filter}
                    type="button"
                    aria-pressed={promptFilter === filter}
                    onClick={() => setPromptFilter(filter)}
                    data-tooltip={
                      filter === 't2i' || filter === 'i2i'
                        ? t(`promptWizard.report.filter.${filter}Hint`)
                        : undefined
                    }
                    className={`rounded px-2 py-1 text-[11px] uppercase ${
                      promptFilter === filter ? 'bg-app-surface text-app-text' : 'text-app-muted'
                    }`}
                  >
                    {t(`promptWizard.report.filter.${filter}`)}
                  </button>
                ))}
              </div>
              <div className="flex rounded-lg border border-app-line bg-app-inset p-0.5">
                <button
                  onClick={() => setResultsLayout('grid')}
                  type="button"
                  aria-label={t('promptWizard.analysis.view.gridLayout')}
                  aria-pressed={resultsLayout === 'grid'}
                  className={`rounded p-1.5 ${resultsLayout === 'grid' ? 'bg-app-surface text-app-text' : 'text-app-muted'}`}
                >
                  <IconGrid className="size-3.5" />
                </button>
                <button
                  onClick={() => setResultsLayout('list')}
                  type="button"
                  aria-label={t('promptWizard.analysis.view.listLayout')}
                  aria-pressed={resultsLayout === 'list'}
                  className={`rounded p-1.5 ${resultsLayout === 'list' ? 'bg-app-surface text-app-text' : 'text-app-muted'}`}
                >
                  <IconList className="size-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 custom-scrollbar">
          {activeTab === 'breakdown' && (
            <Suspense
              fallback={<ReportFallback label={t('promptWizard.report.loadingBreakdown')} />}
            >
              <BreakdownBoard
                key={currentSession.id}
                session={currentSession}
                maps={maps}
                activeBitmapMode={bitmapMode}
                onSelectBitmapMode={(mode, hex) => {
                  setBitmapMode(mode);
                  if (hex) setHighlightedHex(hex);
                  else if (mode !== 'palette') setHighlightedHex(null);
                }}
                activeOverlayLayers={overlayLayers}
                onToggleOverlayLayer={(key) =>
                  setOverlayLayers((prev) => ({
                    ...prev,
                    [key]: !prev[key as OverlayLayerKey],
                  }))
                }
                onJumpToTab={(tab) => setActiveTab(tab)}
              />
            </Suspense>
          )}

          {activeTab === 'prompts' && (
            <div className="space-y-4">
              {/* Cards fill the board in columns of a readable width; a list keeps one. */}
              <div
                className={`grid gap-6 ${
                  resultsLayout === 'grid'
                    ? 'grid-cols-[repeat(auto-fill,minmax(min(520px,100%),1fr))]'
                    : 'max-w-[1100px] grid-cols-1'
                }`}
              >
                {filteredResults.map((p) => (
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
                ))}
              </div>
            </div>
          )}

          {activeTab === 'pieces' && (
            <Suspense fallback={<ReportFallback label={t('promptWizard.report.loadingPieces')} />}>
              <ElementsSection session={currentSession} />
            </Suspense>
          )}

          {activeTab === 'compare' && (
            <Suspense
              fallback={<ReportFallback label={t('promptWizard.report.loadingComparison')} />}
            >
              {/* Only prompts with a generated result can be compared; without any, one empty state
                  says so instead of a disabled card per prompt. */}
              {comparable.length ? (
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                  {comparable.map((prompt) => (
                    <CompareWithReference
                      key={prompt.id}
                      prompt={prompt}
                      promptText={prompt.contentT2I || prompt.content || prompt.contentI2I || ''}
                    />
                  ))}
                </div>
              ) : (
                <EmptyState
                  size="compact"
                  icon={<IconSparkles />}
                  title={t('promptWizard.compare.emptyTitle')}
                  info={t('promptWizard.compare.intro')}
                  actions={[
                    {
                      label: t('promptWizard.compare.emptyAction'),
                      variant: 'secondary',
                      onClick: () => setActiveTab('prompts'),
                    },
                  ]}
                />
              )}
            </Suspense>
          )}

          {activeTab === 'chat' && (
            <Suspense fallback={<ReportFallback label={t('promptWizard.chat.title')} />}>
              <WizardChatPanel
                request={chatRequest}
                className="h-[70vh] min-h-[420px] overflow-hidden rounded-xl border border-app-line"
              />
            </Suspense>
          )}
          <div className="h-32" />
        </div>
      </div>
    </div>
  );
};

export const ImageAnalysisView: React.FC<ImageAnalysisViewProps> = (props) => (
  <>
    <NewSessionConfirm />
    <AnalysisErrorBanner />
    <ImageAnalysisContent {...props} />
  </>
);
