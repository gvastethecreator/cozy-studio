import { useEffect, useState } from 'react';
import { Download, Upload } from 'iconoir-react';
import { useT } from '../../lib/i18n';
import { AnalysisClientsSettings } from '../../packages/prompt-wizard/components/AnalysisClientsSettings';
import {
  disconnectVisualClient,
  hasVisualConnection,
} from '../../packages/prompt-wizard/services/visualAnalysisClient';
import { replaceProviderCapabilities } from '../../packages/prompt-wizard/domain/analysis/providers';
import {
  callLibrary,
  exportDatabase,
  importDatabase,
  MAX_LIBRARY_BACKUP_BYTES,
} from '../../packages/prompt-wizard/services/storage';
import { useSettingsStore } from '../../packages/prompt-wizard/store/settingsStore';
import type { GlobalSettings } from '../../packages/prompt-wizard/types';

/** Prompt Wizard's own section in Cozy Settings. Changes apply at once, like Tags & collections. */
export function SettingsPromptWizardPanel() {
  const { t } = useT();
  const settings = useSettingsStore((state) => state.globalSettings);
  const updateGlobalSettings = useSettingsStore((state) => state.updateGlobalSettings);
  const connected = hasVisualConnection();
  const [library, setLibrary] = useState<{ location: string; libraryId: string } | null>(null);
  const [libraryError, setLibraryError] = useState('');
  const [backupFile, setBackupFile] = useState<File | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState('');
  const [backupDownload, setBackupDownload] = useState<{ url: string; name: string } | null>(null);

  useEffect(() => {
    if (!connected) return;
    callLibrary<{ location: string; libraryId: string }>('status')
      .then(setLibrary)
      .catch((error) =>
        setLibraryError(
          error instanceof Error ? error.message : t('promptWizard.settings.details.libraryError'),
        ),
      );
  }, [connected, t]);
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

  return (
    <section className="settings-form-stack">
      <p className="studio-muted text-sm">{t('promptWizard.settings.intro')}</p>
      {!connected && (
        <p role="status" className="studio-list-row px-3 py-2 text-sm">
          {t('promptWizard.settings.agent.needsConnection')}
        </p>
      )}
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
            onChange={(event) => updateGlobalSettings({ enableHighFidelity: event.target.checked })}
          />
        </label>
      </div>
      <div className="settings-group space-y-3">
        <h3>{t('promptWizard.settings.data.heading')}</h3>
        <p className="studio-muted text-sm">{t('promptWizard.settings.data.body')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="studio-ghost-control px-3"
            disabled={backupBusy || !connected}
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
            disabled={backupBusy || !connected}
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
              disabled={backupBusy}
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
          <button
            type="button"
            className="studio-ghost-control px-3"
            disabled={!connected}
            onClick={() => {
              replaceProviderCapabilities([]);
              disconnectVisualClient();
            }}
          >
            {t('promptWizard.settings.details.close')}
          </button>
        </div>
      </details>
    </section>
  );
}
