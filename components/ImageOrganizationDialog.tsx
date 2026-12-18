import { Button } from '@/components/ui/button';
import { IconTags, IconX } from '@tabler/icons-react';
import React from 'react';
import { createPortal } from 'react-dom';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useT } from '../lib/i18n';
import type { GeneratedImage } from '../types';
import { ImageTagsEditor } from './ImageTagsEditor';
import { ImageCollectionsEditor } from './ImageCollectionsEditor';

export function ImageOrganizationDialog({
  images,
  workspaceId,
  onClose: onClosed,
  onSaved,
}: {
  images: GeneratedImage[];
  workspaceId: string;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const [dialogOpen, setDialogOpen] = React.useState(true);
  const onClose = () => setDialogOpen(false);

  const { t } = useT();
  return createPortal(
    <Dialog
      open={dialogOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={'input'}
        aria-label={t('library.picker.heading')}
        onClick={(event) => event.stopPropagation()}
        className="max-w-md sm:max-w-md max-h-[85vh] overflow-y-auto gap-0 p-5"
      >
        <header className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <IconTags aria-hidden="true" className="size-5" />
              {t('library.picker.heading')}
            </h2>
            <p className="mt-1 text-xs text-[color:var(--wb-muted)]">
              {images.length === 1
                ? t('library.picker.organizeOne')
                : t('library.picker.organizeMany', { count: String(images.length) })}
            </p>
          </div>
          <Button
            variant="secondary"
            type="button"
            aria-label={t('library.picker.close')}
            data-tooltip={t('library.picker.close')}
            data-icon-action=""
            onClick={onClose}
            size="icon"
          >
            <IconX aria-hidden="true" className="size-4" />
          </Button>
        </header>
        <div className="space-y-5">
          <ImageTagsEditor images={images} workspaceId={workspaceId} onSaved={onSaved} />
          {workspaceId === '@all' ? (
            <p className="rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] px-3 py-2 text-xs text-[color:var(--wb-muted)]">
              {t('library.collections.scopeHint')}
            </p>
          ) : (
            <ImageCollectionsEditor
              workspaceId={workspaceId}
              imageIds={images.map((image) => image.id)}
              onSaved={onSaved}
            />
          )}
        </div>
        <Button
          variant="default"
          type="button"
          onClick={onClose}
          size="lg"
          className="mt-5 w-full text-sm"
        >
          {t('library.picker.done')}
        </Button>
      </DialogContent>
    </Dialog>,
    document.body,
  );
}
