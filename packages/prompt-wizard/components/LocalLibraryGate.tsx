import React, { useState } from 'react';
import { readLegacyMigrationSource } from '../services/legacyStorage';
import { browserMigrationId, callLibrary, legacyAssetPayload } from '../services/storage';
import { connectVisualClient } from '../services/visualAnalysisClient';
import { adoptLibrarySettings, useSettingsStore } from '../store/settingsStore';

interface LibraryStatus {
  location: string;
  occupied: boolean;
  migrations: string[];
}

export function LocalLibraryGate({ onReady }: { onReady: () => void }) {
  const [location, setLocation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [paired, setPaired] = useState(false);
  const [offer, setOffer] = useState<'import' | 'replace' | null>(null);
  const [backupReady, setBackupReady] = useState(false);
  const [source, setSource] = useState<Awaited<
    ReturnType<typeof readLegacyMigrationSource>
  > | null>(null);
  const [migrationId, setMigrationId] = useState('');

  const finish = async () => {
    await adoptLibrarySettings();
    onReady();
  };

  const inspect = async () => {
    const status = await callLibrary<LibraryStatus>('migration.inspect');
    setLocation(status.location);
    let legacy: Awaited<ReturnType<typeof readLegacyMigrationSource>>;
    try {
      legacy = await readLegacyMigrationSource();
    } catch (cause) {
      throw new Error(
        cause instanceof Error
          ? cause.message
          : 'No se pudo leer la biblioteca del navegador. No se marcó como vacía.',
      );
    }
    const hasData = legacy.workspaces.length + legacy.trash.length + legacy.cozyAssets.length > 0;
    if (!hasData) {
      await finish();
      return;
    }
    const id = await browserMigrationId(legacy);
    if (status.migrations.includes(id)) {
      await finish();
      return;
    }
    setSource(legacy);
    setMigrationId(id);
    setOffer(status.occupied ? 'replace' : 'import');
    setPaired(true);
  };

  const connect = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await connectVisualClient();
      await inspect();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo vincular el servicio local.');
    } finally {
      setBusy(false);
    }
  };

  const migrate = async (mode: 'import-if-empty' | 'replace') => {
    if (!source || !migrationId) return;
    setBusy(true);
    setError('');
    try {
      await callLibrary('migration.apply', {
        migrationId,
        mode,
        ...(mode === 'replace' ? { backupConfirmed: true } : {}),
        workspaces: source.workspaces,
        trash: source.trash,
        cozyAssets: source.cozyAssets.map(legacyAssetPayload),
        preferences: useSettingsStore.getState().globalSettings,
      });
      await finish();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'No se pudo migrar la biblioteca. No se borró la copia del navegador.',
      );
    } finally {
      setBusy(false);
    }
  };

  const downloadBackup = async () => {
    setBusy(true);
    setError('');
    try {
      const backup = await callLibrary('backup.export');
      const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'prompt-wizard-library.json';
      link.click();
      URL.revokeObjectURL(url);
      setBackupReady(true);
    } catch (cause) {
      setBackupReady(false);
      setError(cause instanceof Error ? cause.message : 'No se pudo exportar el respaldo.');
    } finally {
      setBusy(false);
    }
  };

  const decline = async () => {
    setBusy(true);
    setError('');
    try {
      await finish();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron guardar las preferencias.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="local-library-title"
      className="flex h-full items-center justify-center bg-app-base p-6 text-app-text"
    >
      <form
        aria-busy={busy}
        className="w-full max-w-md space-y-4 studio-dialog p-6"
        onSubmit={(event) => void connect(event)}
      >
        <div className="space-y-2">
          <h1 id="local-library-title" className="text-lg font-semibold">
            Biblioteca local
          </h1>
          {location && (
            <p className="break-all font-mono text-xs text-app-muted">Biblioteca: {location}</p>
          )}
        </div>
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-app-danger/40 bg-app-danger/50 px-3 py-2 text-sm text-app-danger"
          >
            {error}
          </p>
        )}
        {!paired && (
          <button type="submit" className="studio-primary-control w-full" disabled={busy}>
            {busy ? 'Abriendo…' : 'Abrir biblioteca'}
          </button>
        )}
        {offer === 'import' && (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed">
              Hay proyectos en este navegador que todavía no están en la biblioteca local.
            </p>
            <button
              type="button"
              className="studio-primary-control w-full"
              disabled={busy}
              onClick={() => void migrate('import-if-empty')}
            >
              Importar biblioteca del navegador
            </button>
            <button
              type="button"
              className="studio-ghost-control w-full"
              disabled={busy}
              onClick={() => void decline()}
            >
              Continuar sin importar
            </button>
          </div>
        )}
        {offer === 'replace' && (
          <div className="space-y-3">
            <p className="text-sm leading-relaxed">
              La biblioteca local ya tiene datos. Exporta un respaldo y confirma la importación. No
              se sobrescribió nada.
            </p>
            <button
              type="button"
              className="studio-ghost-control w-full"
              disabled={busy}
              onClick={() => void downloadBackup()}
            >
              Descargar respaldo
            </button>
            <button
              type="button"
              className="studio-primary-control w-full"
              disabled={busy || !backupReady}
              onClick={() => void migrate('replace')}
            >
              Importar y reemplazar
            </button>
            <button
              type="button"
              className="studio-ghost-control w-full"
              disabled={busy}
              onClick={() => void decline()}
            >
              Continuar sin importar
            </button>
          </div>
        )}
      </form>
    </section>
  );
}
