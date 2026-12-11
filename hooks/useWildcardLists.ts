import { useEffect, useSyncExternalStore } from 'react';
import type { WildcardSettings } from '../packages/shared/src/studioSettings';
import { promptTokens, tokenReadsList } from '../packages/shared/src/wildcards/syntax';
import type { WildcardListRef, WildcardRankContext } from '../packages/shared/src/wildcards/types';
import { getEditableStudioSettings } from '../services/studio-api/settings';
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
      if (
        state?.revision === revision &&
        state.lists.length === lists.length &&
        state.lists.every((list, index) => list.favorite === lists[index]?.favorite)
      )
        return;
      const byPath = new Map<string, WildcardListIndexEntry>();
      // The server lists by precedence (the user's collections, packs, extensions): the first path
      // wins, as at intake without styles.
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
  ref: WildcardListRef & { folder?: boolean },
): WildcardListIndexEntry | null {
  if (!lists) return null;
  if (ref.folder) {
    // A folder token needs at least one list below the folder.
    const prefix = `${ref.path}/`;
    return (
      lists.lists.find(
        (list) => list.path.startsWith(prefix) && (!ref.source || list.source === ref.source),
      ) ?? null
    );
  }
  return ref.source
    ? (lists.byId.get(`${ref.source}:${ref.path}`) ?? null)
    : (lists.byPath.get(ref.path) ?? null);
}

/**
 * Lists the prompt names that the index does not have, and variables used before their
 * definition (written `$name`).
 */
export function unknownWildcardLists(prompt: string, lists: WildcardListState | null): string[] {
  if (!lists || !prompt.includes('{')) return [];
  const missing = new Set<string>();
  const defined = new Set<string>();
  for (const token of promptTokens(prompt)) {
    if (token.reuse) {
      if (!defined.has(token.variable!)) missing.add(`$${token.variable}`);
      continue;
    }
    if (token.variable) defined.add(token.variable);
    if (tokenReadsList(token) && !findWildcardList(lists, token))
      missing.add(
        `${token.source ? `${token.source}:` : ''}${token.path}${token.folder ? '/*' : ''}`,
      );
  }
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

/** The styles a prompt is written for, from the Create style slots; pack lists linked to them rank first. */
export function wildcardRankContext(
  slots: readonly {
    packId?: string;
    enabled?: boolean;
    preset?: { id?: string; category?: string };
  }[],
): WildcardRankContext | undefined {
  const presetIds = new Set<string>();
  const packIds = new Set<string>();
  const categories = new Set<string>();
  for (const slot of slots) {
    if (slot.enabled === false) continue;
    if (slot.packId) packIds.add(slot.packId);
    if (slot.packId && slot.preset?.id) presetIds.add(`${slot.packId}/${slot.preset.id}`);
    if (slot.preset?.category) categories.add(slot.preset.category.toLowerCase());
  }
  if (!packIds.size && !categories.size) return undefined;
  return { presetIds: [...presetIds], packIds: [...packIds], categories: [...categories] };
}

// Settings → Wildcards, read once per page and updated by the Settings panel when it saves.
const DEFAULT_WILDCARD_SETTINGS: WildcardSettings = {
  enabled: true,
  disabledSources: [],
  batchMode: 'perImage',
};
let settingsState: WildcardSettings = DEFAULT_WILDCARD_SETTINGS;
let settingsRead: Promise<void> | null = null;
const settingsListeners = new Set<() => void>();

export function publishWildcardSettings(next: WildcardSettings) {
  settingsState = next;
  for (const listener of settingsListeners) listener();
  void refreshWildcardLists(true);
}

/** The Wildcards settings; the defaults until the first read. */
export function useWildcardSettings(): WildcardSettings {
  const value = useSyncExternalStore(
    (listener) => {
      settingsListeners.add(listener);
      return () => settingsListeners.delete(listener);
    },
    () => settingsState,
    () => DEFAULT_WILDCARD_SETTINGS,
  );
  useEffect(() => {
    settingsRead ??= getEditableStudioSettings()
      .then((settings) => {
        if (settings.wildcards) publishWildcardSettings(settings.wildcards);
      })
      .catch(() => {});
  }, []);
  return value;
}
