import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CatalogImage, CatalogPage } from '../packages/shared/src';
import { useLatestRef } from './useLatestRef';
import { createCatalogRequestGate, type CatalogRequestToken } from '../lib/catalogRequestGate';
import { createCatalogView, type StudioCatalogView } from '../lib/studioCatalogView';
import {
  queryCatalog,
  getCatalogImageDetail,
  type CatalogQueryParams,
} from '../services/studio-api/catalog';

export interface UseCatalogOptions extends CatalogQueryParams {
  pageSize?: number;
  enabled?: boolean;
  preserveLoadedPages?: boolean;
  selectedId?: string | null;
  queryCatalogPage?: (params: CatalogQueryParams) => Promise<CatalogPage>;
}

export interface UseCatalogResult {
  scopeKey?: string;
  entries: CatalogImage[];
  view: StudioCatalogView;
  total: number;
  /** Images whose palette Studio is still reading for a color filter or sort; 0 otherwise. */
  colorPending: number;
  hasMore: boolean;
  isLoading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  hydrateDetail: (imageId: string) => Promise<void>;
}

/** Cap extra pages chased when concurrent prepends push the previous tail past the target count. */
const MAX_REFRESH_TAIL_CHASE_PAGES = 5;

function summaryValuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (left == null || right == null || typeof left !== 'object' || typeof right !== 'object') {
    return false;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    for (let i = 0; i < left.length; i += 1) {
      if (!summaryValuesEqual(left[i], right[i])) return false;
    }
    return true;
  }
  const leftObj = left as Record<string, unknown>;
  const rightObj = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftObj);
  const rightKeys = Object.keys(rightObj);
  if (leftKeys.length !== rightKeys.length) return false;
  for (let i = 0; i < leftKeys.length; i += 1) {
    const key = leftKeys[i];
    if (!Object.prototype.hasOwnProperty.call(rightObj, key)) return false;
    if (!summaryValuesEqual(leftObj[key], rightObj[key])) return false;
  }
  return true;
}

function sameCatalogEntry(prev: CatalogImage, next: CatalogImage) {
  const prevRec = prev as unknown as Record<string, unknown>;
  const nextRec = next as unknown as Record<string, unknown>;
  const keys = new Set<string>([...Object.keys(prevRec), ...Object.keys(nextRec)]);
  for (const key of keys) {
    if (!summaryValuesEqual(prevRec[key], nextRec[key])) return false;
  }
  return true;
}

/**
 * Summary rows cut long prompts and leave out detail fields. Carries those over from an entry whose
 * detail is already loaded; a row with another prompt stays a summary, so its detail loads again.
 */
function keepLoadedDetail(prev: CatalogImage, incoming: CatalogImage): CatalogImage {
  if (prev.detailLevel !== 'detail' || incoming.detailLevel === 'detail') return incoming;
  const samePrompt =
    incoming.prompt === prev.prompt ||
    Boolean(
      incoming.prompt?.endsWith('…') && prev.prompt?.startsWith(incoming.prompt.slice(0, -1)),
    );
  if (!samePrompt) return incoming;
  return {
    ...incoming,
    prompt: prev.prompt,
    negativePrompt: prev.negativePrompt,
    generationConfig: prev.generationConfig,
    sourceExists: prev.sourceExists,
    thumbnailExists: prev.thumbnailExists,
    palette: incoming.palette ?? prev.palette,
    detailLevel: 'detail',
  };
}

/**
 * Reconciles refreshed summary rows against loaded entries, preserving object identity for
 * unchanged entries and the detail fields that are already loaded.
 */
function reconcileRefreshedEntries(
  previous: readonly CatalogImage[],
  refreshed: readonly CatalogImage[],
): CatalogImage[] {
  const prevById = new Map<string, CatalogImage>();
  for (let i = 0; i < previous.length; i += 1) prevById.set(previous[i].id, previous[i]);
  const seen = new Set<string>();
  const merged: CatalogImage[] = [];
  for (let i = 0; i < refreshed.length; i += 1) {
    const incoming = refreshed[i];
    if (seen.has(incoming.id)) continue;
    seen.add(incoming.id);
    const prev = prevById.get(incoming.id);
    const resolved = prev ? keepLoadedDetail(prev, incoming) : incoming;
    merged.push(prev && sameCatalogEntry(prev, resolved) ? prev : resolved);
  }
  // Always return a fresh outer array so callers that restart in-flight detail hydration when
  // entries change do not stall after a refresh.
  return merged;
}

function appendUniqueCatalogEntries(
  previous: CatalogImage[],
  incoming: readonly CatalogImage[],
): CatalogImage[] {
  if (incoming.length === 0) return previous;
  const seen = new Set<string>();
  for (let i = 0; i < previous.length; i += 1) seen.add(previous[i].id);
  const additions: CatalogImage[] = [];
  for (let i = 0; i < incoming.length; i += 1) {
    const entry = incoming[i];
    if (!seen.has(entry.id)) {
      seen.add(entry.id);
      additions.push(entry);
    }
  }
  return additions.length > 0 ? [...previous, ...additions] : previous;
}

function normalizeCatalogError(error: unknown) {
  return error instanceof Error ? error : new Error(String(error));
}
function createCatalogFilterKey(filters: CatalogQueryParams) {
  return JSON.stringify(
    Object.entries(filters).sort(([left], [right]) => left.localeCompare(right)),
  );
}

export function useCatalogPage({
  pageSize = 200,
  enabled = true,
  preserveLoadedPages = false,
  selectedId,
  queryCatalogPage = queryCatalog,
  ...filters
}: UseCatalogOptions = {}): UseCatalogResult {
  const [entries, setEntries] = useState<CatalogImage[]>([]);
  const [retainedSelection, setRetainedSelection] = useState<CatalogImage | null>(null);
  const selectedIdRef = useLatestRef(selectedId);
  const entriesRef = useLatestRef(entries);
  const [total, setTotal] = useState(0);
  const totalRef = useLatestRef(total);
  const [colorPending, setColorPending] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const nextCursorRef = useRef<string | null>(null);

  const filtersRef = useLatestRef(filters);
  const filtersKey = createCatalogFilterKey(filters);
  const [pageKey, setPageKey] = useState(filtersKey);
  const requestGateRef = useRef<ReturnType<typeof createCatalogRequestGate> | null>(null);
  requestGateRef.current ??= createCatalogRequestGate();
  const requestGate = requestGateRef.current;
  const detailRequestsRef = useRef(
    new Map<string, { generation: number; promise: Promise<void> }>(),
  );
  // Do not commit a grid of the previous workspace under the next workspace's controls.
  if (pageKey !== filtersKey) {
    setPageKey(filtersKey);
    setEntries([]);
    setRetainedSelection(null);
    setIsLoading(enabled);
    setTotal(0);
    setColorPending(0);
    setHasMore(false);
    setError(null);
  }
  useLayoutEffect(() => {
    nextCursorRef.current = null;
    requestGate.invalidate();
    detailRequestsRef.current.clear();
  }, [filtersKey, requestGate]);

  const retainSelection = useCallback(
    async (
      images: CatalogImage[],
      requestFilters: CatalogQueryParams,
      token: CatalogRequestToken,
    ) => {
      const id = selectedIdRef.current;
      const selected =
        preserveLoadedPages && id && !images.some((image) => image.id === id)
          ? ((await queryCatalogPage({ ...requestFilters, id, offset: 0, limit: 1 })).images.find(
              (image) => image.id === id,
            ) ?? null)
          : null;
      if (requestGate.isCurrent(token)) setRetainedSelection(selected);
    },
    [preserveLoadedPages, queryCatalogPage, requestGate, selectedIdRef],
  );

  const loadPage = useCallback(
    async (
      offset: number,
      mode: 'replace' | 'append',
      token: CatalogRequestToken,
      requestFilters: CatalogQueryParams,
      propagateError = false,
      cursor?: string | null,
    ) => {
      if (mode === 'replace') setIsLoading(true);
      setError(null);
      try {
        const page = await queryCatalogPage({
          ...requestFilters,
          ...(cursor ? { cursor } : { offset }),
          limit: requestFilters.limit ?? pageSize,
        });
        if (!requestGate.isCurrent(token)) return;
        if (mode === 'replace') await retainSelection(page.images, requestFilters, token);
        if (!requestGate.isCurrent(token)) return;
        setEntries((previous) =>
          mode === 'append' ? appendUniqueCatalogEntries(previous, page.images) : page.images,
        );
        setTotal(page.total);
        if (mode === 'replace') setColorPending(page.colorPending ?? 0);
        setHasMore(page.hasMore);
        nextCursorRef.current = page.nextCursor ?? null;
      } catch (loadError) {
        if (!requestGate.isCurrent(token)) return;
        const normalizedError = normalizeCatalogError(loadError);
        setError(normalizedError);
        if (propagateError) throw normalizedError;
      } finally {
        const finished = requestGate.finish(token);
        // react-doctor-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- finally clears only the current request; stale completions must not reset a newer load
        if (mode === 'replace' && finished) setIsLoading(false);
      }
    },
    [pageSize, queryCatalogPage, requestGate, retainSelection],
  );

  const refresh = useCallback(async () => {
    const token = requestGate.beginReplace();
    if (!preserveLoadedPages || entriesRef.current.length === 0) {
      await loadPage(0, 'replace', token, { ...filtersRef.current }, true);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const loadedCount = entriesRef.current.length;
      const previousTotal = totalRef.current;
      const tailId = entriesRef.current.at(-1)?.id;
      let target = loadedCount;
      let tailStillMatches: boolean | undefined;
      let seenTail = !tailId;
      let tailChasePages = 0;
      const refreshed: CatalogImage[] = [];
      let page: CatalogPage;
      let cursor: string | undefined;
      do {
        page = await queryCatalogPage({
          ...filtersRef.current,
          ...(cursor ? { cursor } : { offset: refreshed.length }),
          limit:
            refreshed.length < target ? Math.min(pageSize, target - refreshed.length) : pageSize,
        });
        if (!requestGate.isCurrent(token)) return;
        for (let i = 0; i < page.images.length; i += 1) {
          const item = page.images[i];
          refreshed.push(item);
          if (item.id !== tailId) continue;
          seenTail = true;
          // Only the part through the old tail belongs to this window. A cursor for the
          // whole extra page would skip the discarded rows on the next scroll.
          if (refreshed.length > target && i + 1 < page.images.length) {
            page = { ...page, hasMore: true, nextCursor: undefined };
            break;
          }
        }
        // A prepend after the first page changes the count but cannot shift a cursor.
        if (!cursor)
          target = Math.max(target, loadedCount + Math.max(0, page.total - previousTotal));
        cursor = page.nextCursor ?? undefined;
        if (
          page.hasMore &&
          refreshed.length >= target &&
          tailId &&
          !seenTail &&
          tailStillMatches === undefined
        ) {
          // A concurrent prepend can move the old tail beyond the counted window. Check membership
          // before following it; a removed tail must not cause a scan of the remaining Library.
          const tail = await queryCatalogPage({
            ...filtersRef.current,
            id: tailId,
            offset: 0,
            limit: 1,
          });
          if (!requestGate.isCurrent(token)) return;
          tailStillMatches = tail.images.some((image) => image.id === tailId);
        }
        if (refreshed.length >= target && tailStillMatches && !seenTail) {
          tailChasePages += 1;
        }
      } while (
        page.hasMore &&
        page.images.length &&
        (refreshed.length < target ||
          (tailStillMatches && !seenTail && tailChasePages < MAX_REFRESH_TAIL_CHASE_PAGES))
      );
      await retainSelection(refreshed, { ...filtersRef.current }, token);
      if (!requestGate.isCurrent(token)) return;
      setEntries((previous) => reconcileRefreshedEntries(previous, refreshed));
      setTotal(page.total);
      setColorPending(page.colorPending ?? 0);
      setHasMore(page.hasMore);
      nextCursorRef.current = page.nextCursor ?? null;
    } catch (error) {
      if (!requestGate.isCurrent(token)) return;
      const normalizedError = normalizeCatalogError(error);
      setError(normalizedError);
      throw normalizedError;
    } finally {
      // react-doctor-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- finally clears only the current request; stale completions must not reset a newer load
      if (requestGate.finish(token)) setIsLoading(false);
    }
  }, [
    entriesRef,
    filtersRef,
    loadPage,
    pageSize,
    preserveLoadedPages,
    retainSelection,
    queryCatalogPage,
    requestGate,
    totalRef,
  ]);

  const loadMore = useCallback(async () => {
    if (!hasMore) return;
    const token = requestGate.beginAppend();
    if (!token) return;
    await loadPage(
      entries.length,
      'append',
      token,
      { ...filtersRef.current },
      false,
      nextCursorRef.current,
    );
  }, [entries.length, filtersRef, hasMore, loadPage, requestGate]);

  const hydrateDetail = useCallback(
    (imageId: string): Promise<void> => {
      const generation = requestGate.getGeneration();
      const existing = detailRequestsRef.current.get(imageId);
      if (existing?.generation === generation) return existing.promise;
      const promise = getCatalogImageDetail(imageId)
        .then((detail) => {
          if (requestGate.getGeneration() !== generation) return;
          setRetainedSelection((entry) => (entry?.id === imageId ? detail : entry));
          setEntries((previous) =>
            previous.map((entry) => (entry.id === imageId ? detail : entry)),
          );
        })
        .finally(() => {
          if (detailRequestsRef.current.get(imageId)?.promise === promise) {
            detailRequestsRef.current.delete(imageId);
          }
        });
      detailRequestsRef.current.set(imageId, { generation, promise });
      return promise;
    },
    [requestGate],
  );

  useEffect(() => {
    if (!enabled) {
      requestGate.invalidate();
      setIsLoading(false);
      return;
    }
    void refresh().catch(() => undefined);
    return () => {
      requestGate.invalidate();
      detailRequestsRef.current.clear();
    };
  }, [enabled, filtersKey, refresh, requestGate]);

  const visibleEntries = useMemo(
    () =>
      retainedSelection &&
      retainedSelection.id === selectedId &&
      !entries.some((entry) => entry.id === retainedSelection.id)
        ? [...entries, retainedSelection].sort(
            (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
          )
        : entries,
    [entries, retainedSelection, selectedId],
  );
  const view = useMemo(
    () => createCatalogView(visibleEntries, { preserveOrder: true }),
    [visibleEntries],
  );

  return {
    scopeKey: filtersKey,
    entries: visibleEntries,
    view,
    total,
    colorPending,
    hasMore,
    isLoading,
    error,
    refresh,
    loadMore,
    hydrateDetail,
  };
}
