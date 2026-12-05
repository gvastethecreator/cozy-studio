import React, { useCallback, useEffect, useRef, useState } from 'react';
import { connectVisualClient } from '../services/visualAnalysisClient';
import { adoptLibrarySettings } from '../store/settingsStore';
import { IconLoader } from './Icons';

/** Opens the local library on mount. A card appears only when opening fails. */
export function LocalLibraryGate({ onReady }: { onReady: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const attempt = useRef(0);

  const open = useCallback(async () => {
    const current = ++attempt.current;
    setBusy(true);
    setError('');
    try {
      await connectVisualClient();
      await adoptLibrarySettings();
      if (current === attempt.current) onReady();
    } catch (cause) {
      if (current !== attempt.current) return;
      setError(cause instanceof Error ? cause.message : 'No se pudo abrir la biblioteca local.');
      setBusy(false);
    }
  }, [onReady]);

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
          Abriendo la biblioteca…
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
          No se pudo abrir la biblioteca
        </h1>
        <p
          role="alert"
          className="rounded-lg border border-app-danger/40 bg-app-danger/50 px-3 py-2 text-sm text-app-danger"
        >
          {error}
        </p>
        <button type="button" className="studio-primary-control w-full" onClick={() => void open()}>
          Reintentar
        </button>
      </div>
    </section>
  );
}
