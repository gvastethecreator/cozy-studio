import { addToastToStore } from '../../../contexts/toastStore';
import { t } from '../../../lib/i18n';
import {
  getProviderCapabilities,
  loadProviderCapabilities,
  providerReadyForAnalysis,
  selectedAnalysisProviderId,
} from '../domain/analysis/providers';
import { inspectVisualClients } from '../services/visualAnalysisClient';
import { useAnalysisStore } from './analysisStore';
import { analysisParamsFor, measureSessionImage, performAnalysis } from './index';
import { startAnalysisWithCatalogImage } from './intake';
import { useSettingsStore } from './settingsStore';
import { useUIStore } from './uiStore';
import { useWorkspaceStore } from './workspaceStore';

/** One batch from the Library analyzes at most this many images. */
export const MAX_ANALYSIS_BATCH = 20;

/** Sessions waiting for their analysis, in order. Only one analysis runs at a time. */
let queue: string[] = [];
let draining = false;

const findSession = (id: string) =>
  useWorkspaceStore
    .getState()
    .workspaces.flatMap((workspace) => workspace.sessions)
    .find((session) => session.id === id && !session.isDeleted);

/** Resolves once no analysis is running (the server runs one at a time). */
const waitForIdle = () =>
  useAnalysisStore.getState().isAnalyzing
    ? new Promise<void>((resolve) => {
        const off = useAnalysisStore.subscribe((state) => {
          if (state.isAnalyzing) return;
          off();
          resolve();
        });
      })
    : Promise.resolve();

const stop = () => {
  const left = queue.length;
  queue = [];
  if (left > 0)
    addToastToStore(t('promptWizard.analysis.batch.stopped', { count: left }), 'info', 9000);
};

async function drain(): Promise<void> {
  if (draining) return;
  draining = true;
  try {
    while (queue.length > 0) {
      await waitForIdle();
      const sessionId = queue[0];
      const session = findSession(sessionId);
      if (!session?.media || session.isAnalyzed || !session.inspectorState) {
        queue.shift();
        continue;
      }
      if (getProviderCapabilities().length === 0)
        await loadProviderCapabilities(() => inspectVisualClients()).catch(() => undefined);
      const providerId =
        useUIStore.getState().sessionProviders[sessionId] ??
        selectedAnalysisProviderId(
          session.analysisProviderId ??
            useSettingsStore.getState().globalSettings.analysisProviderId,
        );
      if (!providerReadyForAnalysis(providerId)) {
        addToastToStore(t('promptWizard.analysis.toast.agentNotReady'), 'info', 9000);
        stop();
        return;
      }
      if (!session.measured) void measureSessionImage(sessionId, session.media);
      await performAnalysis(analysisParamsFor(session.inspectorState), undefined, sessionId);
      // A retry of the same session (such as Analyze without waiting) replaces the first call.
      if (useAnalysisStore.getState().analysisSessionId === sessionId) await waitForIdle();
      queue.shift();
      // Cancelled, failed or replaced by another analysis: the rest waits for the person.
      if (!findSession(sessionId)?.isAnalyzed) {
        stop();
        return;
      }
    }
  } finally {
    draining = false;
  }
}

/** Queues analyses of these sessions, one at a time, after any analysis that runs now. */
export function enqueueAnalysis(sessionIds: readonly string[]): void {
  const queued = new Set(queue);
  for (const id of sessionIds) {
    if (!queued.has(id)) {
      queued.add(id);
      queue.push(id);
    }
  }
  void drain();
}

/**
 * Opens a session for each Library image (at most `MAX_ANALYSIS_BATCH`), goes to the first
 * one and analyzes them one by one in the background. A finished analysis of a session not on
 * screen shows the "Open breakdown" toast.
 */
export async function analyzeCatalogImages(imageIds: readonly string[]): Promise<void> {
  const sessions: string[] = [];
  for (const imageId of [...new Set(imageIds)].slice(0, MAX_ANALYSIS_BATCH)) {
    try {
      const session = await startAnalysisWithCatalogImage(imageId, {
        navigate: sessions.length === 0,
        measure: false,
      });
      if (session) sessions.push(session);
    } catch (error) {
      addToastToStore(error instanceof Error ? error.message : String(error), 'error', 12000);
    }
  }
  enqueueAnalysis(sessions);
}
