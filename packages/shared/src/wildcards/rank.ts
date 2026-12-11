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

/** The best `limit` items by match quality; ties keep their order. */
export function rankByMatch<T>(
  items: readonly T[],
  query: string,
  names: (item: T) => readonly string[],
  limit: number,
): T[] {
  const scored: { item: T; score: number; order: number }[] = [];
  items.forEach((item, order) => {
    let best: number | null = null;
    for (const name of names(item)) {
      const score = matchScore(query, name);
      if (score !== null && (best === null || score > best)) best = score;
    }
    if (best !== null) scored.push({ item, score: best, order });
  });
  return scored
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map(({ item }) => item);
}
