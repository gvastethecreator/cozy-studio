import { Field, FieldLabel } from '@/components/ui/field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useT } from '../lib/i18n';
import {
  parseCatalogSmartRule,
  type CatalogCollection,
  type CatalogFacets,
  type CatalogSmartRule,
} from '../packages/shared/src';
import {
  createCatalogCollection,
  getCatalogFacets,
  notifyCatalogOrganizationChanged,
  updateCatalogCollection,
} from '../services/studio-api/catalog';
import { CollectionEmojiPicker } from './OrganizationAppearancePicker';

function localDate(iso: string | undefined, exclusive = false) {
  if (!iso) return '';
  const date = new Date(iso);
  if (exclusive) date.setTime(date.getTime() - 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dateBoundary(value: string, exclusive = false) {
  if (!value) return undefined;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day + (exclusive ? 1 : 0)).toISOString();
}

export function SmartCollectionDialog({
  workspaceId,
  collection,
  query = '',
  favorites = false,
  unorganized = false,
  onClose: onClosed,
  onSaved,
}: {
  workspaceId: string;
  collection?: CatalogCollection;
  query?: string;
  favorites?: boolean;
  unorganized?: boolean;
  onClose: () => void;
  onSaved: (collection: CatalogCollection) => void;
}) {
  const [dialogOpen, setDialogOpen] = React.useState(true);
  const onClose = () => setDialogOpen(false);

  const { t } = useT();
  const [name, setName] = useState(collection?.name ?? '');
  const [emoji, setEmoji] = useState(collection?.emoji ?? null);
  const [rule, setRule] = useState<CatalogSmartRule>(
    () =>
      collection?.rule ?? {
        ...(query ? { q: query } : {}),
        ...(favorites ? { favorite: true } : {}),
        ...(unorganized ? { unorganized: true } : {}),
      },
  );
  const [dateMode, setDateMode] = useState(() =>
    rule.createdFrom || rule.createdTo ? 'range' : rule.withinDays ? String(rule.withinDays) : '',
  );
  const [facets, setFacets] = useState<CatalogFacets>({ providers: [], recipes: [], styles: [] });
  const [facetsLoading, setFacetsLoading] = useState(true);
  const [facetsError, setFacetsError] = useState('');
  const [facetRevision, setFacetRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const close = () => {
    if (!busy) onClose();
  };
  useEffect(() => {
    let cancelled = false;
    setFacetsLoading(true);
    setFacetsError('');
    void getCatalogFacets(workspaceId)
      .then(
        (result) => {
          if (!cancelled) setFacets(result);
        },
        (cause: unknown) => {
          if (!cancelled)
            setFacetsError(
              cause instanceof Error ? cause.message : t('smartCollection.facetsError'),
            );
        },
      )
      .finally(() => {
        if (!cancelled) setFacetsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, facetRevision, t]);
  const setFilter = <K extends keyof CatalogSmartRule>(key: K, value: CatalogSmartRule[K]) => {
    setRule((current) => {
      const next = { ...current };
      if (value === undefined || value === '') delete next[key];
      else next[key] = value;
      return next;
    });
  };
  const title = t(collection ? 'smartCollection.edit' : 'smartCollection.new');
  const selectClass = 'studio-well mt-1 w-full px-2 py-2';
  return createPortal(
    <Dialog
      open={dialogOpen}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={'input'}
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        className="max-w-lg sm:max-w-lg max-h-[85vh] overflow-y-auto gap-0 p-5"
      >
        <form
          className="min-w-0"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || !name.trim()) return;
            setBusy(true);
            setError('');
            void (async () => {
              try {
                const parsed = parseCatalogSmartRule(rule);
                const saved = collection
                  ? await updateCatalogCollection(collection.id, { name, emoji, rule: parsed })
                  : await createCatalogCollection({ workspaceId, name, emoji, rule: parsed });
                notifyCatalogOrganizationChanged();
                onSaved(saved);
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : t('smartCollection.saveError'));
              } finally {
                setBusy(false);
              }
            })();
          }}
        >
          <header className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">{title}</h2>
            <Button
              variant="secondary"
              type="button"
              aria-label={t('smartCollection.close')}
              disabled={busy}
              onClick={close}
              className=" px-2 py-1"
            >
              ×
            </Button>
          </header>
          <p className="mb-4 text-xs text-[color:var(--wb-muted)]">{t('smartCollection.hint')}</p>
          <fieldset disabled={busy} className="space-y-4 text-xs">
            <label className="block">
              {t('smartCollection.name')}
              <Input
                required
                className={selectClass}
                value={name}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <CollectionEmojiPicker value={emoji} onChange={setEmoji} />
            <label className="block">
              {t('smartCollection.search')}
              <Input
                type="search"
                className={selectClass}
                maxLength={2000}
                value={rule.q ?? ''}
                onChange={(event) => setFilter('q', event.target.value)}
              />
            </label>
            <Field className="block">
              <FieldLabel className="block">{t('smartCollection.favorites')}</FieldLabel>
              <Select<string>
                modal={false}
                value={String(rule.favorite === undefined ? '' : String(rule.favorite))}
                onValueChange={(nextValue: string | null) =>
                  setFilter(
                    'favorite',
                    (nextValue ?? '') === '' ? undefined : (nextValue ?? '') === 'true',
                  )
                }
                items={[
                  { value: String(''), label: String(t('smartCollection.any')) },
                  { value: String('true'), label: String(t('smartCollection.favoritesOnly')) },
                  { value: String('false'), label: String(t('smartCollection.notFavorites')) },
                ]}
              >
                <SelectTrigger className={selectClass}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={String('')}>{t('smartCollection.any')}</SelectItem>
                  <SelectItem value={String('true')}>
                    {t('smartCollection.favoritesOnly')}
                  </SelectItem>
                  <SelectItem value={String('false')}>
                    {t('smartCollection.notFavorites')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <label className="flex items-center gap-2">
              <Checkbox
                checked={rule.unorganized === true}
                onCheckedChange={(nextChecked) =>
                  setFilter('unorganized', nextChecked ? true : undefined)
                }
              />
              {t('smartCollection.unorganizedOnly')}
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel className="block">{t('smartCollection.provider')}</FieldLabel>
                <Select<string>
                  modal={false}
                  disabled={facetsLoading}
                  value={String(rule.providerId ?? '')}
                  onValueChange={(nextValue: string | null) =>
                    setFilter('providerId', nextValue ?? '')
                  }
                  items={[
                    { value: String(''), label: String(t('smartCollection.any')) },
                    ...[
                      rule.providerId &&
                        !facets.providers.some((item) => item.id === rule.providerId) && {
                          value: String(rule.providerId),
                          label: String(rule.providerId),
                        },
                    ]
                      .flat()
                      .filter((item) => item != null && typeof item === 'object'),
                    ...[
                      facets.providers.map((item) => ({
                        value: String(item.id),
                        label: String(item.id) + ' ' + '(' + ' ' + String(item.count) + ' ' + ')',
                      })),
                    ]
                      .flat()
                      .filter((item) => item != null && typeof item === 'object'),
                  ]}
                >
                  <SelectTrigger className={selectClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={String('')}>{t('smartCollection.any')}</SelectItem>
                    {rule.providerId &&
                      !facets.providers.some((item) => item.id === rule.providerId) && (
                        <SelectItem value={String(rule.providerId)}>{rule.providerId}</SelectItem>
                      )}
                    {facets.providers.map((item) => (
                      <SelectItem key={item.id} value={String(item.id)}>
                        {item.id} ({item.count})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel className="block">{t('smartCollection.recipe')}</FieldLabel>
                <Select<string>
                  modal={false}
                  disabled={facetsLoading}
                  value={String(rule.recipeId ?? '')}
                  onValueChange={(nextValue: string | null) =>
                    setFilter('recipeId', nextValue ?? '')
                  }
                  items={[
                    { value: String(''), label: String(t('smartCollection.any')) },
                    ...[
                      rule.recipeId &&
                        !facets.recipes.some((item) => item.id === rule.recipeId) && {
                          value: String(rule.recipeId),
                          label: String(rule.recipeId),
                        },
                    ]
                      .flat()
                      .filter((item) => item != null && typeof item === 'object'),
                    ...[
                      facets.recipes.map((item) => ({
                        value: String(item.id),
                        label: String(item.id) + ' ' + '(' + ' ' + String(item.count) + ' ' + ')',
                      })),
                    ]
                      .flat()
                      .filter((item) => item != null && typeof item === 'object'),
                  ]}
                >
                  <SelectTrigger className={selectClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={String('')}>{t('smartCollection.any')}</SelectItem>
                    {rule.recipeId && !facets.recipes.some((item) => item.id === rule.recipeId) && (
                      <SelectItem value={String(rule.recipeId)}>{rule.recipeId}</SelectItem>
                    )}
                    {facets.recipes.map((item) => (
                      <SelectItem key={item.id} value={String(item.id)}>
                        {item.id} ({item.count})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel className="block">{t('smartCollection.style')}</FieldLabel>
                <Select<string>
                  modal={false}
                  disabled={facetsLoading}
                  value={String(rule.stylePresetId ?? '')}
                  onValueChange={(nextValue: string | null) =>
                    setFilter('stylePresetId', nextValue ?? '')
                  }
                  items={[
                    { value: String(''), label: String(t('smartCollection.any')) },
                    ...[
                      rule.stylePresetId &&
                        !facets.styles.some((item) => item.presetId === rule.stylePresetId) && {
                          value: String(rule.stylePresetId),
                          label: String(rule.stylePresetId),
                        },
                    ]
                      .flat()
                      .filter((item) => item != null && typeof item === 'object'),
                    ...[
                      facets.styles.map((item) => ({
                        value: String(item.presetId),
                        label: String(item.name) + ' ' + '(' + ' ' + String(item.count) + ' ' + ')',
                      })),
                    ]
                      .flat()
                      .filter((item) => item != null && typeof item === 'object'),
                  ]}
                >
                  <SelectTrigger className={selectClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={String('')}>{t('smartCollection.any')}</SelectItem>
                    {rule.stylePresetId &&
                      !facets.styles.some((item) => item.presetId === rule.stylePresetId) && (
                        <SelectItem value={String(rule.stylePresetId)}>
                          {rule.stylePresetId}
                        </SelectItem>
                      )}
                    {facets.styles.map((item) => (
                      <SelectItem key={item.presetId} value={String(item.presetId)}>
                        {item.name} ({item.count})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            {facetsError && (
              <p role="alert">
                {facetsError}{' '}
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => setFacetRevision((value) => value + 1)}
                >
                  {t('smartCollection.retry')}
                </Button>
              </p>
            )}
            <Field className="block">
              <FieldLabel className="block">{t('smartCollection.date')}</FieldLabel>
              <Select<string>
                modal={false}
                value={String(dateMode)}
                onValueChange={(nextValue: string | null) => {
                  const mode = nextValue ?? '';
                  setDateMode(mode);
                  setRule((current) => {
                    const next = { ...current };
                    delete next.withinDays;
                    delete next.createdFrom;
                    delete next.createdTo;
                    if (mode && mode !== 'range') next.withinDays = Number(mode);
                    return next;
                  });
                }}
                items={[
                  { value: String(''), label: String(t('smartCollection.anyTime')) },
                  {
                    value: String('7'),
                    label: String(t('smartCollection.lastDays', { count: 7 })),
                  },
                  {
                    value: String('30'),
                    label: String(t('smartCollection.lastDays', { count: 30 })),
                  },
                  ...[
                    rule.withinDays &&
                      ![7, 30].includes(rule.withinDays) && {
                        value: String(String(rule.withinDays)),
                        label: String(t('smartCollection.lastDays', { count: rule.withinDays })),
                      },
                  ]
                    .flat()
                    .filter((item) => item != null && typeof item === 'object'),
                  { value: String('range'), label: String(t('smartCollection.customRange')) },
                ]}
              >
                <SelectTrigger className={selectClass}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={String('')}>{t('smartCollection.anyTime')}</SelectItem>
                  <SelectItem value={String('7')}>
                    {t('smartCollection.lastDays', { count: 7 })}
                  </SelectItem>
                  <SelectItem value={String('30')}>
                    {t('smartCollection.lastDays', { count: 30 })}
                  </SelectItem>
                  {rule.withinDays && ![7, 30].includes(rule.withinDays) && (
                    <SelectItem value={String(String(rule.withinDays))}>
                      {t('smartCollection.lastDays', { count: rule.withinDays })}
                    </SelectItem>
                  )}
                  <SelectItem value={String('range')}>
                    {t('smartCollection.customRange')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {dateMode === 'range' && (
              <div className="grid grid-cols-2 gap-3">
                <label>
                  {t('smartCollection.from')}
                  <Input
                    type="date"
                    className={selectClass}
                    value={localDate(rule.createdFrom)}
                    onChange={(event) => setFilter('createdFrom', dateBoundary(event.target.value))}
                  />
                </label>
                <label>
                  {t('smartCollection.through')}
                  <Input
                    type="date"
                    className={selectClass}
                    value={localDate(rule.createdTo, true)}
                    onChange={(event) =>
                      setFilter('createdTo', dateBoundary(event.target.value, true))
                    }
                  />
                </label>
              </div>
            )}
          </fieldset>
          {error && (
            <p role="alert" className="mt-4 text-xs">
              {error}
            </p>
          )}
          <footer className="mt-5 flex justify-end gap-3">
            <Button
              variant="secondary"
              type="button"
              disabled={busy}
              onClick={close}
              className=" px-3 py-2"
            >
              {t('smartCollection.cancel')}
            </Button>
            <Button
              variant="default"
              type="submit"
              disabled={busy || !name.trim()}
              className=" px-3 py-2"
            >
              {t(busy ? 'smartCollection.saving' : 'smartCollection.save')}
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>,
    document.body,
  );
}
