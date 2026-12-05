import { useCallback, useEffect, useState } from 'react';
import { Download, Trash, Upload } from 'iconoir-react';
import { useT } from '../../lib/i18n';
import { AnalysisClientsSettings } from '../../packages/prompt-wizard/components/AnalysisClientsSettings';
import {
  callLibrary,
  eraseWizardLibrary,
  exportDatabase,
  importDatabase,
  MAX_LIBRARY_BACKUP_BYTES,
  onLibraryChanged,
  watchLibraryRevision,
} from '../../packages/prompt-wizard/services/storage';
import {
  adoptLibrarySettings,
  ensureLibrarySettings,
  useSettingsStore,
} from '../../packages/prompt-wizard/store/settingsStore';
import type { GlobalSettings } from '../../packages/prompt-wizard/types';

type LibraryStatus = { location: string; libraryId: string };

/** Prompt Wizard's own section in Cozy Settings. Changes apply at once, like Tags & collections. */
export function SettingsPromptWizardPanel() {
  const { t } = useT();
  const settings = useSettingsStore((state) => state.globalSettings);
  const settingsStatus = useSettingsStore((state) => state.settingsStatus);
  const settingsError = useSettingsStore((state) => state.settingsError);
  const updateGlobalSettings = useSettingsStore((state) => state.updateGlobalSettings);
  const ready = settingsStatus === 'ready';
  const [library, setLibrary] = useState<LibraryStatus | null>(null);
  const [libraryError, setLibraryError] = useState('');
  const [backupFile, setBackupFile] = useState<File | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState('');
  const [backupDownload, setBackupDownload] = useState<{ url: string; name: string } | null>(null);
  const [confirmErase, setConfirmErase] = useState(false);
  const [eraseBusy, setEraseBusy] = useState(false);
  const [eraseMessage, setEraseMessage] = useState('');

  const readStatus = useCallback(() => {
    callLibrary<LibraryStatus>('status')
      .then((status) => {
        setLibrary(status);
        setLibraryError('');
      })
      .catch((error) =>
        setLibraryError(
          error instanceof Error ? error.message : t('promptWizard.settings.details.libraryError'),
        ),
      );
  }, [t]);

  // Settings reads the library itself, also when the Wizard tab was never opened, and
  // follows changes from other tabs and agents through Cozy's event stream.
  useEffect(() => {
    void ensureLibrarySettings().catch(() => undefined);
    readStatus();
    const release = watchLibraryRevision();
    const unsubscribe = onLibraryChanged(() => {
      void adoptLibrarySettings().catch(() => undefined);
      readStatus();
    });
    return () => {
      unsubscribe();
      release();
    };
  }, [readStatus]);
  useEffect(
    () => () => {
      if (backupDownload) URL.revokeObjectURL(backupDownload.url);
    },
    [backupDownload],
  );

  const runBackup = async (restore: boolean) => {
    setBackupBusy(true);
    setBackupMessage('');
    try {
      if (restore) {
        if (!backupFile) return;
        if (backupFile.size > MAX_LIBRARY_BACKUP_BYTES)
          throw new Error(t('promptWizard.settings.data.tooBig'));
        await importDatabase(await backupFile.text());
        setBackupFile(null);
        setBackupMessage(t('promptWizard.settings.data.restored'));
      } else {
        const data = await exportDatabase();
        const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
        setBackupDownload({ url, name: `wizard-backup-${Date.now()}.json` });
        setBackupMessage(t('promptWizard.settings.data.exported'));
      }
    } catch (error) {
      setBackupMessage(
        error instanceof Error ? error.message : t('promptWizard.settings.data.failed'),
      );
    } finally {
      setBackupBusy(false);
    }
  };

  const erase = async () => {
    setEraseBusy(true);
    setEraseMessage('');
    try {
      const result = await eraseWizardLibrary();
      setEraseMessage(
        result.backupPath
          ? t('promptWizard.settings.erase.done', { path: result.backupPath })
          : t('promptWizard.settings.erase.nothing'),
      );
    } catch (error) {
      setEraseMessage(
        error instanceof Error && error.message
          ? `${t('promptWizard.settings.erase.failed')} ${error.message}`
          : t('promptWizard.settings.erase.failed'),
      );
    } finally {
      setEraseBusy(false);
    }
  };

  return (
    <section className="settings-form-stack">
      <p className="studio-muted text-sm">{t('promptWizard.settings.intro')}</p>
      {settingsStatus === 'loading' && (
        <p role="status" className="studio-list-row px-3 py-2 text-sm">
          {t('promptWizard.settings.loading')}
        </p>
      )}
      {settingsStatus === 'error' && (
        <div role="alert" className="studio-list-row flex flex-wrap items-center gap-3 px-3 py-2">
          <p className="flex-1 text-sm">
            {t('promptWizard.settings.loadFailed', { reason: settingsError ?? '' })}
          </p>
          <button
            type="button"
            className="studio-ghost-control px-3"
            onClick={() => void adoptLibrarySettings().catch(() => undefined)}
          >
            {t('promptWizard.settings.retry')}
          </button>
        </div>
      )}
      {ready && settingsError && (
        <p role="alert" className="studio-list-row px-3 py-2 text-sm">
          {settingsError}
        </p>
      )}
      {ready && (
        <>
          <AnalysisClientsSettings
            settings={settings}
            onUpdate={(next: GlobalSettings) => updateGlobalSettings(next)}
          />
          <div className="settings-group">
            <h3>{t('promptWizard.settings.fidelity.heading')}</h3>
            <label className="settings-row">
              <span>
                <strong>{t('promptWizard.settings.fidelity.label')}</strong>
                <small>{t('promptWizard.settings.fidelity.hint')}</small>
              </span>
              <input
                type="checkbox"
                aria-label={t('promptWizard.settings.fidelity.label')}
                checked={settings.enableHighFidelity}
                onChange={(event) =>
                  updateGlobalSettings({ enableHighFidelity: event.target.checked })
                }
              />
            </label>
          </div>
        </>
      )}
      <div className="settings-group space-y-3">
        <h3>{t('promptWizard.settings.data.heading')}</h3>
        <p className="studio-muted text-sm">{t('promptWizard.settings.data.body')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="studio-ghost-control px-3"
            disabled={backupBusy || eraseBusy}
            onClick={() => void runBackup(false)}
          >
            <Download className="size-4" aria-hidden="true" />{' '}
            {t('promptWizard.settings.data.export')}
          </button>
          {backupDownload && (
            <a
              href={backupDownload.url}
              download={backupDownload.name}
              className="studio-ghost-control px-3"
            >
              <Download className="size-4" aria-hidden="true" />{' '}
              {t('promptWizard.settings.data.download')}
            </a>
          )}
        </div>
        <label className="block space-y-2 text-sm">
          {t('promptWizard.settings.data.choose')}
          <input
            type="file"
            accept="application/json,.json"
            disabled={backupBusy || eraseBusy}
            className="block w-full min-w-0 text-xs"
            onChange={(event) => {
              setBackupFile(event.target.files?.[0] ?? null);
              setBackupMessage('');
            }}
          />
        </label>
        {backupFile && (
          <>
            <p className="break-words text-sm leading-relaxed text-[color:var(--wb-warning)]">
              {t('promptWizard.settings.data.warn', { name: backupFile.name })}
            </p>
            <button
              type="button"
              className="studio-ghost-control px-3"
              disabled={backupBusy || eraseBusy}
              onClick={() => void runBackup(true)}
            >
              <Upload className="size-4" aria-hidden="true" />{' '}
              {backupBusy
                ? t('promptWizard.settings.data.restoring')
                : t('promptWizard.settings.data.restore')}
            </button>
          </>
        )}
        {backupMessage && (
          <p role="status" className="text-sm">
            {backupMessage}
          </p>
        )}
        <div className="space-y-2 border-t border-app-line pt-3">
          <p className="studio-muted text-sm">{t('promptWizard.settings.erase.body')}</p>
          {confirmErase ? (
            <div role="group" aria-label={t('promptWizard.settings.erase.confirmTitle')}>
              <p className="text-sm font-semibold">
                {t('promptWizard.settings.erase.confirmTitle')}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="studio-ghost-control px-3 text-[color:var(--wb-danger)]!"
                  onClick={() => {
                    setConfirmErase(false);
                    void erase();
                  }}
                >
                  <Trash className="size-4" aria-hidden="true" />{' '}
                  {t('promptWizard.settings.erase.confirm')}
                </button>
                <button
                  type="button"
                  className="studio-ghost-control px-3"
                  onClick={() => setConfirmErase(false)}
                >
                  {t('promptWizard.shell.confirm.cancel')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="studio-ghost-control px-3 text-[color:var(--wb-danger)]!"
              disabled={backupBusy || eraseBusy}
              onClick={() => {
                setEraseMessage('');
                setConfirmErase(true);
              }}
            >
              <Trash className="size-4" aria-hidden="true" />{' '}
              {eraseBusy
                ? t('promptWizard.settings.erase.busy')
                : t('promptWizard.settings.erase.button')}
            </button>
          )}
          {eraseMessage && (
            <p role="status" className="break-all text-sm">
              {eraseMessage}
            </p>
          )}
        </div>
      </div>
      <div className="settings-group">
        <h3>{t('promptWizard.settings.generate.heading')}</h3>
        <p className="studio-muted text-sm">{t('promptWizard.settings.generate.body')}</p>
      </div>
      <details className="settings-disclosure">
        <summary>{t('promptWizard.settings.details.summary')}</summary>
        <div className="space-y-3 text-sm">
          {libraryError && <p role="alert">{libraryError}</p>}
          {library && (
            <dl className="space-y-1 text-xs">
              <dt className="studio-muted">{t('promptWizard.settings.details.location')}</dt>
              <dd className="break-all font-mono">{library.location}</dd>
              <dt className="studio-muted">{t('promptWizard.settings.details.libraryId')}</dt>
              <dd className="break-all font-mono">{library.libraryId}</dd>
            </dl>
          )}
          <p className="studio-muted leading-relaxed">
            {t('promptWizard.settings.details.agentsJson')}
          </p>
          <p className="studio-muted leading-relaxed">{t('promptWizard.settings.details.mcp')}</p>
        </div>
      </details>
    </section>
  );
}
