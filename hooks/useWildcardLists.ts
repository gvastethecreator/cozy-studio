import { useEffect, useSyncExternalStore } from 'react';
import { promptTokens } from '../packages/shared/src/wildcards/syntax';
import type { WildcardListRef } from '../packages/shared/src/wildcards/types';
import { listWildcardIds, type WildcardListIndexEntry } from '../services/studio-api/wildcards';

/** The user's list ids, shared by every prompt editor; null until the first read. */
export interface WildcardListState {
  revision: number;
  lists: WildcardListIndexEntry[];
  byId: Map<string, WildcardListIndexEntry>;
  byPath: Map<string, WildcardListIndexEntry>;
}

const REFRESH_MS = 3_000;
let state: WildcardListState | null = null;
let loading: Promise<void> | null = null;
let loadedAt = 0;
const listeners = new Set<() => void>();

function publish(next: WildcardListState) {
  state = next;
  for (const listener of listeners) listener();
}

/** Reads the list ids again; calls within 3 s share one read unless `force`. */
export function refreshWildcardLists(force = false): Promise<void> {
  if (loading) return loading;
  if (!force && state && Date.now() - loadedAt < REFRESH_MS) return Promise.resolve();
  loading = listWildcardIds()
    .then(({ revision, lists }) => {
      loadedAt = Date.now();
      if (state?.revision === revision && state.lists.length === lists.length) return;
      const byPath = new Map<string, WildcardListIndexEntry>();
      // The server lists the newest-changed collection first: the first path wins, as at intake.
      for (const list of lists) if (!byPath.has(list.path)) byPath.set(list.path, list);
      publish({ revision, lists, byId: new Map(lists.map((list) => [list.id, list])), byPath });
    })
    .catch(() => {
      // Without the index, chips stay neutral and intake still checks every token.
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** The last list index read, or null before the first read. */
export function currentWildcardLists(): WildcardListState | null {
  return state;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function findWildcardList(
  lists: WildcardListState | null,
  ref: WildcardListRef,
): WildcardListIndexEntry | null {
  if (!lists) return null;
  return ref.source
    ? (lists.byId.get(`${ref.source}:${ref.path}`) ?? null)
    : (lists.byPath.get(ref.path) ?? null);
}

/** Lists that random tokens of the prompt name but the index does not have. */
export function unknownWildcardLists(prompt: string, lists: WildcardListState | null): string[] {
  if (!lists || !prompt.includes('@{')) return [];
  const missing = new Set<string>();
  for (const token of promptTokens(prompt))
    if (token.value === null && !findWildcardList(lists, token))
      missing.add(token.source ? `${token.source}:${token.path}` : token.path);
  return [...missing];
}

/** The user's wildcard lists, read once and refreshed when an editor gains focus. */
export function useWildcardLists(): WildcardListState | null {
  const value = useSyncExternalStore(
    subscribe,
    () => state,
    () => null,
  );
  useEffect(() => {
    void refreshWildcardLists();
  }, []);
  return value;
}
