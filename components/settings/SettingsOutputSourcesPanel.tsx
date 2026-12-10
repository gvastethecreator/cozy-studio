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
import { useState } from 'react';
import type {
  ComfyInstallCandidate,
  ExternalOutputSourceCandidate,
  ExternalOutputSourceFile,
  ExternalOutputSourcesResponse,
  RegisterExternalOutputSourceInput,
} from '../../packages/shared/src/outputSources';
import { formatBytes, useT } from '../../lib/i18n';
import { useWorkspaceState } from '../../contexts/GlobalContext';
import Tooltip from '../StudioTooltip';
import { openStudioSettings } from '../../lib/studioSettingsDomains';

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
}

const COMFY_FLAVOR_LABELS: Partial<Record<ComfyInstallCandidate['flavor'], string>> = {
  desktop: 'Comfy Desktop',
  portable: 'Portable',
  git: 'Git',
};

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
        const available = new Set(files.map((file) => file.relativePath));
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

  return (
    <div className="settings-sources">
      <ComfyInstallsCard
        comfyInstalls={comfyInstalls}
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
                <span className="text-[color:var(--wb-dim)]">{candidate.status}</span>
              </div>
              <div className="break-all font-mono text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]">
                {candidate.path}
              </div>
            </div>
            <Button
              variant="secondary"
              type="button"
              aria-label={`Register output source ${candidate.label}`}
              onClick={() => handleRegisterOutputSource(candidate)}
              disabled={
                isRegisteringOutputSource ||
                candidate.status !== 'detected' ||
                candidate.isInsideStudioLibrary
              }
            >
              Register
            </Button>
          </div>
        ))}

        {outputSources &&
        outputSources.registry.sources.length === 0 &&
        outputSourceCandidates.length === 0 ? (
          <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-(--space-3) text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-dim)]">
            {t('settings.importSources.none')}
          </div>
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
  return (
    <div
      className="studio-list-row mb-(--space-4) min-w-0 p-(--space-3)"
      data-testid="comfyui-settings-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-(--space-2)">
        <div className="flex items-center gap-(--space-2)">
          <span className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)]">
            ComfyUI
          </span>
          <span className="rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] px-(--space-2) py-0.5 text-[11px] text-[color:var(--wb-muted)]">
            {comfyInstalls.length > 0 ? `${comfyInstalls.length} detected` : 'Not detected'}
          </span>
        </div>
        {onRefreshOutputSources ? (
          <Tooltip
            content="Rescan Comfy Desktop, Portable, Git, and running servers"
            position="top"
          >
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={isLoadingOutputSources}
              onClick={() => void onRefreshOutputSources({ probe: true })}
              className="h-8 gap-1.5 px-(--space-3) text-xs"
            >
              <RefreshCw
                width={13}
                height={13}
                className={isLoadingOutputSources ? 'animate-spin' : undefined}
              />
              Rescan
            </Button>
          </Tooltip>
        ) : null}
      </div>
      {comfyInstalls.length > 0 ? (
        <div className="mt-(--space-3) space-y-(--space-2)">
          {comfyInstalls.map((install) => {
            const isConnected = install.status === 'registered';
            const isImporting = Boolean(
              install.outputSourceId && importingOutputSources[install.outputSourceId],
            );
            const isScanning = Boolean(
              install.outputSourceId && loadingOutputSourceFiles[install.outputSourceId],
            );
            return (
              <div
                key={install.id}
                className="flex flex-wrap items-center justify-between gap-(--space-3) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-(--space-3) py-(--space-2)"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-(--space-2) text-xs font-semibold text-[color:var(--wb-ink)]">
                    <span>{install.label}</span>
                    <span className="rounded px-1.5 py-0.5 text-[10px] font-medium bg-[color:var(--wb-panel)] text-[color:var(--wb-muted)]">
                      {COMFY_FLAVOR_LABELS[install.flavor] ?? install.flavor}
                    </span>
                    {install.runningUrl ? (
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--wb-success)]">
                        Running · {install.runningUrl}
                      </span>
                    ) : null}
                  </div>
                  {install.outputDir ? (
                    <div className="mt-0.5 break-all font-mono text-[11px] text-[color:var(--wb-muted)]">
                      Output: {install.outputDir}
                    </div>
                  ) : null}
                  {install.inputDir ? (
                    <div className="break-all font-mono text-[11px] text-[color:var(--wb-dim)]">
                      Input: {install.inputDir}
                    </div>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {!isConnected ? (
                    <Tooltip
                      content="Connect ComfyUI output folder as an import source"
                      position="top"
                    >
                      <Button
                        variant="default"
                        size="sm"
                        type="button"
                        disabled={
                          isRegisteringOutputSource ||
                          !install.outputDir ||
                          install.status !== 'detected'
                        }
                        onClick={() => onConnectComfy(install)}
                        className="h-8 gap-1.5 px-(--space-3) text-xs"
                      >
                        <ConnectIcon width={13} height={13} />
                        Connect
                      </Button>
                    </Tooltip>
                  ) : (
                    <>
                      {onImportAllNewOutputSourceFiles ? (
                        <Tooltip
                          content="Import all new ComfyUI outputs without duplicates"
                          position="top"
                        >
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
                            className="h-8 gap-1.5 px-(--space-3) text-xs"
                          >
                            {isImporting ? (
                              <LoaderCircle size={13} className="animate-spin" />
                            ) : (
                              <Upload width={13} height={13} />
                            )}
                            Import new
                          </Button>
                        </Tooltip>
                      ) : null}
                      <Tooltip content="Scan files in this ComfyUI output folder" position="top">
                        <Button
                          variant="secondary"
                          size="sm"
                          type="button"
                          disabled={isScanning || isImporting || !install.outputSourceId}
                          onClick={() => void onLoadOutputSourceFiles(install.outputSourceId)}
                          className="h-8 gap-1.5 px-(--space-3) text-xs"
                        >
                          <FileImage width={13} height={13} />
                          Scan
                        </Button>
                      </Tooltip>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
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
  const files = rawFiles ?? [];
  const available = new Set(files.map((file) => file.relativePath));
  const selected = selectedFiles.filter((file) => available.has(file));
  const selectedSet = new Set(selected);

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
            Scan
          </Button>
          {onImportAllNew ? (
            <Tooltip content="Import all new images without duplicates" position="top">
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
                Import new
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
            Import {selected.length || ''}
          </Button>
        </div>
      </div>

      <p role="status" className="mt-(--space-2) text-xs text-[color:var(--wb-muted)]">
        {isScanning
          ? 'Scanning files…'
          : rawFiles === undefined
            ? 'Scan this source to choose files to import.'
            : files.length === 0
              ? 'No files available to import.'
              : `${files.length} files available to import.`}
      </p>
      {files.length > 0 ? (
        <OutputSourceFilesList
          sourceLabel={source.label}
          files={files}
          selectedCount={selected.length}
          selectedSet={selectedSet}
          disabled={isImporting || isScanning}
          onSelectAll={() => onSelectAll(files.map((file) => file.relativePath))}
          onClearSelection={onClearSelection}
          onToggleFile={onToggleFile}
        />
      ) : null}
    </div>
  );
}

function OutputSourceFilesList({
  sourceLabel,
  files,
  selectedCount,
  selectedSet,
  disabled,
  onSelectAll,
  onClearSelection,
  onToggleFile,
}: {
  sourceLabel: string;
  files: ExternalOutputSourceFile[];
  selectedCount: number;
  selectedSet: Set<string>;
  disabled: boolean;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onToggleFile: (relativePath: string) => void;
}) {
  return (
    <>
      <div className="mt-(--space-3) flex flex-wrap items-center gap-(--space-2) text-xs text-[color:var(--wb-muted)]">
        <Button
          variant="secondary"
          type="button"
          disabled={disabled}
          aria-label={`Select all files from ${sourceLabel}`}
          onClick={onSelectAll}
        >
          Select all
        </Button>
        <Button
          variant="secondary"
          type="button"
          disabled={disabled || selectedCount === 0}
          aria-label={`Clear file selection from ${sourceLabel}`}
          onClick={onClearSelection}
        >
          Clear selection
        </Button>
        <span>
          {selectedCount} of {files.length} selected
        </span>
      </div>
      <div className="mt-(--space-3) max-h-48 space-y-1 overflow-y-auto overscroll-contain p-1">
        {files.map((file) => (
          <label
            key={file.relativePath}
            className="flex cursor-pointer items-center justify-between gap-(--space-3) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-(--space-3) py-(--space-2) transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]"
          >
            <span className="flex min-w-0 items-center gap-(--space-2)">
              <Checkbox
                checked={selectedSet.has(file.relativePath)}
                disabled={disabled}
                aria-label={`Select ${file.relativePath}`}
                className="size-3.5 shrink-0 accent-[var(--wb-accent)]"
                onCheckedChange={() => onToggleFile(file.relativePath)}
              />
              <span className="break-all font-mono text-[length:var(--wbp-label)] text-[color:var(--wb-ink)]">
                {file.relativePath}
              </span>
              {file.alreadyImported ? (
                <span className="shrink-0 rounded bg-[color:var(--wb-panel)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--wb-muted)]">
                  Imported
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
