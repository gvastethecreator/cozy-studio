import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import React from 'react';
import {
  IconX as X,
  IconUserFilled as User,
  IconDownloadFilled as Download,
  IconDatabaseFilled as Database,
  IconStack2Filled as Layers,
  IconDeviceDesktopFilled as HardDrive,
} from '@tabler/icons-react';
import type { Workspace } from '../types';

interface DashboardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  imagesCount: number;
  workspaces: Workspace[];
}

export const DashboardModal: React.FC<DashboardModalProps> = ({
  isOpen,
  onClose,
  onOpenChangeComplete,
  imagesCount,
  workspaces,
}) => {
  return (
    <Dialog
      open={isOpen}
      closeOnOutsidePress={false}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      <DialogContent
        showCloseButton={false}
        aria-label="Studio summary"
        className="vt-dashboard-modal max-w-xl sm:max-w-xl max-h-[88vh] overflow-hidden gap-0 p-0"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[color:var(--wb-line)] p-4 sm:p-6">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-[var(--wb-radius)] bg-accent-500/10 text-accent-400">
              <User width={20} height={20} />
            </div>
            <h2 className="text-sm font-semibold tracking-normal text-[color:var(--wb-ink)]">
              Studio summary
            </h2>
          </div>
          <Button
            variant="ghost"
            type="button"
            aria-label="Close dashboard"
            onClick={onClose}
            className="p-2 rounded-[var(--wb-radius)] text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] transition-colors cursor-pointer"
          >
            <X width={20} height={20} />
          </Button>
        </div>

        <div className="custom-scrollbar flex flex-1 flex-col gap-6 overflow-y-auto p-4 sm:gap-8 sm:p-8">
          <div className="flex items-center gap-4 sm:gap-6">
            <div className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-bar)] text-[color:var(--wb-muted)] sm:size-20">
              <User width={34} height={34} />
              <div className="absolute inset-0 bg-linear-to-tr from-accent-500/20 to-transparent" />
            </div>
            <div>
              <h3 className="text-xl font-semibold text-[color:var(--wb-ink)] tracking-tight">
                Local Session
              </h3>
              <div className="flex items-center gap-2 mt-1">
                <span className="px-2 py-0.5 rounded-[var(--wb-radius)] bg-accent-500/10 text-accent-400 text-[length:var(--wbp-label)] font-semibold tracking-normal">
                  Local Codex
                </span>
                <span className="size-1 rounded-full bg-[color:var(--wb-dim)]" />
                <span className="text-xs text-[color:var(--wb-muted)] font-medium">
                  Active Session
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
            <div className="p-4 rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] border border-[color:var(--wb-line)] flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <HardDrive width={14} height={14} className="text-[color:var(--wb-success)]" />
                <span className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                  Studio
                </span>
              </div>
              <p className="text-lg font-mono font-semibold text-[color:var(--wb-ink)]">Local</p>
            </div>
            <div className="p-4 rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] border border-[color:var(--wb-line)] flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <Layers width={14} height={14} className="text-blue-400" />
                <span className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                  Images loaded
                </span>
              </div>
              <p className="text-lg font-mono font-semibold text-[color:var(--wb-ink)]">
                {imagesCount}
              </p>
            </div>
            <div className="p-4 rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] border border-[color:var(--wb-line)] flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <Database width={14} height={14} className="text-purple-400" />
                <span className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
                  Workspaces
                </span>
              </div>
              <p className="text-lg font-mono font-semibold text-[color:var(--wb-ink)]">
                {workspaces.length}
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-[color:var(--wb-line)] flex justify-end">
            <p className="text-[length:var(--wbp-label)] text-[color:var(--wb-dim)] font-bold tracking-normal">
              Cozy Studio Preview
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
