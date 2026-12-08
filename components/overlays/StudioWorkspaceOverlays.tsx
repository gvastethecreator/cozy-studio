import { AnimatePresence } from '../../lib/gsapMotion';
import React, { Suspense } from 'react';

import { ErrorBoundary } from '../ErrorBoundary';
import { LazySurfaceFallback } from '../ui/LazySurfaceFallback';
import type { StudioWorkspaceOverlaysProps } from './types';

const TrashModal = React.lazy(() =>
  import('../TrashModal').then((m) => ({ default: m.TrashModal })),
);

export const StudioWorkspaceOverlays: React.FC<StudioWorkspaceOverlaysProps> = ({
  isTrashModalOpen,
  closeTrash,
  trash,
  restoreFromTrash,
  restoreAllFromTrash,
  emptyTrash,
}) => {
  const [present, setPresent] = React.useState(isTrashModalOpen);
  if (isTrashModalOpen && !present) setPresent(true);
  return (
    <AnimatePresence>
      {present && (
        <ErrorBoundary fallbackMessage="Could not load archived images.">
          <Suspense
            fallback={
              <LazySurfaceFallback
                label="Loading archive"
                className="fixed inset-0 z-50 grid place-items-center studio-scrim"
              />
            }
          >
            <TrashModal
              isOpen={isTrashModalOpen}
              onOpenChangeComplete={(open) => {
                if (!open) setPresent(false);
              }}
              onClose={closeTrash}
              trash={trash}
              onRestore={restoreFromTrash}
              onRestoreAll={restoreAllFromTrash}
              onEmpty={emptyTrash}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </AnimatePresence>
  );
};
