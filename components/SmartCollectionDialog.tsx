import { IconPlus as Plus, IconX as X } from '@tabler/icons-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { TaskDialog, useTaskDialog } from '@/components/ui/task-dialog';
import { formatNumber, useT } from '../lib/i18n';
import { extensionWorkflowTitle, useCodeExtensions } from '../lib/codeExtensionState';
import {
  CATALOG_COLORS,
  CATALOG_COLOR_SWATCHES,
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
  queryCatalog,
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

/** The rules in the order of the menu, with the fields that each one sets. */
const RULES = {
  search: ['q'],
  favorites: ['favorite'],
  color: ['color'],
  date: ['withinDays', 'createdFrom', 'createdTo'],
  style: ['stylePresetId'],
  recipe: ['recipeId'],
  provider: ['providerId'],
  unorganizedOnly: ['unorganized'],
} as const satisfies Record<string, readonly (keyof CatalogSmartRule)[]>;
type RuleKind = keyof typeof RULES;
const KINDS = Object.keys(RULES) as RuleKind[];
const FACETS: readonly RuleKind[] = ['style', 'recipe', 'provider'];

export function SmartCollectionDialog({
  workspaceId,
  collection,
  query = '',
  favorites = false,
  unorganized = false,
  color = null,
  onClose,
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
  const dialog = useTaskDialog(onClose);
  const { t } = useT();
  const [name, setName] = useState(collection?.name ?? '');
  const [emoji, setEmoji] = useState(collection?.emoji ?? null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [rule, setRule] = useState<CatalogSmartRule>(
    () =>
      collection?.rule ?? {
        ...(query ? { q: query } : {}),
        ...(favorites ? { favorite: true } : {}),
        ...(unorganized ? { unorganized: true } : {}),
        ...(color ? { color } : {}),
      },
  );
  const [shown, setShown] = useState<RuleKind[]>(() => {
    const set = KINDS.filter((kind) => RULES[kind].some((key) => rule[key] !== undefined));
    return set.length ? set : ['search'];
  });
  const [customRange, setCustomRange] = useState(Boolean(rule.createdFrom || rule.createdTo));
  // Subscribing loads the extension list and its saved labels, so the filter names a workflow.
  useCodeExtensions();
  const [facets, setFacets] = useState<CatalogFacets | null>(null);
  const [facetsError, setFacetsError] = useState('');
  const [facetRevision, setFacetRevision] = useState(0);
  const [match, setMatch] = useState<{ rule: string; total: number; reading: boolean }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rowsRef = useRef<HTMLDivElement>(null);
  const addedRef = useRef<RuleKind | null>(null);
  const ruleKey = JSON.stringify(rule);
  const empty = ruleKey === '{}';

  useEffect(() => {
    let cancelled = false;
    setFacetsError('');
    getCatalogFacets(workspaceId).then(
      (result) => {
        if (!cancelled) setFacets(result);
      },
      (cause: unknown) => {
        if (!cancelled)
          setFacetsError(cause instanceof Error ? cause.message : t('smartCollection.facetsError'));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [workspaceId, facetRevision, t]);

  // How many images the rules take now, before anything is saved.
  useEffect(() => {
    if (empty) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      queryCatalog({ workspaceId, rule: JSON.parse(ruleKey), limit: 1 }).then(
        ({ total, colorPending }) => {
          if (!cancelled) setMatch({ rule: ruleKey, total, reading: Boolean(colorPending) });
        },
        () => undefined,
      );
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [workspaceId, ruleKey, empty]);

  const change = (patch: Partial<CatalogSmartRule>) => {
    setError('');
    setRule((current) => {
      const next: Record<string, unknown> = { ...current, ...patch };
      for (const key of Object.keys(next))
        if (next[key] === undefined || next[key] === '') delete next[key];
      return next as CatalogSmartRule;
    });
  };
  const add = (kind: RuleKind) => {
    addedRef.current = kind;
    setShown((current) => [...current, kind]);
    if (kind === 'favorites') change({ favorite: true });
    if (kind === 'unorganizedOnly') change({ unorganized: true });
  };
  const remove = (kind: RuleKind) => {
    setShown((current) => current.filter((item) => item !== kind));
    change(Object.fromEntries(RULES[kind].map((key) => [key, undefined])));
    if (kind === 'date') setCustomRange(false);
  };

  const save = async () => {
    if (busy || !name.trim()) return;
    if (empty) {
      setError(t('smartCollection.missingFilter'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const input = { name, emoji, rule: parseCatalogSmartRule(rule) };
      const saved = collection
        ? await updateCatalogCollection(collection.id, input)
        : await createCatalogCollection({ workspaceId, ...input });
      notifyCatalogOrganizationChanged();
      onSaved(saved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('smartCollection.saveError'));
    } finally {
      setBusy(false);
    }
  };

  const control = (kind: RuleKind): ReactNode => {
    const label = t(`smartCollection.${kind}`);
    switch (kind) {
      case 'search':
        return (
          <Input
            type="search"
            aria-label={label}
            placeholder={t('smartCollection.searchPlaceholder')}
            maxLength={2000}
            value={rule.q ?? ''}
            onChange={(event) => change({ q: event.target.value })}
          />
        );
      case 'favorites':
        return (
          <RuleSelect
            label={label}
            value={String(rule.favorite ?? true)}
            options={[
              { value: 'true', label: t('smartCollection.favoritesOnly') },
              { value: 'false', label: t('smartCollection.notFavorites') },
            ]}
            onChange={(value) => change({ favorite: value === 'true' })}
          />
        );
      case 'unorganizedOnly':
        return (
          <span className="text-[color:var(--wb-muted)]">
            {t('smartCollection.unorganizedHint')}
          </span>
        );
      case 'color':
        return (
          <RuleSelect
            label={label}
            value={rule.color ?? ''}
            options={CATALOG_COLORS.map((value) => ({
              value,
              label: t(`library.color.name.${value}`),
              swatch: CATALOG_COLOR_SWATCHES[value],
            }))}
            onChange={(value) => change({ color: isCatalogColorName(value) ? value : undefined })}
          />
        );
      case 'date':
        return (
          <div className="grid gap-2">
            <RuleSelect
              label={label}
              value={customRange ? 'range' : rule.withinDays ? String(rule.withinDays) : ''}
              options={[
                ...[...new Set([7, 30, ...(rule.withinDays ? [rule.withinDays] : [])])].map(
                  (count) => ({
                    value: String(count),
                    label: t('smartCollection.lastDays', { count }),
                  }),
                ),
                { value: 'range', label: t('smartCollection.customRange') },
              ]}
              onChange={(value) => {
                setCustomRange(value === 'range');
                change({
                  withinDays: value === 'range' ? undefined : Number(value),
                  createdFrom: undefined,
                  createdTo: undefined,
                });
              }}
            />
            {customRange ? (
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
                {(['from', 'through'] as const).map((edge) => (
                  <label key={edge} className="contents">
                    <span className="text-xs text-[color:var(--wb-muted)]">
                      {t(`smartCollection.${edge}`)}
                    </span>
                    <Input
                      type="date"
                      className="px-2 text-xs"
                      value={
                        edge === 'from'
                          ? localDate(rule.createdFrom)
                          : localDate(rule.createdTo, true)
                      }
                      onChange={({ target: { value } }) =>
                        change(
                          edge === 'from'
                            ? { createdFrom: dateBoundary(value) }
                            : { createdTo: dateBoundary(value, true) },
                        )
                      }
                    />
                  </label>
                ))}
              </div>
            ) : null}
          </div>
        );
      case 'style':
        return (
          <RuleSelect
            label={label}
            value={rule.stylePresetId ?? ''}
            disabled={!facets}
            options={(facets?.styles ?? []).map((item) => ({
              value: item.presetId,
              label: item.name,
              count: item.count,
            }))}
            onChange={(stylePresetId) => change({ stylePresetId })}
          />
        );
      case 'recipe':
        return (
          <RuleSelect
            label={label}
            value={rule.recipeId ?? ''}
            disabled={!facets}
            options={(facets?.recipes ?? []).map((item) => ({
              value: item.id,
              label: extensionWorkflowTitle(item.id) ?? item.id,
              count: item.count,
            }))}
            onChange={(recipeId) => change({ recipeId })}
          />
        );
      case 'provider':
        return (
          <RuleSelect
            label={label}
            value={rule.providerId ?? ''}
            disabled={!facets}
            options={(facets?.providers ?? []).map((item) => ({
              value: item.id,
              label: item.id,
              count: item.count,
            }))}
            onChange={(providerId) => change({ providerId })}
          />
        );
    }
  };
  const more = KINDS.filter((kind) => !shown.includes(kind));
  return createPortal(
    <TaskDialog
      dialog={dialog}
      title={t(collection ? 'smartCollection.edit' : 'smartCollection.new')}
      tooltip={t('smartCollection.hint')}
      busy={busy}
      initialFocus="input"
      onSubmit={() => void save()}
      start={
        <span role="status" className="font-semibold text-[color:var(--wb-ink)]">
          {!empty && match
            ? `${t('smartCollection.matches', { count: match.total })}${match.reading ? '…' : ''}`
            : null}
        </span>
      }
      action={{
        label: t(collection ? 'smartCollection.save' : 'smartCollection.create'),
        disabled: !name.trim(),
        status: busy ? 'pending' : undefined,
        pendingLabel: t('smartCollection.saving'),
      }}
    >
      <div className="grid gap-4">
        <div className="flex gap-2">
          <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
            <PopoverTrigger
              render={<Button variant="secondary" size="icon" />}
              type="button"
              aria-label={t('library.picker.collectionEmoji')}
              data-tooltip={t('library.picker.collectionEmoji')}
              className="text-lg"
            >
              <span aria-hidden="true">{emoji ?? '📁'}</span>
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="start"
              aria-label={t('library.picker.collectionEmoji')}
            >
              <CollectionEmojiPicker value={emoji} onChange={setEmoji} />
            </PopoverContent>
          </Popover>
          <Input
            required
            aria-label={t('smartCollection.name')}
            placeholder={t('smartCollection.name')}
            className="min-w-0 flex-1"
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div ref={rowsRef} className="grid gap-2">
          {shown.map((kind) => (
            <div key={kind} data-rule={kind} className="smart-rule">
              <span className="text-[color:var(--wb-muted)]">{t(`smartCollection.${kind}`)}</span>
              <div className="min-w-0">{control(kind)}</div>
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                aria-label={t('smartCollection.removeRule', {
                  rule: t(`smartCollection.${kind}`),
                })}
                data-tooltip={t('smartCollection.removeRule', {
                  rule: t(`smartCollection.${kind}`),
                })}
                className="text-[color:var(--wb-muted)]"
                onClick={() => remove(kind)}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          ))}
        </div>
        {more.length ? (
          <Menu modal={false}>
            <MenuTrigger
              render={<Button variant="ghost" size="sm" />}
              type="button"
              className="-ml-2 justify-self-start"
            >
              <Plus aria-hidden="true" />
              {t('smartCollection.addRule')}
            </MenuTrigger>
            <MenuContent
              side="bottom"
              align="start"
              finalFocus={() => {
                const added = addedRef.current;
                addedRef.current = null;
                return added
                  ? rowsRef.current?.querySelector<HTMLElement>(
                      `[data-rule='${added}'] :is(input, button)`,
                    )
                  : null;
              }}
            >
              {more.map((kind) => (
                <MenuItem key={kind} onClick={() => add(kind)}>
                  {t(`smartCollection.${kind}`)}
                </MenuItem>
              ))}
            </MenuContent>
          </Menu>
        ) : null}
        {facetsError && shown.some((kind) => FACETS.includes(kind)) ? (
          <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
            {facetsError}{' '}
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => setFacetRevision((value) => value + 1)}
            >
              {t('smartCollection.retry')}
            </Button>
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
            {error}
          </p>
        ) : null}
      </div>
    </TaskDialog>,
    document.body,
  );
}

function RuleSelect({
  label,
  value,
  disabled,
  options,
  onChange,
}: {
  label: string;
  value: string;
  disabled?: boolean;
  options: Array<{ value: string; label: string; count?: number; swatch?: string }>;
  onChange: (value: string) => void;
}) {
  const { t } = useT();
  // A saved value that no image has any more stays visible.
  const items =
    value && !options.some((item) => item.value === value)
      ? [{ value, label: value }, ...options]
      : options;
  const swatch = options.find((item) => item.value === value)?.swatch;
  return (
    <Select<string>
      modal={false}
      disabled={disabled}
      value={value || null}
      onValueChange={(next: string | null) => onChange(next ?? '')}
      items={items}
    >
      <SelectTrigger aria-label={label} className="w-full">
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {swatch ? (
            <span
              aria-hidden="true"
              className="library-color-swatch"
              style={{ background: swatch }}
            />
          ) : null}
          <SelectValue placeholder={t('smartCollection.choose')} />
        </span>
      </SelectTrigger>
      <SelectContent>
        {options.map((item) => (
          <SelectItem key={item.value} value={item.value} label={item.label}>
            <span className="flex items-center gap-2">
              {item.swatch ? (
                <span
                  aria-hidden="true"
                  className="library-color-swatch"
                  style={{ background: item.swatch }}
                />
              ) : null}
              <span className="min-w-0 flex-1">{item.label}</span>
              {item.count === undefined ? null : (
                <span className="text-[color:var(--wb-muted)] tabular-nums">
                  {formatNumber(item.count)}
                </span>
              )}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
