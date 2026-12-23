import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { CozyLoader as LoaderCircle } from '../CozyMascot';
import {
  IconPhotoFilled as FileImage,
  IconFolderPlus as FolderPlus,
  IconRefresh as RefreshCw,
  IconPlugConnected as ConnectIcon,
  IconUpload as Upload,
} from '@tabler/icons-react';
import { Input } from '@/components/ui/input';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  ComfyConnectionReport,
  ComfyInstallCandidate,
  ComfyManualSettingsProblem,
  ExternalOutputSourceCandidate,
  ExternalOutputSourceFile,
  ExternalOutputSourcesResponse,
  RegisterExternalOutputSourceInput,
} from '../../packages/shared/src/outputSources';
import { formatBytes, useT } from '../../lib/i18n';
import { SettingsInfo, SettingsProblem } from './SettingsLayout';
import { useWorkspaceState } from '../../contexts/GlobalContext';
import Tooltip from '../StudioTooltip';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import {
  getExternalOutputSourceThumbnailUrl,
  updateComfyManualSettings,
} from '../../services/studio-api/outputSources';
import { StudioApiError } from '../../services/studio-api/http';
import { FolderPicker } from '../FolderPicker';
import { EmptyState } from '../EmptyState';

interface SettingsOutputSourcesPanelProps {
  outputSources: ExternalOutputSourcesResponse | null;
  outputSourceFiles: Record<string, ExternalOutputSourceFile[]>;
  loadingOutputSourceFiles: Record<string, boolean>;
  importingOutputSources: Record<string, boolean>;
  isLoadingOutputSources: boolean;
  isRegisteringOutputSource: boolean;
  onLoadOutputSourceFiles: (sourceId: string) => void | Promise<void>;
  onImportOutputSourceFiles: (
    sourceId: string,
    files: string[],
    workspaceId?: string | null,
  ) => void | Promise<void>;
  onImportAllNewOutputSourceFiles?: (
    sourceId: string,
    workspaceId?: string | null,
  ) => void | Promise<void>;
  onRefreshOutputSources?: (options?: { probe?: boolean }) => void | Promise<void>;
  onRegisterOutputSource: (input: RegisterExternalOutputSourceInput) => void | Promise<void>;
  /** Nothing arrived: the section says so instead of searching without end. */
  loadFailed?: boolean;
  onRetryLoad?: () => void;
}

const COMFY_FLAVOR_KEYS = {
  desktop: 'settings.comfy.flavor.desktop',
  'desktop-legacy': 'settings.comfy.flavor.desktop-legacy',
  portable: 'settings.comfy.flavor.portable',
  git: 'settings.comfy.flavor.git',
  manual: 'settings.comfy.flavor.manual',
  running: 'settings.comfy.flavor.running',
} as const satisfies Record<ComfyInstallCandidate['flavor'], string>;

const COMFY_PROBLEM_KEYS = {
  folder_must_be_absolute: 'settings.comfy.problem.folder_must_be_absolute',
  folder_not_found: 'settings.comfy.problem.folder_not_found',
  folder_inside_studio_library: 'settings.comfy.problem.folder_inside_studio_library',
  folder_not_comfy: 'settings.comfy.problem.folder_not_comfy',
  url_invalid: 'settings.comfy.problem.url_invalid',
} as const satisfies Record<ComfyManualSettingsProblem, string>;

function isComfyProblem(code: unknown): code is ComfyManualSettingsProblem {
  return typeof code === 'string' && code in COMFY_PROBLEM_KEYS;
}

export function SettingsOutputSourcesPanel({
  outputSources,
  outputSourceFiles,
  loadingOutputSourceFiles,
  importingOutputSources,
  isLoadingOutputSources,
  isRegisteringOutputSource,
  onLoadOutputSourceFiles,
  onImportOutputSourceFiles,
  onImportAllNewOutputSourceFiles,
  onRefreshOutputSources,
  onRegisterOutputSource,
  loadFailed = false,
  onRetryLoad,
}: SettingsOutputSourcesPanelProps) {
  const { activeWorkspaceId, workspaces } = useWorkspaceState();
  const { t } = useT();
  const destination =
    workspaces.find((workspace) => workspace.id === activeWorkspaceId)?.name || activeWorkspaceId;
  const [selectedOutputFiles, setSelectedOutputFiles] = useState<Record<string, string[]>>({});
  const [previousFiles, setPreviousFiles] = useState(outputSourceFiles);
  if (previousFiles !== outputSourceFiles) {
    setPreviousFiles(outputSourceFiles);
    setSelectedOutputFiles((current) => {
      let changed = false;
      const next = { ...current };
      for (const [sourceId, selected] of Object.entries(current)) {
        const files = outputSourceFiles[sourceId];
        if (!files) continue;
        // A file leaves the selection when it is gone or when this import just brought it in.
        const wasNew = new Set(
          (previousFiles[sourceId] ?? [])
            .filter((file) => !file.alreadyImported)
            .map((file) => file.relativePath),
        );
        const available = new Set(
          files
            .filter((file) => !(file.alreadyImported && wasNew.has(file.relativePath)))
            .map((file) => file.relativePath),
        );
        const remaining = selected.filter((file) => available.has(file));
        if (remaining.length !== selected.length) {
          next[sourceId] = remaining;
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }

  const comfyInstalls = outputSources?.comfyInstalls ?? [];
  const comfyOutputDirs = new Set(
    comfyInstalls.map((install) => install.outputDir).filter((dir): dir is string => Boolean(dir)),
  );
  const registeredOutputPaths = new Set(
    outputSources?.registry.sources.map((source) => source.path) ?? [],
  );
  const outputSourceCandidates =
    outputSources?.candidates.filter(
      (candidate) =>
        !registeredOutputPaths.has(candidate.path) && !comfyOutputDirs.has(candidate.path),
    ) ?? [];

  const handleRegisterOutputSource = (candidate: ExternalOutputSourceCandidate) => {
    void onRegisterOutputSource({
      label: candidate.label,
      path: candidate.path,
      providerId: candidate.providerId,
    });
  };

  const toggleOutputFile = (sourceId: string, relativePath: string) => {
    setSelectedOutputFiles((current) => {
      const selected = current[sourceId] ?? [];
      return {
        ...current,
        [sourceId]: selected.includes(relativePath)
          ? selected.filter((item) => item !== relativePath)
          : [...selected, relativePath],
      };
    });
  };

  const handleImportSelected = async (sourceId: string) => {
    const available = new Set((outputSourceFiles[sourceId] ?? []).map((file) => file.relativePath));
    const selected = (selectedOutputFiles[sourceId] ?? []).filter((file) => available.has(file));
    if (selected.length === 0) return;
    await onImportOutputSourceFiles(sourceId, selected, activeWorkspaceId);
  };

  const handleConnectComfy = (install: ComfyInstallCandidate) => {
    if (!install.outputDir) return;
    void onRegisterOutputSource({
      label: install.label,
      path: install.outputDir,
      providerId: 'comfy',
    });
  };

  if (loadFailed)
    return (
      <SettingsProblem onRetry={onRetryLoad} busy={isLoadingOutputSources}>
        {t('settings.importSources.loadSourcesFailed')}
      </SettingsProblem>
    );

  return (
    <div className="settings-sources">
      <ComfyInstallsCard
        comfyInstalls={comfyInstalls}
        report={outputSources?.comfy ?? null}
        activeWorkspaceId={activeWorkspaceId}
        isLoadingOutputSources={isLoadingOutputSources}
        isRegisteringOutputSource={isRegisteringOutputSource}
        importingOutputSources={importingOutputSources}
        loadingOutputSourceFiles={loadingOutputSourceFiles}
        onRefreshOutputSources={onRefreshOutputSources}
        onConnectComfy={handleConnectComfy}
        onImportAllNewOutputSourceFiles={onImportAllNewOutputSourceFiles}
        onLoadOutputSourceFiles={onLoadOutputSourceFiles}
      />

      <div className="mb-(--space-3) flex items-center justify-between gap-(--space-3)">
        <p className="settings-note">
          {t('settings.importSources.destination', { workspace: destination })}
        </p>
        {isLoadingOutputSources ? (
          <LoaderCircle size={16} className="animate-spin text-[color:var(--wb-muted)]" />
        ) : (
          <FolderPlus width={16} height={16} className="text-[color:var(--wb-muted)]" />
        )}
      </div>

      <div className="space-y-(--space-3)">
        {outputSources?.registry.sources.map((source) => (
          <RegisteredOutputSourceRow
            key={source.id}
            source={source}
            files={outputSourceFiles[source.id]}
            selectedFiles={selectedOutputFiles[source.id] ?? []}
            isScanning={Boolean(loadingOutputSourceFiles[source.id])}
            isImporting={Boolean(importingOutputSources[source.id])}
            activeWorkspaceId={activeWorkspaceId}
            onLoadFiles={() => void onLoadOutputSourceFiles(source.id)}
            onImportAllNew={
              onImportAllNewOutputSourceFiles
                ? () => void onImportAllNewOutputSourceFiles(source.id, activeWorkspaceId)
                : undefined
            }
            onImportSelected={() => void handleImportSelected(source.id)}
            onSelectAll={(paths) =>
              setSelectedOutputFiles((current) => ({ ...current, [source.id]: paths }))
            }
            onClearSelection={() =>
              setSelectedOutputFiles((current) => ({ ...current, [source.id]: [] }))
            }
            onToggleFile={(relativePath) => toggleOutputFile(source.id, relativePath)}
          />
        ))}

        {outputSourceCandidates.map((candidate) => (
          <div
            key={candidate.id}
            className="studio-list-row flex flex-wrap items-center justify-between gap-(--space-2) px-(--space-3) py-(--space-2)"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-(--space-2) text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)]">
                <span>{candidate.label}</span>
                <span className="text-[color:var(--wb-dim)]">
                  {t(`settings.importSources.status.${candidate.status}`)}
                </span>
              </div>
              <div className="break-all font-mono text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]">
                {candidate.path}
              </div>
            </div>
            <Button
              variant="secondary"
              type="button"
              aria-label={t('settings.importSources.registerLabel', { label: candidate.label })}
              onClick={() => handleRegisterOutputSource(candidate)}
              disabled={
                isRegisteringOutputSource ||
                candidate.status !== 'detected' ||
                candidate.isInsideStudioLibrary
              }
            >
              {t('settings.importSources.register')}
            </Button>
          </div>
        ))}

        {outputSources &&
        outputSources.registry.sources.length === 0 &&
        outputSourceCandidates.length === 0 ? (
          <EmptyState
            size="compact"
            className="rounded-[var(--wb-radius)]"
            title={t('settings.importSources.none')}
            actions={
              onRefreshOutputSources
                ? [
                    {
                      label: t('emptyState.settings.scanAgain'),
                      variant: 'secondary',
                      onClick: () => void onRefreshOutputSources({ probe: true }),
                    },
                  ]
                : undefined
            }
          />
        ) : null}
      </div>
      <p className="settings-note mt-(--space-3)">
        <button
          type="button"
          className="studio-help-link"
          onClick={() => openStudioSettings('maintenance', 'storage')}
        >
          {t('settings.importSources.storageLink')}
        </button>
      </p>
    </div>
  );
}

function ComfyInstallsCard({
  comfyInstalls,
  report,
  activeWorkspaceId,
  isLoadingOutputSources,
  isRegisteringOutputSource,
  importingOutputSources,
  loadingOutputSourceFiles,
  onRefreshOutputSources,
  onConnectComfy,
  onImportAllNewOutputSourceFiles,
  onLoadOutputSourceFiles,
}: {
  comfyInstalls: ComfyInstallCandidate[];
  report: ComfyConnectionReport | null;
  activeWorkspaceId: string;
  isLoadingOutputSources: boolean;
  isRegisteringOutputSource: boolean;
  importingOutputSources: Record<string, boolean>;
  loadingOutputSourceFiles: Record<string, boolean>;
  onRefreshOutputSources?: (options?: { probe?: boolean }) => void | Promise<void>;
  onConnectComfy: (install: ComfyInstallCandidate) => void;
  onImportAllNewOutputSourceFiles?: (
    sourceId: string,
    workspaceId?: string | null,
  ) => void | Promise<void>;
  onLoadOutputSourceFiles: (sourceId: string) => void | Promise<void>;
}) {
  const { t } = useT();
  const server = report?.server ?? null;
  const detectAgain = () => void onRefreshOutputSources?.({ probe: true });

  // Ask the server once per open: a plain load only reads files, the probe asks ComfyUI itself.
  const probedRef = useRef(false);
  useEffect(() => {
    if (probedRef.current || server?.state !== 'not_checked' || !onRefreshOutputSources) return;
    probedRef.current = true;
    void onRefreshOutputSources({ probe: true });
  }, [server?.state, onRefreshOutputSources]);

  const first = comfyInstalls[0] ?? null;
  const urlNoAnswer = server?.state === 'not_found' && server.source === 'manual';
  const offerDesktop =
    !first &&
    server?.state === 'not_found' &&
    !urlNoAnswer &&
    !report?.folderProblem &&
    !isLoadingOutputSources;
  const checking = !report || (!first && server?.state === 'not_checked');
  const status = checking
    ? { tone: 'muted', text: t('settings.comfy.status.checking') }
    : server?.state === 'running' && server.url
      ? {
          tone: 'success',
          text: server.version
            ? t('settings.comfy.status.runningVersion', {
                version: `v${server.version.replace(/^v/i, '')}`,
                url: server.url,
              })
            : t('settings.comfy.status.running', { url: server.url }),
        }
      : urlNoAnswer && server?.url
        ? { tone: 'warning', text: t('settings.comfy.status.urlNoAnswer', { url: server.url }) }
        : first
          ? {
              tone: 'muted',
              text:
                server?.state === 'not_found'
                  ? t('settings.comfy.status.foundNotRunning', { name: first.label })
                  : t('settings.comfy.status.found', { name: first.label }),
            }
          : { tone: 'warning', text: t('settings.comfy.status.notFound') };
  const needsFix = Boolean(report) && (!first || urlNoAnswer || Boolean(report?.folderProblem));

  return (
    <div
      className="studio-list-row mb-(--space-4) grid min-w-0 gap-(--space-3) p-(--space-3)"
      data-testid="comfyui-settings-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-(--space-2)">
        <div className="flex min-w-0 items-center gap-(--space-2)">
          <span
            aria-hidden="true"
            className={`size-2 shrink-0 rounded-full ${
              status.tone === 'success'
                ? 'bg-[color:var(--wb-success)]'
                : status.tone === 'warning'
                  ? 'bg-[color:var(--wb-warning)]'
                  : 'bg-[color:var(--wb-dim)]'
            }`}
          />
          <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)]">
            ComfyUI
          </span>
        </div>
        {onRefreshOutputSources ? (
          <Tooltip content={t('settings.comfy.detectAgainHint')} position="top">
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={isLoadingOutputSources}
              onClick={detectAgain}
            >
              <RefreshCw
                width={14}
                height={14}
                className={isLoadingOutputSources ? 'animate-spin' : undefined}
              />
              {t('settings.comfy.detectAgain')}
            </Button>
          </Tooltip>
        ) : null}
      </div>

      <p
        role="status"
        className={`text-[length:var(--wbp-label)] [overflow-wrap:anywhere] ${
          status.tone === 'warning'
            ? 'text-[color:var(--wb-warning)]'
            : 'text-[color:var(--wb-muted)]'
        }`}
      >
        {status.text}
        {report?.folderProblem ? (
          <span className="block text-[color:var(--wb-warning)]">
            {t('settings.comfy.folderUnused', {
              reason: t(COMFY_PROBLEM_KEYS[report.folderProblem]),
            })}
          </span>
        ) : null}
      </p>

      {offerDesktop ? (
        <a
          className="studio-help-link"
          href="https://comfy.org/download"
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('settings.comfy.getDesktop')}
        </a>
      ) : null}

      {comfyInstalls.length > 0 ? (
        <div className="space-y-(--space-2)">
          {comfyInstalls.map((install) => (
            <ComfyInstallRow
              key={install.id}
              install={install}
              activeWorkspaceId={activeWorkspaceId}
              isRegisteringOutputSource={isRegisteringOutputSource}
              isImporting={Boolean(
                install.outputSourceId && importingOutputSources[install.outputSourceId],
              )}
              isScanning={Boolean(
                install.outputSourceId && loadingOutputSourceFiles[install.outputSourceId],
              )}
              onConnectComfy={onConnectComfy}
              onImportAllNewOutputSourceFiles={onImportAllNewOutputSourceFiles}
              onLoadOutputSourceFiles={onLoadOutputSourceFiles}
            />
          ))}
        </div>
      ) : null}

      <ComfyManualSettingsForm
        // The fields start from the saved values once the first report arrives.
        key={report ? 'loaded' : 'loading'}
        manual={report?.manual ?? null}
        defaultOpen={needsFix}
        onSaved={detectAgain}
      />

      {report && (comfyInstalls.length > 0 || server?.checkedUrls.length) ? (
        <details className="settings-disclosure text-[length:var(--type-sm)] text-[color:var(--wb-muted)]">
          <summary>{t('settings.comfy.details')}</summary>
          {comfyInstalls.map((install) =>
            install.foundIn ? (
              <p key={install.id} className="mt-1 [overflow-wrap:anywhere]">
                {t('settings.comfy.foundIn', { name: install.label, path: install.foundIn })}
              </p>
            ) : null,
          )}
          <p className="mt-1 [overflow-wrap:anywhere]">
            {server?.checkedUrls.length
              ? t('settings.comfy.checkedUrls', { urls: server.checkedUrls.join(', ') })
              : t('settings.comfy.notChecked')}
          </p>
        </details>
      ) : null}
    </div>
  );
}

function ComfyInstallRow({
  install,
  activeWorkspaceId,
  isRegisteringOutputSource,
  isImporting,
  isScanning,
  onConnectComfy,
  onImportAllNewOutputSourceFiles,
  onLoadOutputSourceFiles,
}: {
  install: ComfyInstallCandidate;
  activeWorkspaceId: string;
  isRegisteringOutputSource: boolean;
  isImporting: boolean;
  isScanning: boolean;
  onConnectComfy: (install: ComfyInstallCandidate) => void;
  onImportAllNewOutputSourceFiles?: (
    sourceId: string,
    workspaceId?: string | null,
  ) => void | Promise<void>;
  onLoadOutputSourceFiles: (sourceId: string) => void | Promise<void>;
}) {
  const { t } = useT();
  const isConnected = install.status === 'registered';
  return (
    <div className="flex flex-wrap items-center justify-between gap-(--space-3) rounded-[var(--wb-radius)] border border-border bg-[color:var(--wb-well)] px-(--space-3) py-(--space-2)">
      <div className="min-w-0 flex-1 basis-64">
        <div className="flex flex-wrap items-center gap-(--space-2) text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)]">
          <span className="[overflow-wrap:anywhere]">{install.label}</span>
          <span className="rounded px-1.5 py-0.5 text-[length:var(--type-xs)] font-medium bg-[color:var(--wb-panel)] text-[color:var(--wb-muted)]">
            {t(COMFY_FLAVOR_KEYS[install.flavor])}
          </span>
          {install.runningUrl ? (
            <span className="rounded px-1.5 py-0.5 text-[length:var(--type-xs)] font-medium text-[color:var(--wb-success)]">
              {t('settings.comfy.running')}
            </span>
          ) : null}
        </div>
        <div className="mt-0.5 font-mono text-[length:var(--type-xs)] text-[color:var(--wb-muted)] [overflow-wrap:anywhere]">
          {install.outputDir
            ? t('settings.comfy.output', { path: install.outputDir })
            : t('settings.comfy.noOutput')}
        </div>
        {install.inputDir ? (
          <div className="font-mono text-[length:var(--type-xs)] text-[color:var(--wb-dim)] [overflow-wrap:anywhere]">
            {t('settings.comfy.input', { path: install.inputDir })}
          </div>
        ) : null}
      </div>
      {install.outputDir ? (
        <div className="flex flex-wrap items-center gap-(--space-2)">
          {!isConnected ? (
            <Tooltip content={t('settings.comfy.connectHint')} position="top">
              <Button
                variant="default"
                size="sm"
                type="button"
                disabled={isRegisteringOutputSource || install.status !== 'detected'}
                onClick={() => onConnectComfy(install)}
              >
                <ConnectIcon width={14} height={14} />
                {t('settings.comfy.connect')}
              </Button>
            </Tooltip>
          ) : (
            <>
              {onImportAllNewOutputSourceFiles ? (
                <Tooltip content={t('settings.comfy.importNewHint')} position="top">
                  <Button
                    variant="default"
                    size="sm"
                    type="button"
                    disabled={isImporting || isScanning || !install.outputSourceId}
                    onClick={() =>
                      void onImportAllNewOutputSourceFiles(
                        install.outputSourceId,
                        activeWorkspaceId,
                      )
                    }
                  >
                    {isImporting ? (
                      <LoaderCircle size={14} className="animate-spin" />
                    ) : (
                      <Upload width={14} height={14} />
                    )}
                    {t('settings.comfy.importNew')}
                  </Button>
                </Tooltip>
              ) : null}
              <Tooltip content={t('settings.comfy.scanHint')} position="top">
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  disabled={isScanning || isImporting || !install.outputSourceId}
                  onClick={() => void onLoadOutputSourceFiles(install.outputSourceId)}
                >
                  <FileImage width={14} height={14} />
                  {t('settings.comfy.scan')}
                </Button>
              </Tooltip>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** The folder and URL the user sets by hand. Saved values win over detection. */
function ComfyManualSettingsForm({
  manual,
  defaultOpen,
  onSaved,
}: {
  manual: ComfyConnectionReport['manual'] | null;
  defaultOpen: boolean;
  onSaved: () => void;
}) {
  const { t } = useT();
  const [folder, setFolder] = useState(manual?.folder ?? '');
  const [serverUrl, setServerUrl] = useState(manual?.serverUrl ?? '');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const hasSaved = Boolean(manual?.folder || manual?.serverUrl);

  const save = async (next: { folder: string | null; serverUrl: string | null }) => {
    setSaving(true);
    setProblem(null);
    setNotice(null);
    try {
      const saved = await updateComfyManualSettings(next);
      setFolder(saved.folder ?? '');
      setServerUrl(saved.serverUrl ?? '');
      setNotice(
        next.folder || next.serverUrl
          ? t('settings.comfy.manual.saved')
          : t('settings.comfy.manual.cleared'),
      );
      onSaved();
    } catch (cause) {
      const code = cause instanceof StudioApiError ? cause.code : null;
      setProblem(
        isComfyProblem(code) ? t(COMFY_PROBLEM_KEYS[code]) : t('settings.comfy.manual.saveFailed'),
      );
    } finally {
      setSaving(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void save({ folder: folder.trim() || null, serverUrl: serverUrl.trim() || null });
  };

  return (
    <details className="settings-disclosure" open={defaultOpen || undefined}>
      <summary>{t('settings.comfy.manual.title')}</summary>
      <form className="grid gap-(--space-3) pt-(--space-2)" onSubmit={submit}>
        <div className="grid min-w-0 gap-1">
          <span className="flex items-center gap-1 text-[length:var(--wbp-label)] font-medium text-[color:var(--wb-ink)]">
            {t('settings.comfy.manual.folder')}
            <SettingsInfo
              label={t('settings.comfy.manual.folder')}
              text={t('settings.comfy.manual.folderHint')}
            />
          </span>
          <Input
            size="sm"
            aria-label={t('settings.comfy.manual.folder')}
            value={folder}
            spellCheck={false}
            autoComplete="off"
            placeholder="C:\ComfyUI"
            className="font-mono"
            onChange={(event) => setFolder(event.target.value)}
          />
        </div>
        <FolderPicker purpose="comfy" allowTyping={false} value={folder} onPick={setFolder} />
        <div className="grid min-w-0 gap-1">
          <span className="flex items-center gap-1 text-[length:var(--wbp-label)] font-medium text-[color:var(--wb-ink)]">
            {t('settings.comfy.manual.url')}
            <SettingsInfo
              label={t('settings.comfy.manual.url')}
              text={t('settings.comfy.manual.urlHint')}
            />
          </span>
          <Input
            size="sm"
            aria-label={t('settings.comfy.manual.url')}
            value={serverUrl}
            spellCheck={false}
            autoComplete="off"
            inputMode="url"
            placeholder="http://127.0.0.1:8188"
            className="font-mono"
            onChange={(event) => setServerUrl(event.target.value)}
          />
        </div>
        {problem ? (
          <p role="alert" className="text-[length:var(--wbp-label)] text-[color:var(--wb-warning)]">
            {problem}
          </p>
        ) : notice ? (
          <p role="status" className="text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]">
            {notice}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-(--space-2)">
          <Button variant="default" size="sm" type="submit" disabled={saving}>
            {saving ? <LoaderCircle size={14} className="animate-spin" /> : null}
            {t('settings.comfy.manual.save')}
          </Button>
          {hasSaved ? (
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={saving}
              onClick={() => void save({ folder: null, serverUrl: null })}
            >
              {t('settings.comfy.manual.clear')}
            </Button>
          ) : null}
        </div>
      </form>
    </details>
  );
}

function RegisteredOutputSourceRow({
  source,
  files: rawFiles,
  selectedFiles,
  isScanning,
  isImporting,
  onLoadFiles,
  onImportAllNew,
  onImportSelected,
  onSelectAll,
  onClearSelection,
  onToggleFile,
}: {
  source: NonNullable<ExternalOutputSourcesResponse['registry']['sources']>[number];
  files: ExternalOutputSourceFile[] | undefined;
  selectedFiles: string[];
  isScanning: boolean;
  isImporting: boolean;
  activeWorkspaceId: string;
  onLoadFiles: () => void;
  onImportAllNew?: () => void;
  onImportSelected: () => void;
  onSelectAll: (paths: string[]) => void;
  onClearSelection: () => void;
  onToggleFile: (relativePath: string) => void;
}) {
  const { t } = useT();
  const files = rawFiles ?? [];
  const available = new Set(files.map((file) => file.relativePath));
  const selected = selectedFiles.filter((file) => available.has(file));
  const selectedSet = new Set(selected);
  // Already imported files stay listed with a badge, but importing them again does nothing.
  const newFiles = files.filter((file) => !file.alreadyImported);
  const importedCount = files.length - newFiles.length;
  const fileStatus = isScanning
    ? t('settings.importSources.scanning')
    : rawFiles === undefined
      ? t('settings.importSources.scanFirst')
      : files.length === 0
        ? t('settings.importSources.noFiles')
        : newFiles.length === 0
          ? t('settings.importSources.allImported', { count: String(files.length) })
          : [
              t('settings.importSources.newFiles', { count: String(newFiles.length) }),
              importedCount > 0
                ? t('settings.importSources.alreadyImported', { count: String(importedCount) })
                : null,
            ]
              .filter(Boolean)
              .join(' ');

  return (
    <div className="studio-list-row min-w-0 p-(--space-3)">
      <div className="flex flex-wrap items-start justify-between gap-(--space-3)">
        <div className="min-w-0 flex-1 basis-48">
          <div className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)]">
            {source.label}
          </div>
          <div className="font-mono text-[length:var(--wbp-label)] text-[color:var(--wb-muted)] [overflow-wrap:anywhere]">
            {source.path}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-(--space-2)">
          <Button
            variant="secondary"
            type="button"
            onClick={onLoadFiles}
            disabled={isScanning || isImporting}
          >
            {isScanning ? (
              <LoaderCircle size={13} className="animate-spin" />
            ) : (
              <FileImage width={13} height={13} />
            )}
            {t('settings.importSources.scan')}
          </Button>
          {onImportAllNew ? (
            <Tooltip content={t('settings.importSources.importNewHint')} position="top">
              <Button
                variant="secondary"
                type="button"
                onClick={onImportAllNew}
                disabled={isImporting || isScanning}
              >
                {isImporting ? (
                  <LoaderCircle size={13} className="animate-spin" />
                ) : (
                  <Upload width={13} height={13} />
                )}
                {t('settings.importSources.importNew')}
              </Button>
            </Tooltip>
          ) : null}
          <Button
            variant="default"
            type="button"
            onClick={onImportSelected}
            disabled={isImporting || isScanning || selected.length === 0}
          >
            {isImporting ? (
              <LoaderCircle size={13} className="animate-spin" />
            ) : (
              <Upload width={13} height={13} />
            )}
            {selected.length
              ? t('settings.importSources.importCount', { count: String(selected.length) })
              : t('settings.importSources.import')}
          </Button>
        </div>
      </div>

      <p role="status" className="mt-(--space-2) text-xs text-[color:var(--wb-muted)]">
        {fileStatus}
      </p>
      {files.length > 0 ? (
        <OutputSourceFilesList
          sourceId={source.id}
          sourceLabel={source.label}
          files={files}
          newCount={newFiles.length}
          selectedCount={selected.length}
          selectedSet={selectedSet}
          disabled={isImporting || isScanning}
          onSelectAll={() => onSelectAll(newFiles.map((file) => file.relativePath))}
          onClearSelection={onClearSelection}
          onToggleFile={onToggleFile}
        />
      ) : null}
    </div>
  );
}

function OutputSourceFilesList({
  sourceId,
  sourceLabel,
  files,
  newCount,
  selectedCount,
  selectedSet,
  disabled,
  onSelectAll,
  onClearSelection,
  onToggleFile,
}: {
  sourceId: string;
  sourceLabel: string;
  files: ExternalOutputSourceFile[];
  newCount: number;
  selectedCount: number;
  selectedSet: Set<string>;
  disabled: boolean;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onToggleFile: (relativePath: string) => void;
}) {
  const { t } = useT();
  return (
    <>
      <div className="mt-(--space-3) flex flex-wrap items-center gap-(--space-2) text-xs text-[color:var(--wb-muted)]">
        <Button
          variant="secondary"
          type="button"
          disabled={disabled || newCount === 0}
          aria-label={t('settings.importSources.selectNewLabel', { source: sourceLabel })}
          onClick={onSelectAll}
        >
          {t('settings.importSources.selectNew')}
        </Button>
        <Button
          variant="secondary"
          type="button"
          disabled={disabled || selectedCount === 0}
          aria-label={t('settings.importSources.clearSelectionLabel', { source: sourceLabel })}
          onClick={onClearSelection}
        >
          {t('settings.importSources.clearSelection')}
        </Button>
        <span>
          {t('settings.importSources.selectedCount', {
            count: String(selectedCount),
            total: String(files.length),
          })}
        </span>
      </div>
      <div className="mt-(--space-3) max-h-72 space-y-1 overflow-y-auto overscroll-contain p-1">
        {files.map((file) => (
          <label
            key={file.relativePath}
            className="flex cursor-pointer items-center justify-between gap-(--space-3) rounded-[var(--wb-radius)] border border-border bg-[color:var(--wb-well)] px-(--space-3) py-(--space-2) transition-colors"
          >
            <span className="flex min-w-0 items-center gap-(--space-2)">
              <Checkbox
                checked={selectedSet.has(file.relativePath)}
                disabled={disabled}
                aria-label={t('settings.importSources.selectFile', { path: file.relativePath })}
                className="size-3.5 shrink-0 accent-[var(--wb-accent)]"
                onCheckedChange={() => onToggleFile(file.relativePath)}
              />
              <img
                src={getExternalOutputSourceThumbnailUrl(sourceId, file)}
                alt=""
                loading="lazy"
                decoding="async"
                width={36}
                height={36}
                className="size-9 shrink-0 rounded-[var(--wb-radius)] bg-[color:var(--wb-panel)] object-cover"
                onError={(event) => {
                  event.currentTarget.style.visibility = 'hidden';
                }}
              />
              <span className="break-all font-mono text-[length:var(--wbp-label)] text-[color:var(--wb-ink)]">
                {file.relativePath}
              </span>
              {file.alreadyImported ? (
                <span className="shrink-0 rounded bg-[color:var(--wb-panel)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--wb-muted)]">
                  {t('settings.importSources.importedBadge')}
                </span>
              ) : null}
            </span>
            <span className="shrink-0 text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-dim)]">
              {formatBytes(file.sizeBytes)}
            </span>
          </label>
        ))}
      </div>
    </>
  );
}
