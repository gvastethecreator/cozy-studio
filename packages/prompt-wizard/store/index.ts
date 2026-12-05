import { useWorkspaceStore } from './workspaceStore';
import { useUIStore, type AnalysisAttempt } from './uiStore';
import { useSettingsStore } from './settingsStore';
import { useAnalysisStore } from './analysisStore';
import { useCallback, useSyncExternalStore } from 'react';
import { StudioApiError } from '../../../services/studio-api/http';
import { analysisDeadlines } from '../domain/analysis/limits';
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
import { applyAnalysisResult } from '../domain/analysis/applyResult';
import { measureImage } from '../lib/measure/measure';
import { logger } from '../lib/logger';
import { ensureBase64Data } from '../utils/imageUtils';
import { t } from '../../../lib/i18n';
import { analysisProviderName } from './providerName';
import { createAnalysisImageCopy } from './analysisImage';
import { describeAnalysisError, timeoutErrorInfo } from './analysisError';
import type { AnalysisProviderId } from '../domain/analysis/providers';

/**
 * The agent for a session: the one chosen inside it, else the default from Settings.
 * Choosing in a session never writes Settings.
 */
export function useSessionProviderId(sessionId?: string | null): AnalysisProviderId {
  const chosen = useUIStore((state) => (sessionId ? state.sessionProviders[sessionId] : undefined));
  const saved = useSettingsStore((state) => state.globalSettings.analysisProviderId);
  return chosen ?? selectedAnalysisProviderId(saved);
}

const formatBytes = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.round(bytes / 1024)} KB`;

const measuring = new Set<string>();

/**
 * Measure the session image in the browser and store `session.measured`. Runs when an image
 * is loaded or changed, and once for older sessions that have none. A failed measure only leaves
 * the sheet with estimates; it never blocks the session.
 */
export async function measureSessionImage(
  sessionId: string,
  media: UploadedMedia | undefined,
): Promise<void> {
  if (!media?.data || measuring.has(sessionId)) return;
  measuring.add(sessionId);
  try {
    const base64 = await ensureBase64Data(media);
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const measured = await measureImage(new Blob([bytes], { type: media.mimeType }));
    await useWorkspaceStore.getState().setSessionMeasured(sessionId, measured, media.data);
  } catch (error) {
    logger.warn('[PromptWizard] Image measure failed:', error);
  } finally {
    measuring.delete(sessionId);
  }
}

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
    async (params: any, attempt?: AnalysisAttempt) => {
      if (!currentSession?.media)
        return ui.addToast(t('promptWizard.analysis.toast.needImage'), 'info');
      const providerId =
        ui.sessionProviders[currentSession.id] ??
        selectedAnalysisProviderId(settings.globalSettings.analysisProviderId);
      if (!providerReadyForAnalysis(providerId, providerCapabilities)) {
        return ui.addToast(t('promptWizard.analysis.toast.agentNotReady'), 'info');
      }
      const model =
        providerId === 'ollama'
          ? ollamaModelFor(
              settings.globalSettings.ollamaModel,
              providerCapabilities.find((item) => item.id === 'ollama'),
            )
          : undefined;
      if (providerId === 'ollama' && !model)
        return ui.addToast(t('promptWizard.analysis.toast.modelMissing'), 'info');

      // Capture the destination before any await. Switching sessions is allowed.
      const sessionId = currentSession.id;
      const agentName = analysisProviderName(providerId, providerCapabilities);
      const fail = (info: ReturnType<typeof describeAnalysisError>, elapsedSeconds: number) =>
        ui.setAnalysisError({
          sessionId,
          providerId,
          message: info.message,
          ...(info.detail ? { detail: info.detail } : {}),
          ...(info.code ? { code: info.code } : {}),
          ...(info.timedOut ? { timedOut: true } : {}),
          elapsedSeconds,
          ...(attempt ? { attempt } : {}),
          params,
        });
      ui.setAnalysisError(null);
      ui.setIsInspectorOpen(false);
      const deadlineMs = analysisDeadlines(providerId, attempt?.timeoutMs).clientMs;
      const signal = analysis.startAnalysis(sessionId, agentName, deadlineMs);
      const startedAt = Date.now();

      // The deadline of this agent (limits.ts), plus the route's margin. "More time" raises it.
      const timeoutId = setTimeout(() => {
        if (!analysis.isAnalysisCurrent(signal)) return;
        analysis.finishAnalysis('timed_out', signal);
        fail(timeoutErrorInfo(agentName), Math.round((Date.now() - startedAt) / 1000));
      }, deadlineMs);

      try {
        const { analyzeMediaContent } = await import('../services/ai/analysis');
        const execute = executeVisualAnalysis;
        // The agent gets a copy of at most 1568 px. The stored image is not touched.
        const copy = await createAnalysisImageCopy(currentSession.media);
        if (!analysis.isAnalysisCurrent(signal)) return;
        analysis.setAnalysisLogs((logs) => [
          ...logs,
          {
            id: `image-${Date.now()}`,
            timestamp: Date.now(),
            subsystem: 'SISTEMA',
            level: 'info',
            message: t('promptWizard.flow.log.image', {
              sent: formatBytes(copy.sentBytes),
              original: formatBytes(copy.originalBytes),
              size: copy.width && copy.height ? `${copy.width}×${copy.height} px · ` : '',
            }),
          },
        ]);
        analysis.setLoadingProgress(15);
        analysis.setMetrics((previous) => ({
          ...previous,
          status: t('promptWizard.analysis.status.working'),
          currentStep: t('promptWizard.analysis.step.waiting', { agent: agentName }),
        }));
        const knownFormats = new Set<string>(Object.values(PromptFormat));
        const formats = (Array.isArray(params.formats) ? params.formats : []).filter(
          (format: string) => knownFormats.has(format),
        );
        const claudeSettings =
          providerId === 'claude-code'
            ? {
                ...(settings.globalSettings.claudeModel
                  ? { model: settings.globalSettings.claudeModel }
                  : {}),
                ...(attempt?.effort
                  ? { effort: attempt.effort }
                  : settings.globalSettings.claudeEffort
                    ? { effort: settings.globalSettings.claudeEffort }
                    : {}),
              }
            : {};
        const result = await analyzeMediaContent(
          copy.media,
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
          {
            providerId,
            execute,
            sessionId,
            ...(model ? { model } : {}),
            ...claudeSettings,
            ...(attempt?.timeoutMs ? { timeoutMs: attempt.timeoutMs } : {}),
          },
          params.video,
        );

        if (!analysis.isAnalysisCurrent(signal)) return;
        analysis.setLoadingProgress(95);
        analysis.setMetrics((previous) => ({
          ...previous,
          status: t('promptWizard.analysis.status.saving'),
          currentStep: t('promptWizard.analysis.step.saving'),
        }));
        await workspace.updateSessionById(
          sessionId,
          (prevSess) => ({
            ...applyAnalysisResult(prevSess, result),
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
        // The report is the page now, so Options fold away. The header button reopens them.
        ui.setIsInspectorOpen(false);
        ui.addToast(t('promptWizard.analysis.toast.done'), 'success');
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
          fail(
            describeAnalysisError(error, agentName),
            Math.round((Date.now() - startedAt) / 1000),
          );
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

  /** Opens a new session with the image. The analyzed session stays as it is. */
  const createSessionWithMedia = useCallback(
    async (media: UploadedMedia) => {
      const { project } = readWizardNavigation();
      const newId = await workspace.createNewSession();
      if (!newId) return;
      await workspace.updateSessionById(newId, (session) => ({
        ...session,
        media,
        name: media.name.split('.')[0],
        updatedAt: Date.now(),
      }));
      void measureSessionImage(newId, media);
      if (readWizardNavigation().project === project) {
        runViewTransition(() =>
          navigateWizard({ project, session: newId, view: SessionMode.ANALYZER }),
        );
      }
      ui.addToast(t('promptWizard.analysis.newSession.created'), 'success');
    },
    [workspace, ui],
  );

  const handleMediaUpload = useCallback(
    async (media: UploadedMedia) => {
      if (!currentSession) return;

      // A session with a report is not changed by surprise. The view asks first.
      if (currentSession.isAnalyzed) {
        ui.setPendingMedia(media);
        return;
      }

      const updated = {
        ...currentSession,
        media,
        measured: undefined,
        name: media.name.split('.')[0],
        updatedAt: Date.now(),
      };
      void workspace
        .handleUpdateSession(updated, false)
        .then(() => measureSessionImage(updated.id, media));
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
    createSessionWithMedia,
    createWorkspace,
    createNewSession,
    startQuickAnalysis,
    updateSession,
  };
};
