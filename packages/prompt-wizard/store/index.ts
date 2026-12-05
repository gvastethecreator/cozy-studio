import { useWorkspaceStore } from './workspaceStore';
import { useUIStore } from './uiStore';
import { useSettingsStore } from './settingsStore';
import { useAnalysisStore } from './analysisStore';
import { useCallback, useSyncExternalStore } from 'react';
import { StudioApiError } from '../../../services/studio-api/http';
import {
  getProviderCapabilities,
  noteProviderAuthentication,
  ollamaModelFor,
  providerReadyForAnalysis,
  selectedAnalysisProviderId,
  subscribeProviderCapabilities,
} from '../domain/analysis/providers';
import { executeVisualAnalysis } from '../services/visualAnalysisClient';
import { PromptFormat, SessionMode, SessionUpdate, UploadedMedia } from '../types';
import { navigateWizard, readWizardNavigation } from './navigation';
import { runViewTransition } from '../utils/viewTransition';

export const useAppStore = () => {
  const workspace = useWorkspaceStore();
  const ui = useUIStore();
  const settings = useSettingsStore();
  const analysis = useAnalysisStore();
  const providerCapabilities = useSyncExternalStore(
    subscribeProviderCapabilities,
    getProviderCapabilities,
    getProviderCapabilities,
  );

  const currentSession =
    workspace.workspaces
      .find((w) => w.id === workspace.activeWorkspaceId)
      ?.sessions.find((s) => s.id === workspace.currentSessionId) || null;

  const activeWorkspace =
    workspace.workspaces.find((w) => w.id === workspace.activeWorkspaceId) || null;

  const performAnalysis = useCallback(
    async (params: any) => {
      if (!currentSession?.media) return ui.addToast('Primero carga un archivo.', 'info');
      const providerId = selectedAnalysisProviderId(settings.globalSettings.analysisProviderId);
      if (!providerReadyForAnalysis(providerId, providerCapabilities)) {
        return ui.addToast('Comprueba la disponibilidad y la sesión del agente elegido.', 'info');
      }
      const model =
        providerId === 'ollama'
          ? ollamaModelFor(
              settings.globalSettings.ollamaModel,
              providerCapabilities.find((item) => item.id === 'ollama'),
            )
          : undefined;
      if (providerId === 'ollama' && !model)
        return ui.addToast('Selecciona un modelo de visión local disponible.', 'info');

      // Capture the destination before any await. Switching sessions is allowed.
      const sessionId = currentSession.id;
      ui.setIsInspectorOpen(false);
      const signal = analysis.startAnalysis();

      // A local agent may need longer than a direct model request.
      const timeoutId = setTimeout(() => {
        if (!analysis.isAnalysisCurrent(signal)) return;
        analysis.finishAnalysis('timed_out', signal);
        ui.addToast('El análisis superó el tiempo disponible. Puedes volver a intentarlo.', 'info');
      }, 200000);

      try {
        const { analyzeMediaContent } = await import('../services/ai/analysis');
        const execute = executeVisualAnalysis;
        if (!analysis.isAnalysisCurrent(signal)) return;
        analysis.setLoadingProgress(15);
        analysis.setMetrics((previous) => ({
          ...previous,
          status: 'Procesando',
          currentStep: `Esperando respuesta de ${providerId}`,
        }));
        const knownFormats = new Set<string>(Object.values(PromptFormat));
        const formats = (Array.isArray(params.formats) ? params.formats : []).filter(
          (format: string) => knownFormats.has(format),
        );
        const result = await analyzeMediaContent(
          currentSession.media,
          params.preset,
          params.customInstructions,
          params.count,
          (formats.length ? formats : [PromptFormat.NATURAL]) as PromptFormat[],
          params.styles as any,
          params.detailLevel,
          currentSession.results,
          settings.globalSettings.enableHighFidelity,
          currentSession.technicalAnalysis,
          currentSession.visualAnalysis,
          signal,
          params.intent,
          params.selectedVariants,
          params.generateTechnicalReport,
          params.generateGeneralPrompts,
          { providerId, execute, ...(model ? { model } : {}) },
        );

        if (!analysis.isAnalysisCurrent(signal)) return;
        analysis.setLoadingProgress(95);
        analysis.setMetrics((previous) => ({
          ...previous,
          status: 'Guardando',
          currentStep: 'Guardando el informe validado',
        }));
        await workspace.updateSessionById(
          sessionId,
          (prevSess) => ({
            ...prevSess,
            name: result.sessionTitle || prevSess.name,
            technicalAnalysis: result.technicalAnalysis ?? prevSess.technicalAnalysis,
            thinkingProcess: undefined,
            visualAnalysis: result.visualAnalysis,
            sceneComposition: result.sceneComposition ?? prevSess.sceneComposition,
            analysisProvenance: result.provenance,
            results: [...prevSess.results, ...result.results],
            detectedTags: Array.from(
              new Set([...(prevSess.detectedTags || []), ...(result.detectedTags || [])]),
            ),
            spatialData: [...(prevSess.spatialData || []), ...(result.spatialData || [])],
            isAnalyzed: true,
            updatedAt: Date.now(),
            inspectorState: {
              ...prevSess.inspectorState,
              ...params,
              formats: formats.length ? formats : [PromptFormat.NATURAL],
              promptCount: params.count,
              includeSemanticTags: params.includeSemanticTags ?? true,
            },
          }),
          true,
          signal,
        );
        if (!analysis.isAnalysisCurrent(signal)) return;
        if (providerId !== 'ollama') noteProviderAuthentication(providerId, 'succeeded');
        analysis.finishAnalysis('completed', signal);
        ui.addToast('Análisis completado.', 'success');
      } catch (error) {
        if (signal.aborted || !analysis.isAnalysisCurrent(signal)) return;
        if (error instanceof StudioApiError && error.code === 'CLIENT_AUTH_REQUIRED') {
          noteProviderAuthentication(providerId, 'required');
        }
        if (error instanceof StudioApiError && error.code === 'CLIENT_AUTH_UNVERIFIED') {
          noteProviderAuthentication(providerId, 'not-checked');
        }
        const aborted = error instanceof Error && error.name === 'AbortError';
        analysis.finishAnalysis(aborted ? 'cancelled' : 'failed', signal);
        if (!aborted)
          ui.addToast(error instanceof Error ? error.message : 'Fallo en el análisis', 'error');
        ui.setIsInspectorOpen(true);
      } finally {
        clearTimeout(timeoutId);
      }
    },
    [
      currentSession,
      workspace.updateSessionById,
      analysis,
      ui,
      settings.globalSettings,
      providerCapabilities,
    ],
  );

  const handleMediaUpload = useCallback(
    async (media: UploadedMedia) => {
      if (!currentSession) return;

      if (currentSession.isAnalyzed) {
        ui.addToast('Sesión bloqueada. Creando nueva instancia...', 'info');

        const { project } = readWizardNavigation();
        const newId = await workspace.createNewSession();
        if (newId) {
          await workspace.updateSessionById(newId, (session) => ({
            ...session,
            media,
            name: media.name.split('.')[0],
            updatedAt: Date.now(),
          }));
          if (readWizardNavigation().project === project) {
            runViewTransition(() =>
              navigateWizard({ project, session: newId, view: SessionMode.ANALYZER }),
            );
          }
        }
        return;
      }

      const updated = {
        ...currentSession,
        media,
        name: media.name.split('.')[0],
        updatedAt: Date.now(),
      };
      void workspace.handleUpdateSession(updated, false);
    },
    [currentSession, workspace, ui],
  );

  const createWorkspace = useCallback(
    async (name?: string, desc?: string, color?: string) => {
      const id = await workspace.createWorkspace(name, desc, color);
      runViewTransition(() =>
        navigateWizard({ project: id, session: null, view: SessionMode.SESSIONS }),
      );
    },
    [workspace.createWorkspace],
  );

  const createNewSession = useCallback(async () => {
    const { project } = readWizardNavigation();
    const id = await workspace.createNewSession();
    if (id && readWizardNavigation().project === project) {
      runViewTransition(() => navigateWizard({ project, session: id, view: SessionMode.ANALYZER }));
    }
  }, [workspace.createNewSession]);

  const startQuickAnalysis = useCallback(async () => {
    await workspace.startQuickAnalysis();
    runViewTransition(() =>
      navigateWizard({ ...readWizardNavigation(), view: SessionMode.ANALYZER }),
    );
  }, [workspace.startQuickAnalysis]);

  const updateSession = useCallback(
    (sessionOrUpdater: SessionUpdate) => {
      return workspace.handleUpdateSession(sessionOrUpdater, true);
    },
    [workspace.handleUpdateSession],
  );

  return {
    ...workspace,
    ...ui,
    ...settings,
    ...analysis,
    currentSession,
    activeWorkspace,
    performAnalysis,
    handleMediaUpload,
    createWorkspace,
    createNewSession,
    startQuickAnalysis,
    updateSession,
  };
};
