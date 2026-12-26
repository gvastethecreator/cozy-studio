import { useEffect, useState } from 'react';
import { IconFilterOff as ClearFilters } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import type { LibraryFilters } from '../hooks/useLibraryUrlState';
import { formatNumber, useT } from '../lib/i18n';
import { formatCatalogSearchTag, parseCatalogSearch } from '../packages/shared/src';
import { CATALOG_ORGANIZATION_CHANGED, queryCatalog } from '../services/studio-api/catalog';
import Tooltip from './StudioTooltip';

export interface LibraryFilterChip {
  id: string;
  label: string;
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
    let request = 0;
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
    // A change outside the filter leaves the result count (revision) unchanged.
    const refresh = async () => {
      const current = ++request;
      try {
        const [all, outputs] = await Promise.all([count('all'), count('outputs')]);
        if (request === current) setLoaded({ scopeKey, all, outputs });
      } catch {
        // Without counts the chips and Clear filters still work.
      }
    };
    void refresh();
    window.addEventListener(CATALOG_ORGANIZATION_CHANGED, refresh);
    return () => {
      request++;
      window.removeEventListener(CATALOG_ORGANIZATION_CHANGED, refresh);
    };
  }, [scopeKey, enabled, revision]);
  if (!enabled) return null;
  if (loaded?.scopeKey === scopeKey) return loaded;
  return fallback ?? null;
}

/** How much of the Library the filters leave, and the way back to all of it. */
export function LibraryFilterStatus({
  chips,
  shown,
  total,
  onClear,
}: {
  chips: LibraryFilterChip[];
  shown: number | null;
  total: number | null;
  onClear: () => void;
}) {
  const { t } = useT();
  // The menu already says Inputs, so that choice alone is no filter to clear.
  if (!chips.some((chip) => chip.id !== 'origin')) return null;
  return (
    <div className="library-filter-status">
      <span role="status" data-tooltip={chips.map((chip) => chip.label).join(' · ')}>
        {shown !== null && total !== null && total >= shown && total > 0
          ? t('library.filters.shown', { shown: formatNumber(shown), total: formatNumber(total) })
          : null}
      </span>
      <Tooltip content={t('library.clearFilters')} position="bottom">
        <Button
          variant="ghost"
          size="sm"
          type="button"
          className="library-tool library-icon-key"
          aria-label={t('library.clearFilters')}
          onClick={(event) => {
            // This key leaves with the filters: keyboard focus moves to the filter beside it.
            const status = event.currentTarget.closest('.library-filter-status');
            if (event.detail === 0)
              status?.previousElementSibling?.querySelector<HTMLElement>('button')?.focus();
            onClear();
          }}
        >
          <ClearFilters size={16} aria-hidden="true" />
        </Button>
      </Tooltip>
    </div>
  );
}
