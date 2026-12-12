import { useEffect, useRef, useState } from 'react';
import { claimStudioUpdateGuide } from '../lib/studioUpdateGuide';
import { readPendingStudioRestart } from '../services/studio-api/updates';
import { useRepositoryUpdateStatus } from './useRepositoryUpdateStatus';

export function useStudioUpdateGuide(ready: boolean) {
  const { status } = useRepositoryUpdateStatus();
  const boot = useRef<string | null>(null);
  const [isOpen, setOpen] = useState(false);

  useEffect(() => {
    if (!status) return;
    boot.current ??= status.instanceId;
    if (
      !ready ||
      isOpen ||
      status.instanceId !== boot.current ||
      !status.currentVersion ||
      (status.phase !== 'idle' && status.phase !== 'error')
    )
      return;

    // Let startup dialogs take focus first. A tab left open through a server restart
    // waits for its matching UI bundle instead of acknowledging the next build.
    let cancelled = false;
    let observer: MutationObserver | undefined;
    function check() {
      if (cancelled || document.hidden || !status || readPendingStudioRestart()) return;
      if (document.querySelector('dialog[open], [aria-modal="true"], [role="alertdialog"]')) {
        observer ??= new MutationObserver(check);
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['open', 'aria-modal'],
        });
        return;
      }
      observer?.disconnect();
      document.removeEventListener('visibilitychange', check);
      const claim = () => {
        if (!cancelled && !document.hidden && claimStudioUpdateGuide(status)) setOpen(true);
      };
      if (navigator.locks) void navigator.locks.request('cozy-studio-update-guide', claim);
      else claim();
    }
    document.addEventListener('visibilitychange', check);
    const frame = requestAnimationFrame(check);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', check);
      observer?.disconnect();
    };
  }, [status, ready, isOpen]);

  return { isOpen, open: () => setOpen(true), close: () => setOpen(false) };
}
