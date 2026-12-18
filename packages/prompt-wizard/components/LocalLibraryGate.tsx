import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../../../lib/i18n';
import { ensureLibrarySettings } from '../store/settingsStore';
import { IconLoader } from './Icons';

/** Reads the local library on mount. A card appears only when reading fails. */
export function LocalLibraryGate({ onReady }: { onReady: () => void }) {
  const { t } = useT();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const attempt = useRef(0);

  const open = useCallback(async () => {
    const current = ++attempt.current;
    setBusy(true);
    setError('');
    try {
      await ensureLibrarySettings();
      if (current === attempt.current) {
        onReady();
      }
    } catch (cause) {
      if (current !== attempt.current) return;
      setError(
        cause instanceof Error && cause.message
          ? cause.message
          : t('promptWizard.shell.library.failed'),
      );
    } finally {
      if (current === attempt.current) setBusy(false);
    }
  }, [onReady, t]);

  useEffect(() => {
    void open();
    return () => {
      attempt.current += 1;
    };
  }, [open]);

  if (busy) {
    return (
      <div
        className="grid h-full place-items-center bg-app-base text-app-muted"
        role="status"
        aria-live="polite"
      >
        <div className="flex items-center gap-3">
          <IconLoader className="h-4 w-4 animate-spin text-brand-300" />
          {t('promptWizard.shell.library.opening')}
        </div>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="local-library-title"
      className="flex h-full items-center justify-center bg-app-base p-6 text-app-text"
    >
      <div className="w-full max-w-md space-y-4 studio-dialog p-6">
        <h1 id="local-library-title" className="text-lg font-semibold">
          {t('promptWizard.shell.library.failedTitle')}
        </h1>
        <p
          role="alert"
          className="rounded-lg border border-app-danger/40 bg-app-danger/50 px-3 py-2 text-sm text-app-danger"
        >
          {error}
        </p>
        <button type="button" className="studio-primary-control w-full" onClick={() => void open()}>
          {t('promptWizard.shell.library.retry')}
        </button>
      </div>
    </section>
  );
}
