import { logger } from '../lib/logger';
import { create } from 'zustand';
import { t } from '../../../lib/i18n';
import { shellEn } from '../../../lib/i18n/promptWizard/shell.en';
import { shellEs } from '../../../lib/i18n/promptWizard/shell.es';
import {
  Workspace,
  Session,
  SessionMode,
  AnalysisPreset,
  PromptFormat,
  PromptDetailLevel,
  InspectorState,
  TrashItem,
  type MeasuredImage,
  type NewPromptElement,
  type PromptArchiveEntry,
  type PromptArchiveInput,
  type PromptElement,
} from '../types';
import type { CozyGenerationLink } from '../domain/integrations/cozy';
import {
  getWorkspacesFromDB,
  saveWorkspaceToDB,
  callLibrary,
  getTrashItemsFromDB,
  deleteFromTrash,
  clearTrashStore,
} from '../services/storage';

/** Names the inbox tray has had: both UI languages and the old "Análisis Rápido" projects. */
const INBOX_NAMES: readonly string[] = [
  shellEn['promptWizard.shell.inboxName'],
  shellEs['promptWizard.shell.inboxName'],
  'Análisis Rápido',
];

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

/** Replace one piece; a missing piece is an error, never a silent no-op. */
const mapElement = (
  session: Session,
  elementId: string,
  update: (element: PromptElement) => PromptElement,
): PromptElement[] => {
  const elements = session.elements ?? [];
  if (!elements.some((element) => element.id === elementId))
    throw new Error('La pieza ya no existe en esta sesión.');
  return elements.map((element) => (element.id === elementId ? update(element) : element));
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
  name: t('promptWizard.shell.sessions.new'),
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

  // --- Shared by the report, the prompt cards and the batch bar ---
  /** Save a prompt on purpose. Element and video prompts use it with the kind's tag or `video`. */
  saveToPromptArchive: (prompt: PromptArchiveInput, tags: string[]) => Promise<PromptArchiveEntry>;
  /** Add or update the Cozy receipt of an image made for a piece (matched by `requestId`). */
  recordElementGeneration: (
    sessionId: string,
    elementId: string,
    receipt: CozyGenerationLink,
  ) => Promise<void>;
  /** A piece the user adds. Returns its id. */
  addElement: (sessionId: string, element: NewPromptElement) => Promise<string>;
  updateElement: (
    sessionId: string,
    elementId: string,
    patch: Partial<Pick<PromptElement, 'label' | 'kind' | 'prompt' | 'selected'>>,
  ) => Promise<void>;
  removeElement: (sessionId: string, elementId: string) => Promise<void>;
  /** Only the browser measure writes this. Skipped if the image changed meanwhile. */
  setSessionMeasured: (
    sessionId: string,
    measured: MeasuredImage,
    measuredImageData: string,
  ) => Promise<void>;
  /** Send the analyzed image as reference when generating. */
  setUseSourceReference: (sessionId: string, value: boolean) => Promise<void>;

  /** The single "No project" tray that holds analyses started without a project. */
  ensureInboxWorkspace: () => Promise<string>;
  startQuickAnalysis: () => Promise<void>;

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

  createWorkspace: async (
    name = t('promptWizard.shell.newProjectName'),
    description = '',
    color = '#3b82f6',
  ) =>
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

  ensureInboxWorkspace: async () => {
    const found = get().workspaces.find((w) => !w.isDeleted && INBOX_NAMES.includes(w.name));
    if (found) return found.id;
    return get().createWorkspace(t('promptWizard.shell.inboxName'), '', '#71717a');
  },

  startQuickAnalysis: async () => {
    const {
      createNewSession,
      handleUpdateSession,
      activeWorkspaceId,
      ensureInboxWorkspace,
      setActiveWorkspaceId,
      setCurrentSessionId,
    } = get();
    if (!activeWorkspaceId) setActiveWorkspaceId(await ensureInboxWorkspace());
    const sessionId = await createNewSession();
    if (sessionId) {
      setCurrentSessionId(sessionId);
      await handleUpdateSession((prev) => ({ ...prev, mode: SessionMode.ANALYZER }), true);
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

      const newVA = prev.visualAnalysis
        ? {
            ...prev.visualAnalysis,
            crops: prev.visualAnalysis.crops?.map((c) => {
              if (c.generatedImage === imageUrl) return { ...c, generatedImage: undefined };
              return c;
            }),
          }
        : prev.visualAnalysis;

      return {
        ...prev,
        results: newResults,
        visualAnalysis: newVA,
        updatedAt: Date.now(),
      };
    }, true);
  },

  updateInspectorState: (updates) => {
    const { handleUpdateSession } = get();
    void handleUpdateSession((prev) => ({
      ...prev,
      inspectorState: { ...prev.inspectorState!, ...updates },
    }));
  },

  saveToPromptArchive: async ({ sessionId, ...prompt }, tags) => {
    if (!prompt.text.trim()) throw new Error('El prompt está vacío.');
    const entry: PromptArchiveEntry = {
      ...prompt,
      id: `archive-${Date.now()}-${globalThis.crypto.randomUUID().slice(0, 8)}`,
      tags: [...new Set(tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean))],
      createdAt: Date.now(),
    };
    await get().updateSessionById(
      sessionId,
      (session) => ({
        ...session,
        promptArchive: [...(session.promptArchive ?? []), entry],
        updatedAt: Date.now(),
      }),
      true,
    );
    return entry;
  },

  recordElementGeneration: (sessionId, elementId, receipt) =>
    get().updateSessionById(
      sessionId,
      (session) => ({
        ...session,
        elements: mapElement(session, elementId, (element) => ({
          ...element,
          generations: element.generations.some((item) => item.requestId === receipt.requestId)
            ? element.generations.map((item) =>
                item.requestId === receipt.requestId ? receipt : item,
              )
            : [...element.generations, receipt],
        })),
        updatedAt: Date.now(),
      }),
      true,
    ),

  addElement: async (sessionId, { kind, label, prompt = '' }) => {
    const id = `element-${Date.now()}-${globalThis.crypto.randomUUID().slice(0, 8)}`;
    if (!label.trim()) throw new Error('La pieza necesita un nombre.');
    await get().updateSessionById(
      sessionId,
      (session) => ({
        ...session,
        elements: [
          ...(session.elements ?? []),
          {
            id,
            kind,
            label: label.trim(),
            prompt,
            selected: true,
            origin: 'user',
            generations: [],
          },
        ],
        updatedAt: Date.now(),
      }),
      true,
    );
    return id;
  },

  updateElement: (sessionId, elementId, patch) =>
    get().updateSessionById(
      sessionId,
      (session) => ({
        ...session,
        elements: mapElement(session, elementId, (element) => ({ ...element, ...patch })),
        updatedAt: Date.now(),
      }),
      true,
    ),

  removeElement: (sessionId, elementId) =>
    get().updateSessionById(
      sessionId,
      (session) => ({
        ...session,
        elements: (session.elements ?? []).filter((element) => element.id !== elementId),
        updatedAt: Date.now(),
      }),
      true,
    ),

  setSessionMeasured: (sessionId, measured, measuredImageData) =>
    get().updateSessionById(
      sessionId,
      (session) => (session.media?.data === measuredImageData ? { ...session, measured } : session),
      true,
    ),

  setUseSourceReference: (sessionId, value) =>
    get().updateSessionById(
      sessionId,
      (session) => ({ ...session, useSourceReference: value }),
      true,
    ),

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
