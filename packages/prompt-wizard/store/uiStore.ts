import { create } from 'zustand';
import { SessionMode, UploadedMedia } from '../types';
import type { AnalysisProviderId, ClaudeCodeEffort } from '../domain/analysis/providers';
import { t } from '../../../lib/i18n';
import { useWorkspaceStore } from './workspaceStore';

/** Changes for one retry only: nothing here is saved to Settings. */
export interface AnalysisAttempt {
  /** Claude Code `--effort` for this attempt. */
  effort?: ClaudeCodeEffort;
  /** The agent's deadline in ms for this attempt ("more time"). */
  timeoutMs?: number;
  /** Local model: load now beside what holds the GPU ("Analyze without waiting"). */
  withoutWaiting?: true;
}

interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

/** A failed analysis stays on screen until it is retried or dismissed. */
export interface AnalysisFailure {
  sessionId: string;
  message: string;
  /** Extra text from the error itself, shown small under the message. */
  detail?: string;
  /** The server's error code, when the agent or the route gave one. */
  code?: string;
  /** The agent that ran the failed attempt. */
  providerId: AnalysisProviderId;
  /** The attempt hit its deadline: Retry offers less effort or more time. */
  timedOut?: boolean;
  /** Seconds the failed attempt ran. */
  elapsedSeconds?: number;
  /** What that attempt already changed, so Retry does not offer it again. */
  attempt?: AnalysisAttempt;
  /** The exact request, so Retry repeats it. */
  params: any;
}

interface UIState {
  analysisError: AnalysisFailure | null;
  /** A new image for a session that already has a report; waits for the person's answer. */
  pendingMedia: UploadedMedia | null;
  /**
   * An agent chosen inside a session, shown at once while `session.analysisProviderId` is
   * being saved. A choice here never changes the default agent in Settings.
   */
  sessionProviders: Record<string, AnalysisProviderId>;
  toasts: Toast[];
  viewMode: SessionMode;
  isInspectorOpen: boolean;
  isGlobalSyncing: boolean;
  isGeneratingAsset: boolean;
  isOrganizerOpen: boolean;
  organizerSelectionIds: string[];
  /** The workspace the Organizer opened for, from the workspace menu. */
  organizerWorkspaceId: string | null;

  setAnalysisError: (error: AnalysisFailure | null) => void;
  setPendingMedia: (media: UploadedMedia | null) => void;
  setSessionProvider: (sessionId: string, providerId: AnalysisProviderId) => Promise<void>;
  addToast: (message: string, type: 'success' | 'error' | 'info') => void;
  removeToast: (id: string) => void;
  setViewMode: (mode: SessionMode) => void;
  setIsInspectorOpen: (open: boolean) => void;
  toggleInspector: () => void;
  setIsGlobalSyncing: (syncing: boolean) => void;
  setGeneratingAsset: (generating: boolean) => void;
  openOrganizer: (imageIds?: string[], workspaceId?: string) => void;
  closeOrganizer: () => void;
}

export const useUIStore = create<UIState>((set, get) => ({
  toasts: [],
  analysisError: null,
  pendingMedia: null,
  sessionProviders: {},
  viewMode: SessionMode.SESSIONS,
  isInspectorOpen: false,
  isGlobalSyncing: false,
  isGeneratingAsset: false,
  isOrganizerOpen: false,
  organizerSelectionIds: [],
  organizerWorkspaceId: null,

  setAnalysisError: (error) => set({ analysisError: error }),
  setPendingMedia: (media) => set({ pendingMedia: media }),
  setSessionProvider: async (sessionId, providerId) => {
    set((state) => ({ sessionProviders: { ...state.sessionProviders, [sessionId]: providerId } }));
    try {
      await useWorkspaceStore
        .getState()
        .patchSession(sessionId, { set: { analysisProviderId: providerId } });
    } catch {
      get().addToast(t('promptWizard.client.choiceNotSaved'), 'error');
    } finally {
      // The saved session is the source now; on failure the stored choice shows again.
      set((state) => {
        const { [sessionId]: _saved, ...rest } = state.sessionProviders;
        return { sessionProviders: rest };
      });
    }
  },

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
  openOrganizer: (imageIds, workspaceId) =>
    set({
      isOrganizerOpen: true,
      organizerWorkspaceId: workspaceId ?? null,
      ...(imageIds !== undefined ? { organizerSelectionIds: [...imageIds] } : {}),
    }),
  closeOrganizer: () =>
    set({ isOrganizerOpen: false, organizerSelectionIds: [], organizerWorkspaceId: null }),
}));
