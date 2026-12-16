import { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconDatabase,
  IconDownload,
  IconRefresh,
  IconShieldCheck,
  IconSparkles,
  IconTrash,
  IconUpload,
  IconX,
} from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { FileUploadInput } from '@/components/ui/file-upload';
import { Switch } from '@/components/ui/switch';
import { useT } from '../../lib/i18n';
import { SettingsInfo } from './SettingsLayout';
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
      <WizardSetupHeader
        activeClientId={activeClientId}
        activeClientName={activeClientName}
        isActiveReady={isActiveReady}
        bannerTone={bannerTone}
        checking={inspecting}
        onCheck={() => void recheckClients()}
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

/** Module status and the one check action. The library location sits in Details at the end. */
function WizardSetupHeader({
  activeClientId,
  activeClientName,
  isActiveReady,
  bannerTone,
  checking,
  onCheck,
}: {
  activeClientId: string;
  activeClientName: string;
  isActiveReady: boolean;
  bannerTone: ReturnType<typeof clientReadinessTone>;
  checking: boolean;
  onCheck: () => void;
}) {
  const { t } = useT();
  const bannerPillClass = isActiveReady
    ? 'bg-success-text/10 text-foreground'
    : bannerTone === 'unavailable'
      ? 'bg-destructive-text/10 text-foreground'
      : 'bg-warning-text/10 text-foreground';

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-(--space-3) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-panel)] px-(--space-4) py-(--space-3)">
      <div className="flex min-w-0 items-center gap-(--space-3)">
        <span className="grid size-8 shrink-0 place-items-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] text-[color:var(--wb-ink)]">
          <IconSparkles className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-0.5">
          <h2 className="text-sm font-semibold text-[color:var(--wb-ink)]">
            {t('promptWizard.settings.header.title')}
          </h2>
          <Badge
            className={cn('h-auto gap-1.5 whitespace-normal py-0.5 text-start', bannerPillClass)}
          >
            <span
              aria-hidden="true"
              className={`size-1.5 shrink-0 rounded-full ${clientDotClass(bannerTone)}`}
            />
            <AnalysisAgentMark id={activeClientId} size="sm" />
            <span className="min-w-0 break-words">
              {isActiveReady
                ? t('promptWizard.settings.header.ready', { agent: activeClientName })
                : t('promptWizard.settings.header.action', { agent: activeClientName })}
            </span>
          </Badge>
        </div>
      </div>
      <Button type="button" variant="secondary" size="sm" disabled={checking} onClick={onCheck}>
        <IconRefresh className={`size-3.5 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
        {checking
          ? t('promptWizard.settings.agent.checking')
          : t('promptWizard.settings.agent.check')}
      </Button>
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
          className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-panel)] px-(--space-3) py-(--space-2) text-sm text-[color:var(--wb-muted)]"
        >
          {t('promptWizard.settings.loading')}
        </p>
      )}

      {settingsStatus === 'error' && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-(--space-3) rounded-[var(--wb-radius)] bg-destructive-text/10 px-(--space-3) py-(--space-3) text-sm text-[color:var(--wb-ink)]"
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
          className="rounded-[var(--wb-radius)] bg-destructive-text/10 px-(--space-3) py-(--space-2) text-sm text-foreground"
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
            <SettingsInfo
              label={t('promptWizard.settings.fidelity.label')}
              text={t('promptWizard.settings.fidelity.hint')}
            />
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
            <SettingsInfo
              label={t('promptWizard.settings.generate.heading')}
              text={t('promptWizard.settings.generate.body')}
            />
          </div>
          <div className="settings-row-control">
            <span className="text-xs text-[color:var(--wb-muted)]">
              {t('promptWizard.settings.generate.providers')}
            </span>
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
        <span>{t('promptWizard.settings.data.libraryHeading')}</span>
        <SettingsInfo
          label={t('promptWizard.settings.data.libraryHeading')}
          text={t('promptWizard.settings.data.body')}
        />
      </div>
      <div className="settings-row-control space-y-(--space-3)">
        <div className="flex flex-wrap items-center gap-(--space-2)">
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
          <div className="space-y-(--space-3) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] p-(--space-3) text-xs">
            <div className="flex flex-wrap items-center justify-between gap-(--space-2)">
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
    <div className="settings-row" data-layout={confirmErase || eraseMessage ? 'stack' : undefined}>
      <div className="settings-row-label">
        <span>{t('promptWizard.settings.erase.button')}</span>
        <SettingsInfo
          label={t('promptWizard.settings.erase.button')}
          text={t('promptWizard.settings.erase.body')}
        />
      </div>
      <div className="settings-row-control space-y-(--space-2)">
        {confirmErase ? (
          <div
            role="group"
            aria-label={t('promptWizard.settings.erase.confirmTitle')}
            className="space-y-(--space-2) rounded-[var(--wb-radius)] bg-destructive-text/10 p-(--space-3)"
          >
            <p className="text-xs font-semibold text-[color:var(--wb-ink)]">
              {t('promptWizard.settings.erase.confirmTitle')}
            </p>
            <p className="text-xs text-[color:var(--wb-ink)]">
              {t('promptWizard.settings.erase.body')}
            </p>
            <div className="flex flex-wrap gap-(--space-2)">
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
            className="text-destructive-text hover:bg-destructive-text/10 hover:text-foreground"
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
    <details className="settings-disclosure rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-panel)] px-(--space-4) py-1">
      <summary>{t('promptWizard.settings.details.summary')}</summary>
      <div className="space-y-(--space-3) pb-(--space-3) text-xs">
        {libraryError && (
          <p role="alert" className="text-[color:var(--wb-danger)]">
            {libraryError}
          </p>
        )}
        {library && (
          <dl className="grid gap-1.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] p-(--space-3)">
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
