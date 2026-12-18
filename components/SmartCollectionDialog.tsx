import { IconFolderSearch, IconX } from '@tabler/icons-react';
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
import { extensionWorkflowTitle, useCodeExtensions } from '../lib/codeExtensionState';
import {
  CATALOG_COLORS,
  isCatalogColorName,
  parseCatalogSmartRule,
  type CatalogColorName,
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
  color = null,
  onClose: onClosed,
  onSaved,
}: {
  workspaceId: string;
  collection?: CatalogCollection;
  query?: string;
  favorites?: boolean;
  unorganized?: boolean;
  color?: CatalogColorName | null;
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
        ...(color ? { color } : {}),
      },
  );
  const [dateMode, setDateMode] = useState(() =>
    rule.createdFrom || rule.createdTo ? 'range' : rule.withinDays ? String(rule.withinDays) : '',
  );
  // Subscribing loads the extension list and its saved labels, so the filter names a workflow.
  useCodeExtensions();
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
    setError('');
    setRule((current) => {
      const next = { ...current };
      if (value === undefined || value === '') delete next[key];
      else next[key] = value;
      return next;
    });
  };
  const title = t(collection ? 'smartCollection.edit' : 'smartCollection.new');
  const selectClass = 'studio-well mt-1 min-h-(--control-height-lg) w-full px-2 py-1';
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
        className="max-w-lg sm:max-w-lg max-h-[85dvh] overflow-hidden gap-0 p-5"
      >
        <form
          className="flex min-h-0 min-w-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || !name.trim()) return;
            if (!Object.keys(rule).length) {
              setError(t('smartCollection.missingFilter'));
              return;
            }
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
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <IconFolderSearch className="size-5 shrink-0" aria-hidden="true" />
              {title}
            </h2>
            <Button
              variant="secondary"
              type="button"
              aria-label={t('smartCollection.close')}
              data-tooltip={t('smartCollection.close')}
              data-icon-action=""
              disabled={busy}
              onClick={close}
              size="icon"
            >
              <IconX className="size-4" aria-hidden="true" />
            </Button>
          </header>
          <p className="mb-4 text-xs text-[color:var(--wb-muted)]">{t('smartCollection.hint')}</p>
          <div className="custom-scrollbar -mx-1 min-h-0 overflow-y-auto p-1">
            <fieldset disabled={busy} className="min-w-0 space-y-4 text-xs">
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
              <SmartCollectionFacetSelect
                label={t('smartCollection.color')}
                anyLabel={t('smartCollection.any')}
                value={rule.color ?? ''}
                disabled={false}
                selectClass={selectClass}
                options={CATALOG_COLORS.map((name) => ({
                  value: name,
                  label: t(`library.color.name.${name}`),
                }))}
                onChange={(nextValue) =>
                  setFilter('color', isCatalogColorName(nextValue) ? nextValue : undefined)
                }
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <SmartCollectionFacetSelect
                  label={t('smartCollection.provider')}
                  anyLabel={t('smartCollection.any')}
                  value={rule.providerId ?? ''}
                  disabled={facetsLoading}
                  selectClass={selectClass}
                  options={facets.providers.map((item) => ({
                    value: item.id,
                    label: `${item.id} (${item.count})`,
                  }))}
                  onChange={(nextValue) => setFilter('providerId', nextValue)}
                />
                <SmartCollectionFacetSelect
                  label={t('smartCollection.recipe')}
                  anyLabel={t('smartCollection.any')}
                  value={rule.recipeId ?? ''}
                  disabled={facetsLoading}
                  selectClass={selectClass}
                  options={facets.recipes.map((item) => ({
                    value: item.id,
                    label: `${extensionWorkflowTitle(item.id) ?? item.id} (${item.count})`,
                  }))}
                  onChange={(nextValue) => setFilter('recipeId', nextValue)}
                />
                <SmartCollectionFacetSelect
                  label={t('smartCollection.style')}
                  anyLabel={t('smartCollection.any')}
                  value={rule.stylePresetId ?? ''}
                  disabled={facetsLoading}
                  selectClass={selectClass}
                  options={facets.styles.map((item) => ({
                    value: item.presetId,
                    label: `${item.name} (${item.count})`,
                  }))}
                  onChange={(nextValue) => setFilter('stylePresetId', nextValue)}
                />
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
              <SmartCollectionDateSection
                dateMode={dateMode}
                rule={rule}
                selectClass={selectClass}
                onDateModeChange={(mode) => {
                  setError('');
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
                onChangeCreatedFrom={(value) => setFilter('createdFrom', value)}
                onChangeCreatedTo={(value) => setFilter('createdTo', value)}
              />
            </fieldset>
          </div>
          {error && (
            <p role="alert" className="mt-4 text-xs">
              {error}
            </p>
          )}
          <footer className="mt-3 flex shrink-0 justify-end gap-3 border-t border-[color:var(--wb-line)] pt-3">
            <Button
              variant="secondary"
              type="button"
              disabled={busy}
              onClick={close}
              size="lg"
              className="px-3 text-sm"
            >
              {t('smartCollection.cancel')}
            </Button>
            <Button
              variant="default"
              type="submit"
              disabled={busy || !name.trim()}
              size="lg"
              className="px-3 text-sm"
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

function SmartCollectionFacetSelect({
  label,
  anyLabel,
  value,
  disabled,
  selectClass,
  options,
  onChange,
}: {
  label: string;
  anyLabel: string;
  value: string;
  disabled: boolean;
  selectClass: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  const hasMissingSelected = Boolean(value && !options.some((item) => item.value === value));
  const items = [
    { value: '', label: anyLabel },
    ...(hasMissingSelected ? [{ value, label: value }] : []),
    ...options,
  ];
  return (
    <Field>
      <FieldLabel className="block">{label}</FieldLabel>
      <Select<string>
        modal={false}
        disabled={disabled}
        value={value}
        onValueChange={(nextValue: string | null) => onChange(nextValue ?? '')}
        items={items}
      >
        <SelectTrigger className={selectClass}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function SmartCollectionDateSection({
  dateMode,
  rule,
  selectClass,
  onDateModeChange,
  onChangeCreatedFrom,
  onChangeCreatedTo,
}: {
  dateMode: string;
  rule: CatalogSmartRule;
  selectClass: string;
  onDateModeChange: (mode: string) => void;
  onChangeCreatedFrom: (value: string | undefined) => void;
  onChangeCreatedTo: (value: string | undefined) => void;
}) {
  const { t } = useT();
  const customDays = rule.withinDays && ![7, 30].includes(rule.withinDays) ? rule.withinDays : null;
  const items = [
    { value: '', label: String(t('smartCollection.anyTime')) },
    { value: '7', label: String(t('smartCollection.lastDays', { count: 7 })) },
    { value: '30', label: String(t('smartCollection.lastDays', { count: 30 })) },
    ...(customDays
      ? [
          {
            value: String(customDays),
            label: String(t('smartCollection.lastDays', { count: customDays })),
          },
        ]
      : []),
    { value: 'range', label: String(t('smartCollection.customRange')) },
  ];

  return (
    <>
      <Field className="block">
        <FieldLabel className="block">{t('smartCollection.date')}</FieldLabel>
        <Select<string>
          modal={false}
          value={dateMode}
          onValueChange={(nextValue: string | null) => onDateModeChange(nextValue ?? '')}
          items={items}
        >
          <SelectTrigger className={selectClass}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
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
              onChange={(event) => onChangeCreatedFrom(dateBoundary(event.target.value))}
            />
          </label>
          <label>
            {t('smartCollection.through')}
            <Input
              type="date"
              className={selectClass}
              value={localDate(rule.createdTo, true)}
              onChange={(event) => onChangeCreatedTo(dateBoundary(event.target.value, true))}
            />
          </label>
        </div>
      )}
    </>
  );
}
