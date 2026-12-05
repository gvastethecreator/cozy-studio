import { create } from 'zustand';
import { SessionMode, UploadedMedia } from '../types';

interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

/** A failed analysis stays on screen until it is retried or dismissed. */
export interface AnalysisFailure {
  sessionId: string;
  message: string;
  /** The exact request, so Retry repeats it. */
  params: any;
}

interface UIState {
  analysisError: AnalysisFailure | null;
  /** A new image for a session that already has a report; waits for the person's answer. */
  pendingMedia: UploadedMedia | null;
  toasts: Toast[];
  viewMode: SessionMode;
  isInspectorOpen: boolean;
  isGlobalSyncing: boolean;
  isGeneratingAsset: boolean;

  setAnalysisError: (error: AnalysisFailure | null) => void;
  setPendingMedia: (media: UploadedMedia | null) => void;
  addToast: (message: string, type: 'success' | 'error' | 'info') => void;
  removeToast: (id: string) => void;
  setViewMode: (mode: SessionMode) => void;
  setIsInspectorOpen: (open: boolean) => void;
  toggleInspector: () => void;
  setIsGlobalSyncing: (syncing: boolean) => void;
  setGeneratingAsset: (generating: boolean) => void;
}

export const useUIStore = create<UIState>((set) => ({
  toasts: [],
  analysisError: null,
  pendingMedia: null,
  viewMode: SessionMode.SESSIONS,
  isInspectorOpen: false,
  isGlobalSyncing: false,
  isGeneratingAsset: false,

  setAnalysisError: (error) => set({ analysisError: error }),
  setPendingMedia: (media) => set({ pendingMedia: media }),

  addToast: (message, type) => {
    const id = Date.now().toString();
    set((state) => ({
      toasts: [...state.toasts, { id, message, type }].slice(-4),
    }));
    setTimeout(
      () => {
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }));
      },
      type === 'success' ? 3000 : 6000,
    );
  },

  removeToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),

  setViewMode: (mode) => set({ viewMode: mode }),
  setIsInspectorOpen: (open) => set({ isInspectorOpen: open }),
  toggleInspector: () => set((state) => ({ isInspectorOpen: !state.isInspectorOpen })),
  setIsGlobalSyncing: (syncing) => set({ isGlobalSyncing: syncing }),
  setGeneratingAsset: (generating) => set({ isGeneratingAsset: generating }),
}));
