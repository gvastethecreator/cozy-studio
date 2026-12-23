import { Button } from '@/components/ui/button';
import {
  IconCopy as Copy,
  IconEdit as Edit,
  IconLink as LinkIcon,
  IconPlus as Plus,
  IconTrashFilled as Trash,
} from '@tabler/icons-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useToastUi, useWorkspaceState } from '../../contexts/GlobalContext';
import { useT } from '../../lib/i18n';
import {
  INSTALLED_STYLE_PACK_SUMMARIES,
  subscribeInstalledStylePacks,
} from '../../lib/installedStylePacks';
import type { UserStylePreset } from '../../packages/shared/src';
import {
  archiveUserStylePreset,
  duplicateUserStylePreset,
} from '../../services/studio-api/userStyles';
import type { Workspace } from '../../types';
import { ConfirmationModal } from '../ConfirmationModal';
import { useUserStyleLibrary } from '../recipes/useUserStyleLibrary';
import { suggestWorkspaceProjectPacks } from '../recipes/workspaceStyleScope';
import { WorkspaceStyleScopeDialog } from '../recipes/WorkspaceStyleScopeDialog';
import { WorkspaceMark } from '../workspaces/WorkspaceMark';
import { SettingsGroup, SettingsListRow, SettingsProblem, SettingsRow } from './SettingsLayout';

const UserStyleEditorSurface = lazy(() =>
  import('../recipes/UserStyleEditorSurface').then((module) => ({
    default: module.UserStyleEditorSurface,
  })),
);

export function SettingsUserStylesPanel() {
  const { t } = useT();
  const { addToast } = useToastUi();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingArchive, setPendingArchive] = useState<UserStylePreset | null>(null);

  const library = useUserStyleLibrary({
    onReconciled: () => undefined,
    onSaved: (style) => addToast(style.name, 'success'),
    onArchived: (style) => addToast(style.name, 'info'),
  });

  const handleDuplicate = async (style: UserStylePreset) => {
    setBusyId(style.id);
    try {
      await duplicateUserStylePreset(style.id);
      await library.refresh();
    } catch (reason) {
      addToast(reason instanceof Error ? reason.message : String(reason), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleArchive = async (style: UserStylePreset) => {
    setBusyId(style.id);
    try {
      await archiveUserStylePreset(style.id);
      await library.refresh();
    } catch (reason) {
      addToast(reason instanceof Error ? reason.message : String(reason), 'error');
    } finally {
      setBusyId(null);
      setPendingArchive(null);
    }
  };

  return (
    <SettingsGroup
      id="styles.user"
      action={
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={() => void library.open({ kind: 'create' })}
        >
          <Plus width={15} height={15} aria-hidden="true" />
          <span className="max-sm:sr-only">{t('settings.styles.newStyle')}</span>
        </Button>
      }
    >
      <SettingsRow id="userStyles" layout="stack">
        {library.error ? (
          <SettingsProblem onRetry={() => void library.refresh()} busy={library.loading}>
            {library.error}
          </SettingsProblem>
        ) : null}

        {library.presets.length === 0 && !library.error ? (
          <p role="status" className="settings-note">
            {t(library.loading ? 'settings.styles.loading' : 'settings.styles.emptyUserStyles')}
          </p>
        ) : null}

        {library.presets.length > 0 ? (
          <ul className="settings-list">
            {library.presets.map((style) => (
              <SettingsListRow
                key={style.id}
                name={style.name}
                detail={[style.category, style.tags.slice(0, 4).join(', ')]
                  .filter(Boolean)
                  .join(' · ')}
                action={
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      type="button"
                      disabled={busyId !== null}
                      aria-label={`${t('settings.styles.edit')} ${style.name}`}
                      onClick={() => void library.open({ kind: 'edit', styleId: style.id })}
                    >
                      <Edit width={14} height={14} aria-hidden="true" />
                      {t('settings.styles.edit')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      type="button"
                      disabled={busyId !== null}
                      aria-label={`${t('settings.styles.duplicate')} ${style.name}`}
                      data-tooltip={t('settings.styles.duplicate')}
                      onClick={() => void handleDuplicate(style)}
                    >
                      <Copy width={14} height={14} aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      type="button"
                      disabled={busyId !== null}
                      aria-label={`${t('settings.styles.archive')} ${style.name}`}
                      data-tooltip={t('settings.styles.archive')}
                      onClick={() => setPendingArchive(style)}
                    >
                      <Trash width={14} height={14} aria-hidden="true" />
                    </Button>
                  </>
                }
              />
            ))}
          </ul>
        ) : null}
      </SettingsRow>

      {library.session ? (
        <Suspense fallback={null}>
          <UserStyleEditorSurface
            sessionId={library.session.id}
            mode={library.session.mode}
            initialDraft={library.session.draft}
            initialSource={library.session.source}
            initialAssets={library.session.assets}
            pendingFields={library.session.pendingFields}
            suggestedFields={library.session.suggestedFields}
            requestFields={library.session.requestFields}
            editingStyleId={library.session.editingStyleId}
            onClose={library.close}
            onSaved={(saved) => library.reconcile(library.session!.id, saved, false)}
            onArchived={(archived) => library.reconcile(library.session!.id, archived, true)}
          />
        </Suspense>
      ) : null}

      <ConfirmationModal
        isOpen={pendingArchive !== null}
        title={t('settings.styles.archiveTitle', { name: pendingArchive?.name ?? '' })}
        description={t('settings.styles.archiveDescription')}
        confirmLabel={t('settings.styles.archive')}
        cancelLabel={t('settings.workspaces.cancel')}
        tone="warning"
        onClose={() => setPendingArchive(null)}
        onConfirm={() => {
          if (pendingArchive) void handleArchive(pendingArchive);
        }}
      />
    </SettingsGroup>
  );
}

export function SettingsWorkspaceStylesPanel() {
  const { t } = useT();
  const { workspaces, activeWorkspaceId, setWorkspaceStyleScope } = useWorkspaceState();
  const [, setPacksVersion] = useState(0);
  const [editingWorkspace, setEditingWorkspace] = useState<Workspace | null>(null);

  useEffect(() => subscribeInstalledStylePacks(() => setPacksVersion((value) => value + 1)), []);

  // The registry mutates this array in place; the subscription above re-renders on change.
  const packs = INSTALLED_STYLE_PACK_SUMMARIES;
  const installedIds = new Set(packs.map((pack) => pack.id));

  const orderedWorkspaces = useMemo(
    () =>
      [...workspaces].sort(
        (left, right) =>
          Number(right.id === activeWorkspaceId) - Number(left.id === activeWorkspaceId),
      ),
    [workspaces, activeWorkspaceId],
  );

  const suggestedPackIds = editingWorkspace
    ? suggestWorkspaceProjectPacks(
        editingWorkspace.name || t('settings.workspaces.defaultName'),
        packs,
      ).map((pack) => pack.id)
    : [];

  return (
    <>
      {packs.length === 0 ? (
        <p role="status" className="settings-note">
          {t('settings.styles.noInstalledPacks')}
        </p>
      ) : null}
      <ul className="settings-list">
        {orderedWorkspaces.map((workspace) => {
          const displayName = workspace.name || t('settings.workspaces.defaultName');
          const scope = workspace.styleScope ?? [];
          const missingPacks = [
            ...new Set(scope.map((ref) => ref.packId).filter((id) => !installedIds.has(id))),
          ];
          return (
            <SettingsListRow
              key={workspace.id}
              mark={
                <WorkspaceMark
                  accent={workspace.accent}
                  emoji={workspace.emoji}
                  size="md"
                  keepEmpty
                />
              }
              name={displayName}
              badge={
                workspace.id === activeWorkspaceId ? (
                  <span className="settings-list-tag" data-active>
                    {t('settings.workspaces.activeBadge')}
                  </span>
                ) : null
              }
              detail={
                <>
                  {scope.length > 0
                    ? t('settings.styles.linkedCount', { count: scope.length })
                    : t('settings.styles.noLinkedStyles')}
                  {missingPacks.length > 0 ? (
                    <span className="text-[color:var(--wb-warning)]">
                      {' · '}
                      {t('settings.styles.missingPacks', { count: missingPacks.length })}
                    </span>
                  ) : null}
                </>
              }
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  disabled={packs.length === 0 && scope.length === 0}
                  aria-label={`${t('settings.styles.linkStyles')} ${displayName}`}
                  onClick={() => setEditingWorkspace(workspace)}
                >
                  <LinkIcon width={14} height={14} aria-hidden="true" />
                  {t('settings.styles.linkStyles')}
                </Button>
              }
            />
          );
        })}
      </ul>

      {editingWorkspace ? (
        <WorkspaceStyleScopeDialog
          workspaceName={editingWorkspace.name || t('settings.workspaces.defaultName')}
          scope={editingWorkspace.styleScope ?? []}
          packs={packs}
          suggestedPackIds={suggestedPackIds}
          onSave={(nextScope) => setWorkspaceStyleScope?.(editingWorkspace.id, nextScope)}
          onClose={() => setEditingWorkspace(null)}
        />
      ) : null}
    </>
  );
}
