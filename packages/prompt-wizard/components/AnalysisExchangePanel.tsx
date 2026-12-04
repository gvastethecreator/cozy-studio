import React, { useRef, useState } from 'react';
import { useAppStore } from '../contexts/AppContext';
import { useWorkspaceStore } from '../store/workspaceStore';
import { MediaType, type PromptFormat, type PromptStyle } from '../types';
import type { AnalysisImageMimeType } from '../domain/analysis/contracts';
import {
  createAnalysisExchange,
  analysisExchangeFiles,
  analysisExchangeInstructions,
  createExchangeZip,
  imageDigest,
  importAnalysisExchangeReport,
} from '../domain/analysis/exchange';
import { buildVisualAnalysisRequest, getExpectedPromptCount } from '../services/ai/analysisRequest';
import { selectedAnalysisProviderId } from '../domain/analysis/providers';
import { ensureBase64Data } from '../utils/imageUtils';
import { Button } from './ui/Button';

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function AnalysisExchangePanel() {
  const { currentSession, globalSettings, addToast } = useAppStore();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  if (!currentSession?.media || currentSession.media.type !== MediaType.IMAGE) return null;
  const providerId = selectedAnalysisProviderId(globalSettings.analysisProviderId);
  const snapshot = currentSession;
  const exchange = snapshot.manualAnalysis;
  const run = async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      addToast(
        error instanceof Error ? error.message : 'No se pudo completar el intercambio.',
        'error',
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const prepare = async () => {
    const state = snapshot.inspectorState;
    if (!state || !snapshot.media)
      throw new Error('Configura la sesión antes de preparar el paquete.');
    const base64 = await ensureBase64Data(snapshot.media);
    const expectedPromptCount = getExpectedPromptCount({
      count: state.promptCount,
      selectedVariants: state.selectedVariants,
      generateGeneralPrompts: state.generateGeneralPrompts,
    });
    const options = {
      providerId,
      image: { mimeType: snapshot.media.mimeType as AnalysisImageMimeType, base64 },
      aspectRatio: snapshot.media.aspectRatio,
      preset: state.preset,
      customInstructions: state.customInstructions,
      count: state.promptCount,
      formats: state.formats as PromptFormat[],
      styles: state.styles as PromptStyle[],
      detailLevel: state.detailLevel,
      enableHighFidelity: globalSettings.enableHighFidelity,
      selectedVariants: state.selectedVariants,
      generateTechnicalReport: state.generateTechnicalReport,
      generateGeneralPrompts: state.generateGeneralPrompts,
    };
    const request = buildVisualAnalysisRequest(options);
    const prepared = await createAnalysisExchange(snapshot.id, request, {
      providerId,
      preset: state.preset,
      formats: options.formats,
      styles: options.styles,
      detailLevel: state.detailLevel,
      generateTechnicalReport: state.generateTechnicalReport,
      generateGeneralPrompts: state.generateGeneralPrompts,
      expectedPromptCount,
    });
    const files = await analysisExchangeFiles(prepared, base64);
    await useWorkspaceStore.getState().updateSessionById(snapshot.id, (session) => {
      if (
        session.media?.data !== snapshot.media?.data ||
        session.media?.previewUrl !== snapshot.media?.previewUrl
      )
        throw new Error('La imagen cambió. Prepara el paquete de nuevo.');
      return { ...session, manualAnalysis: prepared, updatedAt: Date.now() };
    });
    download(createExchangeZip(files), `prompt-wizard-${prepared.requestId}.zip`);
    addToast('Paquete preparado. Adjunta la imagen e instrucciones en tu cliente.', 'success');
  };
  const importReport = async (file: File) => {
    if (!exchange || !snapshot.media)
      throw new Error('Prepara un paquete antes de importar su respuesta.');
    if (file.size > 2 * 1024 * 1024) throw new Error('El informe excede 2 MiB.');
    const digest = await imageDigest(await ensureBase64Data(snapshot.media));
    const result = importAnalysisExchangeReport(await file.text(), exchange, digest);
    await useWorkspaceStore.getState().updateSessionById(exchange.sessionId, (session) => {
      if (
        session.manualAnalysis?.requestId !== exchange.requestId ||
        session.manualAnalysis.status !== 'prepared' ||
        session.media?.data !== snapshot.media?.data ||
        session.media?.previewUrl !== snapshot.media?.previewUrl
      ) {
        throw new Error('La sesión o la solicitud cambió mientras se importaba.');
      }
      return {
        ...session,
        name: result.sessionTitle,
        technicalAnalysis: result.technicalAnalysis ?? session.technicalAnalysis,
        thinkingProcess: undefined,
        visualAnalysis: result.visualAnalysis,
        spatialData: result.spatialData,
        sceneComposition: result.sceneComposition,
        results: [...session.results, ...result.results],
        detectedTags: Array.from(
          new Set([...(session.detectedTags ?? []), ...result.detectedTags]),
        ),
        analysisProvenance: result.provenance,
        isAnalyzed: true,
        updatedAt: Date.now(),
        manualAnalysis: { ...exchange, status: 'imported', importedAt: Date.now() },
      };
    });
    addToast('Informe validado e incorporado a la sesión original.', 'success');
  };
  return (
    <section
      aria-label="Intercambio de análisis"
      className="space-y-3 rounded-xl border border-app-line bg-app-surface p-4"
    >
      <h3 className="text-sm font-semibold text-app-text">Analizar en tu cliente</h3>
      <p className="text-xs leading-relaxed text-app-muted">
        Abre el ZIP y adjunta la imagen junto con <code>INSTRUCTIONS.txt</code> en tu cliente.
        Después importa el <code>report.json</code> completo.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => void run(prepare)}
        >
          {exchange ? 'Preparar nuevo paquete' : 'Exportar paquete'}
        </Button>
        {exchange?.status === 'prepared' && (
          <>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await navigator.clipboard.writeText(analysisExchangeInstructions(exchange));
                  addToast('Instrucciones copiadas. Adjunta también la imagen.', 'success');
                })
              }
            >
              Copiar instrucciones
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              Importar informe JSON
            </Button>
          </>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Importar informe visual JSON"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void run(() => importReport(file));
        }}
      />
      {exchange && (
        <p role="status" className="text-xs leading-relaxed text-app-muted">
          {exchange.status === 'prepared'
            ? `Esperando informe de ${exchange.providerId}. Cada paquete tiene un identificador propio; preparar otro reemplaza la solicitud pendiente.`
            : 'Informe importado y guardado localmente.'}
        </p>
      )}
    </section>
  );
}
