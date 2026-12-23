import React, { createContext, Suspense, useContext, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { showMoveUndoToast } from '../lib/catalogMove';
import { t } from '../lib/i18n';
import type { GeneratedImage } from '../types';

const LibraryRenameDialog = React.lazy(() => import('../components/LibraryRenameDialog'));
const ImageOrganizationDialog = React.lazy(() =>
  import('../components/ImageOrganizationDialog').then((module) => ({
    default: module.ImageOrganizationDialog,
  })),
);
const MoveToWorkspaceDialog = React.lazy(() =>
  import('../components/MoveToWorkspaceDialog').then((module) => ({
    default: module.MoveToWorkspaceDialog,
  })),
);

type OpenDialog =
  | { kind: 'rename'; imageIds: string[] }
  | { kind: 'organize'; image: GeneratedImage; workspaceId: string; onSaved?: () => void }
  | { kind: 'move'; imageId: string; workspaceId: string };

interface ImageDialogs {
  /** Images in Library order. */
  rename: (imageIds: string[]) => void;
  organize: (image: GeneratedImage, workspaceId: string, onSaved?: () => void) => void;
  move: (imageId: string, workspaceId: string) => void;
}

const ImageDialogsContext = createContext<ImageDialogs | null>(null);

/** Opens a dialog about images that outlives the menu that asked for it; null outside the shell. */
export function useImageDialogs() {
  return useContext(ImageDialogsContext);
}

export function ImageDialogsProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState<OpenDialog | null>(null);
  const dialogs = useMemo<ImageDialogs>(
    () => ({
      rename: (ids) => {
        const imageIds = [...new Set(ids)];
        if (imageIds.length) setOpen({ kind: 'rename', imageIds });
      },
      organize: (image, workspaceId, onSaved) =>
        setOpen({ kind: 'organize', image, workspaceId, onSaved }),
      move: (imageId, workspaceId) => setOpen({ kind: 'move', imageId, workspaceId }),
    }),
    [],
  );
  const close = () => setOpen(null);

  return (
    <ImageDialogsContext value={dialogs}>
      {children}
      {open &&
        createPortal(
          <ErrorBoundary
            fallbackMessage={t(
              open.kind === 'rename' ? 'rename.loadFailed' : 'viewer.actionFailed',
            )}
            onDismiss={close}
          >
            <Suspense fallback={null}>
              {open.kind === 'rename' ? (
                <LibraryRenameDialog imageIds={open.imageIds} onClose={close} />
              ) : open.kind === 'organize' ? (
                <ImageOrganizationDialog
                  images={[open.image]}
                  workspaceId={open.workspaceId}
                  onClose={close}
                  onSaved={open.onSaved}
                />
              ) : (
                <MoveToWorkspaceDialog
                  imageIds={[open.imageId]}
                  workspaceId={open.workspaceId}
                  onClose={close}
                  onMoved={(result, workspace) => {
                    close();
                    showMoveUndoToast(result, workspace);
                  }}
                />
              )}
            </Suspense>
          </ErrorBoundary>,
          document.fullscreenElement ?? document.body,
        )}
    </ImageDialogsContext>
  );
}
