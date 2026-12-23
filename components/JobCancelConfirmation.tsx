import { useCallback, useEffect, useRef, useState } from 'react';
import { registerJobCancelConfirmer } from '../lib/jobCancelConfirmation';
import { useT } from '../lib/i18n';
import { jobNameForLabel } from './jobs/jobListModel';
import { ConfirmationModal } from './ConfirmationModal';

/**
 * Asks before a running job stops. The provider may already be working on it, so a stray click on
 * Cancel would lose that work; queued jobs cancel without asking.
 */
export function JobCancelConfirmation() {
  const { t } = useT();
  // The prompt stays after closing, so the dialog text does not change while it fades out.
  const [pending, setPending] = useState({ open: false, prompt: '', count: 1 });
  const resolveRef = useRef<((confirmed: boolean) => void) | null>(null);

  const settle = useCallback((confirmed: boolean) => {
    resolveRef.current?.(confirmed);
    resolveRef.current = null;
    setPending((previous) => ({ ...previous, open: false }));
  }, []);

  useEffect(
    () =>
      registerJobCancelConfirmer(
        ({ prompt, count = 1 }) =>
          new Promise<boolean>((resolve) => {
            // A newer request replaces an open one; the older job keeps running.
            resolveRef.current?.(false);
            resolveRef.current = resolve;
            setPending({ open: true, prompt, count });
          }),
      ),
    [],
  );
  useEffect(() => () => resolveRef.current?.(false), []);

  return (
    <ConfirmationModal
      isOpen={pending.open}
      title={t('jobs.cancelConfirm.title', { count: pending.count })}
      description={t('jobs.cancelConfirm.description', {
        prompt: jobNameForLabel(pending.prompt || t('jobs.row.untitled')),
      })}
      confirmLabel={t('jobs.cancelConfirm.confirm', { count: pending.count })}
      cancelLabel={t('jobs.cancelConfirm.keep')}
      tone="warning"
      onClose={() => settle(false)}
      onConfirm={() => settle(true)}
    />
  );
}
