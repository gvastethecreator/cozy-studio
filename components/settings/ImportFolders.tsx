import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  IconChevronRight as ChevronRight,
  IconFolderFilled as FolderIcon,
  IconRefresh as RefreshCw,
  IconUpload as Upload,
  IconX as Remove,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useWorkspaceState } from '../../contexts/GlobalContext';
import { useT } from '../../lib/i18n';
import type { OutputSourceListing } from '../../lib/importOperation';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import type {
  ExternalOutputSourcesResponse,
  RegisteredExternalOutputSource,
  RegisterExternalOutputSourceInput,
} from '../../packages/shared/src/outputSources';
import { CozyLoader as LoaderCircle } from '../CozyMascot';
import { FolderPicker } from '../FolderPicker';
import { ProviderGlyph } from '../ProviderBrandMark';
import { ComfyConnection, useComfyConnectionState } from './ComfyConnection';
import { ImportFolderImages } from './ImportFolderImages';
import { RowDetails, RowDetailsButton, RowState, type RowTone } from './RowDetails';
import { SettingsGroup, SettingsListRow, SettingsProblem, SettingsRow } from './SettingsLayout';

interface ImportFoldersProps {
  outputSources: ExternalOutputSourcesResponse | null;
  outputSourceFiles: Record<string, OutputSourceListing>;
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
  onRemoveOutputSource: (source: RegisteredExternalOutputSource) => void | Promise<void>;
  /** Nothing arrived: the section says so instead of searching without end. */
  loadFailed?: boolean;
  onRetryLoad?: () => void;
}

/** Windows paths compare without case or slash style. */
const samePath = (left: string, right: string) => {
  const plain = (value: string) => value.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
  return plain(left) === plain(right);
};

/**
 * Bring in images: every folder Studio imports from, ComfyUI first, each with its new images and
 * one Import button. Adding a folder only reads it, and removing one only forgets it.
 */
export function ImportFolders({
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
  onRemoveOutputSource,
  loadFailed = false,
  onRetryLoad,
}: ImportFoldersProps) {
  const { t } = useT();
  const { activeWorkspaceId, workspaces } = useWorkspaceState();
  const [chosenWorkspaceId, setChosenWorkspaceId] = useState<string | null>(null);
  const workspaceId = workspaces.some(({ id }) => id === chosenWorkspaceId)
    ? chosenWorkspaceId!
    : activeWorkspaceId;
  const [selection, setSelection] = useState<Record<string, string[]>>({});
  // The folder added last opens by itself, so its images are the next thing to see.
  const [addedPath, setAddedPath] = useState<string | null>(null);

  const sources = outputSources?.registry.sources ?? [];
  const installs = outputSources?.comfyInstalls ?? [];
  const report = outputSources?.comfy ?? null;
  const comfy = useComfyConnectionState(report, installs);
  const installSource = (outputDir: string | null) =>
    outputDir ? sources.find((source) => samePath(source.path, outputDir)) : undefined;
  const comfySources = new Set(installs.map((install) => installSource(install.outputDir)?.id));
  // A ComfyUI folder added before stays the ComfyUI row when no installation is found now.
  const comfyFolder = comfy.found
    ? undefined
    : sources.find((source) => source.providerId === 'comfy');
  const folders = sources.filter(
    (source) => !comfySources.has(source.id) && source !== comfyFolder,
  );
  const found = (outputSources?.candidates ?? []).filter(
    (candidate) =>
      candidate.status === 'detected' &&
      !sources.some((source) => samePath(source.path, candidate.path)) &&
      !installs.some((install) => install.outputDir && samePath(install.outputDir, candidate.path)),
  );

  // Each folder is read when Settings shows it, and again after it is added.
  const readFolders = useRef(new Set<string>());
  useEffect(() => {
    for (const { id } of outputSources?.registry.sources ?? []) {
      if (readFolders.current.has(id)) continue;
      readFolders.current.add(id);
      void onLoadOutputSourceFiles(id);
    }
  }, [outputSources, onLoadOutputSourceFiles]);

  // Ask the server once per open: a plain load only reads files, the probe asks ComfyUI itself.
  const probedRef = useRef(false);
  const serverState = report?.server.state;
  useEffect(() => {
    if (probedRef.current || serverState !== 'not_checked' || !onRefreshOutputSources) return;
    probedRef.current = true;
    void onRefreshOutputSources({ probe: true });
  }, [serverState, onRefreshOutputSources]);

  const add = (input: RegisterExternalOutputSourceInput) => {
    setAddedPath(input.path ?? null);
    void onRegisterOutputSource(input);
  };

  const folderRow = (
    source: RegisteredExternalOutputSource,
    options: { mark?: ReactNode; name?: string; badge?: ReactNode; extra?: ReactNode } = {},
  ) => {
    const listing = outputSourceFiles[source.id];
    const images = (listing?.files ?? []).filter((file) => !file.alreadyImported);
    const chosen = new Set(selection[source.id]);
    const select = (paths: string[]) =>
      setSelection((current) => ({ ...current, [source.id]: paths }));
    const selected = images
      .map((file) => file.relativePath)
      .filter((relativePath) => chosen.has(relativePath));
    return (
      <FolderRow
        key={source.id}
        mark={options.mark}
        name={options.name ?? source.label}
        badge={options.badge}
        source={source}
        listing={listing}
        newCount={images.length}
        selectedCount={selected.length}
        isScanning={Boolean(loadingOutputSourceFiles[source.id])}
        isImporting={Boolean(importingOutputSources[source.id])}
        startOpen={
          (addedPath !== null && samePath(addedPath, source.path)) ||
          (Boolean(options.extra) && comfy.needsFix)
        }
        extra={options.extra}
        onScan={() => void onLoadOutputSourceFiles(source.id)}
        onSelectAll={() => select(images.map((file) => file.relativePath))}
        onSelectNone={() => select([])}
        onImport={() =>
          void (selected.length > 0
            ? onImportOutputSourceFiles(source.id, selected, workspaceId)
            : onImportAllNewOutputSourceFiles?.(source.id, workspaceId))
        }
        onRemove={() => {
          readFolders.current.delete(source.id);
          void onRemoveOutputSource(source);
        }}
      >
        {images.length > 0 ? (
          <ImportFolderImages
            sourceId={source.id}
            files={images}
            selected={new Set(selected)}
            disabled={Boolean(importingOutputSources[source.id])}
            onSelect={select}
          />
        ) : null}
      </FolderRow>
    );
  };

  const comfyMark = (
    <RowMark>
      <ProviderGlyph providerId="comfy" size={20} />
    </RowMark>
  );
  const connection = (install: (typeof installs)[number] | null) => (
    <ComfyConnection
      install={install}
      report={report}
      problem={comfy.needsFix ? comfy.text : null}
      askFolder={!comfy.found && !comfyFolder}
      isDetecting={isLoadingOutputSources}
      onDetect={() => void onRefreshOutputSources?.({ probe: true })}
    />
  );

  return (
    <SettingsGroup
      id="library.sources"
      action={
        loadFailed ? undefined : (
          <FolderPicker
            purpose="images"
            value=""
            addLabel={t('settings.importSources.addFolder')}
            dialogTitle={t('settings.importSources.addFolderTitle')}
            onPick={(path) => add({ path })}
          />
        )
      }
    >
      <SettingsRow id="importSources" layout="stack">
        {loadFailed ? (
          <SettingsProblem onRetry={onRetryLoad} busy={isLoadingOutputSources}>
            {t('settings.importSources.loadSourcesFailed')}
          </SettingsProblem>
        ) : (
          <ul className="settings-list">
            {installs.map((install) => {
              const source = installSource(install.outputDir);
              const badge = install.runningUrl ? (
                <span className="settings-list-tag">{t('settings.comfy.running')}</span>
              ) : null;
              if (source)
                return folderRow(source, {
                  mark: comfyMark,
                  name: install.label,
                  badge,
                  extra: connection(install),
                });
              return (
                <UnfoldingRow
                  key={install.id}
                  mark={comfyMark}
                  name={install.label}
                  badge={badge}
                  startOpen={comfy.needsFix}
                  state={
                    <RowState tone={comfy.needsFix ? 'warning' : 'muted'}>
                      {install.outputDir
                        ? `${t('settings.importSources.found')} · ${install.outputDir}`
                        : t('settings.comfy.noOutput')}
                    </RowState>
                  }
                  action={
                    install.outputDir ? (
                      <AddButton
                        name={install.label}
                        disabled={isRegisteringOutputSource || install.status !== 'detected'}
                        onClick={() =>
                          add({
                            label: install.label,
                            path: install.outputDir,
                            providerId: 'comfy',
                          })
                        }
                      />
                    ) : null
                  }
                >
                  {connection(install)}
                </UnfoldingRow>
              );
            })}
            {comfyFolder ? (
              folderRow(comfyFolder, { mark: comfyMark, extra: connection(null) })
            ) : comfy.found ? null : (
              <UnfoldingRow
                mark={comfyMark}
                name="ComfyUI"
                state={<RowState tone={comfy.tone}>{comfy.text}</RowState>}
                startOpen={comfy.needsFix}
              >
                {connection(null)}
              </UnfoldingRow>
            )}
            {folders.map((source) =>
              folderRow(source, {
                mark: source.providerId === 'comfy' ? comfyMark : undefined,
              }),
            )}
            {found.map((candidate) => (
              <SettingsListRow
                key={candidate.id}
                mark={<FolderMark />}
                name={candidate.label}
                detail={
                  <RowState tone="muted">
                    {t('settings.importSources.found')} · {candidate.path}
                  </RowState>
                }
                action={
                  <AddButton
                    name={candidate.label}
                    disabled={isRegisteringOutputSource}
                    onClick={() =>
                      add({
                        label: candidate.label,
                        path: candidate.path,
                        providerId: candidate.providerId,
                      })
                    }
                  />
                }
              />
            ))}
          </ul>
        )}
      </SettingsRow>
      <SettingsRow id="importWorkspace">
        <Select<string>
          modal={false}
          value={workspaceId}
          onValueChange={(value: string | null) => setChosenWorkspaceId(value)}
          items={workspaces.map(({ id, name }) => ({ value: id, label: name || id }))}
        >
          <SelectTrigger aria-label={t('settings.row.importWorkspace')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {workspaces.map(({ id, name }) => (
              <SelectItem key={id} value={id}>
                {name || id}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsRow>
      <SettingsRow id="importDuplicates">
        <Button
          variant="secondary"
          type="button"
          onClick={() => openStudioSettings('maintenance', 'duplicateSameWorkspace')}
        >
          {t('settings.importSources.duplicatesAction')}
          <ChevronRight aria-hidden="true" />
        </Button>
      </SettingsRow>
    </SettingsGroup>
  );
}

function RowMark({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden="true" className="settings-provider-row-icon">
      {children}
    </span>
  );
}

function FolderMark() {
  return (
    <RowMark>
      <FolderIcon width={18} height={18} />
    </RowMark>
  );
}

function AddButton({
  name,
  disabled,
  onClick,
}: {
  name: string;
  disabled: boolean;
  onClick: () => void;
}) {
  const { t } = useT();
  return (
    <Button
      variant="secondary"
      size="sm"
      type="button"
      aria-label={t('settings.importSources.addLabel', { label: name })}
      disabled={disabled}
      onClick={onClick}
    >
      {t('settings.importSources.add')}
    </Button>
  );
}

/** A list row with more behind its arrow. */
function UnfoldingRow({
  mark,
  name,
  badge,
  state,
  action,
  startOpen = false,
  children,
}: {
  mark: ReactNode;
  name: string;
  badge?: ReactNode;
  state: ReactNode;
  action?: ReactNode;
  startOpen?: boolean;
  children: ReactNode;
}) {
  const { t } = useT();
  const nameId = useId();
  const detailsId = useId();
  const [open, setOpen] = useState(startOpen);
  const [wasStartOpen, setWasStartOpen] = useState(startOpen);
  if (wasStartOpen !== startOpen) {
    setWasStartOpen(startOpen);
    if (startOpen) setOpen(true);
  }
  return (
    <SettingsListRow
      mark={mark}
      name={<span id={nameId}>{name}</span>}
      badge={badge}
      detail={state}
      action={
        <>
          {action}
          <RowDetailsButton
            open={open}
            onOpenChange={setOpen}
            controls={detailsId}
            label={t('extensions.row.details', { name })}
          />
        </>
      }
    >
      <RowDetails id={detailsId} labelledBy={nameId} open={open}>
        {children}
      </RowDetails>
    </SettingsListRow>
  );
}

/** One folder: how many new images it holds, one button to bring them in, the rest behind it. */
function FolderRow({
  mark,
  name,
  badge,
  source,
  listing,
  newCount,
  selectedCount,
  isScanning,
  isImporting,
  startOpen,
  extra,
  onScan,
  onSelectAll,
  onSelectNone,
  onImport,
  onRemove,
  children,
}: {
  mark?: ReactNode;
  name: string;
  badge?: ReactNode;
  source: RegisteredExternalOutputSource;
  listing: OutputSourceListing | undefined;
  newCount: number;
  selectedCount: number;
  isScanning: boolean;
  isImporting: boolean;
  startOpen: boolean;
  /** More of this folder, under its images. */
  extra?: ReactNode;
  onScan: () => void;
  onSelectAll: () => void;
  onSelectNone: () => void;
  onImport: () => void;
  onRemove: () => void;
  children?: ReactNode;
}) {
  const { t } = useT();
  const busy = isScanning || isImporting;
  // Imported in this visit, and those from before that the listing leaves out.
  const importedCount = listing ? listing.importedCount + listing.files.length - newCount : 0;
  const state: { tone: RowTone; text: string } = !listing
    ? { tone: 'muted', text: t('settings.importSources.looking') }
    : newCount > 0
      ? {
          tone: 'ready',
          text: t(
            listing.hasMore ? 'settings.importSources.newMany' : 'settings.importSources.newCount',
            { count: String(newCount) },
          ),
        }
      : {
          tone: 'muted',
          text: t(
            importedCount > 0
              ? 'settings.importSources.nothingNewHere'
              : 'settings.importSources.noFiles',
          ),
        };
  const failed = Boolean(listing?.error);
  return (
    <UnfoldingRow
      mark={mark ?? <FolderMark />}
      name={name}
      badge={badge}
      startOpen={startOpen}
      state={
        <span role="status">
          <RowState tone={failed ? 'warning' : state.tone}>
            {failed ? t('settings.importSources.unreadable') : state.text} · {source.path}
          </RowState>
        </span>
      }
      action={
        !listing ? null : newCount > 0 ? (
          <Button
            variant={selectedCount > 0 ? 'default' : 'secondary'}
            size="sm"
            type="button"
            disabled={busy}
            data-tooltip={selectedCount > 0 ? undefined : t('settings.importSources.importNewHint')}
            onClick={onImport}
          >
            {isImporting ? (
              <LoaderCircle size={14} className="animate-spin" />
            ) : (
              <Upload aria-hidden="true" />
            )}
            {selectedCount === 0 && listing?.hasMore
              ? t('settings.importSources.importAll')
              : t('settings.importSources.importCount', {
                  count: String(selectedCount || newCount),
                })}
          </Button>
        ) : (
          <Button
            variant={failed ? 'secondary' : 'ghost'}
            size="sm"
            type="button"
            disabled={busy}
            onClick={onScan}
          >
            {isScanning ? (
              <LoaderCircle size={14} className="animate-spin" />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            {t(failed ? 'settings.retry' : 'settings.importSources.lookAgain')}
          </Button>
        )
      }
    >
      {children}
      <div className="flex flex-wrap items-center gap-(--space-2)">
        {newCount > 0 ? (
          <>
            <span className="text-[color:var(--wb-muted)] tabular-nums">
              {t('settings.importSources.selectedCount', {
                count: String(selectedCount),
                total: String(newCount),
              })}
            </span>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              disabled={busy}
              aria-label={t(
                selectedCount > 0
                  ? 'settings.importSources.clearSelectionLabel'
                  : 'settings.importSources.selectAllLabel',
                { source: name },
              )}
              onClick={selectedCount > 0 ? onSelectNone : onSelectAll}
            >
              {t(
                selectedCount > 0
                  ? 'settings.importSources.clearSelection'
                  : 'settings.importSources.selectAll',
              )}
            </Button>
          </>
        ) : null}
        {listing?.hasMore ? (
          <span className="text-[color:var(--wb-muted)] tabular-nums">
            {t('settings.importSources.latestShown', { count: String(newCount) })}
          </span>
        ) : null}
        {importedCount > 0 ? (
          <span className="text-[color:var(--wb-muted)] tabular-nums">
            {t('settings.importSources.alreadyImported', { count: String(importedCount) })}
          </span>
        ) : null}
        <span className="ml-auto flex flex-wrap items-center gap-(--space-2)">
          {newCount > 0 ? (
            <Button variant="ghost" size="sm" type="button" disabled={busy} onClick={onScan}>
              <RefreshCw
                aria-hidden="true"
                className={isScanning ? 'animate-spin motion-reduce:animate-none' : undefined}
              />
              {t('settings.importSources.lookAgain')}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            type="button"
            disabled={busy}
            data-tooltip={t('settings.importSources.removeHint')}
            onClick={onRemove}
          >
            <Remove aria-hidden="true" />
            {t('settings.importSources.remove')}
          </Button>
        </span>
      </div>
      {extra ? <div className="border-t border-border pt-(--space-3)">{extra}</div> : null}
    </UnfoldingRow>
  );
}
