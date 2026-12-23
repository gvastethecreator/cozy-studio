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
import { SettingsProblem } from './SettingsLayout';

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
    <div className="grid grid-cols-[minmax(0,1fr)] gap-(--space-3)">
      <div className="flex flex-wrap items-center justify-between gap-(--space-2)">
        {library.loading ? (
          <span role="status" className="settings-note">
            {t('settings.styles.loading')}
          </span>
        ) : (
          <span className="settings-note">
            {library.presets.length > 0 ? String(library.presets.length) : ''}
          </span>
        )}
        <Button
          variant="secondary"
          type="button"
          onClick={() => void library.open({ kind: 'create' })}
        >
          <Plus width={15} height={15} aria-hidden="true" />
          {t('settings.styles.newStyle')}
        </Button>
      </div>

      {library.error ? (
        <SettingsProblem onRetry={() => void library.refresh()} busy={library.loading}>
          {library.error}
        </SettingsProblem>
      ) : null}

      {!library.loading && !library.error && library.presets.length === 0 ? (
        <p
          role="status"
          className="studio-list-row p-(--space-3) text-sm text-[color:var(--wb-muted)]"
        >
          {t('settings.styles.emptyUserStyles')}
        </p>
      ) : null}

      {library.presets.length > 0 ? (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-(--space-2)">
          {library.presets.map((style) => (
            <div
              key={style.id}
              className="studio-list-row flex flex-wrap items-center justify-between gap-(--space-3) px-(--space-3) py-(--space-3)"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-[color:var(--wb-ink)]">{style.name}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-(--space-2) text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]">
                  <span>{style.category}</span>
                  {style.tags.length > 0 ? (
                    <span>· {style.tags.slice(0, 4).join(', ')}</span>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-(--space-2)">
                <Button
                  variant="secondary"
                  type="button"
                  disabled={busyId !== null}
                  aria-label={`${t('settings.styles.edit')} ${style.name}`}
                  onClick={() => void library.open({ kind: 'edit', styleId: style.id })}
                >
                  <Edit width={14} height={14} aria-hidden="true" />
                  {t('settings.styles.edit')}
                </Button>
                <Button
                  variant="secondary"
                  type="button"
                  disabled={busyId !== null}
                  aria-label={`${t('settings.styles.duplicate')} ${style.name}`}
                  onClick={() => void handleDuplicate(style)}
                >
                  <Copy width={14} height={14} aria-hidden="true" />
                  {t('settings.styles.duplicate')}
                </Button>
                <Button
                  variant="secondary"
                  type="button"
                  disabled={busyId !== null}
                  aria-label={`${t('settings.styles.archive')} ${style.name}`}
                  className="text-[color:var(--wb-danger)]"
                  onClick={() => setPendingArchive(style)}
                >
                  <Trash width={14} height={14} aria-hidden="true" />
                  {t('settings.styles.archive')}
                </Button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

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
    </div>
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
    <div className="grid grid-cols-[minmax(0,1fr)] gap-(--space-2)">
      {packs.length === 0 ? (
        <p
          role="status"
          className="studio-list-row p-(--space-3) text-sm text-[color:var(--wb-muted)]"
        >
          {t('settings.styles.noInstalledPacks')}
        </p>
      ) : null}
      {orderedWorkspaces.map((workspace) => {
        const displayName = workspace.name || t('settings.workspaces.defaultName');
        const scope = workspace.styleScope ?? [];
        const missingPacks = [
          ...new Set(scope.map((ref) => ref.packId).filter((id) => !installedIds.has(id))),
        ];
        const isActive = workspace.id === activeWorkspaceId;
        return (
          <div
            key={workspace.id}
            className="studio-list-row flex flex-wrap items-center justify-between gap-(--space-3) px-(--space-3) py-(--space-3)"
          >
            <div className="flex min-w-0 flex-[1_1_12rem] items-center gap-(--space-3)">
              <WorkspaceMark accent={workspace.accent} emoji={workspace.emoji} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-(--space-2)">
                  <span className="font-medium text-[color:var(--wb-ink)] [overflow-wrap:anywhere]">
                    {displayName}
                  </span>
                  {isActive ? (
                    <span className="rounded-[var(--wb-radius)] bg-[color:var(--accent-tint)] px-(--space-2) py-0.5 text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-ink)]">
                      {t('settings.workspaces.activeBadge')}
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-(--space-2) text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]">
                  <span>
                    {scope.length > 0
                      ? t('settings.styles.linkedCount', { count: scope.length })
                      : t('settings.styles.noLinkedStyles')}
                  </span>
                  {missingPacks.length > 0 ? (
                    <span className="text-[color:var(--wb-warning)]">
                      · {t('settings.styles.missingPacks', { count: missingPacks.length })}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
            <Button
              variant="secondary"
              type="button"
              disabled={packs.length === 0 && scope.length === 0}
              aria-label={`${t('settings.styles.linkStyles')} ${displayName}`}
              onClick={() => setEditingWorkspace(workspace)}
            >
              <LinkIcon width={14} height={14} aria-hidden="true" />
              {t('settings.styles.linkStyles')}
            </Button>
          </div>
        );
      })}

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
    </div>
  );
}
