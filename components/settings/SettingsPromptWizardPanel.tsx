import { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconDatabase,
  IconDownload,
  IconShieldCheck,
  IconSparkles,
  IconTrash,
  IconUpload,
  IconX,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { FileUploadInput } from '@/components/ui/file-upload';
import { Switch } from '@/components/ui/switch';
import { useT } from '../../lib/i18n';
import {
  AnalysisClientsSettings,
  useProviderCapabilities,
} from '../../packages/prompt-wizard/components/AnalysisClientsSettings';
import {
  clientDotClass,
  clientLabel,
  clientReadinessTone,
} from '../../packages/prompt-wizard/components/analysisClientsMeta';
import {
  ANALYSIS_PROVIDER_REGISTRY,
  providerReadyForAnalysis,
  replaceProviderCapabilities,
  selectedAnalysisProviderId,
} from '../../packages/prompt-wizard/domain/analysis/providers';
import { inspectVisualClients } from '../../packages/prompt-wizard/services/visualAnalysisClient';
import { AnalysisAgentMark } from '../../packages/prompt-wizard/components/AnalysisAgentMark';
import { promptWizardEraseError } from './promptWizardErase';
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

/** Prompt Wizard Setup, client readiness, local models, preferences, and library data in Cozy Settings. */
export function SettingsPromptWizardPanel() {
  const { t } = useT();
  const settings = useSettingsStore((state) => state.globalSettings);
  const settingsStatus = useSettingsStore((state) => state.settingsStatus);
  const settingsError = useSettingsStore((state) => state.settingsError);
  const updateGlobalSettings = useSettingsStore((state) => state.updateGlobalSettings);
  const capabilities = useProviderCapabilities();
  const ready = settingsStatus === 'ready';

  const backupPickerRef = useRef<HTMLInputElement>(null);
  const [library, setLibrary] = useState<LibraryStatus | null>(null);
  const [libraryError, setLibraryError] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [inspectMessage, setInspectMessage] = useState('');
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

  // Settings reads the library itself, even when the Wizard tab was never opened, and follows
  // changes from other tabs and agents through Cozy's event stream.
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

  const recheckClients = useCallback(async () => {
    setInspecting(true);
    setInspectMessage('');
    readStatus();
    try {
      replaceProviderCapabilities(await inspectVisualClients());
      setInspectMessage(t('promptWizard.settings.agent.checked'));
    } catch (error) {
      setInspectMessage(
        error instanceof Error ? error.message : t('promptWizard.settings.agent.checkFailed'),
      );
    } finally {
      setInspecting(false);
    }
  }, [readStatus, t]);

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
      setEraseMessage(promptWizardEraseError(error));
    } finally {
      setEraseBusy(false);
    }
  };

  const activeClientId = selectedAnalysisProviderId(settings.analysisProviderId);
  const activeCapability = capabilities.find((item) => item.id === activeClientId);
  const activeFallbackLabel =
    ANALYSIS_PROVIDER_REGISTRY.find((item) => item.id === activeClientId)?.label ?? activeClientId;
  const activeClientName = clientLabel(
    activeClientId,
    activeCapability?.label ?? activeFallbackLabel,
  );
  const isActiveReady =
    activeClientId === 'manual' || providerReadyForAnalysis(activeClientId, capabilities);
  const bannerTone = activeCapability
    ? clientReadinessTone(activeCapability)
    : activeClientId === 'manual'
      ? 'ready'
      : 'action';

  return (
    <section className="settings-form-stack min-w-0 grid-cols-1">
      <WizardSetupBanner
        activeClientId={activeClientId}
        activeClientName={activeClientName}
        isActiveReady={isActiveReady}
        bannerTone={bannerTone}
        library={library}
        libraryError={libraryError}
      />

      <WizardSettingsStatusNotice
        settingsStatus={settingsStatus}
        settingsError={settingsError}
        ready={ready}
      />

      {ready && (
        <>
          <AnalysisClientsSettings
            settings={settings}
            onUpdate={(next: GlobalSettings) => updateGlobalSettings(next)}
            onInspect={recheckClients}
            inspecting={inspecting}
            inspectMessage={inspectMessage}
          />
          <WizardPreferencesSection
            enableHighFidelity={settings.enableHighFidelity}
            onToggleHighFidelity={(checked) =>
              updateGlobalSettings({ enableHighFidelity: checked })
            }
          />
        </>
      )}

      <section className="settings-group min-w-0 grid-cols-1" aria-labelledby="wizard-data-heading">
        <header className="settings-group-header">
          <IconDatabase className="size-4 text-[color:var(--wb-muted)]" aria-hidden="true" />
          <h3 id="wizard-data-heading">{t('promptWizard.settings.data.heading')}</h3>
        </header>
        <div className="settings-group-body min-w-0 grid-cols-1">
          <WizardBackupRow
            backupPickerRef={backupPickerRef}
            backupFile={backupFile}
            backupBusy={backupBusy}
            eraseBusy={eraseBusy}
            backupMessage={backupMessage}
            backupDownload={backupDownload}
            onSelectFile={(file) => {
              setBackupFile(file);
              setBackupMessage('');
            }}
            onClearFile={() => setBackupFile(null)}
            onRunBackup={(restore) => void runBackup(restore)}
          />
          <WizardEraseRow
            confirmErase={confirmErase}
            backupBusy={backupBusy}
            eraseBusy={eraseBusy}
            eraseMessage={eraseMessage}
            onStartConfirm={() => {
              setEraseMessage('');
              setConfirmErase(true);
            }}
            onCancelConfirm={() => setConfirmErase(false)}
            onConfirmErase={() => {
              setConfirmErase(false);
              void erase();
            }}
          />
        </div>
      </section>

      <WizardLibraryDetails library={library} libraryError={libraryError} />
    </section>
  );
}

/** Setup summary. The one check action lives in the agent section below, not here. */
function WizardSetupBanner({
  activeClientId,
  activeClientName,
  isActiveReady,
  bannerTone,
  library,
  libraryError,
}: {
  activeClientId: string;
  activeClientName: string;
  isActiveReady: boolean;
  bannerTone: ReturnType<typeof clientReadinessTone>;
  library: LibraryStatus | null;
  libraryError: string;
}) {
  const { t } = useT();
  const bannerPillClass = isActiveReady
    ? 'border-emerald-500/20 bg-emerald-500/12 text-[color:var(--wb-success)]'
    : bannerTone === 'unavailable'
      ? 'border-rose-500/20 bg-rose-500/12 text-[color:var(--wb-danger)]'
      : 'border-amber-500/20 bg-amber-500/12 text-[color:var(--wb-warning)]';

  return (
    <div className="min-w-0 space-y-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-panel)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] text-[color:var(--wb-ink)]">
            <IconSparkles className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-[color:var(--wb-ink)]">
                {t('promptWizard.settings.setup.title')}
              </h2>
              <span
                className={`inline-flex h-6 shrink-0 items-center gap-1.5 rounded-[var(--wb-radius)] border px-2 text-[11px] font-semibold ${bannerPillClass}`}
              >
                <span
                  aria-hidden="true"
                  className={`size-1.5 rounded-full ${clientDotClass(bannerTone)}`}
                />
                {isActiveReady
                  ? t('promptWizard.settings.agent.pill.ready')
                  : t('promptWizard.settings.agent.pill.action')}
              </span>
            </div>
            <p className="text-xs text-[color:var(--wb-muted)]">
              {isActiveReady
                ? t('promptWizard.settings.intro')
                : t('promptWizard.settings.setup.next')}
            </p>
          </div>
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="flex min-w-0 items-center justify-between gap-2 overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] px-3 py-1.5 text-xs">
          <span className="shrink-0 text-[color:var(--wb-muted)]">
            {t('promptWizard.settings.setup.activeAgent')}
          </span>
          <span className="flex min-w-0 items-center gap-1.5 font-semibold text-[color:var(--wb-ink)]">
            <AnalysisAgentMark id={activeClientId} size="sm" />
            <span className="truncate">{activeClientName}</span>
          </span>
        </div>

        <div className="flex min-w-0 items-center justify-between gap-2 overflow-hidden rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] px-3 py-1.5 text-xs">
          <span className="shrink-0 text-[color:var(--wb-muted)]">
            {t('promptWizard.settings.setup.library')}
          </span>
          {library ? (
            <span
              className="min-w-0 max-w-full flex-1 overflow-hidden text-right font-mono text-[11px] text-ellipsis whitespace-nowrap text-[color:var(--wb-ink)]"
              title={`${library.location} (${library.libraryId})`}
            >
              {library.location}
            </span>
          ) : libraryError ? (
            <span className="min-w-0 max-w-full flex-1 truncate text-right text-[color:var(--wb-warning)]">
              {libraryError}
            </span>
          ) : (
            <span className="text-[color:var(--wb-muted)]">
              {t('promptWizard.settings.setup.reading')}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function WizardSettingsStatusNotice({
  settingsStatus,
  settingsError,
  ready,
}: {
  settingsStatus: string;
  settingsError: string | null;
  ready: boolean;
}) {
  const { t } = useT();
  return (
    <>
      {settingsStatus === 'loading' && (
        <p
          role="status"
          className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-panel)] px-3 py-2 text-sm text-[color:var(--wb-muted)]"
        >
          {t('promptWizard.settings.loading')}
        </p>
      )}

      {settingsStatus === 'error' && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-[var(--wb-radius)] border border-rose-500/20 bg-rose-500/10 px-3 py-2.5 text-sm text-[color:var(--wb-ink)]"
        >
          <p className="flex-1">
            {t('promptWizard.settings.loadFailed', { reason: settingsError ?? '' })}
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void adoptLibrarySettings().catch(() => undefined)}
          >
            {t('promptWizard.settings.retry')}
          </Button>
        </div>
      )}

      {ready && settingsError && (
        <p
          role="alert"
          className="rounded-[var(--wb-radius)] border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-sm text-[color:var(--wb-danger)]"
        >
          {settingsError}
        </p>
      )}
    </>
  );
}

function WizardPreferencesSection({
  enableHighFidelity,
  onToggleHighFidelity,
}: {
  enableHighFidelity: boolean;
  onToggleHighFidelity: (checked: boolean) => void;
}) {
  const { t } = useT();
  return (
    <section
      className="settings-group min-w-0 grid-cols-1"
      aria-labelledby="wizard-preferences-heading"
    >
      <header className="settings-group-header">
        <IconShieldCheck className="size-4 text-[color:var(--wb-muted)]" aria-hidden="true" />
        <h3 id="wizard-preferences-heading">{t('promptWizard.settings.fidelity.heading')}</h3>
      </header>
      <div className="settings-group-body min-w-0 grid-cols-1">
        <div className="settings-row">
          <div className="settings-row-label">
            <span>{t('promptWizard.settings.fidelity.label')}</span>
            <span className="settings-row-status">{t('promptWizard.settings.fidelity.hint')}</span>
          </div>
          <div className="settings-row-control">
            <Switch
              aria-label={t('promptWizard.settings.fidelity.label')}
              checked={enableHighFidelity}
              onCheckedChange={onToggleHighFidelity}
            />
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row-label">
            <span>{t('promptWizard.settings.generate.heading')}</span>
            <span className="settings-row-status">{t('promptWizard.settings.generate.body')}</span>
          </div>
          <div className="settings-row-control">
            <span className="text-xs text-[color:var(--wb-muted)]">Studio Providers</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function WizardBackupRow({
  backupPickerRef,
  backupFile,
  backupBusy,
  eraseBusy,
  backupMessage,
  backupDownload,
  onSelectFile,
  onClearFile,
  onRunBackup,
}: {
  backupPickerRef: React.RefObject<HTMLInputElement | null>;
  backupFile: File | null;
  backupBusy: boolean;
  eraseBusy: boolean;
  backupMessage: string;
  backupDownload: { url: string; name: string } | null;
  onSelectFile: (file: File | null) => void;
  onClearFile: () => void;
  onRunBackup: (restore: boolean) => void;
}) {
  const { t } = useT();
  return (
    <div className="settings-row" data-layout="stack">
      <div className="settings-row-label">
        <span>Library backup &amp; restore</span>
        <span className="settings-row-status">{t('promptWizard.settings.data.body')}</span>
      </div>
      <div className="settings-row-control space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={backupBusy || eraseBusy}
            onClick={() => onRunBackup(false)}
          >
            <IconDownload className="size-3.5" aria-hidden="true" />
            {t('promptWizard.settings.data.export')}
          </Button>

          {backupDownload && (
            <Button asChild variant="default" size="sm">
              <a href={backupDownload.url} download={backupDownload.name}>
                <IconDownload className="size-3.5" aria-hidden="true" />
                {t('promptWizard.settings.data.download')}
              </a>
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={backupBusy || eraseBusy}
            onClick={() => backupPickerRef.current?.click()}
          >
            <IconUpload className="size-3.5" aria-hidden="true" />
            {t('promptWizard.settings.data.choose')}
          </Button>

          <FileUploadInput
            ref={backupPickerRef}
            accept="application/json,.json"
            className="hidden"
            aria-label={t('promptWizard.settings.data.choose')}
            disabled={backupBusy || eraseBusy}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0] ?? null;
              event.currentTarget.value = '';
              onSelectFile(file);
            }}
          />
        </div>

        {backupFile && (
          <div className="space-y-2.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono font-semibold text-[color:var(--wb-ink)]">
                {backupFile.name}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={backupBusy}
                onClick={onClearFile}
              >
                <IconX className="size-3.5" aria-hidden="true" />
                {t('promptWizard.shell.confirm.cancel')}
              </Button>
            </div>
            <p className="break-words leading-relaxed text-[color:var(--wb-warning)]">
              {t('promptWizard.settings.data.warn', { name: backupFile.name })}
            </p>
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={backupBusy || eraseBusy}
              onClick={() => onRunBackup(true)}
            >
              <IconUpload className="size-3.5" aria-hidden="true" />
              {backupBusy
                ? t('promptWizard.settings.data.restoring')
                : t('promptWizard.settings.data.restore')}
            </Button>
          </div>
        )}

        {backupMessage && (
          <p role="status" className="text-xs text-[color:var(--wb-ink)]">
            {backupMessage}
          </p>
        )}
      </div>
    </div>
  );
}

function WizardEraseRow({
  confirmErase,
  backupBusy,
  eraseBusy,
  eraseMessage,
  onStartConfirm,
  onCancelConfirm,
  onConfirmErase,
}: {
  confirmErase: boolean;
  backupBusy: boolean;
  eraseBusy: boolean;
  eraseMessage: string;
  onStartConfirm: () => void;
  onCancelConfirm: () => void;
  onConfirmErase: () => void;
}) {
  const { t } = useT();
  return (
    <div className="settings-row" data-layout="stack">
      <div className="settings-row-label">
        <span>{t('promptWizard.settings.erase.button')}</span>
        <span className="settings-row-status">{t('promptWizard.settings.erase.body')}</span>
      </div>
      <div className="settings-row-control space-y-2">
        {confirmErase ? (
          <div
            role="group"
            aria-label={t('promptWizard.settings.erase.confirmTitle')}
            className="space-y-2 rounded-[var(--wb-radius)] border border-rose-500/25 bg-[var(--wb-well)] p-3"
          >
            <p className="text-xs font-semibold text-[color:var(--wb-ink)]">
              {t('promptWizard.settings.erase.confirmTitle')}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={eraseBusy}
                onClick={onConfirmErase}
              >
                <IconTrash className="size-3.5" aria-hidden="true" />
                {t('promptWizard.settings.erase.confirm')}
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={onCancelConfirm}>
                {t('promptWizard.shell.confirm.cancel')}
              </Button>
            </div>
          </div>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-rose-500/30 text-[color:var(--wb-danger)] hover:bg-rose-500/10"
            disabled={backupBusy || eraseBusy}
            onClick={onStartConfirm}
          >
            <IconTrash className="size-3.5" aria-hidden="true" />
            {eraseBusy
              ? t('promptWizard.settings.erase.busy')
              : t('promptWizard.settings.erase.button')}
          </Button>
        )}

        {eraseMessage && (
          <p role="status" className="break-all text-xs text-[color:var(--wb-ink)]">
            {eraseMessage}
          </p>
        )}
      </div>
    </div>
  );
}

function WizardLibraryDetails({
  library,
  libraryError,
}: {
  library: LibraryStatus | null;
  libraryError: string;
}) {
  const { t } = useT();
  return (
    <details className="settings-disclosure rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-panel)] px-4 py-1">
      <summary>{t('promptWizard.settings.details.summary')}</summary>
      <div className="space-y-3 pb-3 text-xs">
        {libraryError && (
          <p role="alert" className="text-[color:var(--wb-danger)]">
            {libraryError}
          </p>
        )}
        {library && (
          <dl className="grid gap-1.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] p-3">
            <dt className="text-[color:var(--wb-muted)]">
              {t('promptWizard.settings.details.location')}
            </dt>
            <dd className="break-all font-mono text-[color:var(--wb-ink)]">{library.location}</dd>
            <dt className="mt-1 text-[color:var(--wb-muted)]">
              {t('promptWizard.settings.details.libraryId')}
            </dt>
            <dd className="break-all font-mono text-[color:var(--wb-ink)]">{library.libraryId}</dd>
          </dl>
        )}
        <p className="leading-relaxed text-[color:var(--wb-muted)]">
          {t('promptWizard.settings.details.agentsJson')}
        </p>
        <p className="leading-relaxed text-[color:var(--wb-muted)]">
          {t('promptWizard.settings.details.mcp')}
        </p>
      </div>
    </details>
  );
}
