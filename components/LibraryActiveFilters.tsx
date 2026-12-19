import { useEffect, useState } from 'react';
import { IconFilterFilled as Filter, IconX as Close } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import type { LibraryFilters } from '../hooks/useLibraryUrlState';
import { formatNumber, useT } from '../lib/i18n';
import { tagChipProps } from '../lib/tagColor';
import { formatCatalogSearchTag, parseCatalogSearch } from '../packages/shared/src';
import { queryCatalog } from '../services/studio-api/catalog';

export interface LibraryFilterChip {
  id: string;
  label: string;
  /** Set on tag chips, to paint them with the tag's color. */
  tag?: string;
  /** The filter change that removes only this chip. */
  remove: Partial<LibraryFilters>;
}

type Translate = ReturnType<typeof useT>['t'];

/** Every filter that is hiding images now. The Library's default view has none. */
export function libraryFilterChips(
  filters: LibraryFilters,
  context: { t: Translate; collectionName?: string; trashWorkspaceName?: string },
): LibraryFilterChip[] {
  const { t } = context;
  const isTrash = filters.scope === 'trash';
  const chips: LibraryFilterChip[] = [];
  // 'all' shows more than the default, so it hides nothing. Trash lists every origin.
  if (!isTrash && filters.origin === 'input')
    chips.push({
      id: 'origin',
      label: t('library.filters.inputsOnly'),
      remove: { origin: 'outputs' },
    });
  const { text, tags } = parseCatalogSearch(filters.q);
  const search = (nextText: string, nextTags: string[]) =>
    [nextText, ...nextTags.map(formatCatalogSearchTag)].filter(Boolean).join(' ');
  if (text)
    chips.push({
      id: 'search',
      label: t('library.filters.search', { query: text }),
      remove: { q: search('', tags) },
    });
  for (const tag of tags)
    chips.push({
      id: `tag:${tag}`,
      tag,
      label: formatCatalogSearchTag(tag),
      remove: {
        q: search(
          text,
          tags.filter((other) => other !== tag),
        ),
      },
    });
  // All workspaces and Trash do not filter by collection.
  if (!isTrash && filters.scope !== 'all' && filters.collection)
    chips.push({
      id: 'collection',
      label: context.collectionName
        ? t('library.filters.collection', { name: context.collectionName })
        : t('library.filters.oneCollection'),
      remove: { collection: null },
    });
  if (filters.favorites)
    chips.push({ id: 'favorites', label: t('library.favorites'), remove: { favorites: false } });
  if (!isTrash && filters.unorganized)
    chips.push({
      id: 'unorganized',
      label: t('library.unorganized'),
      remove: { unorganized: false },
    });
  if (!isTrash && filters.models)
    chips.push({ id: 'models', label: t('library.models'), remove: { models: false } });
  if (!isTrash && filters.color)
    chips.push({
      id: 'color',
      label: t('library.color.active', { color: t(`library.color.name.${filters.color}`) }),
      remove: { color: null },
    });
  if (isTrash && filters.trashWorkspace)
    chips.push({
      id: 'trashWorkspace',
      label: t('library.trash.confirm.workspace', {
        workspace: context.trashWorkspaceName ?? filters.trashWorkspace,
      }),
      remove: { trashWorkspace: null },
    });
  return chips;
}

export interface LibraryViewCounts {
  /** Every image of the open scope, with no filter. */
  all: number;
  /** Images the default view shows: generated and imported. */
  outputs: number;
}

/** The filter change behind "Clear filters". It never lands on a view that is still empty. */
export function clearedLibraryFilters(
  isTrash: boolean,
  counts: LibraryViewCounts | null,
): Partial<LibraryFilters> {
  if (isTrash) return { q: '', favorites: false, trashWorkspace: null };
  return {
    q: '',
    favorites: false,
    unorganized: false,
    models: false,
    collection: null,
    color: null,
    // A workspace that holds only inputs would look empty again under Outputs.
    origin: counts && counts.outputs === 0 && counts.all > 0 ? 'all' : 'outputs',
  };
}

/**
 * Unfiltered counts of the open scope (`@trash`, `@all` or a workspace id), read only while a
 * filter is on or the grid is empty. `revision` changes when the Library does.
 */
export function useLibraryViewCounts(
  scopeKey: string,
  enabled: boolean,
  revision: string,
  fallback?: LibraryViewCounts | null,
): LibraryViewCounts | null {
  const [loaded, setLoaded] = useState<(LibraryViewCounts & { scopeKey: string }) | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const count = async (origin: 'all' | 'outputs') => {
      const page = await queryCatalog(
        scopeKey === '@trash'
          ? { scope: 'trash', deleted: true, origin, limit: 1 }
          : scopeKey === '@all'
            ? { scope: 'all', origin, limit: 1 }
            : { workspaceId: scopeKey, origin, limit: 1 },
      );
      return page.total;
    };
    Promise.all([count('all'), count('outputs')]).then(
      ([all, outputs]) => {
        if (active) setLoaded({ scopeKey, all, outputs });
      },
      // Without counts the chips and Clear filters still work.
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [scopeKey, enabled, revision]);
  if (!enabled) return null;
  if (loaded?.scopeKey === scopeKey) return loaded;
  return fallback ?? null;
}

/** The active filters, between the toolbar and the grid. */
export function LibraryFilterBar({
  chips,
  tagColors,
  shown,
  total,
  onChange,
  onClear,
}: {
  chips: LibraryFilterChip[];
  tagColors?: ReadonlyMap<string, string | null>;
  shown: number | null;
  total: number | null;
  onChange: (filters: Partial<LibraryFilters>) => void;
  onClear: () => void;
}) {
  const { t } = useT();
  if (chips.length === 0) return null;
  return (
    <section
      aria-label={t('library.filters.active')}
      className="library-active-filters flex shrink-0 flex-wrap items-center gap-2 border-b border-[color:var(--wb-line)] bg-accent-tint px-(--gutter) py-2 text-xs text-[color:var(--wb-ink)]"
    >
      <span className="flex items-center gap-1.5 font-semibold">
        <Filter width={14} height={14} aria-hidden="true" />
        {t('library.filters.active')}
      </span>
      <ul className="contents">
        {chips.map((chip) => (
          <li key={chip.id} className="flex min-w-0 max-w-full">
            <Button
              variant="secondary"
              size="sm"
              type="button"
              aria-label={t('library.filters.remove', { filter: chip.label })}
              data-tooltip={chip.label}
              onClick={() => onChange(chip.remove)}
              className="min-w-0 max-w-full gap-1.5 px-2.5 text-xs font-medium"
              {...tagChipProps(chip.tag ? tagColors?.get(chip.tag) : null)}
            >
              <span
                className={
                  chip.id === 'collection'
                    ? 'min-w-0 text-left whitespace-normal wrap-anywhere'
                    : 'truncate'
                }
              >
                {chip.label}
              </span>
              <Close width={13} height={13} aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
      {shown !== null && total !== null && total > 0 && total >= shown ? (
        <span role="status" className="text-[color:var(--wb-muted)]">
          {t('library.filters.shown', { shown: formatNumber(shown), total: formatNumber(total) })}
        </span>
      ) : null}
      <Button
        variant="secondary"
        size="sm"
        type="button"
        onClick={onClear}
        className="ml-auto px-3 text-xs"
      >
        {t('library.clearFilters')}
      </Button>
    </section>
  );
}
