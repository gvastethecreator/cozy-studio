import { create } from 'zustand';
import type {
  PromptWizardAnalysisPhase,
  PromptWizardAnalysisProgressEventPayload,
  PromptWizardEngineProgress,
} from '../../shared/src';
import { createStudioEventStream } from '../../../services/studioEventSource';
import { t } from '../../../lib/i18n';
import type { AnalysisLogEntry, AnalysisMetrics } from '../types';

export type AnalysisOutcome = 'completed' | 'cancelled' | 'timed_out' | 'failed';

/** What the agent is doing now. `preparing` is before the server's first progress event. */
export type AnalysisPhase = 'preparing' | PromptWizardAnalysisPhase;

export const formatBytes = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.round(bytes / 1024)} KB`;

/** The phase as a person reads it ("Thinking"). */
export const analysisPhaseLabel = (phase: AnalysisPhase, agent: string): string =>
  t(`promptWizard.flow.phase.${phase}`, { agent });

interface AnalysisState {
  isAnalyzing: boolean;
  /** The session being analyzed, and the agent's current phase. */
  analysisSessionId: string | null;
  phase: AnalysisPhase | null;
  /** The local engine's wait or load inside `starting`; null once the report is being written. */
  engine: PromptWizardEngineProgress | null;
  /** Retries the running local analysis without the GPU wait; null for other agents. */
  skipWait: (() => void) | null;
  setSkipWait: (skipWait: (() => void) | null) => void;
  /** The agent that runs this attempt, for the phase line. */
  agentName: string;
  /** How long the client waits for this attempt, in ms. */
  deadlineMs: number;
  /** What the agent receives, as the server read and shrank it; null until `starting`. */
  sentImage: PromptWizardAnalysisProgressEventPayload['image'] | null;
  loadingProgress: number;
  analysisLogs: AnalysisLogEntry[];
  metrics: AnalysisMetrics;
  abortController: AbortController | null;
  /** Closes the event stream lease of the running analysis. */
  progressStream: { close: () => void } | null;
  startTime: number;
  startAnalysis: (sessionId: string, agentName: string, deadlineMs: number) => AbortSignal;
  stopAnalysis: () => void;
  finishAnalysis: (outcome: AnalysisOutcome, signal?: AbortSignal) => void;
  isAnalysisCurrent: (signal: AbortSignal) => boolean;
  setLoadingProgress: (progress: number | ((prev: number) => number)) => void;
  setAnalysisLogs: (
    logs: AnalysisLogEntry[] | ((prev: AnalysisLogEntry[]) => AnalysisLogEntry[]),
  ) => void;
  setMetrics: (metrics: AnalysisMetrics | ((prev: AnalysisMetrics) => AnalysisMetrics)) => void;
}

const outcomeLabels = (outcome: AnalysisOutcome): { status: string; currentStep: string } => ({
  status: t(`promptWizard.flow.outcome.${outcome}.status`),
  currentStep: t(`promptWizard.flow.outcome.${outcome}.step`),
});

export const useAnalysisStore = create<AnalysisState>((set, get) => ({
  isAnalyzing: false,
  analysisSessionId: null,
  phase: null,
  engine: null,
  skipWait: null,
  agentName: '',
  deadlineMs: 0,
  sentImage: null,
  loadingProgress: 0,
  analysisLogs: [],
  metrics: {
    elapsedTime: 0,
    status: t('promptWizard.flow.idle.status'),
    currentStep: t('promptWizard.flow.idle.step'),
  },
  abortController: null,
  progressStream: null,
  startTime: 0,

  setLoadingProgress: (progress) =>
    set((state) => ({
      loadingProgress: typeof progress === 'function' ? progress(state.loadingProgress) : progress,
    })),
  setAnalysisLogs: (logs) =>
    set((state) => ({
      analysisLogs: typeof logs === 'function' ? logs(state.analysisLogs) : logs,
    })),
  setMetrics: (metrics) =>
    set((state) => ({
      metrics: typeof metrics === 'function' ? metrics(state.metrics) : metrics,
    })),
  setSkipWait: (skipWait) => set({ skipWait }),
  isAnalysisCurrent: (signal) => get().abortController?.signal === signal && !signal.aborted,

  startAnalysis: (sessionId, agentName, deadlineMs) => {
    const previous = get();
    previous.progressStream?.close();
    previous.abortController?.abort(
      new DOMException(t('promptWizard.flow.abort.replaced'), 'AbortError'),
    );
    const abortController = new AbortController();
    const startTime = Date.now();
    // The server reports the agent's phase on Cozy's event stream. Only this session's
    // events count, and only while this attempt is the current one.
    const progressStream = createStudioEventStream();
    progressStream.onPromptWizardAnalysisProgress?.((event) => {
      if (event.sessionId !== sessionId || !get().isAnalysisCurrent(abortController.signal)) return;
      // The local engine's wait and load: one line that changes, not a new phase.
      if (event.engine) {
        if (get().engine !== event.engine) set({ engine: event.engine, phase: event.phase });
        return;
      }
      if (get().phase === event.phase) return;
      const image = event.image;
      set((state) => ({
        phase: event.phase,
        ...(image ? { sentImage: image } : {}),
        ...(event.phase === 'starting' ? {} : { engine: null, skipWait: null }),
        analysisLogs: [
          ...state.analysisLogs,
          // What the agent receives, as the server read and shrank it.
          ...(image
            ? [
                {
                  id: `image-${Date.now()}`,
                  timestamp: Date.now(),
                  subsystem: 'SISTEMA' as const,
                  level: 'info' as const,
                  message: t('promptWizard.flow.log.image', {
                    sent: formatBytes(image.sentBytes),
                    original: formatBytes(image.originalBytes),
                    size: image.width && image.height ? `${image.width}×${image.height} px · ` : '',
                  }),
                },
              ]
            : []),
          {
            id: `phase-${event.phase}-${Date.now()}`,
            timestamp: Date.now(),
            subsystem: 'ANÁLISIS',
            level: 'info',
            message: t('promptWizard.flow.log.phase', {
              phase: analysisPhaseLabel(event.phase, state.agentName),
              seconds: Math.round(event.elapsedMs / 1000),
            }),
          },
        ],
      }));
    });
    set({
      isAnalyzing: true,
      analysisSessionId: sessionId,
      phase: 'preparing',
      engine: null,
      skipWait: null,
      agentName,
      deadlineMs,
      sentImage: null,
      loadingProgress: 5,
      startTime,
      abortController,
      progressStream,
      analysisLogs: [
        {
          id: `start-${startTime}`,
          timestamp: startTime,
          subsystem: 'SISTEMA',
          level: 'info',
          message: t('promptWizard.flow.log.start'),
        },
      ],
      metrics: {
        elapsedTime: 0,
        status: t('promptWizard.flow.start.status'),
        currentStep: t('promptWizard.flow.start.step'),
      },
    });
    // The clock is drawn by `ElapsedClock` from `startTime`: the store does not tick every second.
    return abortController.signal;
  },

  finishAnalysis: (outcome, signal) => {
    const state = get();
    // A cancelled or superseded request cannot finish a newer analysis.
    if (signal && state.abortController?.signal !== signal) return;
    if (!state.abortController) return;
    state.progressStream?.close();
    if (outcome !== 'completed') {
      state.abortController.abort(
        new DOMException(
          outcome === 'timed_out'
            ? t('promptWizard.flow.abort.timedOut')
            : t('promptWizard.flow.abort.cancelled'),
          outcome === 'timed_out' ? 'TimeoutError' : 'AbortError',
        ),
      );
    }
    set({
      isAnalyzing: false,
      analysisSessionId: null,
      phase: null,
      engine: null,
      skipWait: null,
      loadingProgress: outcome === 'completed' ? 100 : state.loadingProgress,
      progressStream: null,
      abortController: null,
      metrics: {
        elapsedTime: Math.round((Date.now() - state.startTime) / 1000),
        ...outcomeLabels(outcome),
      },
    });
  },
  stopAnalysis: () => get().finishAnalysis('cancelled'),
}));
