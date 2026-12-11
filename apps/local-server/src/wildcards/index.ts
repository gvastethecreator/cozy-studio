// The in-memory Wildcard index (ADR 0021). Rebuilt on start, on rescan, and on a read when a cheap
// stat pass (at most once every 2 s) finds a changed file. No file watcher.
import path from 'node:path';
import { matchScore, rankByMatch } from '../../../../packages/shared/src/wildcards/rank';
import {
  hasWildcardSyntax,
  normalizeListId,
  parseWildcardListId,
} from '../../../../packages/shared/src/wildcards/syntax';
import type {
  WildcardList,
  WildcardListInfo,
  WildcardListRef,
} from '../../../../packages/shared/src/wildcards/types';
import {
  WILDCARDS_FOLDER_NAME,
  scanUserCollections,
  wildcardFolderSignature,
  type WildcardSkip,
  type WildcardSourceScan,
} from './userCollections';

const STAT_INTERVAL_MS = 2_000;
const SAMPLE_COUNT = 5;

export interface WildcardSourceSummary {
  id: string;
  kind: 'user';
  title: string;
  description: string | null;
  listCount: number;
  entryCount: number;
  skipped: WildcardSkip[];
}

export interface WildcardListSummary extends WildcardListInfo {
  samples: string[];
}

export interface WildcardKeyword {
  value: string;
  list: string;
  path: string;
  source: string;
}

interface IndexState {
  dir: string;
  signature: string;
  revision: number;
  sources: WildcardSourceScan[];
  byId: Map<string, WildcardList>;
  /** Lists by path, in precedence order: the newest-changed collection first. */
  byPath: Map<string, WildcardList[]>;
  skipped: WildcardSkip[];
}

export function listInfo(list: WildcardList): WildcardListInfo {
  const { entries: _entries, ...info } = list;
  return info;
}

function summary(list: WildcardList): WildcardListSummary {
  return {
    ...listInfo(list),
    samples: list.entries.slice(0, SAMPLE_COUNT).map(({ text }) => text),
  };
}

export function createWildcardIndex({
  readDataFolder,
  now = Date.now,
}: {
  /** The Studio Data Folder; lists live in its `Wildcards` folder. */
  readDataFolder: () => string;
  now?: () => number;
}) {
  let state: IndexState | null = null;
  let lastCheck = 0;
  let revision = 0;

  const folder = () => path.join(readDataFolder(), WILDCARDS_FOLDER_NAME);

  function build(dir: string): IndexState {
    const signature = wildcardFolderSignature(dir);
    const { sources, skipped } = scanUserCollections(dir);
    const ordered = [...sources].sort((a, b) => b.changedAt - a.changedAt);
    const byId = new Map<string, WildcardList>();
    const byPath = new Map<string, WildcardList[]>();
    for (const source of ordered)
      for (const list of source.lists) {
        byId.set(list.id, list);
        byPath.set(list.path, [...(byPath.get(list.path) ?? []), list]);
      }
    revision += 1;
    lastCheck = now();
    return { dir, signature, revision, sources: ordered, byId, byPath, skipped };
  }

  function current(): IndexState {
    const dir = folder();
    if (!state || state.dir !== dir) return (state = build(dir));
    if (now() - lastCheck >= STAT_INTERVAL_MS) {
      lastCheck = now();
      if (wildcardFolderSignature(dir) !== state.signature) state = build(dir);
    }
    return state;
  }

  function lookup(ref: WildcardListRef): WildcardList | null {
    const index = current();
    if (ref.source) return index.byId.get(`${ref.source}:${ref.path}`) ?? null;
    return index.byPath.get(ref.path)?.[0] ?? null;
  }

  function allLists(index: IndexState) {
    return index.sources.flatMap((source) => source.lists);
  }

  return {
    folder,
    revision: () => current().revision,
    rescan() {
      state = build(folder());
      return state.revision;
    },
    lookup,
    /** True when a short path names a list (for `__path__` conversion). */
    isKnownPath: (listPath: string) =>
      (current().byPath.get(normalizeListId(listPath))?.length ?? 0) > 0,
    getList(id: string): WildcardList | null {
      const ref = parseWildcardListId(id);
      return ref ? lookup(ref) : null;
    },
    sources(): WildcardSourceSummary[] {
      return current().sources.map((source) => ({
        id: source.id,
        kind: 'user',
        title: source.title,
        description: source.description,
        listCount: source.lists.length,
        entryCount: source.lists.reduce((sum, list) => sum + list.entryCount, 0),
        skipped: source.skipped,
      }));
    },
    /** Folders that are not collections at all, with their reasons. */
    skipped: () => current().skipped,
    /** Every list id with its title, for chip state in the editor. */
    listIndex() {
      return allLists(current()).map((list) => ({
        id: list.id,
        path: list.path,
        title: list.title,
        source: list.source,
        kind: list.kind,
        entryCount: list.entryCount,
      }));
    },
    /**
     * Lists and keywords that match `q`, by match quality (exact, prefix, word start, then fuzzy
     * for lists). `head/` drills into the `head` category. Keywords need a prefix or word match.
     */
    search(q: string, limit: number) {
      const index = current();
      const lists = allLists(index);
      const query = q.trim();
      const slash = query.lastIndexOf('/');
      const folderPart = slash >= 0 ? normalizeListId(query.slice(0, slash)) : '';
      const term = slash >= 0 ? query.slice(slash + 1) : query;
      const inFolder = folderPart
        ? lists.filter((list) => list.path.startsWith(`${folderPart}/`))
        : lists;
      const rankedLists = rankByMatch(
        inFolder,
        term,
        (list) => [list.path.slice(folderPart ? folderPart.length + 1 : 0), list.title],
        limit,
      );
      const keywords: (WildcardKeyword & { score: number })[] = [];
      if (term.length >= 1)
        for (const list of inFolder)
          for (const entry of list.entries) {
            // An entry that holds tokens is a chain, not a keyword to pin.
            if (hasWildcardSyntax(entry.text)) continue;
            const score = matchScore(term, entry.text);
            if (score === null || score < 2) continue;
            keywords.push({
              value: entry.text,
              list: list.id,
              path: list.path,
              source: list.source,
              score,
            });
          }
      keywords.sort((a, b) => b.score - a.score || a.value.length - b.value.length);
      return {
        lists: rankedLists.map(summary),
        keywords: keywords.slice(0, limit).map(({ score: _score, ...keyword }) => keyword),
      };
    },
  };
}

export type WildcardIndex = ReturnType<typeof createWildcardIndex>;
