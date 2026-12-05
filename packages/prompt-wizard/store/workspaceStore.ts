import { logger } from '../lib/logger';
import { create } from 'zustand';
import { t } from '../../../lib/i18n';
import { resolveStudioApiBase } from '../../../services/studioRuntime';
import { PROMPT_WIZARD_API_ROOT } from '../domain/analysis/limits';
import { createDefaultSession as createSessionRecord } from '../domain/session/createDefaultSession';
import {
  Workspace,
  Session,
  SessionMode,
  InspectorState,
  TrashItem,
  type MeasuredImage,
  type NewPromptElement,
  type PromptArchiveEntry,
  type PromptArchiveInput,
  type PromptElement,
  type SessionPatch,
  type SessionWriteResult,
  type UploadedMedia,
} from '../types';
import type { CozyGenerationLink } from '../domain/integrations/cozy';
import {
  getWorkspacesFromDB,
  callLibrary,
  getTrashItemsFromDB,
  deleteFromTrash,
  clearTrashStore,
} from '../services/storage';
import { LIBRARY_CLIENT_MS, wizardRequest } from '../services/visualAnalysisClient';

/**
 * A session image, read by its id through Cozy's own origin: the Cozy catalog id, or the
 * bytes a session migrated from v3 kept (`imageId`).
 */
export const sessionImageUrl = (imageId: string) =>
  `${resolveStudioApiBase()}${PROMPT_WIZARD_API_ROOT}/images/${encodeURIComponent(imageId)}`;

/** The id the image route reads: the kept v3 bytes first, else the catalog image. */
export const sessionImageKey = (media: UploadedMedia | undefined) =>
  media?.imageId ?? media?.catalogImageId;

/** The view of the image is derived when a session arrives; the library keeps only the id. */
const withView = (session: Session): Session => {
  const key = sessionImageKey(session.media);
  return key && session.media
    ? { ...session, media: { ...session.media, previewUrl: sessionImageUrl(key) } }
    : session;
};

/** The "No project" tray is marked with `inbox`; its name follows the UI language. */
const withViews = (workspace: Workspace): Workspace => ({
  ...workspace,
  ...(workspace.inbox ? { name: t('promptWizard.shell.inboxName') } : {}),
  sessions: (workspace.sessions ?? []).map(withView),
});

/** What `workspace.save` stores: the project without its sessions. */
const projectMeta = ({ sessions: _sessions, ...meta }: Workspace) => meta;

/**
 * A session image is a Cozy catalog id. An uploaded or pasted image enters the catalog once
 * (Cozy's reference import); media that already has an id only loses its derived view.
 */
async function storeMedia(media: UploadedMedia, signal?: AbortSignal): Promise<UploadedMedia> {
  const { data, previewUrl, thumbnail: _thumbnail, storageUrl: _storageUrl, ...kept } = media;
  if (kept.catalogImageId || kept.imageId) return kept as UploadedMedia;
  const base64 =
    data || (previewUrl?.startsWith('data:') ? previewUrl.slice(previewUrl.indexOf(',') + 1) : '');
  if (!base64) throw new Error(t('promptWizard.client.invalid'));
  const reply = await wizardRequest('/v1/references', {
    body: { name: media.name, mimeType: media.mimeType, data: base64 },
    signal,
    timeoutMs: LIBRARY_CLIENT_MS,
  });
  const imported = reply.result as
    | { catalogImageId: string; mimeType: string; width: number; height: number }
    | undefined;
  if (!imported?.catalogImageId) throw new Error(t('promptWizard.client.invalid'));
  return {
    ...kept,
    catalogImageId: imported.catalogImageId,
    mimeType: imported.mimeType,
    width: imported.width,
    height: imported.height,
  } as UploadedMedia;
}

const storedSession = async (session: Session, signal?: AbortSignal): Promise<Session> =>
  session.media ? { ...session, media: await storeMedia(session.media, signal) } : session;

// Serialize browser writes, and evaluate session updaters only after the previous write commits
// or aborts. Uncommitted analysis data must never become input to a later edit.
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
    throw new Error(t('promptWizard.client.pieceGone'));
  return elements.map((element) => (element.id === elementId ? update(element) : element));
};

/** A new session in the UI language. The library gives it version 1 on its first save. */
export const createDefaultSession = (): Session =>
  createSessionRecord(t('promptWizard.shell.sessions.new'));

interface WorkspaceState {
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
  currentSessionId: string | null;
  isLoading: boolean;
  isHydrating: boolean;
  trashItems: TrashItem[];

  // Actions
  setWorkspaces: (workspaces: Workspace[]) => void;
  setActiveWorkspaceId: (id: string | null) => void;
  setCurrentSessionId: (id: string | null) => void;
  setIsLoading: (isLoading: boolean) => void;
  setIsHydrating: (isHydrating: boolean) => void;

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
  /** `forceDirty` has no effect since the library saves sessions one by one. */
  handleUpdateSession: (
    update: Session | ((prev: Session) => Session),
    forceDirty?: boolean,
  ) => Promise<void>;
  /** Writes one session with `session.save`. `forceDirty` has no effect. */
  updateSessionById: (
    sessionId: string,
    update: Session | ((prev: Session) => Session),
    forceDirty?: boolean,
    signal?: AbortSignal,
  ) => Promise<void>;
  /** One `session.patch` for several keys or receipts. Same queue as the other writes. */
  patchSession: (
    sessionId: string,
    patch: SessionPatch,
    signal?: AbortSignal,
  ) => Promise<SessionWriteResult>;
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
  /**
   * Only the browser measure writes this. Skipped if the image changed meanwhile: `imageKey`
   * is the measured image's id (`sessionImageKey`), or its `previewUrl` before it was stored.
   */
  setSessionMeasured: (
    sessionId: string,
    measured: MeasuredImage,
    imageKey: string,
  ) => Promise<void>;
  /** Send the analyzed image as reference when generating. */
  setUseSourceReference: (sessionId: string, value: boolean) => Promise<void>;

  /** The single "No project" tray, marked with `inbox`. */
  ensureInboxWorkspace: () => Promise<string>;
  startQuickAnalysis: () => Promise<void>;

  loadTrash: () => Promise<void>;
  restoreTrashItem: (item: TrashItem) => Promise<void>;
  permanentlyDeleteTrashItem: (id: string) => Promise<void>;
  emptyTrash: () => Promise<void>;
}

/** The project that holds a live session. */
const parentOf = (workspaces: Workspace[], sessionId: string) =>
  workspaces.find(
    (w) => !w.isDeleted && w.sessions.some((s) => s.id === sessionId && !s.isDeleted),
  );

/** Puts one saved session into its project, without touching the others. */
const replaceSession = (workspaces: Workspace[], workspaceId: string, session: Session) =>
  workspaces.map((w) =>
    w.id === workspaceId
      ? {
          ...w,
          updatedAt: Math.max(w.updatedAt, session.updatedAt),
          sessions: w.sessions.some((s) => s.id === session.id)
            ? w.sessions.map((s) => (s.id === session.id ? session : s))
            : [session, ...w.sessions],
        }
      : w,
  );

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  workspaces: [],
  activeWorkspaceId: localStorage.getItem('vpa_active_workspace_id') || null,
  currentSessionId: localStorage.getItem('vpa_active_session_id') || null,
  isLoading: true,
  isHydrating: true,
  trashItems: [],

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

  loadData: async () =>
    serializeWorkspaceMutation(async () => {
      try {
        const workspaces = (await getWorkspacesFromDB())
          .filter((w) => w && !w.isDeleted)
          .map((w) =>
            withViews({ ...w, sessions: (w.sessions ?? []).filter((s) => s && !s.isDeleted) }),
          );
        set({ workspaces });
        return workspaces;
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
      const now = Date.now();
      const saved = await callLibrary<Workspace>('workspace.save', {
        id: `ws-${now}-${globalThis.crypto.randomUUID().slice(0, 8)}`,
        name,
        description,
        color,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      set((state) => ({ workspaces: [withViews(saved), ...state.workspaces] }));
      return saved.id;
    }),

  updateWorkspaceMetadata: async (id, name, description, color) =>
    serializeWorkspaceMutation(async () => {
      const ws = get().workspaces.find((w) => w.id === id);
      if (!ws) return;
      const saved = await callLibrary<Workspace>('workspace.save', {
        ...projectMeta(ws),
        name,
        description,
        color,
        updatedAt: Date.now(),
      });
      set((state) => ({
        workspaces: state.workspaces.map((w) => (w.id === id ? withViews(saved) : w)),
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
          .map((w) => (w.id === targetId ? withViews(saved) : w)),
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

  updateSessionById: async (sessionId, update, _forceDirty = false, signal) =>
    serializeWorkspaceMutation(async () => {
      signal?.throwIfAborted();
      const parent = parentOf(get().workspaces, sessionId);
      if (!parent) throw new Error(t('promptWizard.client.sessionGone'));
      const oldSession = parent.sessions.find((s) => s.id === sessionId)!;
      const newSession =
        typeof update === 'function'
          ? update(structuredClone(oldSession))
          : structuredClone(update);
      if (newSession.id !== sessionId) throw new Error(t('promptWizard.client.sessionIdChanged'));
      const stored = await storedSession(newSession, signal);
      signal?.throwIfAborted();
      const saved = await callLibrary<SessionWriteResult>(
        'session.save',
        { workspaceId: parent.id, session: stored },
        signal,
      );
      set((state) => ({
        workspaces: replaceSession(state.workspaces, parent.id, withView(saved.session)),
      }));
    }),

  patchSession: (sessionId, patch, signal) =>
    serializeWorkspaceMutation(async () => {
      signal?.throwIfAborted();
      const parent = parentOf(get().workspaces, sessionId);
      if (!parent) throw new Error(t('promptWizard.client.sessionGone'));
      const media = patch.set?.media;
      const set_ = media ? { ...patch.set, media: await storeMedia(media, signal) } : patch.set;
      signal?.throwIfAborted();
      const saved = await callLibrary<SessionWriteResult>(
        'session.patch',
        {
          workspaceId: parent.id,
          sessionId,
          ...(patch.version !== undefined ? { version: patch.version } : {}),
          ...(set_ ? { set: set_ } : {}),
          ...(patch.receipts ? { receipts: patch.receipts } : {}),
        },
        signal,
      );
      const session = withView(saved.session);
      set((state) => ({ workspaces: replaceSession(state.workspaces, parent.id, session) }));
      return { ...saved, session };
    }),

  createNewSession: async (mode = SessionMode.ANALYZER) => {
    const activeWorkspaceId = get().activeWorkspaceId;
    if (!activeWorkspaceId) return;
    return serializeWorkspaceMutation(async () => {
      if (!get().workspaces.some((w) => w.id === activeWorkspaceId)) return;
      const saved = await callLibrary<SessionWriteResult>('session.save', {
        workspaceId: activeWorkspaceId,
        session: { ...createDefaultSession(), mode },
      });
      set((state) => ({
        workspaces: replaceSession(state.workspaces, activeWorkspaceId, withView(saved.session)),
      }));
      return saved.session.id;
    });
  },

  deleteSession: async (sessionId, workspaceId) =>
    serializeWorkspaceMutation(async () => {
      const { workspaces, setCurrentSessionId } = get();
      const targetWsId =
        workspaceId || workspaces.find((w) => w.sessions.some((s) => s.id === sessionId))?.id;
      if (!targetWsId) return;

      const ws = workspaces.find((w) => w.id === targetWsId);
      if (!ws?.sessions.some((s) => s.id === sessionId)) return;

      const saved = await callLibrary<Workspace>('session.trash', {
        workspaceId: targetWsId,
        sessionId,
        version: ws.version,
      });
      set((state) => ({
        workspaces: state.workspaces.map((w) => (w.id === targetWsId ? withViews(saved) : w)),
      }));
      if (get().currentSessionId === sessionId) setCurrentSessionId(null);
    }),

  ensureInboxWorkspace: async () => {
    const found = get().workspaces.find((w) => !w.isDeleted && w.inbox);
    if (found) return found.id;
    return serializeWorkspaceMutation(async () => {
      const now = Date.now();
      const saved = await callLibrary<Workspace>('workspace.save', {
        id: `ws-${now}-${globalThis.crypto.randomUUID().slice(0, 8)}`,
        name: t('promptWizard.shell.inboxName'),
        description: '',
        color: '#71717a',
        inbox: true,
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      set((state) => ({ workspaces: [withViews(saved), ...state.workspaces] }));
      return saved.id;
    });
  },

  startQuickAnalysis: async () => {
    const {
      createNewSession,
      activeWorkspaceId,
      ensureInboxWorkspace,
      setActiveWorkspaceId,
      setCurrentSessionId,
    } = get();
    if (!activeWorkspaceId) setActiveWorkspaceId(await ensureInboxWorkspace());
    const sessionId = await createNewSession();
    if (sessionId) setCurrentSessionId(sessionId);
  },

  deleteGeneratedImage: async (sessionId, resultId, imageUrl) =>
    get().updateSessionById(sessionId, (prev) => ({
      ...prev,
      results: prev.results.map((r) =>
        r.id === resultId
          ? { ...r, generatedImages: r.generatedImages?.filter((url) => url !== imageUrl) }
          : r,
      ),
      visualAnalysis: prev.visualAnalysis
        ? {
            ...prev.visualAnalysis,
            crops: prev.visualAnalysis.crops?.map((c) =>
              c.generatedImage === imageUrl ? { ...c, generatedImage: undefined } : c,
            ),
          }
        : prev.visualAnalysis,
      updatedAt: Date.now(),
    })),

  updateInspectorState: (updates) => {
    const { handleUpdateSession } = get();
    void handleUpdateSession((prev) => ({
      ...prev,
      inspectorState: { ...prev.inspectorState!, ...updates },
    }));
  },

  saveToPromptArchive: async ({ sessionId, ...prompt }, tags) => {
    if (!prompt.text.trim()) throw new Error(t('promptWizard.client.promptEmpty'));
    const entry: PromptArchiveEntry = {
      ...prompt,
      id: `archive-${Date.now()}-${globalThis.crypto.randomUUID().slice(0, 8)}`,
      tags: [...new Set(tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean))],
      createdAt: Date.now(),
    };
    await get().updateSessionById(sessionId, (session) => ({
      ...session,
      promptArchive: [...(session.promptArchive ?? []), entry],
      updatedAt: Date.now(),
    }));
    return entry;
  },

  recordElementGeneration: async (sessionId, elementId, receipt) => {
    const { missing } = await get().patchSession(sessionId, {
      receipts: [{ elementId, receipt }],
    });
    if (missing?.length) throw new Error(t('promptWizard.client.pieceGone'));
  },

  addElement: async (sessionId, { kind, label, prompt = '' }) => {
    const id = `element-${Date.now()}-${globalThis.crypto.randomUUID().slice(0, 8)}`;
    if (!label.trim()) throw new Error('La pieza necesita un nombre.');
    await get().updateSessionById(sessionId, (session) => ({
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
    }));
    return id;
  },

  updateElement: (sessionId, elementId, patch) =>
    get().updateSessionById(sessionId, (session) => ({
      ...session,
      elements: mapElement(session, elementId, (element) => ({ ...element, ...patch })),
      updatedAt: Date.now(),
    })),

  removeElement: (sessionId, elementId) =>
    get().updateSessionById(sessionId, (session) => ({
      ...session,
      elements: (session.elements ?? []).filter((element) => element.id !== elementId),
      updatedAt: Date.now(),
    })),

  setSessionMeasured: (sessionId, measured, imageKey) =>
    get().updateSessionById(sessionId, (session) =>
      (sessionImageKey(session.media) ?? session.media?.previewUrl) === imageKey
        ? { ...session, measured }
        : session,
    ),

  setUseSourceReference: async (sessionId, value) => {
    await get().patchSession(sessionId, { set: { useSourceReference: value } });
  },

  loadTrash: async () => {
    const items = await getTrashItemsFromDB();
    set({ trashItems: items.sort((a, b) => b.deletedAt - a.deletedAt) });
  },

  restoreTrashItem: async (item) =>
    serializeWorkspaceMutation(async () => {
      const { workspaces, loadTrash } = get();
      const saved = withViews(await callLibrary<Workspace>('trash.restore', { id: item.id }));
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
