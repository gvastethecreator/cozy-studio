import { serverText, withServerText } from './serverMessages';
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
 * Tag colors: 96 swatches in rows of 12, one hue per column: pastel, soft, two vivid rows, deep,
 * dark, muted, then grays and earth tones. A chip uses the color as its surface, with black or white
 * text picked by contrast (lib/tagColor.ts), so any color stays readable.
 */
export const TAG_COLOR_PALETTE = [
  // Pastel
  '#ffcdc9',
  '#ffd0ac',
  '#eadba2',
  '#c7e6b4',
  '#bfe8bb',
  '#b4eac5',
  '#9febea',
  '#c1deff',
  '#d4d7fe',
  '#e5d0ff',
  '#f7caf4',
  '#fecadf',
  // Soft
  '#ffa09c',
  '#fba862',
  '#d8bd51',
  '#9bd077',
  '#8ad385',
  '#73d698',
  '#2ad7d7',
  '#8bc2ff',
  '#b2b6fe',
  '#d1a8ff',
  '#eb9fe8',
  '#fe9ac6',
  // Vivid
  '#e56161',
  '#cc7721',
  '#919118',
  '#5b9c19',
  '#1aa21a',
  '#1aa05d',
  '#199a9a',
  '#3e8fe0',
  '#8080ea',
  '#ac70e8',
  '#e147e1',
  '#e4589e',
  '#e06840',
  '#ab871c',
  '#789719',
  '#3ca01a',
  '#1aa03c',
  '#1a9e7d',
  '#1f97bf',
  '#6887e6',
  '#9579e9',
  '#c461e5',
  '#e352bf',
  '#e55d7f',
  // Deep
  '#ba343b',
  '#9e5701',
  '#717104',
  '#457d02',
  '#148214',
  '#008148',
  '#027c7c',
  '#026dc1',
  '#5f59ca',
  '#834bb9',
  '#9d3f9c',
  '#b03575',
  // Dark
  '#7e2f30',
  '#733e01',
  '#515100',
  '#33590e',
  '#225b1f',
  '#015d32',
  '#005959',
  '#124f86',
  '#444387',
  '#5b3b7c',
  '#6c346b',
  '#782f53',
  // Muted
  '#c29996',
  '#bd9e86',
  '#a6a884',
  '#98ac8c',
  '#93ad90',
  '#8dae97',
  '#80afae',
  '#8ea7c4',
  '#9fa2c4',
  '#ac9dbe',
  '#b69ab5',
  '#be98a8',
  // Grays and earth tones
  '#dcdee2',
  '#b9babe',
  '#97989c',
  '#737478',
  '#545559',
  '#393a3e',
  '#dfcbaa',
  '#b2825f',
  '#744e34',
  '#8f8f4d',
  '#7c8da4',
  '#988a7c',
] as const;

export const TAG_PALETTE_COLUMNS = 12;

/** New tags draw from the soft, vivid and deep rows. The other rows are for the user to choose. */
const AUTO_TAG_COLORS: readonly string[] = TAG_COLOR_PALETTE.slice(12, 60);

/** How many of the newest tags a new tag's color should look unlike. */
const RECENT_TAG_COLOR_WINDOW = 8;

/** OKLab coordinates of a `#rrggbb` color, with lightness at half weight so hue counts more. */
function tagColorPoint(color: string) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(color.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s) / 2,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/**
 * A random color for a new tag. `usedColors` lists the colors of existing tags, newest first. Among
 * the least used colors, the pick is one that looks clearly different from the newest tags.
 */
export function pickTagColor(
  usedColors: readonly (string | null)[],
  random: () => number = Math.random,
): string {
  const used = usedColors.flatMap((color) =>
    color && /^#[\da-f]{6}$/i.test(color) ? [color.toLowerCase()] : [],
  );
  const recent = used.slice(0, RECENT_TAG_COLOR_WINDOW).map(tagColorPoint);
  const counts = new Map<string, number>();
  for (const color of used) counts.set(color, (counts.get(color) ?? 0) + 1);
  const fewest = Math.min(...AUTO_TAG_COLORS.map((color) => counts.get(color) ?? 0));
  const scored = AUTO_TAG_COLORS.filter((color) => (counts.get(color) ?? 0) === fewest).map(
    (color) => {
      const point = tagColorPoint(color);
      const distances = recent.map((other) =>
        Math.hypot(point[0] - other[0], point[1] - other[1], point[2] - other[2]),
      );
      return { color, distance: Math.min(1, ...distances) };
    },
  );
  const farthest = Math.max(...scored.map((entry) => entry.distance));
  const candidates = scored.filter((entry) => entry.distance >= farthest * 0.7);
  return candidates[Math.floor(random() * candidates.length)]?.color ?? AUTO_TAG_COLORS[0];
}

export function validateTagColor(value: unknown): string | null {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^#[\da-f]{6}$/i.test(value)) {
    throw withServerText(new Error('Choose a six-digit hex color.'), serverText('library.color'));
  }
  return value.toLowerCase();
}

const hashtagPattern = /^[\p{L}\p{M}\p{N}_-]+$/u;

export function normalizeImageHashtag(value: string): string {
  const tag = value.trim().replace(/^#/, '').toLowerCase().normalize('NFC');
  if (!tag || !hashtagPattern.test(tag)) {
    throw withServerText(
      new Error('Use letters, numbers, underscores or hyphens in each hashtag.'),
      serverText('library.hashtag'),
    );
  }
  if (tag.length > MAX_CATALOG_TAG_LENGTH) {
    throw withServerText(
      new Error(`Each hashtag can have up to ${MAX_CATALOG_TAG_LENGTH} characters.`),
      serverText('library.tagLength', { max: MAX_CATALOG_TAG_LENGTH }),
    );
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
    throw withServerText(
      new Error(`Use an array of up to ${MAX_CATALOG_TAGS} tags.`),
      serverText('library.tagLimit', { max: MAX_CATALOG_TAGS }),
    );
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
