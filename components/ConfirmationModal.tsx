import { Button, type ButtonProps } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import React from 'react';
import {
  IconAlertTriangleFilled as AlertTriangle,
  IconRefresh as RotateCcw,
  IconShieldExclamation as ShieldAlert,
  IconX as X,
} from '@tabler/icons-react';

import type { ConfirmationTone } from '../hooks/useStudioActionConfirmations';
import { t } from '../lib/i18n';

interface ConfirmationModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  confirmStatus?: ButtonProps['status'];
  confirmPendingLabel?: React.ReactNode;
  tone?: ConfirmationTone;
  details?: string[];
  note?: string;
  /** The facts behind the choice, as aligned rows, above the note. */
  children?: React.ReactNode;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}

const TONE_STYLES: Record<
  ConfirmationTone,
  { icon: React.ReactNode; shell: string; button: string }
> = {
  danger: {
    icon: <ShieldAlert width={18} height={18} />,
    shell:
      'bg-[color-mix(in_oklab,var(--wb-danger)_12%,transparent)] text-[color:var(--wb-danger)]',
    button:
      'bg-[color-mix(in_oklab,var(--wb-danger)_12%,transparent)] text-[color:var(--wb-danger)] hover:bg-[color-mix(in_oklab,var(--wb-danger)_18%,transparent)]',
  },
  warning: {
    icon: <AlertTriangle width={18} height={18} />,
    shell:
      'bg-[color-mix(in_oklab,var(--wb-warning)_12%,transparent)] text-[color:var(--wb-warning)]',
    button:
      'bg-[color-mix(in_oklab,var(--wb-warning)_12%,transparent)] text-[color:var(--wb-warning)] hover:bg-[color-mix(in_oklab,var(--wb-warning)_18%,transparent)]',
  },
  accent: {
    icon: <RotateCcw width={18} height={18} />,
    shell: 'bg-accent-tint text-accent-ink',
    button:
      'bg-accent-tint text-[color:var(--wb-ink)] hover:bg-[color-mix(in_oklab,var(--accent-tint),var(--wb-ink)_6%)]',
  },
};

export const ConfirmationModal: React.FC<ConfirmationModalProps> = ({
  isOpen,
  title,
  description,
  confirmLabel,
  cancelLabel = t('confirm.cancel'),
  confirmStatus,
  confirmPendingLabel,
  tone = 'danger',
  details,
  note,
  children,
  onClose,
  onConfirm,
}) => {
  const toneStyles = TONE_STYLES[tone];
  const confirmBusy = confirmStatus === 'pending';

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !confirmBusy) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-label={title}
        className="gap-0 overflow-y-auto p-0 wrap-anywhere"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[color:var(--wb-line)] p-4 sm:p-6 bg-[color:var(--wb-panel)]">
          <div className="flex min-w-0 items-start gap-3">
            <div
              className={`flex size-11 shrink-0 items-center justify-center rounded-[var(--wb-radius)] ${toneStyles.shell}`}
            >
              {toneStyles.icon}
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base font-semibold tracking-normal text-[color:var(--wb-ink)]">
                {title}
              </DialogTitle>
              <DialogDescription className="mt-2 text-sm leading-relaxed text-[color:var(--wb-ink)]">
                {description}
              </DialogDescription>
            </div>
          </div>
          <Button
            variant="ghost"
            type="button"
            aria-label={t('confirm.close')}
            data-tooltip={t('confirm.close')}
            data-icon-action=""
            disabled={confirmBusy}
            onClick={onClose}
            className="rounded-[var(--wb-radius)] p-2 text-[color:var(--wb-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] hover:text-[color:var(--wb-ink)] cursor-pointer"
          >
            <X width={18} height={18} />
          </Button>
        </div>

        {(details?.length || children || note) && (
          <div className="min-h-24 space-y-3 overflow-y-auto border-b border-[color:var(--wb-line)] p-4 sm:px-6 sm:py-5">
            {details?.length ? (
              <ul className="space-y-2">
                {details.map((detail) => (
                  <li
                    key={detail}
                    className="flex items-start gap-2 text-xs leading-relaxed text-[color:var(--wb-muted)]"
                  >
                    <span className="mt-1 size-1.5 shrink-0 rounded-full bg-current opacity-60" />
                    <span>{detail}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {children ? <div className="text-[length:var(--wbp-label)]">{children}</div> : null}
            {note ? (
              <p className="text-[length:var(--wbp-label)] leading-relaxed whitespace-pre-wrap text-[color:var(--wb-muted)]">
                {note}
              </p>
            ) : null}
          </div>
        )}

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 p-4 sm:gap-3 sm:p-6 bg-[color:var(--wb-well)]">
          <Button
            variant="ghost"
            type="button"
            disabled={confirmBusy}
            onClick={onClose}
            className="h-(--control-height) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)] px-4 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)] transition-[color,background-color,border-color,opacity,box-shadow,transform] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)] hover:text-[color:var(--wb-ink)] cursor-pointer"
          >
            {cancelLabel}
          </Button>
          <Button
            variant="ghost"
            type="button"
            status={confirmStatus}
            pendingLabel={confirmPendingLabel}
            onClick={() => void onConfirm()}
            className={`h-(--control-height) rounded-[var(--wb-radius)] px-4 text-[length:var(--wbp-label)] font-semibold tracking-normal transition-[color,background-color,border-color,opacity,box-shadow,transform] cursor-pointer ${toneStyles.button}`}
          >
            {confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
