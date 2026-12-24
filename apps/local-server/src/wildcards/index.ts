// The in-memory Wildcard index (ADR 0021). User collections are rebuilt on start, on rescan, and on
// a read when a cheap stat pass (at most once every 2 s) finds a changed file. Lists of installed
// style packs and code extensions are reread by `refresh()` when their manifests change. No watcher.
import path from 'node:path';
import type { WildcardSettings } from '../../../../packages/shared/src/studioSettings';
import {
  matchScore,
  rankByMatch,
  WILDCARD_BOOST,
  wildcardStyleBoost,
} from '../../../../packages/shared/src/wildcards/rank';
import {
  hasWildcardPath,
  hasWildcardSyntax,
  normalizeListId,
  parseWildcardListId,
} from '../../../../packages/shared/src/wildcards/syntax';
import type {
  WildcardList,
  WildcardListInfo,
  WildcardFolderLookup,
  WildcardListRef,
  WildcardLookup,
  WildcardDefaultMode,
  WildcardRankContext,
  WildcardSourceKind,
} from '../../../../packages/shared/src/wildcards/types';
import { extensionWildcardSources, type ExtensionWildcardReader } from './extensionLists';
import type { WildcardUsage, WildcardUsageStore } from './usage';
import {
  WILDCARDS_FOLDER_NAME,
  scanUserCollections,
  wildcardFolderSignature,
  type WildcardSkip,
  type WildcardSourceScan,
} from './userCollections';

const STAT_INTERVAL_MS = 2_000;
const SAMPLE_COUNT = 5;
/** A list used within this window counts as recent for ranking. */
const RECENT_MS = 14 * 24 * 60 * 60 * 1000;
const KIND_RANK: Record<WildcardSourceKind, number> = { user: 0, pack: 2, extension: 3 };

export interface WildcardSourceSummary {
  id: string;
  kind: WildcardSourceKind;
  title: string;
  description: string | null;
  /** Extension version; null for user collections. */
  version: string | null;
  /** The style pack id of a pack source. */
  packId: string | null;
  /** False when Settings → Wildcards & helpers turned the source off. */
  enabled: boolean;
  listCount: number;
  entryCount: number;
  skipped: WildcardSkip[];
}

export interface WildcardListSummary extends WildcardListInfo {
  sourceKind: WildcardSourceKind;
  favorite: boolean;
  samples: string[];
}

export interface WildcardKeyword {
  value: string;
  list: string;
  path: string;
  source: string;
  /** The entry is a whole prompt of a Prompt Template list: the menu inserts it as text. */
  template?: boolean;
}

interface IndexState {
  /** Enabled sources in precedence order: user collections (newest first), packs, extensions. */
  sources: WildcardSourceScan[];
  sourceOf: Map<string, WildcardSourceScan>;
  byId: Map<string, WildcardList>;
  byPath: Map<string, WildcardList[]>;
}

export function listInfo(list: WildcardList): WildcardListInfo {
  const { entries: _entries, ...info } = list;
  return info;
}

const DEFAULT_SETTINGS: WildcardSettings = {
  enabled: true,
  disabledSources: [],
  batchMode: 'perImage',
};

export function createWildcardIndex({
  readDataFolder,
  extensions,
  readSettings = () => DEFAULT_SETTINGS,
  usage,
  now = Date.now,
}: {
  /** The Studio Data Folder; lists live in its `Wildcards` folder. */
  readDataFolder: () => string;
  /** Lists of installed style packs and code extensions; absent in tests. */
  extensions?: ExtensionWildcardReader;
  readSettings?: () => WildcardSettings;
  usage?: WildcardUsageStore;
  now?: () => number;
}) {
  let revision = 0;
  let user: {
    dir: string;
    signature: string;
    cache: ReturnType<typeof scanUserCollections>['cache'];
    sources: WildcardSourceScan[];
    skipped: WildcardSkip[];
  } | null = null;
  let lastCheck = 0;
  let extensionSources: WildcardSourceScan[] = [];
  let extensionSignature: string | null = null;
  let lastRefresh = 0;
  let refreshing: Promise<void> | null = null;
  let state: IndexState | null = null;
  let stateKey = '';

  const folder = () => path.join(readDataFolder(), WILDCARDS_FOLDER_NAME);

  function scanUser(dir: string, reset = false) {
    const { sources, skipped, cache } = scanUserCollections(
      dir,
      !reset && user?.dir === dir ? user.cache : undefined,
    );
    user = {
      dir,
      cache,
      signature: wildcardFolderSignature(dir),
      sources: [...sources].sort((a, b) => b.changedAt - a.changedAt),
      skipped,
    };
    revision += 1;
    lastCheck = now();
  }

  function userPart(checkNow = false) {
    const dir = folder();
    if (!user || user.dir !== dir) scanUser(dir);
    else if (checkNow || now() - lastCheck >= STAT_INTERVAL_MS) {
      lastCheck = now();
      if (wildcardFolderSignature(dir) !== user.signature) scanUser(dir);
    }
    return user!;
  }

  function allSources() {
    return [
      ...userPart().sources,
      ...[...extensionSources].sort(
        (a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.order - b.order,
      ),
    ];
  }

  function disabledSet() {
    return new Set(readSettings().disabledSources);
  }

  function current(): IndexState {
    userPart();
    const disabled = disabledSet();
    const key = `${revision}|${[...disabled].sort().join(',')}`;
    if (state && key === stateKey) return state;
    const sources = allSources().filter((source) => !disabled.has(source.id));
    const sourceOf = new Map<string, WildcardSourceScan>();
    const byId = new Map<string, WildcardList>();
    const byPath = new Map<string, WildcardList[]>();
    for (const source of sources) {
      sourceOf.set(source.id, source);
      for (const list of source.lists) {
        byId.set(list.id, list);
        byPath.set(list.path, [...(byPath.get(list.path) ?? []), list]);
      }
    }
    stateKey = key;
    return (state = { sources, sourceOf, byId, byPath });
  }

  async function readExtensions(force: boolean) {
    if (!extensions) return;
    const signature = await extensions.signature();
    if (!force && signature === extensionSignature) return;
    extensionSources = extensionWildcardSources(await extensions.read());
    extensionSignature = signature;
    revision += 1;
  }

  /**
   * Rereads pack and extension lists when an extension changed; at most once every 2 s unless
   * forced. Callers await it before they resolve or search.
   */
  function refresh(force = false): Promise<void> {
    if (!extensions) return Promise.resolve();
    if (!force && now() - lastRefresh < STAT_INTERVAL_MS && extensionSignature !== null)
      return refreshing ?? Promise.resolve();
    lastRefresh = now();
    const run = (refreshing ?? Promise.resolve())
      .then(() => readExtensions(force))
      .catch(() => {
        /* An unreadable extension folder keeps the last lists. */
      })
      .finally(() => {
        if (refreshing === run) refreshing = null;
      });
    refreshing = run;
    return run;
  }

  function pick(
    index: IndexState,
    ref: WildcardListRef,
    applied: ReadonlySet<string>,
  ): WildcardList | null {
    if (ref.source) return index.byId.get(`${ref.source}:${ref.path}`) ?? null;
    const candidates = index.byPath.get(ref.path);
    if (!candidates?.length) return null;
    if (!applied.size || index.sourceOf.get(candidates[0]!.source)?.kind === 'user')
      return candidates[0]!;
    return (
      candidates.find((list) => {
        const source = index.sourceOf.get(list.source);
        return source?.kind === 'pack' && source.packId !== null && applied.has(source.packId);
      }) ?? candidates[0]!
    );
  }

  /** The lists below a folder: each path once, from the source a short token would pick. */
  function folderLists(
    index: IndexState,
    ref: WildcardListRef,
    applied: ReadonlySet<string>,
  ): WildcardList[] {
    const prefix = `${ref.path}/`;
    const lists: WildcardList[] = [];
    for (const listPath of [...index.byPath.keys()].sort()) {
      if (!listPath.startsWith(prefix)) continue;
      const found = pick(index, { source: ref.source, path: listPath }, applied);
      if (found) lists.push(found);
    }
    return lists;
  }

  const noPacks: ReadonlySet<string> = new Set();
  const lookup: WildcardLookup = (ref) => pick(current(), ref, noPacks);
  const lookupFolder: WildcardFolderLookup = (ref) => folderLists(current(), ref, noPacks);

  /**
   * A lookup over the index as it is now, for one request. A short token takes the first list with
   * that path: the user's own collections, then packs whose styles the request applies, then other
   * packs, then code extensions.
   */
  function lookupFor(context?: WildcardRankContext): WildcardLookup {
    const index = current();
    const applied = new Set(context?.packIds ?? []);
    return (ref) => pick(index, ref, applied);
  }

  /** `lookupFor`'s twin for `@{folder/*}` tokens. */
  function lookupFolderFor(context?: WildcardRankContext): WildcardFolderLookup {
    const index = current();
    const applied = new Set(context?.packIds ?? []);
    return (ref) => folderLists(index, ref, applied);
  }

  function usageMap(): Map<string, WildcardUsage> {
    try {
      return usage?.read() ?? new Map();
    } catch {
      return new Map();
    }
  }

  function summary(
    list: WildcardList,
    index: IndexState,
    usageById: Map<string, WildcardUsage>,
  ): WildcardListSummary {
    return {
      ...listInfo(list),
      sourceKind: index.sourceOf.get(list.source)?.kind ?? 'user',
      favorite: usageById.get(list.id)?.favorite ?? false,
      samples: list.entries.slice(0, SAMPLE_COUNT).map(({ text }) => text),
    };
  }

  function allLists(index: IndexState) {
    return index.sources.flatMap((source) => source.lists);
  }

  function currentRevision() {
    current();
    return revision;
  }

  return {
    folder,
    refresh,
    revision: currentRevision,
    /** Include disabled collections and notice external edits before checking write limits. */
    userListsForSave(source: string) {
      return userPart(true).sources.find((item) => item.id === source)?.lists ?? [];
    },
    refreshUserFiles() {
      scanUser(folder());
    },
    async rescan() {
      scanUser(folder(), true);
      await refresh(true);
      return currentRevision();
    },
    lookup,
    lookupFor,
    lookupFolder,
    lookupFolderFor,
    /** The batch mode Settings → Wildcards & helpers chose, for requests that do not name one. */
    defaultMode: (): WildcardDefaultMode => readSettings().batchMode,
    /** One use per list for each accepted job, for recent and frequent ranking. */
    recordUses(listIds: readonly string[]) {
      try {
        usage?.recordUses(listIds, new Date(now()).toISOString());
      } catch {
        /* Ranking state is best effort; a failed write never blocks a job. */
      }
    },
    setFavorite(listId: string, favorite: boolean) {
      if (!usage) throw new Error('Favorites are not available.');
      usage.setFavorite(listId, favorite);
    },
    isKnownPath: (path: string, folder: boolean) => hasWildcardPath(current().byPath, path, folder),
    getList(id: string): WildcardList | null {
      const ref = parseWildcardListId(id);
      return ref ? lookup(ref) : null;
    },
    /** Every source, the ones Settings turned off included (`enabled: false`). */
    sources(): WildcardSourceSummary[] {
      const disabled = disabledSet();
      return allSources().map((source) => ({
        id: source.id,
        kind: source.kind,
        title: source.title,
        description: source.description,
        version: source.version,
        packId: source.packId,
        enabled: !disabled.has(source.id),
        listCount: source.lists.length,
        entryCount: source.lists.reduce((sum, list) => sum + list.entryCount, 0),
        skipped: source.skipped,
      }));
    },
    /** Folders that are not collections at all, with their reasons. */
    skipped: () => userPart().skipped,
    /** Every enabled list with its title, for chip state in the editor and the browser sheet. */
    listIndex() {
      const index = current();
      const usageById = usageMap();
      return allLists(index).map((list) => ({
        id: list.id,
        path: list.path,
        title: list.title,
        description: list.description,
        source: list.source,
        sourceKind: index.sourceOf.get(list.source)?.kind ?? 'user',
        kind: list.kind,
        tags: list.tags,
        entryCount: list.entryCount,
        favorite: usageById.get(list.id)?.favorite ?? false,
        ...(list.links ? { links: list.links } : {}),
      }));
    },
    /**
     * Lists and keywords that match `q`, by match quality (exact, prefix, word start, then fuzzy
     * for lists), then by how well each list suits the applied styles, favorites and recent use.
     * Lists that suit the applied styles come apart in `forStyles`. `head/` drills into `head`.
     */
    search(q: string, limit: number, context?: WildcardRankContext) {
      const index = current();
      const usageById = usageMap();
      const lists = allLists(index);
      const query = q.trim();
      const slash = query.lastIndexOf('/');
      const folderPart = slash >= 0 ? normalizeListId(query.slice(0, slash)) : '';
      const term = slash >= 0 ? query.slice(slash + 1) : query;
      const inFolder = folderPart
        ? lists.filter((list) => list.path.startsWith(`${folderPart}/`))
        : lists;
      const styleBoost = new Map<string, number>();
      for (const list of inFolder) {
        const source = index.sourceOf.get(list.source);
        const boost = source ? wildcardStyleBoost(list, source, context) : 0;
        if (boost > 0) styleBoost.set(list.id, boost);
      }
      const cutoff = now() - RECENT_MS;
      const boost = (list: WildcardList) => {
        const style = styleBoost.get(list.id) ?? 0;
        if (style) return style;
        const used = usageById.get(list.id);
        if (used?.favorite) return WILDCARD_BOOST.favorite;
        if (used?.lastUsedAt && Date.parse(used.lastUsedAt) >= cutoff) return WILDCARD_BOOST.recent;
        return 0;
      };
      const names = (list: WildcardList) => [
        list.path.slice(folderPart ? folderPart.length + 1 : 0),
        list.title,
      ];
      const forStyles = rankByMatch(
        inFolder.filter((list) => styleBoost.has(list.id)),
        term,
        names,
        limit,
        boost,
      );
      const rankedLists = rankByMatch(
        inFolder.filter((list) => !styleBoost.has(list.id)),
        term,
        names,
        limit,
        boost,
      );
      const keywords: (WildcardKeyword & { score: number; boost: number })[] = [];
      if (term.length >= 1)
        for (const list of inFolder)
          for (const entry of list.entries) {
            // An entry that holds tokens is a chain, not a keyword to pin, unless the list is a
            // Prompt Template list: then each entry is a whole prompt the menu can insert.
            const template = list.kind === 'template';
            if (!template && hasWildcardSyntax(entry.text)) continue;
            const score = matchScore(term, entry.text);
            if (score === null || score < 2) continue;
            keywords.push({
              value: entry.text,
              list: list.id,
              path: list.path,
              source: list.source,
              ...(template && { template: true }),
              score,
              boost: boost(list),
            });
          }
      keywords.sort(
        (a, b) => b.score - a.score || b.boost - a.boost || a.value.length - b.value.length,
      );
      return {
        forStyles: forStyles.map((list) => summary(list, index, usageById)),
        lists: rankedLists.map((list) => summary(list, index, usageById)),
        keywords: keywords
          .slice(0, limit)
          .map(({ score: _score, boost: _boost, ...keyword }) => keyword),
      };
    },
  };
}

export type WildcardIndex = ReturnType<typeof createWildcardIndex>;
