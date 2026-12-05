import React, { useId } from 'react';
import { useT } from '../../../lib/i18n';
import { useModalDialog } from '../hooks/useModalDialog';
import { IconAlert } from './Icons';

interface ConfirmDialogProps {
  title: string;
  body: React.ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}

/** One confirmation for the shell: project, trash and delete-forever. Replaces `window.confirm`. */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  title,
  body,
  confirmLabel,
  onConfirm,
  onClose,
}) => {
  const { t } = useT();
  const titleId = useId();
  const dialogRef = useModalDialog<HTMLDivElement>(true, onClose);
  return (
    <div
      className="fixed inset-0 z-[210] grid place-items-center studio-scrim p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="studio-dialog w-full max-w-md p-6"
      >
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-app-danger/10 text-app-danger">
          <IconAlert className="h-5 w-5" />
        </span>
        <h2 id={titleId} className="mt-5 wizard-section-title">
          {title}
        </h2>
        <p className="mt-2 text-sm leading-6 text-app-muted">{body}</p>
        <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" data-autofocus onClick={onClose} className="studio-ghost-control">
            {t('promptWizard.shell.confirm.cancel')}
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className="studio-ghost-control wizard-danger"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
