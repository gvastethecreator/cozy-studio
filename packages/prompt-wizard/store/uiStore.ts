import { create } from 'zustand';
import { SessionMode } from '../types';

interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

interface UIState {
  toasts: Toast[];
  viewMode: SessionMode;
  isInspectorOpen: boolean;
  isGlobalSyncing: boolean;
  isGeneratingAsset: boolean;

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
  viewMode: SessionMode.SESSIONS,
  isInspectorOpen: false,
  isGlobalSyncing: false,
  isGeneratingAsset: false,

  addToast: (message, type) => {
    const id = Date.now().toString();
    set((state) => ({
      toasts: [...state.toasts, { id, message, type }].slice(-4),
    }));
    setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      }));
    }, 5000);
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
