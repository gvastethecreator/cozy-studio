import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { CozyLoader as LoaderCircle } from '../CozyMascot';
import { MediaImage as FileImage, FolderPlus, Upload } from 'iconoir-react';
import { useState } from 'react';
import type {
  ExternalOutputSourceCandidate,
  ExternalOutputSourceFile,
  ExternalOutputSourcesResponse,
  RegisterExternalOutputSourceInput,
} from '../../packages/shared/src/outputSources';
import { formatBytes, useT } from '../../lib/i18n';
import { useWorkspaceState } from '../../contexts/GlobalContext';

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
  onRegisterOutputSource: (input: RegisterExternalOutputSourceInput) => void | Promise<void>;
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

  const registeredOutputPaths = new Set(
    outputSources?.registry.sources.map((source) => source.path) ?? [],
  );
  const outputSourceCandidates =
    outputSources?.candidates.filter((candidate) => !registeredOutputPaths.has(candidate.path)) ??
    [];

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

  return (
    <div className="mt-4 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color-mix(in_srgb,var(--wb-ink)_4%,transparent)] p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)]">
            Import sources
          </h3>
          <p className="mt-1 text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-dim)]">
            Register a folder, then copy selected images into the library.
          </p>
          <p className="mt-1 text-xs text-[color:var(--wb-muted)]">
            {t('settings.importSources.destination', { workspace: destination })}
          </p>
        </div>
        {isLoadingOutputSources ? (
          <LoaderCircle size={16} className="animate-spin text-[color:var(--wb-muted)]" />
        ) : (
          <FolderPlus width={16} height={16} className="text-[color:var(--wb-muted)]" />
        )}
      </div>

      <div className="space-y-3">
        {outputSources?.registry.sources.map((source) => {
          const files = outputSourceFiles[source.id] ?? [];
          const available = new Set(files.map((file) => file.relativePath));
          const selected = (selectedOutputFiles[source.id] ?? []).filter((file) =>
            available.has(file),
          );
          const selectedSet = new Set(selected);
          const isScanning = Boolean(loadingOutputSourceFiles[source.id]);
          const isImporting = Boolean(importingOutputSources[source.id]);

          return (
            <div key={source.id} className="studio-list-row min-w-0 p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-48">
                  <div className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)]">
                    {source.label}
                  </div>
                  <div className="font-mono text-[length:var(--wbp-label)] text-[color:var(--wb-muted)] [overflow-wrap:anywhere]">
                    {source.path}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    type="button"
                    onClick={() => void onLoadOutputSourceFiles(source.id)}
                    disabled={isScanning || isImporting}
                    className=" "
                  >
                    {isScanning ? (
                      <LoaderCircle size={13} className="animate-spin" />
                    ) : (
                      <FileImage width={13} height={13} />
                    )}
                    Scan
                  </Button>
                  <Button
                    variant="default"
                    type="button"
                    onClick={() => void handleImportSelected(source.id)}
                    disabled={isImporting || isScanning || selected.length === 0}
                    className=" "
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

              <p role="status" className="mt-2 text-xs text-[color:var(--wb-muted)]">
                {isScanning
                  ? 'Scanning files…'
                  : outputSourceFiles[source.id] === undefined
                    ? 'Scan this source to choose files to import.'
                    : files.length === 0
                      ? 'No files available to import.'
                      : `${files.length} files available to import.`}
              </p>
              {files.length > 0 ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[color:var(--wb-muted)]">
                  <Button
                    variant="secondary"
                    type="button"
                    disabled={isImporting || isScanning}
                    aria-label={`Select all files from ${source.label}`}
                    onClick={() =>
                      setSelectedOutputFiles((current) => ({
                        ...current,
                        [source.id]: files.map((file) => file.relativePath),
                      }))
                    }
                    className=" "
                  >
                    Select all
                  </Button>
                  <Button
                    variant="secondary"
                    type="button"
                    disabled={isImporting || isScanning || selected.length === 0}
                    aria-label={`Clear file selection from ${source.label}`}
                    onClick={() =>
                      setSelectedOutputFiles((current) => ({ ...current, [source.id]: [] }))
                    }
                    className=" "
                  >
                    Clear selection
                  </Button>
                  <span>
                    {selected.length} of {files.length} selected
                  </span>
                </div>
              ) : null}
              {files.length > 0 ? (
                <div className="mt-3 max-h-48 space-y-1 overflow-y-auto overscroll-contain p-1">
                  {files.map((file) => (
                    <label
                      key={file.relativePath}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-3 py-2 transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Checkbox
                          checked={selectedSet.has(file.relativePath)}
                          disabled={isImporting || isScanning}
                          aria-label={`Select ${file.relativePath}`}
                          className="size-3.5 shrink-0 accent-[var(--wb-accent)]"
                          onCheckedChange={() => toggleOutputFile(source.id, file.relativePath)}
                        />
                        <span className="break-all font-mono text-[length:var(--wbp-label)] text-[color:var(--wb-ink)]">
                          {file.relativePath}
                        </span>
                      </span>
                      <span className="shrink-0 text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-dim)]">
                        {formatBytes(file.sizeBytes)}
                      </span>
                    </label>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}

        {outputSourceCandidates.map((candidate) => (
          <div
            key={candidate.id}
            className="studio-list-row flex flex-wrap items-center justify-between gap-2 px-3 py-2"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-ink)]">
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
              className=" "
            >
              Register
            </Button>
          </div>
        ))}

        {outputSources &&
        outputSources.registry.sources.length === 0 &&
        outputSourceCandidates.length === 0 ? (
          <div className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3 text-[length:var(--wbp-label)] font-bold tracking-normal text-[color:var(--wb-dim)]">
            No external output sources detected.
          </div>
        ) : null}
      </div>
    </div>
  );
}
