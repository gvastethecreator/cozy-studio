import { Button, type ButtonProps } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import React from 'react';
import {
  IconAlertTriangleFilled as AlertTriangle,
  IconCheck as Check,
  IconRefresh as RotateCcw,
  IconShieldExclamation as ShieldAlert,
  IconTrash as Trash,
  IconX as X,
} from '@tabler/icons-react';

import type { ConfirmationRequest, ConfirmationTone } from '../hooks/useStudioActionConfirmations';
import { t, useT } from '../lib/i18n';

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
  kept?: ConfirmationRequest['kept'];
  confirmWord?: string;
  aside?: ConfirmationRequest['aside'];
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
      'bg-[color-mix(in_oklab,var(--wb-danger)_12%,transparent)] text-[color:var(--wb-danger)]',
  },
  warning: {
    icon: <AlertTriangle width={18} height={18} />,
    shell:
      'bg-[color-mix(in_oklab,var(--wb-warning)_12%,transparent)] text-[color:var(--wb-warning)]',
    button:
      'bg-[color-mix(in_oklab,var(--wb-warning)_12%,transparent)] text-[color:var(--wb-warning)]',
  },
  accent: {
    icon: <RotateCcw width={18} height={18} />,
    shell: 'bg-accent-tint text-accent-ink',
    button: 'bg-accent-tint text-[color:var(--wb-ink)]',
  },
};

function FactList({ items, kept }: { items: string[]; kept?: boolean }) {
  const { t } = useT();
  const Icon = kept ? Check : Trash;
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold text-[color:var(--wb-ink)]">
        {t(kept ? 'confirm.kept' : 'confirm.deleted')}
      </h3>
      <ul className="space-y-2">
        {items.map((item) => (
          <li
            key={item}
            className="flex items-start gap-2 text-xs leading-relaxed text-[color:var(--wb-muted)]"
          >
            <Icon
              size={14}
              aria-hidden="true"
              className={`mt-0.5 shrink-0 ${kept ? 'text-[color:var(--wb-success)]' : 'text-[color:var(--wb-danger)]'}`}
            />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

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
  kept,
  confirmWord,
  aside,
  note,
  children,
  onClose,
  onConfirm,
}) => {
  const toneStyles = TONE_STYLES[tone];
  const confirmBusy = confirmStatus === 'pending';
  const wordId = React.useId();
  const [typed, setTyped] = React.useState('');
  // Each opening starts empty, also when the dialog stays mounted.
  const [wasOpen, setWasOpen] = React.useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (isOpen) setTyped('');
  }
  const wordMissing =
    Boolean(confirmWord) && typed.trim().toLocaleUpperCase() !== confirmWord?.toLocaleUpperCase();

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
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border p-4 sm:p-6 bg-[color:var(--wb-panel)]">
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
            className="rounded-[var(--wb-radius)] p-2 text-[color:var(--wb-muted)] transition-colors hover:text-[color:var(--wb-ink)] cursor-pointer"
          >
            <X width={18} height={18} />
          </Button>
        </div>

        {(details?.length || children || note) && (
          <div className="min-h-24 space-y-3 overflow-y-auto border-b border-border p-4 sm:px-6 sm:py-5">
            {kept?.length && details?.length ? (
              <div className="space-y-4">
                <FactList items={details} />
                <FactList items={kept} kept />
              </div>
            ) : details?.length ? (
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

        {confirmWord ? (
          <form
            className="grid shrink-0 gap-2 border-b border-border p-4 sm:px-6"
            onSubmit={(event) => {
              event.preventDefault();
              if (!wordMissing && !confirmBusy) void onConfirm();
            }}
          >
            <label htmlFor={wordId} className="text-sm font-semibold text-[color:var(--wb-ink)]">
              {t('confirm.typeWord', { word: confirmWord })}
            </label>
            <Input
              id={wordId}
              value={typed}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setTyped(event.target.value)}
            />
          </form>
        ) : null}

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 p-4 sm:gap-3 sm:p-6 bg-[color:var(--wb-well)]">
          {aside ? (
            <Button
              variant="secondary"
              type="button"
              disabled={confirmBusy}
              data-tooltip={aside.tip}
              onClick={() => {
                onClose();
                aside.run();
              }}
              className="mr-auto h-(--control-height) rounded-[var(--wb-radius)] px-4 text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)] max-sm:basis-full"
            >
              {aside.label}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            type="button"
            disabled={confirmBusy}
            onClick={onClose}
            className="h-(--control-height) rounded-[var(--wb-radius)] border border-border bg-[color:var(--wb-well)] px-4 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)] transition-[color,background-color,border-color,opacity,box-shadow,transform] hover:text-[color:var(--wb-ink)] cursor-pointer"
          >
            {cancelLabel}
          </Button>
          <Button
            variant="ghost"
            type="button"
            status={confirmStatus}
            disabled={wordMissing}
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
