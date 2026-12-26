import { useCallback, useEffect, useRef, useState } from 'react';
import { runWorkspaceDeleteLifecycle } from '../lib/workspaceLifecycle';
import { queryCatalog } from '../services/studio-api/catalog';
import { isStudioOfflineError } from '../services/studio-api/http';
import { t } from '../lib/i18n';
import { openStudioSettings } from '../lib/studioSettingsDomains';

export type ConfirmationTone = 'danger' | 'warning' | 'accent';

export interface ConfirmationRequest {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: ConfirmationTone;
  details?: string[];
  /** Discard a destructive question if its workspace disappears or changes name. */
  workspaceTarget?: { id: string; name: string };
  /** What stays, shown under its own heading beside `details`. */
  kept?: string[];
  note?: string;
  /** The user types this word before the confirm button works. */
  confirmWord?: string;
  /** Another way out, for example to save a copy first. It closes the dialog. */
  aside?: { label: string; tip?: string; run: () => void };
  review?: { preview: string; full: string };
}

/** What the reset dialog names. Null is a value that is not known yet. */
export interface StudioResetFacts {
  images: number | null;
  workspaces: number;
  /** Files in the `outputs` folder of the data folder, which the reset deletes. */
  filesInside: number | null;
  filesPath: string | null;
}

interface PendingConfirmation extends ConfirmationRequest {
  onConfirm: () => void | Promise<void>;
  /** Runs when the user closes the dialog or another confirmation replaces it. */
  onCancel?: () => void;
}

interface UseStudioActionConfirmationsProps {
  addToast: (message: string, type: 'success' | 'error' | 'info') => void;
  clearWorkspace: (workspaceId: string) => void | Promise<void>;
  onDeleted: (workspaceId: string) => void | Promise<void>;
  /** Names the workspace in the archive confirmation, as delete does. */
  workspaces?: readonly { id: string; name?: string }[];
  deleteWorkspace: (workspaceId: string) => void | Promise<void>;
  resetStudio: () => void | Promise<void>;
  /** Purges the whole Trash, or only one workspace's trashed images when given its id. */
  emptyTrash: (workspaceId?: string | null) => unknown;
}

export function useStudioActionConfirmations({
  addToast,
  clearWorkspace,
  onDeleted,
  workspaces,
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

  useEffect(() => {
    const target = pendingConfirmation?.workspaceTarget;
    if (!workspaces || !target || pending.current !== pendingConfirmation) return;
    const current = workspaces.find((workspace) => workspace.id === target.id);
    if (!current || (current.name || current.id) !== target.name) closeConfirmation();
  }, [pendingConfirmation, workspaces, closeConfirmation]);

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
      const workspaceLabel =
        workspaces?.find((workspace) => workspace.id === workspaceId)?.name || workspaceId;
      requestConfirmation(
        {
          workspaceTarget: { id: workspaceId, name: workspaceLabel },
          title: t('library.trash.confirm.clearTitle'),
          description: t('library.trash.confirm.clearBody'),
          confirmLabel: t('library.trash.confirm.moveToTrash'),
          tone: 'warning',
          details: [
            t('library.trash.confirm.workspace', { workspace: workspaceLabel }),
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
          workspaceTarget: { id: workspace.id, name: workspaceLabel },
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
            onDeleted,
            deleteWorkspace,
          });
        },
      );
    },
    [onDeleted, deleteWorkspace, requestConfirmation],
  );

  const requestEmptyTrash = useCallback(
    (
      groupCount: number,
      workspace?: { id: string; name?: string | null } | null,
      onEmptied?: () => void,
    ) => {
      const workspaceLabel = workspace ? workspace.name || workspace.id : null;
      requestConfirmation(
        {
          ...(workspace &&
            workspaceLabel && { workspaceTarget: { id: workspace.id, name: workspaceLabel } }),
          title: workspaceLabel
            ? t('library.trash.confirm.emptyWorkspaceTitle', { workspace: workspaceLabel })
            : t('library.trash.confirm.emptyTitle'),
          description: t('library.trash.confirm.emptyBody', { count: groupCount }),
          confirmLabel: t('library.trash.empty'),
          tone: 'danger',
        },
        async () => {
          await emptyTrash(workspace?.id ?? null);
          onEmptied?.();
        },
      );
    },
    [emptyTrash, requestConfirmation],
  );

  // The two lists match `apps/local-server/src/reset.ts`. Change them together.
  const requestResetStudio = useCallback(
    ({ images, workspaces: spaces, filesInside, filesPath }: StudioResetFacts) => {
      requestConfirmation(
        {
          title: t('studio.reset.confirmTitle'),
          description: t('studio.reset.confirmBody'),
          confirmLabel: t('studio.reset.confirmLabel'),
          tone: 'danger',
          details: [
            images === null
              ? t('studio.reset.deleted.catalog')
              : t('studio.reset.deleted.images', { count: images }),
            t('studio.reset.deleted.workspaces', { count: spaces }),
            t('studio.reset.deleted.personal'),
            ...(filesInside === 0
              ? []
              : [
                  filesInside === null || !filesPath
                    ? t('studio.reset.deleted.folder')
                    : t('studio.reset.deleted.files', { count: filesInside, path: filesPath }),
                ]),
            t('studio.reset.deleted.sessions'),
          ],
          kept: [t('studio.reset.kept.files'), t('studio.reset.kept.extensions')],
          confirmWord: t('studio.reset.word'),
          aside: {
            label: t('studio.reset.export'),
            tip: t('studio.reset.exportTip'),
            run: () => openStudioSettings('workspaces', 'libraryArchive'),
          },
        },
        resetStudio,
      );
    },
    [requestConfirmation, resetStudio],
  );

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
