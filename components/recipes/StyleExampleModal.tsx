import { Button } from '@/components/ui/button';
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  IconCopyFilled as Copy,
  IconDownloadFilled as Download,
  IconX as Xmark,
  IconMinus as Minus,
  IconPlus as Plus,
} from '@tabler/icons-react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useImagePanZoom } from '../../lib/imagePanZoom';
import { useToastUi } from '../../contexts/GlobalContext';
import { downloadImage } from '../../utils/fileUtils';
import { t } from '../../lib/i18n';

export interface StyleExample {
  src: string;
  thumbnail: string;
  label: string;
  prompt: string;
  promptLabel: string;
  metadata: Record<string, unknown>;
}

export function StyleExampleModal({
  example,
  onClose: onClosed,
}: {
  example: StyleExample;
  onClose: () => void;
}) {
  const [dialogOpen, setDialogOpen] = React.useState(true);
  const onClose = () => setDialogOpen(false);
  const panZoom = useImagePanZoom(true, example.src);
  const { addToast } = useToastUi();
  const [dimensions, setDimensions] = useState('');
  const [error, setError] = useState(false);
  return createPortal(
    <Dialog
      open={dialogOpen}
      closeOnOutsidePress={false}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) onClosed();
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-label={example.label}
        className="style-example-modal h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-none sm:max-w-none gap-0 p-0 overflow-hidden"
        onKeyDown={(event) => event.stopPropagation()}
      >
        <header className="studio-bar">
          <strong>{example.label}</strong>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label={t('viewer.zoomOut')}
              data-tooltip={t('viewer.zoomOut')}
              onClick={panZoom.zoomOut}
            >
              <Minus width={16} />
            </Button>
            <Button
              variant="ghost"
              type="button"
              aria-label={t('compare.actualSize')}
              data-tooltip={t('compare.actualSize')}
              onClick={panZoom.actualSize}
            >
              100%
            </Button>
            <Button
              variant="ghost"
              type="button"
              aria-label={t('viewer.fitImage')}
              data-tooltip={t('viewer.fitImage')}
              onClick={panZoom.fit}
            >
              {t('compare.fit')}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label={t('viewer.zoomIn')}
              data-tooltip={t('viewer.zoomIn')}
              onClick={panZoom.zoomIn}
            >
              <Plus width={16} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label={t('viewer.downloadImage')}
              data-tooltip={t('viewer.downloadImage')}
              onClick={() => {
                void downloadImage(
                  example.src,
                  decodeURIComponent(
                    new URL(example.src, window.location.href).pathname.split('/').pop() ||
                      'style.webp',
                  ),
                ).catch(() => addToast(t('library.card.downloadFailed'), 'error'));
              }}
            >
              <Download width={17} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label={t('styleDetail.closeImage')}
              data-tooltip={t('styleDetail.closeImage')}
              data-icon-action=""
              onClick={onClose}
            >
              <Xmark width={20} />
            </Button>
          </div>
        </header>
        <div className="style-example-modal-body">
          <div
            ref={panZoom.viewportRef}
            tabIndex={0}
            role="group"
            aria-label={t('styleDetail.panZoom')}
            className="style-example-canvas"
            {...panZoom.viewportProps}
            onDoubleClick={panZoom.fit}
          >
            <img
              ref={panZoom.contentRef}
              src={example.src}
              alt={example.label}
              draggable={false}
              onError={() => setError(true)}
              onLoad={(event) => {
                setDimensions(
                  `${event.currentTarget.naturalWidth} × ${event.currentTarget.naturalHeight}`,
                );
                panZoom.onImageLoad();
                panZoom.actualSize();
              }}
            />
            {error && <p role="alert">{t('styleDetail.originalFailed')}</p>}
          </div>
          <aside>
            <h2>{example.label}</h2>
            {dimensions && <p className="text-xs text-[var(--wb-muted)]">{dimensions}</p>}
            {example.prompt && (
              <section>
                <header className="flex items-center justify-between">
                  <h3>{example.promptLabel}</h3>
                  <Button
                    variant="ghost"
                    size="icon"
                    type="button"
                    aria-label={t('styleDetail.copyImagePrompt')}
                    data-tooltip={t('styleDetail.copyImagePrompt')}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(example.prompt);
                        addToast(t('viewer.promptCopied'), 'success');
                      } catch {
                        addToast(t('viewer.copyPromptFailed'), 'error');
                      }
                    }}
                  >
                    <Copy width={16} />
                  </Button>
                </header>
                <p className="whitespace-pre-wrap break-words text-xs">{example.prompt}</p>
              </section>
            )}
            <dl>
              {Object.entries(example.metadata)
                .filter(
                  ([key, value]) =>
                    key !== 'prompt' &&
                    value != null &&
                    value !== '' &&
                    (typeof value !== 'object' || Object.keys(value).length > 0),
                )
                .map(([key, value]) => (
                  <div key={key}>
                    <dt>{key.replace(/([A-Z])/g, ' $1').replaceAll('_', ' ')}</dt>
                    <dd>{typeof value === 'string' ? value : JSON.stringify(value, null, 2)}</dd>
                  </div>
                ))}
            </dl>
          </aside>
        </div>
      </DialogContent>
    </Dialog>,
    document.body,
  );
}
