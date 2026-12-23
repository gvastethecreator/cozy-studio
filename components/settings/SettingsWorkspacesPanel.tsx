import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { IconFolderFilled as Folder, IconPlus as Plus } from '@tabler/icons-react';
import { Fragment, useRef, useState, type FormEvent } from 'react';
import { useWorkspaceState } from '../../contexts/WorkspaceContext';
import { useT } from '../../lib/i18n';
import type { SettingsRowId } from '../../lib/settingsSchema';
import type { StudioSettingsDomainId } from '../../lib/studioSettingsDomains';
import type { StudioSettingsFormState } from '../../lib/studioSettingsForm';
import { isDefaultWorkspace } from '../../lib/workspaceLifecycle';
import { cleanOutputPathPart } from '../../packages/shared/src/outputLayout';
import {
  pickNextWorkspaceAccent,
  type WorkspaceAccent,
} from '../../packages/shared/src/workspaceContracts';
import type { Workspace } from '../../types';
import { WorkspaceAppearancePicker } from '../workspaces/WorkspaceAppearancePicker';
import { WorkspaceMark } from '../workspaces/WorkspaceMark';
import { CollectionFolderMoves } from './CollectionFolderMoves';
import { SettingsGroup, SettingsListRow, SettingsRow } from './SettingsLayout';

function workspaceFolderPath({
  workspace,
  outputRoot,
  usesWorkspaceTopFolder,
}: {
  workspace: Workspace;
  outputRoot: string;
  usesWorkspaceTopFolder: boolean;
}) {
  const normalizedRoot = outputRoot.replaceAll('\\', '/').replace(/\/+$/, '');
  if (!usesWorkspaceTopFolder) return normalizedRoot;
  const slug = isDefaultWorkspace(workspace.id)
    ? 'default'
    : (workspace.folderName ?? cleanOutputPathPart(workspace.name || workspace.id, workspace.id));
  return `${normalizedRoot}/${slug}`;
}

function WorkspaceSettingsRow({
  workspace,
  isActive,
  folderPath,
  usesWorkspaceTopFolder,
  onSwitch,
  onRename,
  onUpdateAppearance,
  onSetCollectionFolders,
}: {
  workspace: Workspace;
  isActive: boolean;
  folderPath: string;
  usesWorkspaceTopFolder: boolean;
  onSetCollectionFolders?: (id: string, collectionFolders: boolean) => Promise<boolean>;
  onSwitch?: (id: string) => void;
  onRename?: (id: string, name: string) => void;
  onUpdateAppearance?: (
    id: string,
    patch: { accent?: WorkspaceAccent | null; emoji?: string | null },
  ) => void;
}) {
  const { t } = useT();
  const isDefault = isDefaultWorkspace(workspace.id);
  const displayName = workspace.name || t('settings.workspaces.defaultName');
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(displayName);
  const [movesSignal, setMovesSignal] = useState(0);
  const editButton = useRef<HTMLButtonElement>(null);

  const finishEditing = () => {
    setEditing(false);
    requestAnimationFrame(() => editButton.current?.focus());
  };

  const handleSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) return;
    if (trimmed !== displayName) onRename?.(workspace.id, trimmed);
    finishEditing();
  };

  const appearanceControl = (
    <Popover>
      <PopoverTrigger
        render={<Button variant="ghost" size="icon" type="button" />}
        aria-label={t('settings.workspaces.appearanceLabel', { name: displayName })}
        data-tooltip={t('settings.workspaces.appearanceLabel', { name: displayName })}
      >
        <WorkspaceMark accent={workspace.accent} emoji={workspace.emoji} size="lg" keepEmpty />
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        aria-label={t('settings.workspaces.appearanceLabel', { name: displayName })}
        className="w-auto max-w-[min(300px,calc(100vw-2rem))] p-(--space-3)"
      >
        <WorkspaceAppearancePicker
          accent={workspace.accent ?? null}
          emoji={workspace.emoji ?? null}
          onChange={(patch) => onUpdateAppearance?.(workspace.id, patch)}
        />
      </PopoverContent>
    </Popover>
  );

  if (editing) {
    return (
      <li className="settings-list-row">
        <form
          className="flex min-h-14 flex-wrap items-center gap-(--space-2) py-(--space-2)"
          onSubmit={handleSave}
          onKeyDown={(event) => {
            if (
              event.key !== 'Escape' ||
              event.defaultPrevented ||
              event.nativeEvent.isComposing ||
              !event.currentTarget.contains(event.target as Node)
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            finishEditing();
          }}
        >
          {appearanceControl}
          <Input
            aria-label={t('settings.workspaces.renameLabel', { name: displayName })}
            value={draftName}
            maxLength={80}
            autoFocus
            onChange={(event) => setDraftName(event.target.value)}
            className="flex-[1_1_8rem]"
          />
          <Button variant="default" type="submit" disabled={!draftName.trim()}>
            {t('settings.workspaces.save')}
          </Button>
          <Button variant="secondary" type="button" onClick={finishEditing}>
            {t('settings.workspaces.cancel')}
          </Button>
        </form>
      </li>
    );
  }

  return (
    <SettingsListRow
      data-settings-workspace-id={workspace.id}
      mark={appearanceControl}
      name={displayName}
      badge={
        <>
          {isDefault ? (
            <span className="settings-list-tag">{t('settings.workspaces.defaultBadge')}</span>
          ) : null}
          {isActive ? (
            <span className="settings-list-tag" data-active>
              {t('settings.workspaces.activeBadge')}
            </span>
          ) : null}
        </>
      }
      // A long path breaks after a separator, not in the middle of a name.
      detail={
        <span className="font-mono">
          {folderPath.split(/(?<=[\\/])/).map((part, index) => (
            <Fragment key={index}>
              {part}
              <wbr />
            </Fragment>
          ))}
        </span>
      }
      action={
        <>
          <label
            className="flex items-center gap-(--space-2) text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]"
            data-tooltip={t(
              usesWorkspaceTopFolder
                ? 'settings.workspaces.collectionFoldersHint'
                : 'settings.workspaces.collectionFoldersOff',
            )}
          >
            <Switch
              aria-label={t('settings.workspaces.collectionFoldersLabel', { name: displayName })}
              checked={workspace.collectionFolders === true}
              disabled={!usesWorkspaceTopFolder}
              onCheckedChange={(checked) =>
                void onSetCollectionFolders?.(workspace.id, checked).then(
                  (saved) => saved && checked && setMovesSignal((signal) => signal + 1),
                )
              }
            />
            {t('settings.workspaces.collectionFolders')}
          </label>
          {onSwitch ? (
            // The active row keeps its button, so the rows stay aligned and it says why it is off.
            <span data-tooltip={isActive ? t('settings.workspaces.alreadyOpen') : undefined}>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={isActive}
                aria-description={isActive ? t('settings.workspaces.alreadyOpen') : undefined}
                onClick={() => onSwitch(workspace.id)}
              >
                {t('settings.workspaces.switch')}
              </Button>
            </span>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            type="button"
            ref={editButton}
            aria-label={`${t('settings.workspaces.edit')} ${displayName}`}
            onClick={() => {
              setDraftName(displayName);
              setEditing(true);
            }}
          >
            {t('settings.workspaces.edit')}
          </Button>
        </>
      }
    >
      {workspace.collectionFolders && usesWorkspaceTopFolder ? (
        <CollectionFolderMoves workspaceId={workspace.id} openSignal={movesSignal} />
      ) : null}
    </SettingsListRow>
  );
}

export function SettingsWorkspacesPanel({
  formState,
  libraryDir,
  onShowRow,
}: {
  formState: StudioSettingsFormState;
  libraryDir: string | null;
  onShowRow: (section: StudioSettingsDomainId, row: SettingsRowId) => void;
}) {
  const { t } = useT();
  const workspaceState = useWorkspaceState();
  const {
    workspaces,
    activeWorkspaceId,
    setActiveWorkspace,
    createWorkspace,
    renameWorkspace,
    updateWorkspaceAppearance,
    setWorkspaceCollectionFolders,
  } = workspaceState;

  const [newName, setNewName] = useState('');

  const outputRoot =
    formState.outputDirectory.trim() || `${libraryDir ?? 'Studio data folder'}/outputs`;
  const levels = formState.outputSubfolderPreset.split('/').filter(Boolean);
  const usesWorkspaceTopFolder = levels[0] === 'workspace';
  const defaultWorkspace = workspaces.find((item) => isDefaultWorkspace(item.id)) ?? workspaces[0];

  const handleCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    createWorkspace(
      {
        id: `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed,
        accent: pickNextWorkspaceAccent(workspaces.map((workspace) => workspace.accent)),
        createdAt: Date.now(),
      },
      { activate: false },
    );
    setNewName('');
  };

  return (
    <div className="settings-form-stack">
      <SettingsGroup id="workspaces.list">
        <SettingsRow id="workspacesList" layout="stack">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-(--space-3)">
            <form className="flex flex-wrap items-center gap-(--space-2)" onSubmit={handleCreate}>
              <div className="min-w-0 flex-[1_1_14rem]">
                <Input
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  aria-label={t('settings.workspaces.create')}
                  placeholder={t('settings.workspaces.newPlaceholder')}
                  maxLength={80}
                  className="w-full"
                />
              </div>
              <Button variant="secondary" type="submit" disabled={!newName.trim()}>
                <Plus width={15} height={15} aria-hidden="true" />
                {t('settings.workspaces.create')}
              </Button>
            </form>
            <ul className="settings-list">
              {workspaces.map((workspace) => (
                <WorkspaceSettingsRow
                  key={workspace.id}
                  workspace={workspace}
                  isActive={workspace.id === activeWorkspaceId}
                  folderPath={workspaceFolderPath({
                    workspace,
                    outputRoot,
                    usesWorkspaceTopFolder,
                  })}
                  usesWorkspaceTopFolder={usesWorkspaceTopFolder}
                  onSwitch={setActiveWorkspace}
                  onRename={renameWorkspace}
                  onUpdateAppearance={updateWorkspaceAppearance}
                  onSetCollectionFolders={setWorkspaceCollectionFolders}
                />
              ))}
            </ul>
          </div>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup id="workspaces.default">
        <SettingsRow id="defaultWorkspace">
          <div className="flex items-center gap-(--space-2)">
            {defaultWorkspace ? (
              <WorkspaceMark
                accent={defaultWorkspace.accent}
                emoji={defaultWorkspace.emoji}
                size="sm"
              />
            ) : null}
            <span className="font-medium text-[color:var(--wb-ink)]">
              {defaultWorkspace?.name || t('settings.workspaces.defaultName')}
            </span>
          </div>
        </SettingsRow>
        <SettingsRow
          id="workspaceFolderLayout"
          status={
            <span>
              {t(
                usesWorkspaceTopFolder
                  ? 'settings.workspaces.folderEnabled'
                  : 'settings.workspaces.folderDisabled',
                { path: outputRoot.replaceAll('\\', '/') },
              )}
            </span>
          }
        >
          <Button
            variant="secondary"
            type="button"
            onClick={() => onShowRow('output', 'workspaceFolders')}
          >
            <Folder width={15} height={15} aria-hidden="true" />
            {t('settings.workspaces.openFolderSettings')}
          </Button>
        </SettingsRow>
      </SettingsGroup>
    </div>
  );
}
