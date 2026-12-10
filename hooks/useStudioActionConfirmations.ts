import { useCallback, useState } from 'react';
import { runWorkspaceDeleteLifecycle } from '../lib/workspaceLifecycle';
import { queryCatalog } from '../services/studio-api/catalog';

export type ConfirmationTone = 'danger' | 'warning' | 'accent';

export interface ConfirmationRequest {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: ConfirmationTone;
  details?: string[];
  note?: string;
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
  restoreAllFromTrash: () => void;
  /** Purges the whole Trash, or only one workspace's trashed images when given its id. */
  emptyTrash: (workspaceId?: string | null) => void;
}

export function useStudioActionConfirmations({
  addToast,
  clearWorkspace,
  workspaces = [],
  deleteWorkspace,
  resetStudio,
  restoreAllFromTrash,
  emptyTrash,
}: UseStudioActionConfirmationsProps) {
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);

  const closeConfirmation = useCallback(() => {
    setPendingConfirmation((current) => {
      current?.onCancel?.();
      return null;
    });
  }, []);

  const requestConfirmation = useCallback(
    (
      request: ConfirmationRequest,
      onConfirm: () => void | Promise<void>,
      onCancel?: () => void,
    ) => {
      setPendingConfirmation((current) => {
        current?.onCancel?.();
        return { ...request, onConfirm, onCancel };
      });
    },
    [],
  );

  const confirmPendingAction = useCallback(async () => {
    if (!pendingConfirmation) return;

    const { onConfirm } = pendingConfirmation;
    setPendingConfirmation(null);

    try {
      await onConfirm();
    } catch {
      // Callers already own their error reporting.
    }
  }, [pendingConfirmation]);

  const requestClearWorkspace = useCallback(
    async (workspaceId: string) => {
      let imageCount: number;
      try {
        const page = await queryCatalog({ workspaceId, deleted: false, limit: 1 });
        imageCount = page.total;
      } catch (error) {
        addToast(
          error instanceof Error ? error.message : 'Unable to count workspace images',
          'error',
        );
        return;
      }
      requestConfirmation(
        {
          title: 'Move workspace images to Trash',
          description:
            'This moves every active image in this workspace to Trash, including images hidden by search or favorites filters.',
          confirmLabel: 'Move to Trash',
          tone: 'warning',
          details: [
            `Workspace: ${workspaces.find((workspace) => workspace.id === workspaceId)?.name || workspaceId}`,
            `${imageCount} image${imageCount === 1 ? '' : 's'} will move to Trash.`,
            'You can restore them anytime from Trash.',
          ],
          note: 'No image files are deleted permanently by this action.',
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
          title: 'Delete workspace',
          description:
            'This deletes the workspace with its tags and collections. Its images move to Trash, where you can restore them.',
          confirmLabel: 'Delete workspace',
          tone: 'danger',
          details: [
            `Workspace: ${workspaceLabel}`,
            `${imageCount} image${imageCount === 1 ? '' : 's'} will move to Trash.`,
            'Its tags and collections will be deleted.',
          ],
          note: 'The default workspace is protected.',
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

  const requestRestoreAllTrash = useCallback(
    (groupCount: number) => {
      requestConfirmation(
        {
          title: 'Restore archived images',
          description:
            'This brings every archived catalog image group back into the active Studio workspaces.',
          confirmLabel: 'Restore all',
          tone: 'accent',
          details: [
            `${groupCount} archived image group${groupCount === 1 ? '' : 's'} will return to active workspaces.`,
            'Existing workspaces will be recreated automatically if needed.',
          ],
        },
        restoreAllFromTrash,
      );
    },
    [requestConfirmation, restoreAllFromTrash],
  );

  const requestEmptyTrash = useCallback(
    (groupCount: number, workspace?: { id: string; name?: string | null } | null) => {
      const workspaceLabel = workspace ? `“${workspace.name || workspace.id}”` : null;
      requestConfirmation(
        {
          title: workspaceLabel
            ? `Permanently empty Trash for ${workspaceLabel}`
            : 'Permanently empty Trash',
          description: workspaceLabel
            ? `This permanently deletes the trashed images of ${workspaceLabel} from disk and cannot be undone. Trash of other workspaces is kept.`
            : 'This permanently deletes trashed images from disk and cannot be undone.',
          confirmLabel: 'Empty Trash',
          tone: 'danger',
          details: [
            `${groupCount} image${groupCount === 1 ? '' : 's'} will be permanently deleted from disk.`,
            'This action cannot be undone.',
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
        title: 'Rebuild Studio data',
        description:
          'Use this when the Studio data folder, queue state, or SQLite index got stuck and you want Cozy Studio to recreate a clean local workspace.',
        confirmLabel: 'Rebuild local studio',
        tone: 'danger',
        details: [
          'Local assets, thumbnails, references, masks, exports, transcripts, archived items, logs, and the SQLite database will be deleted and recreated.',
          'The Studio UI cache and queue state will also be cleared, then diagnostics will refresh automatically.',
        ],
        note: 'Export a legacy workspace snapshot first if you need the current visual workspace metadata. This reset removes files in the Studio data folder from disk.',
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
    requestRestoreAllTrash,
    requestEmptyTrash,
    requestResetStudio,
  };
}
