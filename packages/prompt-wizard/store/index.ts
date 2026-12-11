import { sessionImageKey, useWorkspaceStore } from './workspaceStore';
import { useUIStore, type AnalysisAttempt } from './uiStore';
import { useSettingsStore } from './settingsStore';
import { useAnalysisStore } from './analysisStore';
import { useCallback } from 'react';
import { StudioApiError } from '../../../services/studio-api/http';
import { analysisDeadlines } from '../domain/analysis/limits';
import {
  claudeAnalysisModel,
  getProviderCapabilities,
  noteProviderAuthentication,
  ollamaModelFor,
  providerReadyForAnalysis,
  selectedAnalysisProviderId,
} from '../domain/analysis/providers';
import { executeVisualAnalysis } from '../services/visualAnalysisClient';
import {
  PromptFormat,
  SessionMode,
  SessionUpdate,
  UploadedMedia,
  type InspectorState,
  type PromptStyle,
} from '../types';
import { navigateWizard, readWizardNavigation } from './navigation';
import { runViewTransition } from '../utils/viewTransition';
import { applyAnalysisResult } from '../domain/analysis/applyResult';
import { measureImage } from '../lib/measure/measure';
import { logger } from '../lib/logger';
import { ensureBase64Data } from '../utils/imageUtils';
import { addToastToStore } from '../../../contexts/toastStore';
import { t } from '../../../lib/i18n';
import { analysisProviderName } from './providerName';
import { describeAnalysisError, timeoutErrorInfo } from './analysisError';
import type { AnalysisProviderId } from '../domain/analysis/providers';

/**
 * The agent for a session: the one chosen inside it (`session.analysisProviderId`, kept
 * across reloads), else the default from Settings. Choosing in a session never writes Settings.
 */
export function useSessionProviderId(sessionId?: string | null): AnalysisProviderId {
  const pending = useUIStore((state) =>
    sessionId ? state.sessionProviders[sessionId] : undefined,
  );
  const chosen = useWorkspaceStore((state) =>
    sessionId
      ? state.workspaces.flatMap((w) => w.sessions).find((s) => s.id === sessionId)
          ?.analysisProviderId
      : undefined,
  );
  const fallback = useSettingsStore((state) => state.globalSettings.analysisProviderId);
  return pending ?? selectedAnalysisProviderId(chosen ?? fallback);
}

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
  // Once saved, the session holds the stored media (by its catalog id); measure that one.
  const stored = useWorkspaceStore
    .getState()
    .workspaces.flatMap((w) => w.sessions)
    .find((s) => s.id === sessionId)?.media;
  const target = stored ?? media;
  if (!target || measuring.has(sessionId)) return;
  measuring.add(sessionId);
  try {
    const base64 = await ensureBase64Data(target);
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    const measured = await measureImage(new Blob([bytes], { type: target.mimeType }));
    await useWorkspaceStore
      .getState()
      .setSessionMeasured(sessionId, measured, sessionImageKey(target) ?? target.previewUrl);
  } catch (error) {
    logger.warn('[PromptWizard] Image measure failed:', error);
  } finally {
    measuring.delete(sessionId);
  }
}

const currentSessionOf = (workspace: ReturnType<typeof useWorkspaceStore.getState>) =>
  workspace.workspaces
    .find((w) => w.id === workspace.activeWorkspaceId)
    ?.sessions.find((s) => s.id === workspace.currentSessionId) ?? null;

const sessionById = (workspace: ReturnType<typeof useWorkspaceStore.getState>, id: string) =>
  workspace.workspaces.flatMap((w) => w.sessions).find((s) => s.id === id && !s.isDeleted) ?? null;

/** The analysis request a session's saved options ask for. */
export const analysisParamsFor = (state: InspectorState) => ({
  ...state,
  count: state.promptCount,
  formats: state.formats as PromptFormat[],
  styles: state.styles as PromptStyle[],
});

/**
 * Runs one analysis of the session on screen, or of `targetSessionId` (a batch analyzes sessions
 * in the background). It reads the stores when it is called, so a view can call it without
 * subscribing to them.
 */
export async function performAnalysis(
  params: any,
  attempt?: AnalysisAttempt,
  targetSessionId?: string,
): Promise<void> {
  const workspace = useWorkspaceStore.getState();
  const ui = useUIStore.getState();
  const settings = useSettingsStore.getState();
  const analysis = useAnalysisStore.getState();
  const providerCapabilities = getProviderCapabilities();
  const currentSession = targetSessionId
    ? sessionById(workspace, targetSessionId)
    : currentSessionOf(workspace);
  if (!currentSession?.media)
    return ui.addToast(t('promptWizard.analysis.toast.needImage'), 'info');
  const providerId =
    ui.sessionProviders[currentSession.id] ??
    selectedAnalysisProviderId(
      currentSession.analysisProviderId ?? settings.globalSettings.analysisProviderId,
    );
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
  // While the local engine waits for the GPU, the person can start it now beside what holds it.
  // The new attempt replaces this one, so this request's wait ends with it.
  if (providerId === 'local-model' && !attempt?.withoutWaiting)
    analysis.setSkipWait(
      () => void performAnalysis(params, { ...attempt, withoutWaiting: true }, sessionId),
    );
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
    // The call names the image by id; the server reads it and sends the agent a
    // copy of at most 1568 px. Its `starting` event says what was sent, for the log.
    analysis.setLoadingProgress(15);
    analysis.setMetrics((previous) => ({
      ...previous,
      status: t('promptWizard.analysis.status.working'),
      currentStep: t('promptWizard.analysis.step.waiting', { agent: agentName }),
    }));
    const knownFormats = new Set<string>(Object.values(PromptFormat));
    const formats = (Array.isArray(params.formats) ? params.formats : []).filter((format: string) =>
      knownFormats.has(format),
    );
    const claudeModel = claudeAnalysisModel(settings.globalSettings);
    const claudeSettings =
      providerId === 'claude-code'
        ? {
            ...(claudeModel ? { model: claudeModel } : {}),
            ...(attempt?.effort
              ? { effort: attempt.effort }
              : settings.globalSettings.claudeEffort
                ? { effort: settings.globalSettings.claudeEffort }
                : {}),
          }
        : {};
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
        ...(attempt?.withoutWaiting ? { withoutWaiting: true as const } : {}),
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
      signal,
    );
    if (!analysis.isAnalysisCurrent(signal)) return;
    if (providerId !== 'ollama') noteProviderAuthentication(providerId, 'succeeded');
    analysis.finishAnalysis('completed', signal);
    // The report is the page now, so Options fold away. The header button reopens them.
    ui.setIsInspectorOpen(false);
    const activeWorkspace = useWorkspaceStore.getState().activeWorkspaceId;
    const stillViewing = readWizardNavigation().session === sessionId;
    if (stillViewing) {
      ui.addToast(t('promptWizard.analysis.toast.done'), 'success');
    } else {
      addToastToStore(t('promptWizard.analysis.toast.done'), 'success', 9000, {
        label: t('promptWizard.analysis.toast.openBreakdown'),
        run: () => {
          const targetProject =
            useWorkspaceStore
              .getState()
              .workspaces.find((w) => w.sessions.some((s) => s.id === sessionId))?.id ??
            activeWorkspace;
          if (window.location.hash !== '#prompt-wizard') window.location.hash = '#prompt-wizard';
          navigateWizard({
            project: targetProject,
            session: sessionId,
            view: SessionMode.ANALYZER,
          });
        },
      });
    }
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
      fail(describeAnalysisError(error, agentName), Math.round((Date.now() - startedAt) / 1000));
    ui.setIsInspectorOpen(true);
  } finally {
    clearTimeout(timeoutId);
  }
}

/** Opens a new session with the image. The analyzed session stays as it is. */
export async function createSessionWithMedia(media: UploadedMedia): Promise<void> {
  const workspace = useWorkspaceStore.getState();
  const ui = useUIStore.getState();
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
}

export async function handleMediaUpload(media: UploadedMedia): Promise<void> {
  const workspace = useWorkspaceStore.getState();
  const currentSession = currentSessionOf(workspace);
  if (!currentSession) return;

  // A session with a report is not changed by surprise. The view asks first.
  if (currentSession.isAnalyzed) {
    useUIStore.getState().setPendingMedia(media);
    return;
  }

  const updated = {
    ...currentSession,
    media,
    measured: undefined,
    name: media.name.split('.')[0],
    updatedAt: Date.now(),
  };
  void workspace.handleUpdateSession(updated).then(() => measureSessionImage(updated.id, media));
}

export const useAppStore = () => {
  const workspace = useWorkspaceStore();
  const ui = useUIStore();
  const settings = useSettingsStore();
  const analysis = useAnalysisStore();

  const currentSession = currentSessionOf(workspace);

  const activeWorkspace =
    workspace.workspaces.find((w) => w.id === workspace.activeWorkspaceId) || null;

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
      return workspace.handleUpdateSession(sessionOrUpdater);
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
