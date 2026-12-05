import React, { useEffect } from 'react';
import { IconSparkles, IconList, IconGrid, IconTerminal, IconCamera } from './Icons';
import { AnalysisReport } from './AnalysisReport';
import { ElementsSection } from './ElementsSection';
import { ImageOverlayLayers } from './ImageOverlayLayers';
import { TechnicalSheet } from './TechnicalSheet';
import { measureSessionImage } from '../store';
import { ImageGeneratorCard } from './ImageGeneratorCard';
import { PromptArchiveCard } from './PromptArchiveCard';
import { useAppStore } from '../contexts/AppContext';
import { MediaUploader } from './MediaUploader';
import { AnalysisClientSelector, useProviderCapabilities } from './AnalysisClientsSettings';
import { AnalysisExchangePanel } from './AnalysisExchangePanel';
import {
  providerReadyForAnalysis,
  ollamaModelFor,
  loadProviderCapabilities,
  visualTransportIsAutomatic,
  selectedAnalysisProviderId,
} from '../domain/analysis/providers';
import { inspectVisualClients } from '../services/visualAnalysisClient';
import { Button } from './ui/Button';
import type { PromptFormat, PromptStyle } from '../types';
import { isVideoGenerationPrompt } from '../domain/analysis/promptPresentation';

interface ImageAnalysisViewProps {
  resultsLayout: 'grid' | 'list';
  setResultsLayout: (layout: 'grid' | 'list') => void;
  onViewImage: (url: string, id: string) => void;
}

export const ImageAnalysisView: React.FC<ImageAnalysisViewProps> = ({
  resultsLayout,
  setResultsLayout,
  onViewImage,
}) => {
  const {
    currentSession,
    updateSession,
    isAnalyzing,
    performAnalysis,
    handleMediaUpload,
    globalSettings,
    updateGlobalSettings,
    toggleInspector,
    isInspectorOpen,
  } = useAppStore();
  const capabilities = useProviderCapabilities();
  const needsMeasure = !!currentSession?.media && !currentSession.measured;

  // Older sessions have no measure yet. Measure once when they are opened.
  useEffect(() => {
    if (needsMeasure && currentSession)
      void measureSessionImage(currentSession.id, currentSession.media);
  }, [needsMeasure, currentSession?.id]);

  if (!currentSession) return null;

  const results = currentSession.results;
  const uploadedMedia = currentSession.media || null;
  const providerId = selectedAnalysisProviderId(globalSettings.analysisProviderId);
  const providerReady = providerReadyForAnalysis(providerId, capabilities);
  const modelMissing =
    providerId === 'ollama' &&
    providerReady &&
    !ollamaModelFor(
      globalSettings.ollamaModel,
      capabilities.find((capability) => capability.id === 'ollama'),
    );
  const ready = providerReady && !modelMissing;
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
        onChange={(value) => updateGlobalSettings({ analysisProviderId: value })}
      />
      {automatic ? (
        <>
          <p className="text-sm leading-relaxed text-app-muted">
            {modelMissing
              ? 'Selecciona un modelo local para analizar.'
              : ready
                ? 'El agente recibirá esta imagen y las instrucciones de análisis. El informe se guardará en este proyecto.'
                : 'Comprueba que el agente admita imágenes y que su sesión esté lista.'}
          </p>
          <Button
            className="w-full"
            size="lg"
            onClick={analyze}
            disabled={!ready || isAnalyzing}
            isLoading={isAnalyzing}
            loadingText="Analizando…"
            icon={<IconSparkles className="h-4 w-4" />}
          >
            {currentSession.isAnalyzed ? 'Analizar de nuevo' : 'Analizar imagen'}
          </Button>
          {!providerReady && (
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => void loadProviderCapabilities(() => inspectVisualClients())}
            >
              Comprobar agentes
            </Button>
          )}
        </>
      ) : (
        <AnalysisExchangePanel />
      )}
      <Button
        variant="ghost"
        className="w-full"
        onClick={toggleInspector}
        aria-pressed={isInspectorOpen}
      >
        {isInspectorOpen ? 'Cerrar opciones de análisis' : 'Ajustar informe y prompts'}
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
                <h2 className="wizard-heading">Analizar una imagen</h2>
                <p className="mt-1 text-sm text-app-muted">
                  Sube una referencia, elige un agente y crea prompts para generar en Cozy Studio.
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
        <div className="mx-auto flex min-h-full max-w-5xl flex-col justify-center gap-8 xl:flex-row xl:items-center">
          <figure className="min-w-0 flex-1">
            <figcaption className="mb-4 text-sm font-medium text-app-text">
              Imagen de referencia
            </figcaption>
            <div className="flex min-h-48 items-center justify-center studio-well wizard-card p-3 sm:min-h-80">
              <img
                src={uploadedMedia.previewUrl}
                className="h-full max-h-[46vh] w-full object-contain"
                alt="Referencia para analizar"
              />
            </div>
            <p className="mt-3 truncate text-xs text-app-muted">
              {currentSession.name} · Imagen guardada en la biblioteca local
            </p>
          </figure>
          <div className="w-full space-y-5 xl:w-80 xl:shrink-0">
            <div>
              <h2 className="text-xl font-semibold text-app-text">Crear informe y prompts</h2>
              <p className="mt-2 text-sm leading-relaxed text-app-muted">
                Elige el agente que usará tu sesión. Puedes ajustar el formato y los detalles antes
                de empezar.
              </p>
            </div>
            {analysisControls}
            <p className="border-t border-app-line pt-4 text-xs leading-relaxed text-app-muted">
              Después podrás editar los prompts y enviar la referencia a Cozy Studio desde cada
              resultado.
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
        <div className="w-full max-h-[40dvh] xl:max-h-none xl:w-[340px] flex-shrink-0 flex flex-col bg-app-surface border-r border-app-line overflow-hidden">
          <div className="px-6 py-4 border-b border-app-line bg-app-surface backdrop-blur-md flex items-center gap-3">
            <IconTerminal className="w-4 h-4 text-app-muted" />
            <h3 className="text-xs font-black text-app-muted uppercase tracking-[0.2em]">
              Informe Técnico
            </h3>
          </div>
          <div className="flex-1 overflow-y-auto custom-scrollbar p-6">
            {/* The box has the image's exact size, so the layer maps 0–1000 directly. */}
            <figure className="mb-6 flex justify-center">
              <div className="relative inline-block overflow-hidden rounded-xl border border-app-line bg-app-inset">
                <img
                  src={uploadedMedia.previewUrl}
                  className="block max-h-[40vh] w-auto max-w-full"
                  alt="Referencia analizada"
                />
                <ImageOverlayLayers session={currentSession} />
              </div>
            </figure>
            <TechnicalSheet session={currentSession} />
            <AnalysisReport
              content={currentSession.technicalAnalysis || ''}
              visualAnalysis={currentSession.visualAnalysis}
              sceneComposition={currentSession.sceneComposition}
            />
            <ElementsSection session={currentSession} />
            <details className="mt-5 border-t border-app-line pt-4">
              <summary className="mb-4 cursor-pointer text-sm text-app-text">
                Volver a analizar
              </summary>
              {analysisControls}
            </details>
          </div>
        </div>
      )}

      {/* PANEL DERECHO: GENERACIONES */}
      <div className="flex-1 flex min-h-0 flex-col min-w-0 bg-app-surface">
        <div className="px-4 py-4 sm:px-8 border-b border-app-line bg-app-surface backdrop-blur-md flex flex-wrap gap-3 justify-between items-center sticky top-0 z-20">
          <div className="flex items-center gap-4">
            <IconSparkles className="w-4 h-4 text-app-accent" />
            <h3 className="text-xs font-black text-app-text uppercase tracking-[0.2em]">
              Prompts para generar
            </h3>
            <span className="text-xs font-mono text-app-muted bg-app-surface px-2 rounded-sm">
              {results.length}
            </span>
          </div>
          <div className="flex gap-4">
            <div className="flex bg-app-surface p-1 rounded-xl">
              <button
                onClick={() => setResultsLayout('grid')}
                className={`p-2 rounded-lg ${resultsLayout === 'grid' ? 'bg-app-surface text-app-text' : 'text-app-muted hover:text-app-text'}`}
              >
                <IconGrid className="w-4 h-4" />
              </button>
              <button
                onClick={() => setResultsLayout('list')}
                className={`p-2 rounded-lg ${resultsLayout === 'list' ? 'bg-app-surface text-app-text' : 'text-app-muted hover:text-app-text'}`}
              >
                <IconList className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-8">
          <p className="mb-5 text-sm text-app-muted">
            3. Revisa un prompt y abre Cozy Studio en su tarjeta para generar con tu referencia.
          </p>
          {!showTechnicalReport && (
            <details className="mb-5">
              <summary className="mb-4 cursor-pointer text-sm text-app-text">
                Volver a analizar
              </summary>
              {analysisControls}
            </details>
          )}
          <div
            className={`grid gap-8 ${resultsLayout === 'grid' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}
          >
            {results.map((p) => {
              const isVideo = isVideoGenerationPrompt(p);

              if (isVideo) {
                return (
                  <PromptArchiveCard
                    key={p.id}
                    title={p.title}
                    content={p.content}
                    badge="Video guardado"
                    generatedVideo={p.generatedVideo}
                  />
                );
              }

              return (
                <ImageGeneratorCard
                  key={p.id}
                  prompt={p}
                  originalMedia={uploadedMedia}
                  onViewImage={(url) => onViewImage(url, p.id)}
                  onUpdate={(id, content, target, expectedContent) =>
                    updateSession((prev) => ({
                      ...prev,
                      results: prev.results.map((r) => {
                        if (r.id !== id) return r;
                        const current =
                          target === 't2i'
                            ? r.contentT2I || r.content || ''
                            : r.contentI2I || r.content || '';
                        if (current !== expectedContent)
                          throw new Error('El prompt cambió en otra ventana o agente.');
                        return target === 't2i'
                          ? { ...r, content, contentT2I: content }
                          : { ...r, contentI2I: content };
                      }),
                    }))
                  }
                  onDelete={(id) =>
                    updateSession((prev) => ({
                      ...prev,
                      results: prev.results.filter((r) => r.id !== id),
                    }))
                  }
                  onToggleSelect={(id) =>
                    updateSession((prev) => ({
                      ...prev,
                      results: prev.results.map((r) =>
                        r.id === id ? { ...r, isSelected: !r.isSelected } : r,
                      ),
                    }))
                  }
                  onToggleFavorite={(id) =>
                    updateSession((prev) => ({
                      ...prev,
                      results: prev.results.map((r) =>
                        r.id === id ? { ...r, isFavorite: !r.isFavorite } : r,
                      ),
                    }))
                  }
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
