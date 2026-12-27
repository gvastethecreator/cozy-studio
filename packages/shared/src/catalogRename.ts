import { promptFileSlug, styleFileSlug, truncatePathPart } from './outputLayout';
import { serverText, withServerText } from './serverMessages';

/**
 * Renaming Library images (ADR 0018, File Move Log): one, a selection or every image of a filter
 * gets a new file name and a matching title. Names come from a metadata template or are given
 * one by one (by the user, a local model or an agent). The extension never changes.
 */

/** One rename call: at most this many images; select a narrower filter for more. */
export const MAX_CATALOG_RENAME_IMAGES = 1000;
/** File name without its extension. */
export const MAX_CATALOG_RENAME_STEM = 120;
export const MAX_CATALOG_TITLE_LENGTH = 200;
/** Windows MAX_PATH less the terminating NUL. */
export const MAX_CATALOG_RENAME_PATH = 259;
/** Local model names are asked for a few images at a time, so each call ends well within a minute. */
export const MAX_CATALOG_NAME_SUGGESTIONS = 4;

export const CATALOG_RENAME_TOKENS = [
  'name',
  'date',
  'time',
  'workspace',
  'collection',
  'tags',
  'prompt',
  'style',
  'provider',
  'model',
  'workflow',
  'size',
  'aspect',
  'counter',
  'id',
] as const;
export type CatalogRenameToken = (typeof CATALOG_RENAME_TOKENS)[number];

export const CATALOG_RENAME_CASES = ['keep', 'lower', 'title'] as const;
export type CatalogRenameCase = (typeof CATALOG_RENAME_CASES)[number];
export const CATALOG_RENAME_SEPARATORS = ['-', '_', ' '] as const;
export type CatalogRenameSeparator = (typeof CATALOG_RENAME_SEPARATORS)[number];

export interface CatalogRenameTemplate {
  pattern: string;
  case: CatalogRenameCase;
  separator: CatalogRenameSeparator;
  counterStart: number;
  /** Digits of {counter}, zero-padded: 3 makes 001. */
  counterPad: number;
}

export const DEFAULT_CATALOG_RENAME_TEMPLATE: CatalogRenameTemplate = {
  pattern: '{date}-{prompt}',
  case: 'keep',
  separator: '-',
  counterStart: 1,
  counterPad: 3,
};

/** Either a template for every image, or a name per image id. */
export interface CatalogRenameInput {
  /** In order: {counter} counts along this list. */
  imageIds: string[];
  template?: CatalogRenameTemplate;
  names?: Record<string, string>;
}

export type CatalogRenameSkipReason =
  | 'not_found'
  | 'trashed'
  | 'input'
  | 'missing_file'
  | 'job_running'
  | 'no_name'
  | 'path_too_long';

export interface CatalogRenameRow {
  imageId: string;
  /** Current file name, with extension. */
  from: string;
  /** Current title, when a rename gave one. */
  fromTitle?: string;
  /** New file name; null when the image is skipped. */
  to: string | null;
  title: string | null;
  status: 'rename' | 'unchanged' | 'skipped';
  reason?: CatalogRenameSkipReason;
  /** The name was taken, so a -2, -3... suffix was added. */
  suffixed?: boolean;
}

export interface CatalogRenamePreview {
  rows: CatalogRenameRow[];
  renameCount: number;
  unchangedCount: number;
  skippedCount: number;
  suffixedCount: number;
  /** Send it back to apply exactly this plan; a changed Library makes apply answer plan_stale. */
  planToken: string;
}

export interface CatalogRenameResult {
  /** Undo id; null when nothing changed. */
  operationId: string | null;
  renamedCount: number;
  skipped: { imageId: string; reason: CatalogRenameSkipReason }[];
  failed: { imageId: string; error: string }[];
}

export interface CatalogRenameUndoResult {
  movedCount: number;
  titleCount: number;
  skipped: { id: string; reason: string }[];
}

/** Values a template reads for one image. Empty values drop out with their separator. */
export interface CatalogRenameFacts {
  name: string;
  createdAt: string;
  workspace: string | null;
  collection: string | null;
  tags: string[];
  prompt: string | null;
  style: string | null;
  provider: string | null;
  model: string | null;
  workflow: string | null;
  width: number | null;
  height: number | null;
  aspect: string | null;
  id: string;
}

const TOKEN = /\{([a-z]+)\}/g;

export function validateCatalogRenameTemplate(template: unknown): CatalogRenameTemplate {
  if (!template || typeof template !== 'object' || Array.isArray(template))
    throw new Error('template must be an object.');
  const value = template as Record<string, unknown>;
  const pattern = typeof value.pattern === 'string' ? value.pattern.trim() : '';
  if (!pattern || pattern.length > 300)
    throw withServerText(
      new Error('template.pattern needs 1-300 characters.'),
      serverText('library.pattern'),
    );
  const tokens = [...pattern.matchAll(TOKEN)].map((match) => match[1]!);
  const unknown = tokens.filter(
    (token) => !(CATALOG_RENAME_TOKENS as readonly string[]).includes(token),
  );
  if (unknown.length)
    throw withServerText(
      new Error(`Unknown token {${unknown[0]}}.`),
      serverText('library.token', { token: unknown[0]! }),
    );
  const pick = <T extends string>(field: string, options: readonly T[], fallback: T) => {
    const raw = value[field] ?? fallback;
    if (!options.includes(raw as T))
      throw new Error(`template.${field} must be ${options.join(', ')}.`);
    return raw as T;
  };
  const integer = (field: string, fallback: number, min: number, max: number) => {
    const raw = value[field] ?? fallback;
    if (!Number.isInteger(raw) || (raw as number) < min || (raw as number) > max)
      throw new Error(`template.${field} must be a whole number from ${min} to ${max}.`);
    return raw as number;
  };
  return {
    pattern,
    case: pick('case', CATALOG_RENAME_CASES, DEFAULT_CATALOG_RENAME_TEMPLATE.case),
    separator: pick(
      'separator',
      CATALOG_RENAME_SEPARATORS,
      DEFAULT_CATALOG_RENAME_TEMPLATE.separator,
    ),
    counterStart: integer('counterStart', 1, 0, 999_999),
    counterPad: integer('counterPad', 3, 1, 6),
  };
}

/** Throws on a malformed request; checks shape only, not whether the images exist. */
export function parseCatalogRenameInput(value: unknown): CatalogRenameInput {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Send {imageIds, template} or {imageIds, names}.');
  const body = value as Record<string, unknown>;
  const imageIds = body.imageIds;
  if (
    !Array.isArray(imageIds) ||
    !imageIds.length ||
    !imageIds.every((id) => typeof id === 'string' && id.trim())
  )
    throw new Error('imageIds must list at least one image id.');
  if (imageIds.length > MAX_CATALOG_RENAME_IMAGES)
    throw new Error(`Rename at most ${MAX_CATALOG_RENAME_IMAGES} images at a time.`);
  if (new Set(imageIds).size !== imageIds.length) throw new Error('imageIds has duplicates.');
  if ((body.template === undefined) === (body.names === undefined))
    throw new Error('Send either template or names.');
  if (body.template !== undefined)
    return { imageIds, template: validateCatalogRenameTemplate(body.template) };
  const names = body.names;
  if (!names || typeof names !== 'object' || Array.isArray(names))
    throw new Error('names maps image ids to names.');
  for (const [id, name] of Object.entries(names)) {
    if (!imageIds.includes(id)) throw new Error(`names has ${id}, which is not in imageIds.`);
    if (typeof name !== 'string' || !name.trim() || name.length > MAX_CATALOG_TITLE_LENGTH)
      throw new Error(`The name for ${id} needs 1-${MAX_CATALOG_TITLE_LENGTH} characters.`);
  }
  return { imageIds, names: names as Record<string, string> };
}

/** A file name stem Windows accepts: no reserved characters or names, no trailing dot or space. */
export function cleanCatalogFileStem(value: string, separator: CatalogRenameSeparator = '-') {
  let stem = value
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, separator)
    .replace(/\s+/g, ' ')
    .trim();
  // A token that read empty leaves two separators side by side.
  stem = truncatePathPart(stem.replace(/([ _-])\1+/g, '$1'), MAX_CATALOG_RENAME_STEM);
  stem = stem.replace(/[. _-]+$/, '').replace(/^[. _-]+/, '');
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)) stem = `_${stem}`;
  return stem;
}

/** `forest cabin`, `Forest Cabin` or `forest-cabin` -> words joined by the separator. */
function joinWords(value: string, separator: string) {
  return value
    .split(/[\s_-]+/)
    .filter(Boolean)
    .join(separator);
}

function pad(value: number) {
  return String(value).padStart(2, '0');
}

function tokenValue(
  token: CatalogRenameToken,
  facts: CatalogRenameFacts,
  separator: string,
  counter: string,
) {
  const created = new Date(facts.createdAt);
  const valid = !Number.isNaN(created.getTime());
  switch (token) {
    case 'name':
      return facts.name;
    case 'date':
      return valid
        ? `${created.getFullYear()}-${pad(created.getMonth() + 1)}-${pad(created.getDate())}`
        : '';
    case 'time':
      return valid
        ? `${pad(created.getHours())}-${pad(created.getMinutes())}-${pad(created.getSeconds())}`
        : '';
    case 'workspace':
      return joinWords(facts.workspace ?? '', separator);
    case 'collection':
      return joinWords(facts.collection ?? '', separator);
    case 'tags':
      return facts.tags
        .slice(0, 3)
        .map((tag) => joinWords(tag, separator))
        .join(separator);
    case 'prompt':
      return promptFileSlug(facts.prompt).replaceAll('-', separator);
    case 'style':
      return styleFileSlug(facts.style).replaceAll('-', separator);
    case 'provider':
      return facts.provider ?? '';
    case 'model':
      return joinWords(facts.model ?? '', separator);
    case 'workflow':
      return joinWords(facts.workflow ?? '', separator);
    case 'size':
      return facts.width && facts.height ? `${facts.width}x${facts.height}` : '';
    case 'aspect':
      return (facts.aspect ?? '').replace(':', 'x');
    case 'counter':
      return counter;
    case 'id':
      return facts.id.replace(/^[a-z]+[-_]/i, '').slice(0, 8);
  }
}

function applyCase(value: string, mode: CatalogRenameCase) {
  if (mode === 'lower') return value.toLocaleLowerCase();
  if (mode === 'title')
    return value.replace(
      /(^|[\s_-])(\p{L})/gu,
      (_, before: string, letter: string) => `${before}${letter.toLocaleUpperCase()}`,
    );
  return value;
}

/**
 * The name for the image at `index` of the list. An empty token drops out with the separator next
 * to it, so `{collection}-{counter}` reads `001` for an image without a collection.
 */
export function renderCatalogRenameTemplate(
  template: CatalogRenameTemplate,
  facts: CatalogRenameFacts,
  index: number,
) {
  const counter = String(template.counterStart + index).padStart(template.counterPad, '0');
  const rendered = template.pattern.replace(TOKEN, (_, token: CatalogRenameToken) =>
    tokenValue(token, facts, template.separator, counter),
  );
  return cleanCatalogFileStem(applyCase(rendered, template.case), template.separator);
}
