import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import React, { useState } from 'react';
import { useWorkspaceState } from '../../contexts/WorkspaceContext';
import { useCatalogOrganization } from '../../hooks/useCatalogOrganization';
import {
  notifyCatalogOrganizationChanged,
  notifyCatalogTagAppearanceChanged,
  updateCatalogCollection,
  updateCatalogTag,
} from '../../services/studio-api/catalog';
import { CollectionEmojiPicker, TagColorPicker } from '../OrganizationAppearancePicker';
import { OrganizationCreatePopover } from '../OrganizationCreatePopover';
import type { OrganizationTab } from '../../lib/studioSettingsDomains';
import { useT } from '../../lib/i18n';

function OrganizationRow({
  name,
  appearance,
  kind,
  count,
  smart = false,
  onSave,
}: {
  name: string;
  appearance: string | null;
  kind: OrganizationTab;
  count: number;
  smart?: boolean;
  onSave: (name: string, appearance: string | null) => Promise<unknown>;
}) {
  const { t } = useT();
  const [draft, setDraft] = useState(name);
  const [value, setValue] = useState(appearance);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const changed = draft !== name || value !== appearance;
  if (!editing) {
    return (
      <div className="organization-edit-row">
        {kind === 'tag' ? (
          <span
            className="organization-mark"
            style={{ backgroundColor: appearance ?? 'var(--wb-dim)' }}
          />
        ) : (
          <span className="shrink-0">{appearance ?? '📁'}</span>
        )}
        <span className="min-w-0 flex-1 break-words">{name}</span>
        {smart && (
          <span className="text-xs text-[color:var(--wb-muted)]">
            {t('smartCollection.marker')}
          </span>
        )}
        <span
          className="organization-count"
          aria-label={t('settings.organization.imageCount', { count })}
        >
          {count}
        </span>
        <Button
          variant="ghost"
          type="button"
          aria-label={t(
            kind === 'tag'
              ? 'settings.organization.editTag'
              : 'settings.organization.editCollection',
            { name },
          )}
          onClick={() => setEditing(true)}
        >
          {t('settings.styles.edit')}
        </Button>
      </div>
    );
  }
  return (
    <form
      className="organization-edit-row"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || !draft.trim()) return;
        setBusy(true);
        setError('');
        try {
          if ((await onSave(draft, value)) !== 'patched') notifyCatalogOrganizationChanged();
          setEditing(false);
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : t('library.picker.saveError'));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Popover>
        <PopoverTrigger
          render={<Button variant="secondary" size="icon" type="button" />}
          aria-label={t(
            kind === 'tag' ? 'settings.organization.editColor' : 'settings.organization.editEmoji',
            { name },
          )}
        >
          {kind === 'tag' ? (
            <span
              className="organization-mark"
              style={{ backgroundColor: value ?? 'var(--wb-dim)' }}
            />
          ) : (
            (value ?? '📁')
          )}
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          align="start"
          aria-label={t('settings.organization.appearanceFor', { name })}
          className="organization-appearance-popover-content w-auto max-w-[min(280px,calc(100vw-2rem))] p-(--space-3)"
        >
          {kind === 'tag' ? (
            <TagColorPicker value={value} onChange={setValue} />
          ) : (
            <CollectionEmojiPicker value={value} onChange={setValue} />
          )}
        </PopoverContent>
      </Popover>
      <Input
        className="studio-well w-auto min-w-0 flex-[1_1_9rem]"
        aria-label={t(
          kind === 'tag'
            ? 'settings.organization.renameTag'
            : 'settings.organization.renameCollection',
          { name },
        )}
        autoFocus
        value={draft}
        maxLength={kind === 'tag' ? 64 : 80}
        onChange={(event) => setDraft(event.target.value)}
      />
      <span
        className="organization-count"
        aria-label={t('settings.organization.imageCount', { count })}
      >
        {count}
      </span>
      {smart && (
        <span className="text-xs text-[color:var(--wb-muted)]">{t('smartCollection.marker')}</span>
      )}
      <Button variant="secondary" type="submit" disabled={!changed || busy || !draft.trim()}>
        {busy ? t('settings.apiKey.saving') : t('settings.apiKey.save')}
      </Button>
      <Button
        variant="secondary"
        type="button"
        disabled={busy}
        onClick={() => {
          setDraft(name);
          setValue(appearance);
          setError('');
          setEditing(false);
        }}
      >
        {t('confirm.cancel')}
      </Button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function SettingsOrganizationPanel({
  initialTab = 'tag',
}: {
  initialTab?: OrganizationTab;
}) {
  const { t } = useT();
  const { workspaces, activeWorkspaceId } = useWorkspaceState();
  const { tags, collections, errors, loading, refresh } = useCatalogOrganization(activeWorkspaceId);
  const [kind, setKind] = useState(initialTab);
  const [query, setQuery] = useState('');
  const matches = (name: string) =>
    name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  const error = errors[kind];
  const items = kind === 'tag' ? tags : collections;
  const workspace =
    workspaces.find((item) => item.id === activeWorkspaceId)?.name || activeWorkspaceId;
  return (
    <div className="settings-form-stack" key={activeWorkspaceId}>
      <p className="settings-note">{t('library.trash.confirm.workspace', { workspace })}</p>
      <div
        className="flex flex-wrap items-center gap-(--space-2)"
        role="group"
        aria-label={t('settings.organization.typeLabel')}
      >
        {(['tag', 'collection'] as const).map((option) => (
          <Button
            key={option}
            variant="ghost"
            type="button"
            aria-pressed={kind === option}
            className="studio-segment settings-organization-tab"
            onClick={() => {
              setKind(option);
              setQuery('');
            }}
          >
            {loading || errors[option]
              ? t(option === 'tag' ? 'library.organize.tags' : 'library.organize.collections')
              : option === 'tag'
                ? t('settings.organization.tabTags', { count: tags.length })
                : t('settings.organization.tabCollections', { count: collections.length })}
          </Button>
        ))}
      </div>
      <Input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label={
          kind === 'tag'
            ? t('library.organize.searchTags')
            : t('library.organize.searchCollections')
        }
        placeholder={
          kind === 'tag'
            ? t('settings.organization.searchTagsPlaceholder')
            : t('settings.organization.searchCollectionsPlaceholder')
        }
      />
      <section
        className="settings-organization-list"
        key={kind}
        aria-label={
          kind === 'tag'
            ? t('settings.organization.manageTags')
            : t('settings.organization.manageCollections')
        }
      >
        <header className="flex flex-wrap items-center justify-between gap-(--space-2)">
          <h3>{kind === 'tag' ? t('library.organize.tags') : t('library.organize.collections')}</h3>
          <OrganizationCreatePopover
            kind={kind}
            workspaceId={activeWorkspaceId}
            side="bottom"
            align="end"
            onCreated={refresh}
          />
        </header>
        <div className="organization-edit-list">
          {kind === 'tag'
            ? tags
                .filter((tag) => matches(tag.name))
                .map((tag) => (
                  <OrganizationRow
                    key={`${tag.name}-${tag.color}`}
                    kind={kind}
                    name={tag.name}
                    appearance={tag.color}
                    count={tag.imageCount}
                    onSave={async (name, color) => {
                      await updateCatalogTag(activeWorkspaceId, tag.name, {
                        ...(name !== tag.name ? { name } : {}),
                        color,
                      });
                      if (name !== tag.name) return;
                      notifyCatalogTagAppearanceChanged({
                        workspaceId: activeWorkspaceId,
                        tagColors: [{ name: tag.name, color }],
                      });
                      return 'patched';
                    }}
                  />
                ))
            : collections
                .filter((collection) => matches(collection.name))
                .map((collection) => (
                  <OrganizationRow
                    key={`${collection.id}-${collection.name}-${collection.emoji}`}
                    kind={kind}
                    name={collection.name}
                    appearance={collection.emoji ?? null}
                    count={collection.imageCount}
                    smart={collection.kind === 'smart'}
                    onSave={(name, emoji) =>
                      updateCatalogCollection(collection.id, { name, emoji })
                    }
                  />
                ))}
          {!loading && !error && !items.some((item) => matches(item.name)) && (
            <p className="py-(--space-3) text-sm text-[color:var(--wb-muted)]">
              {items.length === 0
                ? t(
                    kind === 'tag'
                      ? 'settings.organization.emptyTags'
                      : 'settings.organization.emptyCollections',
                  )
                : t(
                    kind === 'tag'
                      ? 'settings.organization.noMatchingTags'
                      : 'settings.organization.noMatchingCollections',
                  )}
            </p>
          )}
        </div>
      </section>
      {loading && <p role="status">{t('library.organize.loading')}</p>}
      {error && (
        <p
          role="alert"
          className="flex flex-wrap items-center gap-2 text-sm text-[color:var(--wb-danger)] [overflow-wrap:anywhere]"
        >
          {error}{' '}
          <Button variant="ghost" type="button" onClick={refresh}>
            {t('settings.retry')}
          </Button>
        </p>
      )}
    </div>
  );
}
