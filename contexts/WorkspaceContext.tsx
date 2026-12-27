import React, {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { IconAlertTriangle } from '@tabler/icons-react';
import type { WorkspaceChangedEventPayload } from '../packages/shared/src/types';
import type { Workspace } from '../types';
import { useLibraryUrlState, type LibraryFilters } from '../hooks/useLibraryUrlState';
import { runtimeLogger } from '../utils/runtimeLogger';
import { set } from '../utils/idb';
import {
  WORKSPACE_CHANGED,
  WORKSPACES_INVALIDATED,
  mapStudioWorkspaceToUi,
  createWorkspace as createWorkspaceApi,
  deleteWorkspace as deleteWorkspaceApi,
  loadDurableWorkspacesFromApi,
  updateWorkspace as updateWorkspaceApi,
  reorderWorkspaces as reorderWorkspacesApi,
} from '../services/studio-api/workspaces';
import {
  CATALOG_WORKSPACE_SEEN,
  WORKSPACE_APPEARANCE_CHANGED,
} from '../services/studio-api/catalog';
import { StudioApiError, isStudioOfflineError } from '../services/studio-api/http';
import { t } from '../lib/i18n';
import { migrateIndexedDbWorkspacesToServer } from '../lib/workspaceIdbMigration';
import {
  DEFAULT_WORKSPACE_ID,
  normalizeWorkspaceAccent,
  normalizeWorkspaceEmoji,
  type WorkspaceAccent,
  type WorkspaceStyleRef,
} from '../packages/shared/src/workspaceContracts';
import { EmptyState } from '../components/EmptyState';
import { StudioOffline } from '../components/StudioOffline';
import { useToastUi } from './ToastUiContext';

interface WorkspaceState {
  workspaces: Workspace[];
  activeWorkspaceId: string;
}

type WorkspaceAction =
  | { type: 'HYDRATE'; workspaces?: Workspace[]; activeWorkspaceId?: string }
  | { type: 'RESET' }
  | { type: 'CREATE'; workspace: Workspace; activate?: boolean }
  | { type: 'SAVED'; workspace: Workspace }
  | { type: 'DELETE'; id: string }
  | { type: 'REORDER'; ids: readonly string[] }
  | { type: 'RENAME'; id: string; name: string; folderName?: string }
  | {
      type: 'UPDATE_APPEARANCE';
      id: string;
      accent?: WorkspaceAccent | null;
      emoji?: string | null;
    }
  | { type: 'SET_STYLE_SCOPE'; id: string; styleScope: WorkspaceStyleRef[] }
  | { type: 'SET_COLLECTION_FOLDERS'; id: string; collectionFolders: boolean };

function ensureDefaultWorkspace(workspaces: Workspace[]): Workspace[] {
  if (workspaces.some((workspace) => workspace.id === DEFAULT_WORKSPACE_ID)) {
    return workspaces;
  }
  return [{ id: DEFAULT_WORKSPACE_ID, createdAt: Date.now() }, ...workspaces];
}

function createInitialWorkspaceState(): WorkspaceState {
  return {
    workspaces: ensureDefaultWorkspace([{ id: DEFAULT_WORKSPACE_ID, createdAt: Date.now() }]),
    activeWorkspaceId: DEFAULT_WORKSPACE_ID,
  };
}

function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case 'HYDRATE': {
      const workspaces = ensureDefaultWorkspace(action.workspaces ?? state.workspaces);
      const activeWorkspaceId = workspaces.some((w) => w.id === action.activeWorkspaceId)
        ? action.activeWorkspaceId!
        : workspaces.some((w) => w.id === state.activeWorkspaceId)
          ? state.activeWorkspaceId
          : DEFAULT_WORKSPACE_ID;
      return { workspaces, activeWorkspaceId };
    }
    case 'RESET':
      return createInitialWorkspaceState();
    case 'CREATE': {
      const workspaces = ensureDefaultWorkspace(
        state.workspaces.some((w) => w.id === action.workspace.id)
          ? state.workspaces
          : [...state.workspaces, action.workspace],
      );
      return {
        workspaces,
        activeWorkspaceId:
          (action.activate ?? true) ? action.workspace.id : state.activeWorkspaceId,
      };
    }
    case 'SAVED': {
      const { workspace } = action;
      return {
        ...state,
        workspaces: state.workspaces.some((w) => w.id === workspace.id)
          ? state.workspaces.map((w) => (w.id === workspace.id ? workspace : w))
          : [...state.workspaces, workspace],
      };
    }
    case 'DELETE': {
      if (action.id === DEFAULT_WORKSPACE_ID) return state;
      const workspaces = ensureDefaultWorkspace(state.workspaces.filter((w) => w.id !== action.id));
      return {
        workspaces,
        activeWorkspaceId:
          state.activeWorkspaceId === action.id ? DEFAULT_WORKSPACE_ID : state.activeWorkspaceId,
      };
    }
    case 'REORDER': {
      const byId = new Map(state.workspaces.map((workspace) => [workspace.id, workspace]));
      const orderedIds = new Set(action.ids);
      return {
        ...state,
        workspaces: [
          ...action.ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])),
          ...state.workspaces.filter((workspace) => !orderedIds.has(workspace.id)),
        ],
      };
    }
    case 'RENAME':
      return {
        ...state,
        workspaces: state.workspaces.map((w) =>
          w.id === action.id
            ? {
                ...w,
                name: action.name,
                ...(action.folderName && { folderName: action.folderName }),
              }
            : w,
        ),
      };
    case 'UPDATE_APPEARANCE':
      return {
        ...state,
        workspaces: state.workspaces.map((w) =>
          w.id === action.id
            ? {
                ...w,
                ...(action.accent !== undefined ? { accent: action.accent } : {}),
                ...(action.emoji !== undefined ? { emoji: action.emoji } : {}),
              }
            : w,
        ),
      };
    case 'SET_STYLE_SCOPE':
      return {
        ...state,
        workspaces: state.workspaces.map((w) =>
          w.id === action.id ? { ...w, styleScope: action.styleScope } : w,
        ),
      };
    case 'SET_COLLECTION_FOLDERS':
      return {
        ...state,
        workspaces: state.workspaces.map((w) =>
          w.id === action.id ? { ...w, collectionFolders: action.collectionFolders } : w,
        ),
      };
    default:
      return state;
  }
}

export interface WorkspaceContextValue {
  /** One-shot handoff from the update guide to the lazily mounted Library. */
  libraryFilters: LibraryFilters;
  setLibraryFilters: (filters: Partial<LibraryFilters>) => void;
  hasInitialLibraryLink: boolean;
  workspaces: Workspace[];
  createWorkspace: (workspace: Workspace, options?: { activate?: boolean }) => void;
  adoptWorkspace: (workspace: Workspace, options?: { activate?: boolean }) => void;
  deleteWorkspace: (id: string) => Promise<void>;
  renameWorkspace: (id: string, name: string) => void;
  updateWorkspaceAppearance: (
    id: string,
    patch: { accent?: WorkspaceAccent | null; emoji?: string | null },
  ) => void;
  reorderWorkspaces: (ids: readonly string[]) => Promise<void>;
  /** Saves the styles linked to a workspace's project. Never changes a draft or a generation. */
  setWorkspaceStyleScope: (id: string, styleScope: WorkspaceStyleRef[]) => void;
  /** Turns collection folders on or off for a workspace. Moves no existing file. */
  /** Resolves `true` once the server saved the setting. */
  setWorkspaceCollectionFolders: (id: string, collectionFolders: boolean) => Promise<boolean>;
  activeWorkspaceId: string;
  setActiveWorkspace: (id: string) => void;
  resetWorkspaces: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | undefined>(undefined);

export const WorkspaceProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { query, setQuery, hasInitialLibraryLink } = useLibraryUrlState();
  const [state, dispatch] = useReducer(workspaceReducer, undefined, createInitialWorkspaceState);
  const [isHydrated, setIsHydrated] = useState(false);
  // 'offline' when the local server did not answer; its screen then retries by itself.
  const [hydrationError, setHydrationError] = useState<'offline' | 'failed' | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);
  const retryHydration = useCallback(() => setRetryVersion((version) => version + 1), []);
  const { addToast } = useToastUi();
  const activePersistRef = useRef<number | null>(null);
  const normalizedInitialQuery = useRef(false);
  const requestedWorkspace = query.workspace ?? state.activeWorkspaceId;
  const activeWorkspaceId = state.workspaces.some(
    (workspace) => workspace.id === requestedWorkspace,
  )
    ? requestedWorkspace
    : DEFAULT_WORKSPACE_ID;
  const libraryFilters = useMemo(
    () => ({
      scope: query.scope ?? null,
      trashWorkspace: query.trashWorkspace ?? null,
      origin: query.origin,
      q: query.q,
      favorites: query.favorites,
      unorganized: query.unorganized,
      models: query.models,
      sort: query.sort,
      collection: query.collection,
      color: query.color,
    }),
    [
      query.scope,
      query.trashWorkspace,
      query.origin,
      query.q,
      query.favorites,
      query.unorganized,
      query.models,
      query.sort,
      query.collection,
      query.color,
    ],
  );
  const setLibraryFilters = useCallback(
    (filters: Partial<LibraryFilters>) => {
      void setQuery(filters, { history: 'replace' });
    },
    [setQuery],
  );

  const adoptWorkspace = useCallback(
    (workspace: Workspace, options?: { activate?: boolean }) => {
      dispatch({ type: 'CREATE', workspace, activate: options?.activate ?? true });
      if (options?.activate ?? true)
        void setQuery(
          { workspace: workspace.id, collection: null, origin: null },
          { history: 'push' },
        );
    },
    [setQuery],
  );

  useEffect(() => {
    if (!isHydrated) return;
    if (!normalizedInitialQuery.current) {
      normalizedInitialQuery.current = true;
      void setQuery(
        {
          ...query,
          workspace: activeWorkspaceId,
          collection: requestedWorkspace === activeWorkspaceId ? query.collection : null,
        },
        { history: 'replace' },
      );
    } else if (query.workspace !== activeWorkspaceId) {
      void setQuery(
        { workspace: activeWorkspaceId, collection: null, origin: null },
        { history: 'replace' },
      );
    }
  }, [isHydrated, query, requestedWorkspace, activeWorkspaceId, setQuery]);

  useEffect(() => {
    let cancelled = false;
    const hydrate = async () => {
      try {
        let workspaces: Workspace[] | undefined;
        let activeWorkspaceId: string | undefined;
        try {
          const migrated = await migrateIndexedDbWorkspacesToServer();
          workspaces = migrated.workspaces;
          activeWorkspaceId = migrated.activeWorkspaceId;
        } catch (error) {
          runtimeLogger.error('Workspace API migration failed; loading remote list only', error);
          try {
            const remote = await loadDurableWorkspacesFromApi();
            workspaces = remote.workspaces;
            activeWorkspaceId = remote.activeWorkspaceId;
          } catch (remoteError) {
            throw new Error('Workspace API unavailable', { cause: remoteError });
          }
        }
        if (cancelled) return;
        dispatch({ type: 'HYDRATE', workspaces, activeWorkspaceId });
        setHydrationError(null);
        setIsHydrated(true);
      } catch (error) {
        runtimeLogger.error('Unable to resolve the active workspace', error);
        const offline =
          isStudioOfflineError(error) ||
          (error instanceof Error && isStudioOfflineError(error.cause));
        if (!cancelled) setHydrationError(offline ? 'offline' : 'failed');
      }
    };
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [retryVersion]);

  // Re-read missed creates, renames and deletes without changing this tab's active workspace.
  useEffect(() => {
    let cancelled = false;
    const reload = () => {
      void loadDurableWorkspacesFromApi().then(
        ({ workspaces }) => {
          if (!cancelled) dispatch({ type: 'HYDRATE', workspaces });
        },
        (error: unknown) => runtimeLogger.error('Unable to refresh workspaces', error),
      );
    };
    window.addEventListener(WORKSPACES_INVALIDATED, reload);
    return () => {
      cancelled = true;
      window.removeEventListener(WORKSPACES_INVALIDATED, reload);
    };
  }, [state.workspaces]);

  // An agent can create a workspace while this window is open. Add only that workspace, so a
  // pending optimistic create or delete in this window keeps its state.
  useEffect(() => {
    const onWorkspaceSeen = (event: Event) => {
      const workspaceId = (event as CustomEvent<string>).detail;
      if (state.workspaces.some((workspace) => workspace.id === workspaceId)) return;
      loadDurableWorkspacesFromApi().then(
        ({ workspaces }) => {
          const seen = workspaces.find((workspace) => workspace.id === workspaceId);
          if (seen) adoptWorkspace(seen, { activate: false });
        },
        (error: unknown) => runtimeLogger.error('Unable to load a new workspace', error),
      );
    };
    window.addEventListener(CATALOG_WORKSPACE_SEEN, onWorkspaceSeen);
    return () => window.removeEventListener(CATALOG_WORKSPACE_SEEN, onWorkspaceSeen);
  }, [adoptWorkspace, state.workspaces]);

  useEffect(() => {
    const onChange = (event: Event) => {
      const change = (event as CustomEvent<WorkspaceChangedEventPayload>).detail;
      if ('deletedId' in change) dispatch({ type: 'DELETE', id: change.deletedId });
      else dispatch({ type: 'SAVED', workspace: mapStudioWorkspaceToUi(change.workspace) });
    };
    const onAppearance = (event: Event) => {
      const detail = (
        event as CustomEvent<{ workspaceId: string; accent: string | null; emoji: string | null }>
      ).detail;
      dispatch({
        type: 'UPDATE_APPEARANCE',
        id: detail.workspaceId,
        accent: normalizeWorkspaceAccent(detail.accent),
        emoji: normalizeWorkspaceEmoji(detail.emoji),
      });
    };
    window.addEventListener(WORKSPACE_CHANGED, onChange);
    window.addEventListener(WORKSPACE_APPEARANCE_CHANGED, onAppearance);
    return () => {
      window.removeEventListener(WORKSPACE_CHANGED, onChange);
      window.removeEventListener(WORKSPACE_APPEARANCE_CHANGED, onAppearance);
    };
  }, []);

  useEffect(() => {
    if (!isHydrated) return;
    if (activePersistRef.current) clearTimeout(activePersistRef.current);
    activePersistRef.current = window.setTimeout(() => {
      set('app-active-workspace-id', activeWorkspaceId).catch((error) => {
        runtimeLogger.error('Error setting active workspace preference', error);
      });
    }, 300);
    return () => {
      if (activePersistRef.current) clearTimeout(activePersistRef.current);
    };
  }, [isHydrated, activeWorkspaceId]);

  const createWorkspace = useCallback(
    (workspace: Workspace, options?: { activate?: boolean }) => {
      adoptWorkspace(workspace, options);
      void createWorkspaceApi({
        id: workspace.id,
        name: workspace.name?.trim() || t('workspaces.untitled'),
        ...(workspace.accent !== undefined ? { accent: workspace.accent } : {}),
        ...(workspace.emoji !== undefined ? { emoji: workspace.emoji } : {}),
      })
        .then((created) => {
          dispatch({ type: 'RENAME', id: workspace.id, name: created.name });
          dispatch({
            type: 'UPDATE_APPEARANCE',
            id: workspace.id,
            accent: created.accent ?? null,
            emoji: created.emoji ?? null,
          });
          if (created.id !== workspace.id) {
            dispatch({ type: 'DELETE', id: workspace.id });
            dispatch({
              type: 'CREATE',
              workspace: {
                id: created.id,
                name: created.name,
                accent: created.accent ?? null,
                emoji: created.emoji ?? null,
                createdAt: workspace.createdAt,
              },
              activate: options?.activate ?? true,
            });
            if (options?.activate ?? true)
              void setQuery({ workspace: created.id, collection: null }, { history: 'replace' });
          }
        })
        .catch((error) => {
          runtimeLogger.error('Failed to persist workspace', error);
          dispatch({ type: 'DELETE', id: workspace.id });
          addToast(t('workspaces.error.create'), 'error');
        });
    },
    [addToast, adoptWorkspace, setQuery],
  );

  const deleteWorkspace = useCallback(
    async (id: string) => {
      if (id === DEFAULT_WORKSPACE_ID) {
        addToast(t('workspaces.error.protected'), 'warning');
        return;
      }
      try {
        await deleteWorkspaceApi(id);
        window.dispatchEvent(new CustomEvent(WORKSPACE_CHANGED, { detail: { deletedId: id } }));
      } catch (error) {
        runtimeLogger.error('Failed to delete workspace', error);
        const message =
          error instanceof StudioApiError && error.code === 'workspace_has_jobs'
            ? t('workspaces.error.jobs')
            : t('workspaces.error.delete');
        addToast(message, 'error');
        throw new Error(message, { cause: error });
      }
    },
    [addToast],
  );

  const reorderWorkspaces = useCallback(
    async (ids: readonly string[]) => {
      try {
        const ordered = await reorderWorkspacesApi(ids);
        dispatch({ type: 'REORDER', ids: ordered.map((workspace) => workspace.id) });
      } catch (error) {
        addToast(error instanceof Error ? error.message : t('workspaces.error.reorder'), 'error');
        throw error;
      }
    },
    [addToast],
  );

  const renameWorkspace = useCallback(
    (id: string, name: string) => {
      const previousName = state.workspaces.find((workspace) => workspace.id === id)?.name;
      dispatch({ type: 'RENAME', id, name });
      void updateWorkspaceApi(id, { name })
        .then((saved) => {
          // A rename can move the Workspace Folder; keep the folder the server stored.
          if (saved?.folderName)
            dispatch({ type: 'RENAME', id, name: saved.name, folderName: saved.folderName });
        })
        .catch((error) => {
          runtimeLogger.error('Failed to rename workspace', error);
          if (previousName !== undefined) {
            dispatch({ type: 'RENAME', id, name: previousName });
          }
          addToast(
            error instanceof StudioApiError && error.status === 409
              ? error.message
              : t('workspaces.error.rename'),
            'error',
          );
        });
    },
    [addToast, state.workspaces],
  );

  const updateWorkspaceAppearance = useCallback(
    (id: string, patch: { accent?: WorkspaceAccent | null; emoji?: string | null }) => {
      const current = state.workspaces.find((workspace) => workspace.id === id);
      const nextAccent =
        patch.accent === undefined ? undefined : normalizeWorkspaceAccent(patch.accent);
      const nextEmoji =
        patch.emoji === undefined ? undefined : normalizeWorkspaceEmoji(patch.emoji);
      dispatch({
        type: 'UPDATE_APPEARANCE',
        id,
        ...(nextAccent !== undefined ? { accent: nextAccent } : {}),
        ...(nextEmoji !== undefined ? { emoji: nextEmoji } : {}),
      });
      void updateWorkspaceApi(id, {
        ...(nextAccent !== undefined ? { accent: nextAccent } : {}),
        ...(nextEmoji !== undefined ? { emoji: nextEmoji } : {}),
      }).catch((error) => {
        runtimeLogger.error('Failed to update workspace appearance', error);
        if (current) {
          dispatch({
            type: 'UPDATE_APPEARANCE',
            id,
            accent: current.accent ?? null,
            emoji: current.emoji ?? null,
          });
        }
        addToast(t('workspaces.error.appearance'), 'error');
      });
    },
    [addToast, state.workspaces],
  );

  const setWorkspaceStyleScope = useCallback(
    (id: string, styleScope: WorkspaceStyleRef[]) => {
      const previous = state.workspaces.find((workspace) => workspace.id === id)?.styleScope ?? [];
      dispatch({ type: 'SET_STYLE_SCOPE', id, styleScope });
      void updateWorkspaceApi(id, { styleScope }).catch((error) => {
        runtimeLogger.error('Failed to save workspace styles', error);
        dispatch({ type: 'SET_STYLE_SCOPE', id, styleScope: previous });
        addToast(t('workspaces.error.styles'), 'error');
      });
    },
    [addToast, state.workspaces],
  );

  const setWorkspaceCollectionFolders = useCallback(
    (id: string, collectionFolders: boolean) => {
      dispatch({ type: 'SET_COLLECTION_FOLDERS', id, collectionFolders });
      return updateWorkspaceApi(id, { collectionFolders }).then(
        () => true,
        (error) => {
          runtimeLogger.error('Failed to save collection folders', error);
          dispatch({ type: 'SET_COLLECTION_FOLDERS', id, collectionFolders: !collectionFolders });
          addToast(t('workspaces.error.folders'), 'error');
          return false;
        },
      );
    },
    [addToast],
  );

  const setActiveWorkspace = useCallback(
    (id: string) => {
      if (!state.workspaces.some((workspace) => workspace.id === id)) return;
      if (id === activeWorkspaceId && !query.scope) return;
      void setQuery(
        {
          workspace: id,
          scope: null,
          trashWorkspace: null,
          collection: null,
          // Inputs is a look at one workspace's references: another workspace opens on Outputs.
          ...(id !== activeWorkspaceId ? { origin: null } : {}),
          ...(query.sort === 'deleted_desc' ? { sort: 'desc' as const } : {}),
        },
        { history: 'push' },
      );
    },
    [state.workspaces, activeWorkspaceId, query.scope, query.sort, setQuery],
  );

  const resetWorkspaces = useCallback(() => {
    dispatch({ type: 'RESET' });
    void setQuery(
      {
        workspace: DEFAULT_WORKSPACE_ID,
        scope: null,
        trashWorkspace: null,
        origin: 'outputs',
        q: '',
        favorites: false,
        unorganized: false,
        models: false,
        sort: 'desc',
        collection: null,
        color: null,
      },
      { history: 'replace' },
    );
  }, [setQuery]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      workspaces: state.workspaces,
      createWorkspace,
      adoptWorkspace,
      deleteWorkspace,
      renameWorkspace,
      updateWorkspaceAppearance,
      reorderWorkspaces,
      setWorkspaceStyleScope,
      setWorkspaceCollectionFolders,
      activeWorkspaceId,
      libraryFilters,
      setLibraryFilters,
      hasInitialLibraryLink,
      setActiveWorkspace,
      resetWorkspaces,
    }),
    [
      state.workspaces,
      activeWorkspaceId,
      libraryFilters,
      setLibraryFilters,
      hasInitialLibraryLink,
      createWorkspace,
      adoptWorkspace,
      deleteWorkspace,
      renameWorkspace,
      updateWorkspaceAppearance,
      reorderWorkspaces,
      setWorkspaceStyleScope,
      setWorkspaceCollectionFolders,
      setActiveWorkspace,
      resetWorkspaces,
    ],
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {isHydrated ? (
        children
      ) : (
        <div className="studio-startup-state">
          {hydrationError === 'offline' ? (
            <StudioOffline onRetry={retryHydration} />
          ) : hydrationError ? (
            <EmptyState
              role="alert"
              tone="error"
              icon={<IconAlertTriangle />}
              title={t('startup.failedTitle')}
              detail={t('startup.failedHint')}
              actions={[{ label: t('startup.retry'), variant: 'default', onClick: retryHydration }]}
            />
          ) : (
            <span role="status">{t('startup.loading')}</span>
          )}
        </div>
      )}
    </WorkspaceContext.Provider>
  );
};

export function useWorkspaceState() {
  const context = use(WorkspaceContext);
  if (!context) {
    throw new Error('useWorkspaceState must be used within a WorkspaceProvider');
  }
  return context;
}
