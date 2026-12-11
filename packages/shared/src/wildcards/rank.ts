import { normalizeListId } from './syntax';
import type { WildcardListLinks, WildcardRankContext } from './types';

/**
 * Match quality of a query against a name: 4 exact, 3 prefix, 2 word start, 1 in order (fuzzy),
 * or null. Case is ignored; `/`, `-`, `_`, `.` and spaces start words.
 */
export function matchScore(query: string, candidate: string): number | null {
  const q = query.trim().toLowerCase();
  const c = candidate.toLowerCase();
  if (!q) return 1;
  if (c === q) return 4;
  if (c.startsWith(q)) return 3;
  if (c.split(/[\s/._-]+/).some((word) => word.startsWith(q))) return 2;
  let position = 0;
  for (const char of q) {
    position = c.indexOf(char, position);
    if (position === -1) return null;
    position += 1;
  }
  return 1;
}

/** The best `limit` items by match quality, then by `boost` (higher first); ties keep their order. */
export function rankByMatch<T>(
  items: readonly T[],
  query: string,
  names: (item: T) => readonly string[],
  limit: number,
  boost: (item: T) => number = () => 0,
): T[] {
  const scored: { item: T; score: number; boost: number; order: number }[] = [];
  items.forEach((item, order) => {
    let best: number | null = null;
    for (const name of names(item)) {
      const score = matchScore(query, name);
      if (score !== null && (best === null || score > best)) best = score;
    }
    if (best !== null) scored.push({ item, score: best, boost: boost(item), order });
  });
  return scored
    .sort((a, b) => b.score - a.score || b.boost - a.boost || a.order - b.order)
    .slice(0, limit)
    .map(({ item }) => item);
}

/** Boosts after match quality, highest first (ADR 0021). */
export const WILDCARD_BOOST = {
  preset: 5,
  category: 4,
  pack: 3,
  /** A list an active helper recommends (`cozy-wildcards`). */
  helper: 3,
  favorite: 2,
  recent: 1,
} as const;

/**
 * How well a list suits the applied styles: a linked preset, its category, its pack, then a list an
 * active helper recommends; else 0.
 */
export function wildcardStyleBoost(
  list: { links?: WildcardListLinks; path?: string },
  source: { id: string; packId?: string | null },
  context: WildcardRankContext | undefined,
): number {
  if (!context) return 0;
  const owners = new Set([source.id, ...(source.packId ? [source.packId] : [])]);
  const presets = list.links?.presets ?? [];
  if (
    presets.length &&
    context.presetIds?.some((id) => {
      const slash = id.lastIndexOf('/');
      return slash > 0 && owners.has(id.slice(0, slash)) && presets.includes(id.slice(slash + 1));
    })
  )
    return WILDCARD_BOOST.preset;
  const categories = list.links?.categories ?? [];
  if (
    categories.length &&
    context.categories?.some((category) => categories.includes(category.toLowerCase()))
  )
    return WILDCARD_BOOST.category;
  if (context.packIds?.some((id) => owners.has(id))) return WILDCARD_BOOST.pack;
  if (
    list.path &&
    context.lists?.some((ref) => {
      const colon = ref.indexOf(':');
      return colon >= 0
        ? ref.slice(0, colon) === source.id && normalizeListId(ref.slice(colon + 1)) === list.path
        : normalizeListId(ref) === list.path;
    })
  )
    return WILDCARD_BOOST.helper;
  return 0;
}
