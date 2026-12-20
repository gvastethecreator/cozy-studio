import { ExtensionActionButtons } from './extensions/ViewActions';
import { FileUploadInput } from '@/components/ui/file-upload';
import { Button } from '@/components/ui/button';
import React, { useState } from 'react';
import {
  IconPencilFilled as Pencil,
  IconPhotoOff,
  IconRefresh as Refresh,
  IconX as X,
} from '@tabler/icons-react';
import { WidgetNotice } from './shell/widgetParts';
import type { Attachment } from '../types';

import { useT } from '../lib/i18n';

export function ReferenceTray({
  attachments,
  onEdit,
  onRemove,
  onFiles,
  density = 'default',
  persistenceErrors,
  onRetryPersistence,
}: {
  attachments: Attachment[];
  onEdit: (attachment: Attachment) => void;
  onRemove: (id: string) => void;
  onFiles: (files: File[], replaceId?: string) => void;
  density?: 'default' | 'compact' | 'thumbs';
  persistenceErrors?: Record<string, string>;
  onRetryPersistence?: (id: string) => Promise<void>;
}) {
  const { t } = useT();
  // Keyed by id and dataUrl together: a new source (the persisted copy replacing the blob, or a
  // replaced file) has not failed, while one transient error used to stick to the id forever.
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const isCompact = density === 'compact';
  const isThumbs = density === 'thumbs';
  return (
    <>
      <div className="min-w-0 max-w-full">
        <div className="reference-tray" aria-label={t('composer.ui.refTray')}>
          {attachments.map((attachment, index) => {
            const roleLabel =
              index === 0 ? t('composer.ui.source') : t('composer.ui.detail', { index });
            const previewKey = `${attachment.id}:${attachment.dataUrl}`;
            const unavailable = failed.has(previewKey);
            const statusLabel = attachment.isProcessing
              ? t('composer.ui.uploading')
              : unavailable
                ? t('composer.ui.noPreview')
                : roleLabel;
            return (
              <div
                className={`reference-item${isThumbs ? ' is-thumb' : ''}`}
                key={attachment.id}
                data-tooltip={`${attachment.name} · ${statusLabel}`}
              >
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => onEdit(attachment)}
                  disabled={attachment.isProcessing}
                  aria-label={t('composer.ui.editName', { name: attachment.name })}
                  data-reference-edit={attachment.name}
                  aria-description={unavailable ? statusLabel : undefined}
                  className="reference-item-preview relative"
                >
                  {unavailable && (
                    <span className="absolute inset-0 grid place-items-center text-muted-foreground">
                      <IconPhotoOff aria-hidden size={20} />
                    </span>
                  )}
                  <img
                    className={unavailable ? 'invisible' : undefined}
                    src={attachment.dataUrl}
                    alt=""
                    onLoad={() =>
                      setFailed((current) => {
                        if (!current.has(previewKey)) return current;
                        const next = new Set(current);
                        next.delete(previewKey);
                        return next;
                      })
                    }
                    onError={() =>
                      setFailed((current) =>
                        current.has(previewKey) ? current : new Set(current).add(previewKey),
                      )
                    }
                  />
                </Button>
                {isThumbs ? (
                  <div className="reference-item-actions is-overlay">
                    <Button
                      variant="ghost"
                      size="icon"
                      type="button"
                      onClick={() => onEdit(attachment)}
                      disabled={attachment.isProcessing}
                      aria-label={t('composer.ui.editName', { name: attachment.name })}
                      data-reference-edit={attachment.name}
                      data-tooltip={t('composer.ui.edit')}
                      className="p-0"
                    >
                      <Pencil width={13} height={13} />
                    </Button>
                    <label className="relative cursor-pointer">
                      <Refresh width={13} height={13} aria-hidden="true" />
                      <FileUploadInput
                        accept="image/*"
                        aria-label={t('composer.ui.replaceName', { name: attachment.name })}
                        className="absolute inset-0 size-full cursor-pointer opacity-0"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (!file) return;
                          onFiles([file], attachment.id);
                          event.target.value = '';
                        }}
                      />
                    </label>
                    <Button
                      variant="ghost"
                      type="button"
                      onClick={() => onRemove(attachment.id)}
                      aria-label={t('composer.ui.removeName', { name: attachment.name })}
                      data-tooltip={t('composer.ui.remove')}
                      className="reference-item-remove p-0"
                    >
                      <X width={13} height={13} />
                    </Button>
                  </div>
                ) : (
                  <div className="min-w-0 flex-1">
                    <span
                      className="reference-item-copy block truncate"
                      data-tooltip={attachment.name}
                    >
                      {attachment.name}
                    </span>
                    <span className="reference-item-copy block text-xs text-[color:var(--wb-muted)]">
                      {statusLabel}
                    </span>
                    <div className="reference-item-actions flex gap-3 text-xs">
                      <Button
                        variant="ghost"
                        type="button"
                        onClick={() => onEdit(attachment)}
                        disabled={attachment.isProcessing}
                        aria-label={t('composer.ui.editName', { name: attachment.name })}
                        data-reference-edit={attachment.name}
                        data-tooltip={t('composer.ui.edit')}
                        className="inline-flex size-(--control-height-sm) items-center justify-center rounded-md text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
                      >
                        <Pencil width={14} height={14} />
                        {isCompact ? null : (
                          <span className="sr-only">{t('composer.ui.edit')}</span>
                        )}
                      </Button>
                      <ExtensionActionButtons
                        placement="reference"
                        className="size-(--control-height-sm)"
                        disabled={attachment.isProcessing}
                        context={{
                          reference: {
                            name: attachment.name,
                            dataUrl: attachment.sourceUrl || attachment.dataUrl,
                          },
                        }}
                      />
                      <label className="relative inline-flex size-(--control-height-sm) cursor-pointer items-center justify-center rounded-md text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]">
                        <Refresh width={14} height={14} aria-hidden="true" />
                        <FileUploadInput
                          accept="image/*"
                          aria-label={t('composer.ui.replaceName', { name: attachment.name })}
                          className="absolute inset-0 size-full opacity-0 cursor-pointer"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (!file) return;
                            onFiles([file], attachment.id);
                            event.target.value = '';
                          }}
                        />
                      </label>
                      <Button
                        variant="ghost"
                        type="button"
                        onClick={() => onRemove(attachment.id)}
                        aria-label={t('composer.ui.removeName', { name: attachment.name })}
                        data-tooltip={t('composer.ui.remove')}
                        className="inline-flex size-(--control-height-sm) items-center justify-center rounded-md text-[color:var(--wb-muted)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)]"
                      >
                        <X width={14} height={14} />
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {attachments
        .filter((attachment) => persistenceErrors?.[attachment.id])
        .map((attachment) => {
          const message = persistenceErrors?.[attachment.id] ?? '';
          return (
            <div className="reference-save-error" key={attachment.id}>
              <WidgetNotice tone="danger" alert>
                <span
                  className="block truncate text-xs font-semibold text-[color:var(--wb-ink)]"
                  data-tooltip={attachment.name}
                >
                  {attachment.name}
                </span>
                <span className="mt-0.5 line-clamp-2 text-xs leading-5" data-tooltip={message}>
                  {message}
                </span>
                <span className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={attachment.isProcessing || !onRetryPersistence}
                    onClick={() => void onRetryPersistence?.(attachment.id)}
                  >
                    {attachment.isProcessing
                      ? t('library.picker.saving')
                      : t('composer.ui.retrySave')}
                  </Button>
                  <Button type="button" size="sm" variant="secondary" asChild>
                    <a href={attachment.dataUrl} download={attachment.name}>
                      {t('composer.ui.saveCopy')}
                    </a>
                  </Button>
                </span>
              </WidgetNotice>
            </div>
          );
        })}
    </>
  );
}
