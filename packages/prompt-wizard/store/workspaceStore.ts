import { logger } from '../lib/logger';
import { create } from 'zustand';
import {
  Workspace,
  Session,
  SessionMode,
  AnalysisPreset,
  PromptFormat,
  PromptDetailLevel,
  InspectorState,
  TrashItem,
} from '../types';
import {
  getWorkspacesFromDB,
  saveWorkspaceToDB,
  callLibrary,
  getTrashItemsFromDB,
  deleteFromTrash,
  clearTrashStore,
} from '../services/storage';
import { apiClient } from '../services/apiClient';

// The library stores complete workspace snapshots. Serialize browser writes,
// and evaluate session updaters only after the previous write commits or aborts.
// Uncommitted analysis data must never become input to a later edit.
let workspaceMutationTail: Promise<void> = Promise.resolve();
const serializeWorkspaceMutation = <T>(operation: () => Promise<T>): Promise<T> => {
  const pending = workspaceMutationTail.then(operation);
  workspaceMutationTail = pending.then(
    () => undefined,
    () => undefined,
  );
  return pending;
};

const createDefaultInspectorState = (): InspectorState => ({
  preset: AnalysisPreset.GENERAL,
  formats: [PromptFormat.NATURAL],
  styles: [],
  detailLevel: PromptDetailLevel.BALANCED,
  customInstructions: '',
  promptCount: 3,
  includeSemanticTags: true,
  generateTechnicalReport: true,
  generateGeneralPrompts: true,
  selectedVariants: [],
});

export const createDefaultSession = (): Session => ({
  id: `sess-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
  name: 'Nueva Sesión',
  timestamp: Date.now(),
  mode: SessionMode.ANALYZER,
  results: [],
  batches: [],
  version: 1,
  isAnalyzed: false,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  technicalAnalysis: null,
  inspectorState: createDefaultInspectorState(),
});

interface WorkspaceState {
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
  currentSessionId: string | null;
  isLoading: boolean;
  isHydrating: boolean;
  bootLog: string[];
  trashItems: TrashItem[];
  conflicts: any[];

  // Actions
  setWorkspaces: (workspaces: Workspace[]) => void;
  setActiveWorkspaceId: (id: string | null) => void;
  setCurrentSessionId: (id: string | null) => void;
  setIsLoading: (isLoading: boolean) => void;
  setIsHydrating: (isHydrating: boolean) => void;
  addBootStep: (msg: string) => void;

  loadData: () => Promise<Workspace[]>;
  createWorkspace: (name?: string, description?: string, color?: string) => Promise<string>;
  updateWorkspaceMetadata: (
    id: string,
    name: string,
    description: string,
    color: string,
  ) => Promise<void>;
  deleteWorkspace: (id: string) => Promise<void>;
  mergeWorkspaces: (targetId: string, sourceId: string) => Promise<void>;

  createNewSession: (mode?: SessionMode) => Promise<string | undefined>;
  deleteSession: (sessionId: string, workspaceId?: string) => Promise<void>;
  handleUpdateSession: (
    update: Session | ((prev: Session) => Session),
    forceDirty?: boolean,
  ) => Promise<void>;
  updateSessionById: (
    sessionId: string,
    update: Session | ((prev: Session) => Session),
    forceDirty?: boolean,
    signal?: AbortSignal,
  ) => Promise<void>;
  updateInspectorState: (updates: Partial<InspectorState>) => void;
  deleteGeneratedImage: (sessionId: string, resultId: string, imageUrl: string) => Promise<void>;

  startQuickAnalysis: () => Promise<void>;
  startMicroAnalysis: () => Promise<void>;

  loadTrash: () => Promise<void>;
  restoreTrashItem: (item: TrashItem) => Promise<void>;
  permanentlyDeleteTrashItem: (id: string) => Promise<void>;
  emptyTrash: () => Promise<void>;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  workspaces: [],
  activeWorkspaceId: localStorage.getItem('vpa_active_workspace_id') || null,
  currentSessionId: localStorage.getItem('vpa_active_session_id') || null,
  isLoading: true,
  isHydrating: true,
  bootLog: ['Iniciando sistema...'],
  trashItems: [],
  conflicts: [],

  setWorkspaces: (workspaces) => set({ workspaces }),

  setActiveWorkspaceId: (id) => {
    if (id) localStorage.setItem('vpa_active_workspace_id', id);
    else localStorage.removeItem('vpa_active_workspace_id');
    set({ activeWorkspaceId: id });
  },

  setCurrentSessionId: (id) => {
    if (id) localStorage.setItem('vpa_active_session_id', id);
    else localStorage.removeItem('vpa_active_session_id');
    set({ currentSessionId: id });
  },

  setIsLoading: (isLoading) => set({ isLoading }),
  setIsHydrating: (isHydrating) => set({ isHydrating }),
  addBootStep: (msg) => set((state) => ({ bootLog: [...state.bootLog.slice(-4), msg] })),

  loadData: async () =>
    serializeWorkspaceMutation(async () => {
      try {
        const localData = await getWorkspacesFromDB();
        const repairedData = localData
          .filter((w) => w && !w.isDeleted)
          .map((ws) => {
            if (!Array.isArray(ws.sessions)) ws.sessions = [];
            const deleted = new Set(ws.deletedSessionIds ?? []);
            ws.sessions = ws.sessions.filter((s) => s && !s.isDeleted && !deleted.has(s.id));
            return ws;
          });
        set({ workspaces: repairedData });
        return repairedData;
      } catch (e: any) {
        logger.error('[WorkspaceStore] Load failed:', e);
        return [];
      }
    }),

  createWorkspace: async (name = 'Nuevo Proyecto', description = '', color = '#3b82f6') =>
    serializeWorkspaceMutation(async () => {
      const newWorkspace: Workspace = {
        id: `ws-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
        name,
        description,
        color,
        version: 1,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        sessions: [],
      };

      const saved = await saveWorkspaceToDB(newWorkspace);
      set((state) => ({ workspaces: [saved, ...state.workspaces] }));
      return newWorkspace.id;
    }),

  updateWorkspaceMetadata: async (id, name, description, color) =>
    serializeWorkspaceMutation(async () => {
      const { workspaces } = get();
      const ws = workspaces.find((w) => w.id === id);
      if (!ws) return;

      const updated = { ...ws, name, description, color, updatedAt: Date.now() };
      const saved = await saveWorkspaceToDB(updated);
      set((state) => ({
        workspaces: state.workspaces.map((w) => (w.id === id ? saved : w)),
      }));
    }),

  deleteWorkspace: async (id) =>
    serializeWorkspaceMutation(async () => {
      const { workspaces, setActiveWorkspaceId, setCurrentSessionId } = get();
      const ws = workspaces.find((w) => w.id === id);
      if (!ws) return;

      await callLibrary('workspace.trash', { id, version: ws.version });
      set((state) => ({ workspaces: state.workspaces.filter((w) => w.id !== id) }));
      if (get().activeWorkspaceId === id) {
        setActiveWorkspaceId(null);
        setCurrentSessionId(null);
      }
    }),

  mergeWorkspaces: async (targetId, sourceId) =>
    serializeWorkspaceMutation(async () => {
      const { workspaces } = get();
      const target = workspaces.find((w) => w.id === targetId);
      const source = workspaces.find((w) => w.id === sourceId);
      if (!target || !source) return;

      const saved = await callLibrary<Workspace>('workspace.merge', {
        targetId,
        sourceId,
        targetVersion: target.version,
        sourceVersion: source.version,
      });
      set((state) => ({
        workspaces: state.workspaces
          .filter((w) => w.id !== sourceId)
          .map((w) => (w.id === targetId ? saved : w)),
      }));
    }),

  handleUpdateSession: async (update, forceDirty = false) => {
    const { currentSessionId, workspaces, updateSessionById } = get();
    const targetSessionId = typeof update === 'function' ? currentSessionId : update.id;
    if (
      !targetSessionId ||
      !workspaces.some((w) => w.sessions.some((s) => s.id === targetSessionId))
    )
      return;
    await updateSessionById(targetSessionId, update, forceDirty);
  },

  updateSessionById: async (sessionId, update, forceDirty = false, signal) =>
    serializeWorkspaceMutation(async () => {
      signal?.throwIfAborted();
      const { workspaces } = get();
      const parentWorkspace = workspaces.find(
        (w) => !w.isDeleted && w.sessions.some((s) => s.id === sessionId && !s.isDeleted),
      );
      if (!parentWorkspace) throw new Error('La sesión de destino ya no existe.');
      const sessionIndex = parentWorkspace.sessions.findIndex((s) => s.id === sessionId);
      const oldSession = parentWorkspace.sessions[sessionIndex];
      const newSession =
        typeof update === 'function'
          ? update(structuredClone(oldSession))
          : structuredClone(update);
      if (newSession.id !== sessionId)
        throw new Error('La actualización no puede cambiar el identificador de sesión.');
      signal?.throwIfAborted();
      const updatedWorkspace = {
        ...parentWorkspace,
        updatedAt: Date.now(),
        sessions: [
          ...parentWorkspace.sessions.slice(0, sessionIndex),
          newSession,
          ...parentWorkspace.sessions.slice(sessionIndex + 1),
        ],
      };
      const saved = await saveWorkspaceToDB(updatedWorkspace, forceDirty, false, signal);
      set((state) => ({
        workspaces: state.workspaces.map((w) => (w.id === parentWorkspace.id ? saved : w)),
      }));
    }),

  createNewSession: async (mode = SessionMode.ANALYZER) => {
    const activeWorkspaceId = get().activeWorkspaceId;
    if (!activeWorkspaceId) return;
    return serializeWorkspaceMutation(async () => {
      const { workspaces } = get();
      const ws = workspaces.find((w) => w.id === activeWorkspaceId);
      if (!ws) return;

      const newSession = { ...createDefaultSession(), mode };

      const updatedWorkspace = {
        ...ws,
        updatedAt: Date.now(),
        sessions: [newSession, ...ws.sessions],
      };

      const saved = await saveWorkspaceToDB(updatedWorkspace);
      set((state) => ({
        workspaces: state.workspaces.map((w) => (w.id === activeWorkspaceId ? saved : w)),
      }));

      return newSession.id;
    });
  },

  deleteSession: async (sessionId, workspaceId) =>
    serializeWorkspaceMutation(async () => {
      const { workspaces, setCurrentSessionId } = get();
      const targetWsId =
        workspaceId || workspaces.find((w) => w.sessions.some((s) => s.id === sessionId))?.id;
      if (!targetWsId) return;

      const ws = workspaces.find((w) => w.id === targetWsId);
      if (!ws) return;

      const sessionToDelete = ws.sessions.find((s) => s.id === sessionId);
      if (!sessionToDelete) return;

      const saved = await callLibrary<Workspace>('session.trash', {
        workspaceId: targetWsId,
        sessionId,
        version: ws.version,
      });
      set((state) => ({
        workspaces: state.workspaces.map((w) => (w.id === targetWsId ? saved : w)),
      }));
      if (get().currentSessionId === sessionId) setCurrentSessionId(null);
    }),

  startQuickAnalysis: async () => {
    const {
      createNewSession,
      handleUpdateSession,
      activeWorkspaceId,
      createWorkspace,
      setActiveWorkspaceId,
      setCurrentSessionId,
    } = get();
    if (!activeWorkspaceId) {
      const newWsId = await createWorkspace('Análisis Rápido');
      setActiveWorkspaceId(newWsId);
    }
    const sessionId = await createNewSession();
    if (sessionId) {
      setCurrentSessionId(sessionId);
      await handleUpdateSession((prev) => ({ ...prev, mode: SessionMode.ANALYZER }), true);
    }
  },

  startMicroAnalysis: async () => {
    const {
      createNewSession,
      handleUpdateSession,
      activeWorkspaceId,
      createWorkspace,
      setActiveWorkspaceId,
      setCurrentSessionId,
    } = get();
    if (!activeWorkspaceId) {
      const newWsId = await createWorkspace('Micro Análisis');
      setActiveWorkspaceId(newWsId);
    }
    const sessionId = await createNewSession();
    if (sessionId) {
      setCurrentSessionId(sessionId);
      await handleUpdateSession(
        (prev) => ({
          ...prev,
          mode: SessionMode.ANALYZER,
          inspectorState: {
            ...createDefaultInspectorState(),
            ...prev.inspectorState,
            generateTechnicalReport: false,
            generateGeneralPrompts: false,
            selectedVariants: [
              'replica',
              'action',
              'loop',
              'character_sheet',
              'inversion',
              'time_lapse',
            ],
          },
        }),
        true,
      );
    }
  },

  deleteGeneratedImage: async (sessionId, resultId, imageUrl) => {
    const { handleUpdateSession } = get();

    await handleUpdateSession((prev) => {
      const newResults = prev.results.map((r) => {
        if (r.id === resultId) {
          return { ...r, generatedImages: r.generatedImages?.filter((url) => url !== imageUrl) };
        }
        return r;
      });

      const newSpatial = prev.spatialData?.map((sd) => {
        if (sd.generatedImage === imageUrl) return { ...sd, generatedImage: undefined };
        return sd;
      });

      const newVA = prev.visualAnalysis
        ? {
            ...prev.visualAnalysis,
            crops: prev.visualAnalysis.crops?.map((c) => {
              if (c.generatedImage === imageUrl) return { ...c, generatedImage: undefined };
              return c;
            }),
          }
        : prev.visualAnalysis;

      const newChat = prev.labChat?.map((msg) => {
        if (msg.generatedImage === imageUrl) return { ...msg, generatedImage: undefined };
        return msg;
      });

      return {
        ...prev,
        results: newResults,
        spatialData: newSpatial,
        visualAnalysis: newVA,
        labChat: newChat,
        updatedAt: Date.now(),
      };
    }, true);

    if (imageUrl.includes('monster-cloud')) {
      void apiClient.trashAsset(imageUrl);
    }
  },

  updateInspectorState: (updates) => {
    const { handleUpdateSession } = get();
    void handleUpdateSession((prev) => ({
      ...prev,
      inspectorState: { ...prev.inspectorState!, ...updates },
    }));
  },

  loadTrash: async () => {
    const items = await getTrashItemsFromDB();
    set({ trashItems: items.sort((a, b) => b.deletedAt - a.deletedAt) });
  },

  restoreTrashItem: async (item) =>
    serializeWorkspaceMutation(async () => {
      const { workspaces, loadTrash } = get();
      const saved = await callLibrary<Workspace>('trash.restore', { id: item.id });
      set({ workspaces: [saved, ...workspaces.filter((w) => w.id !== saved.id)] });
      await loadTrash();
    }),

  permanentlyDeleteTrashItem: async (id) => {
    await deleteFromTrash(id);
    const { loadTrash } = get();
    await loadTrash();
  },

  emptyTrash: async () => {
    await clearTrashStore();
    set({ trashItems: [] });
  },
}));
