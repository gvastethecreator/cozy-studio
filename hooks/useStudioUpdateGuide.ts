import { useEffect, useRef, useState } from 'react';
import { claimStudioUpdateGuide } from '../lib/studioUpdateGuide';
import { readPendingStudioRestart } from '../services/studio-api/updates';
import { useRepositoryUpdateStatus } from './useRepositoryUpdateStatus';

export const STUDIO_OPEN_UPDATE_GUIDE_EVENT = 'cozy-studio:open-update-guide';

export function openStudioUpdateGuide() {
  window.dispatchEvent(new CustomEvent(STUDIO_OPEN_UPDATE_GUIDE_EVENT));
}

function hasOpenModalDialog() {
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      'dialog[open]:not([aria-modal="false"]), [aria-modal="true"], [role="alertdialog"]',
    ),
  ).some(
    (dialog) =>
      !dialog.closest('[inert], [hidden], [aria-hidden="true"]') &&
      dialog.getClientRects().length > 0,
  );
}

export function useStudioUpdateGuide(ready: boolean) {
  const { status } = useRepositoryUpdateStatus();
  const boot = useRef<string | null>(null);
  const [isOpen, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let observer: MutationObserver | undefined;
    const openWhenClear = () => {
      if (cancelled) return;
      if (hasOpenModalDialog()) {
        observer ??= new MutationObserver(openWhenClear);
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['open', 'aria-modal', 'inert', 'hidden', 'aria-hidden'],
        });
        return;
      }
      observer?.disconnect();
      observer = undefined;
      setOpen(true);
    };
    const onOpenRequested = () => openWhenClear();
    window.addEventListener(STUDIO_OPEN_UPDATE_GUIDE_EVENT, onOpenRequested);
    return () => {
      cancelled = true;
      observer?.disconnect();
      window.removeEventListener(STUDIO_OPEN_UPDATE_GUIDE_EVENT, onOpenRequested);
    };
  }, []);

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
      if (hasOpenModalDialog()) {
        observer ??= new MutationObserver(check);
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['open', 'aria-modal', 'inert', 'hidden', 'aria-hidden'],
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
