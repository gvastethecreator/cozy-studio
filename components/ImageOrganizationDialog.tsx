import { IconSparkles as Sparkles } from '@tabler/icons-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { TaskDialog, useTaskDialog } from '@/components/ui/task-dialog';
import { useT } from '../lib/i18n';
import type { GeneratedImage } from '../types';
import { ImageTagsEditor } from './ImageTagsEditor';
import { ImageCollectionsEditor } from './ImageCollectionsEditor';

/** Tags and collections of the selection. Each click saves, with Undo in its message. */
export function ImageOrganizationDialog({
  images,
  workspaceId,
  onClose,
  onSaved,
}: {
  images: GeneratedImage[];
  workspaceId: string;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { t } = useT();
  const dialog = useTaskDialog(onClose);
  const [suggesting, setSuggesting] = useState(false);
  return createPortal(
    <TaskDialog
      dialog={dialog}
      title={t('library.picker.organize', { count: images.length })}
      size="md"
      initialFocus="input"
      bodyClassName="grid gap-5"
      start={
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="-ml-2"
          aria-expanded={suggesting}
          data-tooltip={t('library.picker.fromListTooltip')}
          onClick={() => setSuggesting(!suggesting)}
        >
          <Sparkles aria-hidden="true" />
          {t('library.picker.fromList')}
        </Button>
      }
      cancel={null}
      action={{ label: t('library.picker.done'), onClick: dialog.close }}
    >
      <ImageTagsEditor
        images={images}
        workspaceId={workspaceId}
        suggesting={suggesting}
        onSaved={onSaved}
      />
      {workspaceId === '@all' ? (
        <p className="text-xs text-[color:var(--wb-muted)]">{t('library.collections.scopeHint')}</p>
      ) : (
        <ImageCollectionsEditor
          workspaceId={workspaceId}
          imageIds={images.map((image) => image.id)}
          onSaved={onSaved}
        />
      )}
    </TaskDialog>,
    document.fullscreenElement ?? document.body,
  );
}
