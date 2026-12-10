import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import React from 'react';
import {
  IconTrashFilled as Trash2,
  IconRefresh as RotateCcw,
  IconX as X,
  IconTrashFilled as Trash,
  IconAlertCircleFilled as AlertCircle,
} from '@tabler/icons-react';
import type { ArchivedImageGroup } from '../lib/studioCatalogTrashView';
import { formatDateTime } from '../lib/i18n';

interface TrashModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  trash: ArchivedImageGroup[];
  onRestore: (batchId: string) => void;
  onRestoreAll: () => void;
  onEmpty: () => void;
}

export const TrashModal: React.FC<TrashModalProps> = ({
  isOpen,
  onClose,
  onOpenChangeComplete,
  trash,
  onRestore,
  onRestoreAll,
  onEmpty,
}) => {
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <DialogContent
        showCloseButton={false}
        aria-label="Archive"
        className="max-w-4xl sm:max-w-4xl max-h-[88vh] overflow-hidden gap-0 p-0"
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-4 sm:items-center sm:p-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] p-2.5 text-[color:var(--wb-ink)]">
              <Trash2 width={20} height={20} />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold tracking-normal text-[color:var(--wb-ink)] sm:text-lg">
                Archive
              </h2>
              <p className="text-[length:var(--wbp-label)] text-[color:var(--wb-muted)] tracking-normal">
                {trash.length} {trash.length === 1 ? 'image group' : 'image groups'} available to
                restore
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            {trash.length > 0 && (
              <>
                <Button
                  variant="secondary"
                  type="button"
                  onClick={onRestoreAll}
                  className="flex items-center gap-2 font-normal"
                >
                  <RotateCcw width={14} height={14} />
                  <span>Restore All</span>
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  onClick={onEmpty}
                  className="flex items-center gap-2 font-normal text-[color:var(--wb-danger)] hover:text-[color:var(--wb-danger)]"
                >
                  <Trash width={14} height={14} />
                  <span>Delete permanently</span>
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              type="button"
              aria-label="Close archive"
              onClick={onClose}
              className="p-2 rounded-[var(--wb-radius)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)] transition-colors cursor-pointer"
            >
              <X width={20} height={20} />
            </Button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 custom-scrollbar">
          {trash.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-20">
              <div className="size-16 rounded-full bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] flex items-center justify-center text-[color:var(--wb-dim)] mb-4">
                <Trash2 width={32} height={32} />
              </div>
              <h3 className="text-[color:var(--wb-muted)] font-bold tracking-normal text-sm mb-1">
                Archive is empty
              </h3>
              <p className="text-[color:var(--wb-dim)] text-xs max-w-[240px]">
                Images archived appear here until you restore or permanently delete them.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {trash.map((group) => (
                <div
                  key={group.id}
                  className="group flex flex-col gap-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] p-3 transition-[background-color,border-color,box-shadow] hover:border-[color:var(--wb-border)] sm:flex-row sm:items-center sm:gap-4 sm:p-4"
                >
                  <div className="size-20 rounded-[var(--wb-radius)] overflow-hidden bg-[color:var(--wb-well)] flex-shrink-0 border border-[color:var(--wb-line)]">
                    {group.thumbnail && (
                      <img src={group.thumbnail} className="size-full object-cover " alt="" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-muted)] tracking-normal">
                        {formatDateTime(group.createdAt)}
                      </span>
                      <span className="size-1 rounded-full bg-[color:var(--wb-bar)]" />
                      <span className="text-[length:var(--wbp-label)] font-bold text-accent-500 tracking-normal">
                        {group.workspaceId || 'Default'}
                      </span>
                    </div>
                    <h4 className="text-xs text-[color:var(--wb-ink)] font-medium line-clamp-1 mb-2">
                      {group.prompt}
                    </h4>
                    <div className="flex items-center gap-2 text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]">
                      <span>
                        {group.imageCount} {group.imageCount === 1 ? 'image' : 'images'}
                      </span>
                      {group.model ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{group.model}</span>
                        </>
                      ) : null}
                    </div>
                  </div>

                  <Button
                    variant="secondary"
                    type="button"
                    aria-label={`Restore batch ${group.id}`}
                    onClick={() => onRestore(group.id)}
                    data-tooltip="Restore image group"
                    className="flex h-(--control-height) w-full items-center justify-center font-normal sm:w-auto"
                  >
                    <RotateCcw width={18} height={18} />
                    <span>Restore</span>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-[color:var(--wb-well)] border-t border-[color:var(--wb-line)] flex items-center gap-3">
          <AlertCircle width={14} height={14} className="text-[color:var(--wb-dim)]" />
          <p className="text-[length:var(--wbp-label)] text-[color:var(--wb-dim)] tracking-normal">
            Restore images to return them to their workspace. Deleting permanently removes them.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
};
