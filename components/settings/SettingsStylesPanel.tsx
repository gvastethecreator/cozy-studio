import { Button } from '@/components/ui/button';
import {
  IconCopy as Copy,
  IconEdit as Edit,
  IconPaletteFilled as Palette,
  IconPlus as Plus,
  IconTrashFilled as Trash,
} from '@tabler/icons-react';
import { lazy, Suspense, useState } from 'react';
import { useToastUi } from '../../contexts/GlobalContext';
import { useT } from '../../lib/i18n';
import type { UserStylePreset } from '../../packages/shared/src';
import {
  archiveUserStylePreset,
  duplicateUserStylePreset,
} from '../../services/studio-api/userStyles';
import { ConfirmationModal } from '../ConfirmationModal';
import { useUserStyleLibrary } from '../recipes/useUserStyleLibrary';
import { RowMark } from './RowDetails';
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
      const saved = await duplicateUserStylePreset(style.id);
      library.reconcile(0, saved, saved.isArchived);
    } catch (reason) {
      addToast(reason instanceof Error ? reason.message : String(reason), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleArchive = async (style: UserStylePreset) => {
    setBusyId(style.id);
    try {
      const saved = await archiveUserStylePreset(style.id);
      library.reconcile(0, saved, saved.isArchived);
    } catch (reason) {
      addToast(reason instanceof Error ? reason.message : String(reason), 'error');
    } finally {
      setBusyId(null);
      setPendingArchive(null);
    }
  };

  const newStyle = (
    <Button
      variant="secondary"
      size="sm"
      type="button"
      onClick={() => void library.open({ kind: 'create' })}
    >
      <Plus width={15} height={15} aria-hidden="true" />
      {t('settings.styles.newStyle')}
    </Button>
  );
  const empty = library.presets.length === 0;

  return (
    <SettingsGroup
      id="styles.user"
      count={library.presets.length || undefined}
      action={empty ? undefined : newStyle}
    >
      <SettingsRow id="userStyles" layout="stack">
        {library.error ? (
          <SettingsProblem onRetry={() => void library.refresh()} busy={library.loading}>
            {library.error}
          </SettingsProblem>
        ) : null}

        {empty && !library.error ? (
          library.loading ? (
            <p role="status" className="settings-note">
              {t('settings.styles.loading')}
            </p>
          ) : (
            <ul className="settings-list">
              <SettingsListRow
                mark={
                  <RowMark>
                    <Palette width={18} height={18} />
                  </RowMark>
                }
                name={t('settings.styles.emptyUserStyles')}
                detail={t('settings.styles.emptyUserStylesHint')}
                action={newStyle}
              />
            </ul>
          )
        ) : null}

        {!empty ? (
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
