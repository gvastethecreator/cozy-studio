import {
  buildWorkspacesWithThumbs,
  mergeWorkspacesWithCatalogEntries,
  type WorkspaceWithThumbs,
} from '../lib/workspaceCatalogProjection';
import { useCallback, useEffect, useMemo } from 'react';
import {
  pickNextWorkspaceAccent,
  type CatalogWorkspaceSummary,
  type WorkspaceAccent,
} from '../packages/shared/src';
import type { StudioCatalogView } from '../lib/studioCatalogView';
import {
  isDefaultWorkspace,
  runWorkspaceDeleteLifecycle,
  type RunWorkspaceDeleteLifecycleArgs,
} from '../lib/workspaceLifecycle';
import type { Workspace } from '../types';
import { t } from '../lib/i18n';

interface UseWorkspaceStripProps {
  workspaces: Workspace[];
  catalogView?: StudioCatalogView;
  workspaceSummaries?: CatalogWorkspaceSummary[];
  createWorkspace: (workspace: Workspace, options?: { activate?: boolean }) => void;
  deleteWorkspace: (id: string) => void;
  renameWorkspace: (id: string, name: string) => void;
  updateWorkspaceAppearance?: (
    id: string,
    patch: { accent?: WorkspaceAccent | null; emoji?: string | null },
  ) => void;
  clearWorkspace?: RunWorkspaceDeleteLifecycleArgs['clearWorkspace'];
  addToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  onRequestDeleteWorkspace?: (workspace: WorkspaceWithThumbs) => void;
}

/**
 * Build the workspace strip view model and its actions behind one seam so the
 * header receives a concise interface instead of batch math plus CRUD glue.
 */
export function useWorkspaceStrip({
  workspaces,
  catalogView,
  workspaceSummaries,
  createWorkspace,
  deleteWorkspace,
  renameWorkspace,
  updateWorkspaceAppearance,
  clearWorkspace,
  addToast,
  onRequestDeleteWorkspace,
}: UseWorkspaceStripProps) {
  const syncedWorkspaces = useMemo(
    () => mergeWorkspacesWithCatalogEntries(workspaces, catalogView, workspaceSummaries),
    [catalogView, workspaceSummaries, workspaces],
  );

  useEffect(() => {
    if (syncedWorkspaces.length === workspaces.length) {
      return;
    }

    const existingIds = new Set(workspaces.map((workspace) => workspace.id));
    syncedWorkspaces.forEach((workspace) => {
      if (existingIds.has(workspace.id)) {
        return;
      }

      createWorkspace(workspace, { activate: false });
    });
  }, [createWorkspace, syncedWorkspaces, workspaces]);

  const workspacesWithThumbs = useMemo<WorkspaceWithThumbs[]>(() => {
    return buildWorkspacesWithThumbs({
      workspaces: syncedWorkspaces,
      catalogView,
      workspaceSummaries,
    });
  }, [catalogView, syncedWorkspaces, workspaceSummaries]);

  // The view stays where it is: a new workspace opens in the place the user was looking at.
  const handleAddWorkspace = useCallback(
    (name: string) => {
      const newId = `ws-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const accent = pickNextWorkspaceAccent(syncedWorkspaces.map((workspace) => workspace.accent));
      createWorkspace({ id: newId, name, accent, createdAt: Date.now() }, { activate: true });
      addToast(t('workspaces.toast.created', { name }), 'success');
    },
    [addToast, createWorkspace, syncedWorkspaces],
  );

  const handleDeleteWorkspace = useCallback(
    (id: string) => {
      if (isDefaultWorkspace(id)) {
        addToast(t('workspaces.defaultLocked'), 'error');
        return;
      }

      const workspace = workspacesWithThumbs.find((entry) => entry.id === id);
      if (workspace && onRequestDeleteWorkspace) {
        onRequestDeleteWorkspace(workspace);
        return;
      }

      if (clearWorkspace) {
        void runWorkspaceDeleteLifecycle({
          workspaceId: id,
          clearWorkspace,
          deleteWorkspace,
        })
          .then(() => {
            addToast(t('workspaces.toast.removed'), 'info');
          })
          .catch((error) => {
            addToast(
              error instanceof Error ? error.message : t('workspaces.toast.removeFailed'),
              'error',
            );
          });
        return;
      }

      deleteWorkspace(id);
      addToast(t('workspaces.toast.removed'), 'info');
    },
    [addToast, clearWorkspace, deleteWorkspace, onRequestDeleteWorkspace, workspacesWithThumbs],
  );

  const handleRenameWorkspace = useCallback(
    (id: string, newName: string) => {
      renameWorkspace(id, newName);
      addToast(t('workspaces.toast.renamed'), 'success');
    },
    [addToast, renameWorkspace],
  );

  const handleUpdateWorkspaceAppearance = useCallback(
    (id: string, patch: { accent?: WorkspaceAccent | null; emoji?: string | null }) => {
      updateWorkspaceAppearance?.(id, patch);
    },
    [updateWorkspaceAppearance],
  );

  return {
    workspacesWithThumbs,
    handleAddWorkspace,
    handleDeleteWorkspace,
    handleRenameWorkspace,
    handleUpdateWorkspaceAppearance,
  };
}
