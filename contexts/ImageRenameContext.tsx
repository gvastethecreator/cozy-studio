import React, { createContext, Suspense, useCallback, useContext, useState } from 'react';
import { createPortal } from 'react-dom';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { t } from '../lib/i18n';

const LibraryRenameDialog = React.lazy(() => import('../components/LibraryRenameDialog'));

const ImageRenameContext = createContext<((imageIds: string[]) => void) | null>(null);

/** Opens the rename dialog for images in Library order; null outside the provider. */
export function useImageRename() {
  return useContext(ImageRenameContext);
}

export function ImageRenameProvider({ children }: { children: React.ReactNode }) {
  const [imageIds, setImageIds] = useState<string[] | null>(null);
  const open = useCallback((ids: string[]) => {
    const unique = [...new Set(ids)];
    if (unique.length) setImageIds(unique);
  }, []);
  const close = useCallback(() => setImageIds(null), []);

  return (
    <ImageRenameContext value={open}>
      {children}
      {imageIds &&
        createPortal(
          <ErrorBoundary fallbackMessage={t('rename.loadFailed')} onDismiss={close}>
            <Suspense fallback={null}>
              <LibraryRenameDialog imageIds={imageIds} onClose={close} />
            </Suspense>
          </ErrorBoundary>,
          document.fullscreenElement ?? document.body,
        )}
    </ImageRenameContext>
  );
}
