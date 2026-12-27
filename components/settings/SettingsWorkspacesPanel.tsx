import { Button } from '@/components/ui/button';
import { FileUploadInput } from '@/components/ui/file-upload';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  IconArchiveFilled as Archive,
  IconChevronRight as ChevronRight,
  IconFolderFilled as Folder,
  IconPlus as Plus,
  IconTrashFilled as Trash,
  IconUpload as Upload,
} from '@tabler/icons-react';
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useToastUi, useWorkspaceState } from '../../contexts/GlobalContext';
import { useT } from '../../lib/i18n';
import {
  INSTALLED_STYLE_PACK_SUMMARIES,
  subscribeInstalledStylePacks,
} from '../../lib/installedStylePacks';
import type { SettingsRowId } from '../../lib/settingsSchema';
import type { StudioSettingsDomainId } from '../../lib/studioSettingsDomains';
import type { StudioSettingsFormState } from '../../lib/studioSettingsForm';
import { isDefaultWorkspace } from '../../lib/workspaceLifecycle';
import { cleanOutputPathPart } from '../../packages/shared/src/outputLayout';
import { pickNextWorkspaceAccent } from '../../packages/shared/src/workspaceContracts';
import { queryCatalogWorkspaceSummaries } from '../../services/studio-api/catalog';
import type { Workspace } from '../../types';
import { suggestWorkspaceProjectPacks } from '../recipes/workspaceStyleScope';
import { ConfirmationModal } from '../ConfirmationModal';
import { WorkspaceStyleScopeDialog } from '../recipes/WorkspaceStyleScopeDialog';
import { WorkspaceAppearancePicker } from '../workspaces/WorkspaceAppearancePicker';
import { WorkspaceMark } from '../workspaces/WorkspaceMark';
import { CollectionFolderMoves } from './CollectionFolderMoves';
import { RowDetails, RowDetailsButton } from './RowDetails';
import { SettingsGroup, SettingsListRow, SettingsProblem, SettingsRow } from './SettingsLayout';
import { useWorkspaceArchive } from './useWorkspaceArchive';

type ShowRow = (section: StudioSettingsDomainId, row: SettingsRowId) => void;

/** A long path breaks after a separator, not in the middle of a name. */
function PathText({ path }: { path: string }) {
  return (
    <span className="font-mono">
      {path.split(/(?<=[\\/])/).map((part, index) => (
        <Fragment key={index}>
          {part}
          <wbr />
        </Fragment>
      ))}
    </span>
  );
}

/** How many live images each workspace holds; empty until they arrive. */
function useImageCounts(workspaceCount: number) {
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const read = useCallback(async () => {
    const summaries = await queryCatalogWorkspaceSummaries({ deleted: false });
    const next = Object.fromEntries(
      summaries.map(({ workspaceId, imageCount }) => [workspaceId, imageCount]),
    );
    setCounts(next);
    return next;
  }, []);
  useEffect(() => {
    // Without the counts, a row still says everything else.
    read().catch(() => setCounts(null));
  }, [read, workspaceCount]);
  return { counts, read };
}

/** The name saves when you leave the field or press Enter; Escape brings the saved one back. */
function WorkspaceName({ workspace, name }: { workspace: Workspace; name: string }) {
  const { t } = useT();
  const { renameWorkspace, updateWorkspaceAppearance } = useWorkspaceState();
  const [draft, setDraft] = useState(name);
  const [saved, setSaved] = useState(name);
  if (saved !== name) {
    // Another tab can rename the workspace while this field has an unsaved edit.
    if (draft === saved) setDraft(name);
    setSaved(name);
  }
  const save = () => {
    const next = draft.trim();
    if (!next) setDraft(name);
    else if (next !== name) renameWorkspace(workspace.id, next);
  };
  const lookLabel = t('settings.workspaces.appearanceLabel', { name });
  return (
    <SettingsRow id="workspaceName">
      <Popover>
        <PopoverTrigger
          render={<Button variant="ghost" size="icon" type="button" />}
          aria-label={lookLabel}
          data-tooltip={lookLabel}
        >
          <WorkspaceMark accent={workspace.accent} emoji={workspace.emoji} size="lg" keepEmpty />
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          align="start"
          aria-label={lookLabel}
          className="w-auto max-w-[min(300px,calc(100vw-2rem))] p-(--space-3)"
        >
          <WorkspaceAppearancePicker
            accent={workspace.accent ?? null}
            emoji={workspace.emoji ?? null}
            onChange={(patch) => updateWorkspaceAppearance?.(workspace.id, patch)}
          />
        </PopoverContent>
      </Popover>
      <Input
        aria-label={t('settings.workspaces.renameLabel', { name })}
        value={draft}
        maxLength={80}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') save();
          if (event.key !== 'Escape' || draft === name) return;
          event.preventDefault();
          event.stopPropagation();
          setDraft(name);
        }}
      />
    </SettingsRow>
  );
}

function WorkspaceRow({
  workspace,
  isActive,
  imageCount,
  folderPath,
  exporting,
  exportStatus,
  onExport,
  onDelete,
  onEditStyles,
  onShowRow,
}: {
  workspace: Workspace;
  isActive: boolean;
  imageCount: number | undefined;
  /** Its own folder; null while every workspace saves in the same one. */
  folderPath: string | null;
  exporting: boolean;
  exportStatus: ReactNode;
  onExport: () => void;
  onDelete: () => void;
  onEditStyles: () => void;
  onShowRow: ShowRow;
}) {
  const { t } = useT();
  const { setActiveWorkspace, setWorkspaceCollectionFolders } = useWorkspaceState();
  const name = workspace.name || t('settings.workspaces.defaultName');
  const nameId = useId();
  const detailsId = useId();
  const [open, setOpen] = useState(false);
  const [movesSignal, setMovesSignal] = useState(0);

  const installed = new Set(INSTALLED_STYLE_PACK_SUMMARIES.map((pack) => pack.id));
  const linked = [...new Set((workspace.styleScope ?? []).map((ref) => ref.packId))];
  const missing = linked.filter((id) => !installed.has(id)).length;
  const canLink = installed.size > 0 || linked.length > 0;

  return (
    <SettingsListRow
      data-settings-workspace-id={workspace.id}
      aria-current={isActive ? 'true' : undefined}
      mark={<WorkspaceMark accent={workspace.accent} emoji={workspace.emoji} size="lg" keepEmpty />}
      name={<span id={nameId}>{name}</span>}
      badge={
        isActive ? (
          <span className="settings-list-tag" data-active>
            {t('settings.workspaces.activeBadge')}
          </span>
        ) : null
      }
      detail={
        <>
          {[
            imageCount === undefined
              ? null
              : imageCount === 0
                ? t('settings.workspaces.empty')
                : t('settings.workspaces.images', { count: imageCount }),
            linked.length === 0
              ? t('settings.workspaces.noStyles')
              : t('settings.workspaces.stylePacks', { count: linked.length }),
          ]
            .filter(Boolean)
            .join(' · ')}
          {missing > 0 ? (
            <span className="text-[color:var(--wb-warning)]">
              {' · '}
              {t('settings.styles.missingPacks', { count: missing })}
            </span>
          ) : null}
        </>
      }
      action={
        <>
          {isActive ? null : (
            <Button
              variant="secondary"
              size="sm"
              type="button"
              aria-label={`${t('settings.workspaces.switch')} ${name}`}
              onClick={(event) => {
                setActiveWorkspace(workspace.id);
                // The button leaves with the click, so the focus goes to the arrow beside it.
                (event.currentTarget.nextElementSibling as HTMLElement | null)?.focus();
              }}
            >
              {t('settings.workspaces.switch')}
            </Button>
          )}
          <RowDetailsButton
            open={open}
            onOpenChange={setOpen}
            controls={detailsId}
            label={t('extensions.row.details', { name })}
          />
        </>
      }
    >
      <RowDetails id={detailsId} labelledBy={nameId} open={open} flat>
        <div className="settings-detail-rows">
          <WorkspaceName workspace={workspace} name={name} />
          <SettingsRow
            id="workspaceStyles"
            status={canLink ? null : t('settings.styles.noInstalledPacks')}
          >
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={!canLink}
              aria-label={`${t('settings.row.workspaceStyles')}: ${name}`}
              onClick={onEditStyles}
            >
              {linked.length === 0
                ? t('settings.workspaces.chooseStyles')
                : t('settings.workspaces.packs', { count: linked.length })}
              <ChevronRight aria-hidden="true" />
            </Button>
          </SettingsRow>
          <SettingsRow
            id="collectionFolders"
            status={
              folderPath ? null : (
                <>
                  {t('settings.workspaces.collectionFoldersOff')}{' '}
                  <Button
                    variant="link"
                    type="button"
                    className="h-auto p-0 text-[length:inherit]"
                    onClick={() => onShowRow('output', 'workspaceFolders')}
                  >
                    {t('settings.workspaces.turnOnFolders')}
                  </Button>
                </>
              )
            }
          >
            <Switch
              aria-label={t('settings.workspaces.collectionFoldersLabel', { name })}
              checked={workspace.collectionFolders === true}
              disabled={!folderPath}
              onCheckedChange={(checked) =>
                void setWorkspaceCollectionFolders?.(workspace.id, checked).then(
                  (done) => done && checked && setMovesSignal((signal) => signal + 1),
                )
              }
            />
          </SettingsRow>
          {workspace.collectionFolders && folderPath ? (
            <div className="py-(--space-2)">
              <CollectionFolderMoves workspaceId={workspace.id} openSignal={movesSignal} />
            </div>
          ) : null}
          {folderPath ? (
            <div className="settings-row">
              <div className="settings-row-label">
                <span>{t('settings.workspaces.folder')}</span>
              </div>
              <div className="settings-row-control text-[color:var(--wb-muted)]">
                <PathText path={folderPath} />
              </div>
            </div>
          ) : null}
        </div>
        <div
          className="flex flex-wrap items-center gap-(--space-2)"
          data-settings-row="libraryArchive"
        >
          <Button
            variant="secondary"
            size="sm"
            type="button"
            aria-disabled={exporting}
            aria-label={t('settings.archive.exportNamed', { name })}
            data-tooltip={t('settings.archive.exportTip')}
            onClick={exporting ? undefined : onExport}
          >
            <Archive aria-hidden="true" />
            {t('settings.archive.export')}
          </Button>
          {isDefaultWorkspace(workspace.id) ? (
            <span className="ml-auto text-[color:var(--wb-muted)]">
              {t('settings.workspaces.defaultLocked')}
            </span>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              type="button"
              className="ml-auto"
              aria-label={`${t('settings.workspaces.delete')} ${name}`}
              onClick={onDelete}
            >
              <Trash aria-hidden="true" />
              {t('settings.workspaces.delete')}
            </Button>
          )}
        </div>
        {exportStatus}
      </RowDetails>
    </SettingsListRow>
  );
}

/** Settings → Workspaces: one row each, with its name, styles, folders and copy behind it. */
export function SettingsWorkspacesPanel({
  formState,
  libraryDir,
  onShowRow,
  onRequestDeleteWorkspace,
  onExportMetadata,
}: {
  formState: StudioSettingsFormState;
  libraryDir: string | null;
  onShowRow: ShowRow;
  /** Asks first; the images go to the Trash. */
  onRequestDeleteWorkspace: (workspace: Workspace & { imageCount: number }) => void;
  onExportMetadata: () => void;
}) {
  const { t } = useT();
  const { addToast } = useToastUi();
  const { workspaces, activeWorkspaceId, createWorkspace, setWorkspaceStyleScope } =
    useWorkspaceState();
  const { counts, read } = useImageCounts(workspaces.length);
  const archive = useWorkspaceArchive();
  const picker = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  // null: the form is closed.
  const [newName, setNewName] = useState<string | null>(null);
  const [stylesOf, setStylesOf] = useState<Workspace | null>(null);
  const [, setPacksVersion] = useState(0);
  // The registry changes its list in place; this renders it again.
  useEffect(() => subscribeInstalledStylePacks(() => setPacksVersion((value) => value + 1)), []);

  const outputRoot = (
    formState.outputDirectory.trim() || `${libraryDir ?? 'Studio data folder'}/outputs`
  )
    .replaceAll('\\', '/')
    .replace(/\/+$/, '');
  const ownFolders = formState.outputSubfolderPreset.split('/').find(Boolean) === 'workspace';
  const folderOf = (workspace: Workspace) => {
    const slug = isDefaultWorkspace(workspace.id)
      ? 'default'
      : (workspace.folderName ?? cleanOutputPathPart(workspace.name || workspace.id, workspace.id));
    return `${outputRoot}/${slug}`;
  };

  const closeForm = () => {
    setNewName(null);
    newButton.current?.focus();
  };
  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newName?.trim();
    if (!name) return;
    const id = `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    createWorkspace(
      {
        id,
        name,
        accent: pickNextWorkspaceAccent(workspaces.map((workspace) => workspace.accent)),
        createdAt: Date.now(),
      },
      { activate: false },
    );
    setNewName(null);
    // The new row takes the focus, on the button that opens it.
    requestAnimationFrame(() => {
      const made = list.current?.querySelector<HTMLElement>(`[data-settings-workspace-id="${id}"]`);
      made?.scrollIntoView({ block: 'nearest' });
      made?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    });
  };
  const remove = async (workspace: Workspace) => {
    try {
      // The question says how many images move to the Trash, so it counts them now.
      const now = await read();
      onRequestDeleteWorkspace({ ...workspace, imageCount: now[workspace.id] ?? 0 });
    } catch {
      addToast(t('library.trash.countFailed'), 'error');
    }
  };
  const statusOf = (target: string, onRetry?: () => void) => {
    if (archive.status?.target !== target) return null;
    return archive.status.failed ? (
      <SettingsProblem onRetry={onRetry}>{archive.status.text}</SettingsProblem>
    ) : (
      <p role="status" className="settings-note break-words">
        {archive.status.text}
      </p>
    );
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-(--space-3)">
      <SettingsGroup
        id="workspaces.list"
        count={workspaces.length}
        action={
          <div className="flex gap-(--space-2)">
            <Button
              variant="ghost"
              size="sm"
              type="button"
              disabled={archive.busy !== null}
              aria-label={t('settings.archive.import')}
              data-tooltip={t('settings.archive.importTip')}
              onClick={() => picker.current?.click()}
            >
              <Upload aria-hidden="true" />
              <span className="max-sm:sr-only">{t('settings.archive.importAction')}</span>
            </Button>
            <Button
              ref={newButton}
              variant="secondary"
              size="sm"
              type="button"
              aria-expanded={newName !== null}
              onClick={() => (newName === null ? setNewName('') : closeForm())}
            >
              <Plus aria-hidden="true" />
              {t('settings.workspaces.create')}
            </Button>
            <FileUploadInput
              ref={picker}
              accept=".zip,application/zip"
              className="hidden"
              aria-label={t('settings.archive.zipLabel')}
              disabled={archive.busy !== null}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void archive.importWorkspace(file);
              }}
            />
          </div>
        }
      >
        <SettingsRow id="workspacesList" layout="stack">
          {statusOf('import')}
          <ul ref={list} className="settings-list">
            {newName === null ? null : (
              <li className="settings-list-row">
                <form
                  className="flex min-h-14 flex-wrap items-center gap-(--space-2) py-(--space-2)"
                  onSubmit={create}
                  onKeyDown={(event) => {
                    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
                    event.preventDefault();
                    event.stopPropagation();
                    closeForm();
                  }}
                >
                  <Input
                    aria-label={t('settings.workspaces.create')}
                    placeholder={t('settings.workspaces.newPlaceholder')}
                    value={newName}
                    maxLength={80}
                    autoFocus
                    onChange={(event) => setNewName(event.target.value)}
                    className="flex-[1_1_12rem]"
                  />
                  <Button variant="default" type="submit" disabled={!newName.trim()}>
                    {t('workspaces.createNamed')}
                  </Button>
                  <Button variant="secondary" type="button" onClick={closeForm}>
                    {t('settings.workspaces.cancel')}
                  </Button>
                </form>
              </li>
            )}
            {workspaces.map((workspace) => (
              <WorkspaceRow
                key={workspace.id}
                workspace={workspace}
                isActive={workspace.id === activeWorkspaceId}
                imageCount={counts ? (counts[workspace.id] ?? 0) : undefined}
                folderPath={ownFolders ? folderOf(workspace) : null}
                exporting={archive.busy !== null}
                exportStatus={statusOf(
                  workspace.id,
                  () => void archive.exportWorkspace(workspace.id),
                )}
                onExport={() => void archive.exportWorkspace(workspace.id)}
                onDelete={() => void remove(workspace)}
                onEditStyles={() => setStylesOf(workspace)}
                onShowRow={onShowRow}
              />
            ))}
          </ul>
        </SettingsRow>
      </SettingsGroup>

      <div className="settings-footline">
        <div data-settings-row="workspaceFolderLayout">
          <Folder width={15} height={15} aria-hidden="true" />
          <span>
            {t(ownFolders ? 'settings.workspaces.savesInOwn' : 'settings.workspaces.savesIn')}{' '}
            <PathText path={outputRoot} />
          </span>
          <Button
            variant="ghost"
            size="sm"
            type="button"
            aria-label={t('settings.workspaces.changeFolder')}
            onClick={() => onShowRow('output', 'outputDirectory')}
          >
            {t('settings.workspaces.change')}
          </Button>
        </div>
        <div data-settings-row="workspaceMetadata">
          <Button
            variant="ghost"
            size="sm"
            type="button"
            aria-label={t('settings.library.exportWorkspaceMetadata')}
            data-tooltip={t('settings.tip.workspaceMetadata')}
            onClick={onExportMetadata}
          >
            {t('settings.library.exportMetadataAction')}
          </Button>
        </div>
      </div>

      {archive.review && (
        <ConfirmationModal
          isOpen
          tone="warning"
          title={t('settings.archive.review')}
          description={t('settings.archive.leaveOut')}
          confirmLabel={t('settings.archive.continue')}
          onClose={archive.cancelReview}
          onConfirm={() => {
            const review = archive.review;
            if (review) return archive.exportWorkspace(review.workspaceId, review.confirmOmissions);
          }}
        >
          <ul className="max-h-[30dvh] space-y-2 overflow-y-auto text-xs" tabIndex={0}>
            {archive.review.omissions.map(({ id, name, reason }) => (
              <li
                key={id}
                className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3"
              >
                <bdi className="min-w-0 font-semibold [overflow-wrap:anywhere]">{name}</bdi>
                <span className="shrink-0 text-[color:var(--wb-muted)]">
                  {reason === 'unsupported'
                    ? t('settings.archive.unsupported')
                    : reason === 'missing'
                      ? t('settings.archive.unavailable')
                      : t('settings.archive.oversize')}
                </span>
              </li>
            ))}
          </ul>
        </ConfirmationModal>
      )}
      {stylesOf ? (
        <WorkspaceStyleScopeDialog
          workspaceName={stylesOf.name || t('settings.workspaces.defaultName')}
          scope={stylesOf.styleScope ?? []}
          packs={INSTALLED_STYLE_PACK_SUMMARIES}
          suggestedPackIds={suggestWorkspaceProjectPacks(
            stylesOf.name || t('settings.workspaces.defaultName'),
            INSTALLED_STYLE_PACK_SUMMARIES,
          ).map((pack) => pack.id)}
          onSave={(nextScope) => setWorkspaceStyleScope?.(stylesOf.id, nextScope)}
          onClose={() => setStylesOf(null)}
        />
      ) : null}
    </div>
  );
}
