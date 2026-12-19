import { useCallback, useRef, useState } from 'react';
import { runWorkspaceDeleteLifecycle } from '../lib/workspaceLifecycle';
import { queryCatalog } from '../services/studio-api/catalog';
import { isStudioOfflineError } from '../services/studio-api/http';
import { t } from '../lib/i18n';

export type ConfirmationTone = 'danger' | 'warning' | 'accent';

export interface ConfirmationRequest {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: ConfirmationTone;
  details?: string[];
  note?: string;
  review?: { preview: string; full: string };
}

interface PendingConfirmation extends ConfirmationRequest {
  onConfirm: () => void | Promise<void>;
  /** Runs when the user closes the dialog or another confirmation replaces it. */
  onCancel?: () => void;
}

interface UseStudioActionConfirmationsProps {
  addToast: (message: string, type: 'success' | 'error' | 'info') => void;
  clearWorkspace: (workspaceId: string) => void | Promise<void>;
  /** Names the workspace in the archive confirmation, as delete does. */
  workspaces?: readonly { id: string; name?: string }[];
  deleteWorkspace: (workspaceId: string) => void | Promise<void>;
  resetStudio: () => void | Promise<void>;
  /** Purges the whole Trash, or only one workspace's trashed images when given its id. */
  emptyTrash: (workspaceId?: string | null) => void;
}

export function useStudioActionConfirmations({
  addToast,
  clearWorkspace,
  workspaces = [],
  deleteWorkspace,
  resetStudio,
  emptyTrash,
}: UseStudioActionConfirmationsProps) {
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  // Mirrors the state synchronously: updaters must stay pure, and a replace or confirm in the
  // same batch has to see the modal it follows without waiting for a render.
  const pending = useRef<PendingConfirmation | null>(null);
  // Bumps on every open, close and confirm so a count that resolves late can tell it is stale.
  const sequence = useRef(0);

  const closeConfirmation = useCallback(() => {
    sequence.current += 1;
    const current = pending.current;
    pending.current = null;
    setPendingConfirmation(null);
    current?.onCancel?.();
  }, []);

  const requestConfirmation = useCallback(
    (
      request: ConfirmationRequest,
      onConfirm: () => void | Promise<void>,
      onCancel?: () => void,
    ) => {
      sequence.current += 1;
      const current = pending.current;
      const next = { ...request, onConfirm, onCancel };
      pending.current = next;
      setPendingConfirmation(next);
      current?.onCancel?.();
    },
    [],
  );

  const confirmPendingAction = useCallback(async () => {
    // Clearing the ref before the await blocks the second click of a double-click.
    const current = pending.current;
    if (!current) return;
    sequence.current += 1;
    pending.current = null;
    setPendingConfirmation(null);

    try {
      await current.onConfirm();
    } catch {
      // Callers already own their error reporting.
    }
  }, []);

  const requestClearWorkspace = useCallback(
    async (workspaceId: string) => {
      const ticket = ++sequence.current;
      let imageCount: number;
      try {
        const page = await queryCatalog({ workspaceId, deleted: false, limit: 1 });
        imageCount = page.total;
      } catch (error) {
        if (ticket !== sequence.current) return;
        addToast(
          isStudioOfflineError(error)
            ? t('library.trash.countOffline')
            : t('library.trash.countFailed'),
          'error',
        );
        return;
      }
      // A newer confirmation, close or confirm while counting wins: this count is stale.
      if (ticket !== sequence.current) return;
      requestConfirmation(
        {
          title: t('library.trash.confirm.clearTitle'),
          description: t('library.trash.confirm.clearBody'),
          confirmLabel: t('library.trash.confirm.moveToTrash'),
          tone: 'warning',
          details: [
            t('library.trash.confirm.workspace', {
              workspace:
                workspaces.find((workspace) => workspace.id === workspaceId)?.name || workspaceId,
            }),
            t('library.trash.confirm.moveCount', { count: String(imageCount) }),
            t('library.trash.confirm.restoreHint'),
          ],
          note: t('library.trash.confirm.clearNote'),
        },
        () => clearWorkspace(workspaceId),
      );
    },
    [addToast, clearWorkspace, requestConfirmation, workspaces],
  );

  const requestDeleteWorkspace = useCallback(
    (workspace: { id: string; name?: string; imageCount?: number }) => {
      const workspaceLabel = workspace.name || workspace.id;
      const imageCount = workspace.imageCount ?? 0;

      requestConfirmation(
        {
          title: t('workspaces.delete'),
          description: t('workspaces.delete.description'),
          confirmLabel: t('workspaces.delete'),
          tone: 'danger',
          details: [
            t('library.trash.confirm.workspace', { workspace: workspaceLabel }),
            t('library.trash.confirm.moveCount', { count: imageCount }),
            t('workspaces.delete.tagsNote'),
          ],
          note: t('workspaces.delete.defaultProtected'),
        },
        async () => {
          await runWorkspaceDeleteLifecycle({
            workspaceId: workspace.id,
            clearWorkspace,
            deleteWorkspace,
          });
        },
      );
    },
    [clearWorkspace, deleteWorkspace, requestConfirmation],
  );

  const requestEmptyTrash = useCallback(
    (groupCount: number, workspace?: { id: string; name?: string | null } | null) => {
      const workspaceLabel = workspace ? workspace.name || workspace.id : null;
      requestConfirmation(
        {
          title: workspaceLabel
            ? t('library.trash.confirm.emptyWorkspaceTitle', { workspace: workspaceLabel })
            : t('library.trash.confirm.emptyTitle'),
          description: workspaceLabel
            ? t('library.trash.confirm.emptyWorkspaceBody', { workspace: workspaceLabel })
            : t('library.trash.confirm.emptyBody'),
          confirmLabel: t('library.trash.empty'),
          tone: 'danger',
          details: [
            t('library.trash.confirm.emptyCount', { count: String(groupCount) }),
            t('library.trash.confirm.cannotUndo'),
          ],
        },
        () => emptyTrash(workspace?.id ?? null),
      );
    },
    [emptyTrash, requestConfirmation],
  );

  const requestResetStudio = useCallback(() => {
    requestConfirmation(
      {
        title: t('studio.reset.confirmTitle'),
        description: t('studio.reset.confirmBody'),
        confirmLabel: t('studio.reset.confirmLabel'),
        tone: 'danger',
        details: [t('studio.reset.detailFiles'), t('studio.reset.detailCache')],
        note: t('studio.reset.note'),
      },
      resetStudio,
    );
  }, [requestConfirmation, resetStudio]);

  return {
    pendingConfirmation,
    closeConfirmation,
    confirmPendingAction,
    requestConfirmation,
    requestClearWorkspace,
    requestDeleteWorkspace,
    requestEmptyTrash,
    requestResetStudio,
  };
}
