export const MAX_CATALOG_TAGS = 32;
export const MAX_CATALOG_TAG_LENGTH = 64;

export interface CatalogTagChanges {
  addTags?: string[];
  removeTags?: string[];
}

export interface CatalogTag {
  name: string;
  color: string | null;
  imageCount: number;
  lastUsedAt: string | null;
}

export interface CatalogTagPatch {
  name?: string;
  color?: string | null;
}

/**
 * Tag colors: 24 hues around the wheel plus 4 muted earth tones. Every color has the same relative
 * luminance (about 0.26), so each one has at least 3:1 contrast on white and 5:1 on the dark theme.
 */
export const TAG_COLOR_PALETTE = [
  '#e56161',
  '#e06840',
  '#cc7721',
  '#ab871c',
  '#919118',
  '#789719',
  '#5b9c19',
  '#3ca01a',
  '#1aa21a',
  '#1aa03c',
  '#1aa05d',
  '#1a9e7d',
  '#199a9a',
  '#1f97bf',
  '#3e8fe0',
  '#6887e6',
  '#8080ea',
  '#9579e9',
  '#ac70e8',
  '#c461e5',
  '#e147e1',
  '#e352bf',
  '#e4589e',
  '#e55d7f',
  '#b2825f',
  '#8f8f4d',
  '#7c8da4',
  '#988a7c',
] as const;

/** How many of the most recently used tags a new tag's color must differ from. */
const RECENT_TAG_COLOR_WINDOW = 12;

/**
 * A random palette color for a new tag. `usedColors` lists the colors of existing tags, most
 * recently used first. The pick avoids the recent colors and, among the rest, the most used ones.
 */
export function pickTagColor(
  usedColors: readonly (string | null)[],
  random: () => number = Math.random,
): string {
  const used = usedColors.flatMap((color) => (color ? [color.toLowerCase()] : []));
  const recent = new Set(used.slice(0, RECENT_TAG_COLOR_WINDOW));
  const counts = new Map<string, number>();
  for (const color of used) counts.set(color, (counts.get(color) ?? 0) + 1);
  const fresh = TAG_COLOR_PALETTE.filter((color) => !recent.has(color));
  const pool = fresh.length ? fresh : [...TAG_COLOR_PALETTE];
  const fewest = Math.min(...pool.map((color) => counts.get(color) ?? 0));
  const candidates = pool.filter((color) => (counts.get(color) ?? 0) === fewest);
  return candidates[Math.floor(random() * candidates.length)] ?? TAG_COLOR_PALETTE[0];
}

export function validateTagColor(value: unknown): string | null {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^#[\da-f]{6}$/i.test(value)) {
    throw new Error('Choose a six-digit hex color.');
  }
  return value.toLowerCase();
}

const hashtagPattern = /^[\p{L}\p{M}\p{N}_-]+$/u;

export function normalizeImageHashtag(value: string): string {
  const tag = value.trim().replace(/^#/, '').toLowerCase().normalize('NFC');
  if (!tag || !hashtagPattern.test(tag)) {
    throw new Error('Use letters, numbers, underscores or hyphens in each hashtag.');
  }
  if (tag.length > MAX_CATALOG_TAG_LENGTH) {
    throw new Error(`Each hashtag can have up to ${MAX_CATALOG_TAG_LENGTH} characters.`);
  }
  return tag;
}

/** A free-text label as a hashtag ("Red umbrella" → "red-umbrella"), or null when none fits. */
export function toImageHashtag(label: string): string | null {
  const slug = label
    .trim()
    .replace(/^#/, '')
    .replace(/[\s/.]+/gu, '-')
    .replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  try {
    return normalizeImageHashtag(slug);
  } catch {
    return null;
  }
}

export function parseImageHashtags(input: string): string[] {
  return [
    ...new Set(
      input
        .trim()
        .split(/[\s,]+/u)
        .filter(Boolean)
        .map(normalizeImageHashtag),
    ),
  ];
}

export function validateCatalogTags(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_CATALOG_TAGS) {
    throw new Error(`Use an array of up to ${MAX_CATALOG_TAGS} tags.`);
  }
  if (
    value.some(
      (tag) =>
        typeof tag !== 'string' ||
        !tag.trim() ||
        tag.length > MAX_CATALOG_TAG_LENGTH ||
        /[\u0000-\u001f\u007f]/u.test(tag),
    )
  ) {
    throw new Error(`Tags must be non-empty text of up to ${MAX_CATALOG_TAG_LENGTH} characters.`);
  }
  // Catalog tags also include existing metadata such as "imported reference".
  return [...new Set(value as string[])];
}

export function applyCatalogTagChanges(
  current: string[],
  changes: CatalogTagChanges,
  knownTags: readonly string[] = [],
): string[] {
  const known = new Set(knownTags);
  const added =
    changes.addTags === undefined
      ? []
      : validateCatalogTags(changes.addTags).map((tag) =>
          known.has(tag) ? tag : normalizeImageHashtag(tag),
        );
  const removed = new Set(
    changes.removeTags === undefined ? [] : validateCatalogTags(changes.removeTags),
  );
  const kept = current.filter((tag) => !removed.has(tag));
  // SQLite NOCASE folds ASCII only; preserve older Unicode tags beside the canonical hashtag.
  const existing = new Set(
    kept.map((tag) => tag.replace(/[A-Z]/g, (letter) => letter.toLowerCase())),
  );
  return validateCatalogTags([...kept, ...added.filter((tag) => !existing.has(tag))]);
}

export function parseCatalogSearch(query: string) {
  const tags: string[] = [];
  const text = query
    .replace(/(^|\s)#("(?:[^"\\]|\\.)*"|[\p{L}\p{M}\p{N}_-]+)(?=\s|$)/gu, (token, space, tag) => {
      try {
        tags.push(
          ...validateCatalogTags([
            tag.startsWith('"') ? JSON.parse(tag) : normalizeImageHashtag(tag),
          ]),
        );
      } catch {
        return token;
      }
      return space;
    })
    .trim()
    .replace(/\s+/gu, ' ');
  return { text, tags: [...new Set(tags)] };
}

export function formatCatalogSearchTag(tag: string) {
  const canonical =
    hashtagPattern.test(tag) &&
    tag.length <= MAX_CATALOG_TAG_LENGTH &&
    tag.toLowerCase().normalize('NFC') === tag;
  return `#${canonical ? tag : JSON.stringify(tag)}`;
}
