import { create } from 'zustand';
import type { AnalysisLogEntry, AnalysisMetrics } from '../types';

export type AnalysisOutcome = 'completed' | 'cancelled' | 'timed_out' | 'failed';

interface AnalysisState {
  isAnalyzing: boolean;
  loadingProgress: number;
  analysisLogs: AnalysisLogEntry[];
  metrics: AnalysisMetrics;
  abortController: AbortController | null;
  progressInterval: ReturnType<typeof setInterval> | null;
  startTime: number;
  startAnalysis: () => AbortSignal;
  stopAnalysis: () => void;
  finishAnalysis: (outcome: AnalysisOutcome, signal?: AbortSignal) => void;
  isAnalysisCurrent: (signal: AbortSignal) => boolean;
  setLoadingProgress: (progress: number | ((prev: number) => number)) => void;
  setAnalysisLogs: (
    logs: AnalysisLogEntry[] | ((prev: AnalysisLogEntry[]) => AnalysisLogEntry[]),
  ) => void;
  setMetrics: (metrics: AnalysisMetrics | ((prev: AnalysisMetrics) => AnalysisMetrics)) => void;
}

const labels: Record<AnalysisOutcome, { status: string; currentStep: string }> = {
  completed: { status: 'Completado', currentStep: 'Guardado localmente' },
  cancelled: { status: 'Cancelado', currentStep: 'Cancelado por el usuario' },
  timed_out: { status: 'Tiempo agotado', currentStep: 'El cliente no respondió a tiempo' },
  failed: { status: 'Error', currentStep: 'No se completó el análisis' },
};

export const useAnalysisStore = create<AnalysisState>((set, get) => ({
  isAnalyzing: false,
  loadingProgress: 0,
  analysisLogs: [],
  metrics: { elapsedTime: 0, status: 'Listo', currentStep: 'Sin análisis activo' },
  abortController: null,
  progressInterval: null,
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
  isAnalysisCurrent: (signal) => get().abortController?.signal === signal && !signal.aborted,

  startAnalysis: () => {
    const previous = get();
    if (previous.progressInterval) clearInterval(previous.progressInterval);
    previous.abortController?.abort(
      new DOMException('Sustituido por un nuevo análisis.', 'AbortError'),
    );
    const abortController = new AbortController();
    const startTime = Date.now();
    set({
      isAnalyzing: true,
      loadingProgress: 5,
      startTime,
      abortController,
      analysisLogs: [
        {
          id: `start-${startTime}`,
          timestamp: startTime,
          subsystem: 'SISTEMA',
          level: 'info',
          message: 'Preparando la imagen y la solicitud de análisis.',
        },
      ],
      metrics: { elapsedTime: 0, status: 'Preparando', currentStep: 'Preparando la solicitud' },
    });
    // Only elapsed time is estimated. Report stages are updated by actual work.
    const interval = setInterval(() => {
      if (!get().isAnalysisCurrent(abortController.signal)) {
        clearInterval(interval);
        return;
      }
      set((state) => ({
        metrics: { ...state.metrics, elapsedTime: Math.round((Date.now() - startTime) / 1000) },
      }));
    }, 1000);
    set({ progressInterval: interval });
    return abortController.signal;
  },

  finishAnalysis: (outcome, signal) => {
    const state = get();
    // A cancelled or superseded request cannot finish a newer analysis.
    if (signal && state.abortController?.signal !== signal) return;
    if (!state.abortController) return;
    if (state.progressInterval) clearInterval(state.progressInterval);
    if (outcome !== 'completed') {
      state.abortController.abort(
        new DOMException(
          outcome === 'timed_out'
            ? 'El análisis superó el tiempo disponible.'
            : 'Análisis cancelado.',
          outcome === 'timed_out' ? 'TimeoutError' : 'AbortError',
        ),
      );
    }
    set({
      isAnalyzing: false,
      loadingProgress: outcome === 'completed' ? 100 : state.loadingProgress,
      progressInterval: null,
      abortController: null,
      metrics: {
        elapsedTime: Math.round((Date.now() - state.startTime) / 1000),
        ...labels[outcome],
      },
    });
  },
  stopAnalysis: () => get().finishAnalysis('cancelled'),
}));
