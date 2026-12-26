export const ORGANIZE_HISTORY_LIMIT = 100;
import { serverText, withServerText } from './serverMessages';
import {
  MAX_CATALOG_TAGS,
  normalizeImageHashtag,
  parseCatalogSearch,
  validateCatalogTags,
} from './catalogTags';
import { isCatalogColorName, type CatalogColorName } from './catalogColors';
import { isRecord } from './types';

export const MAX_CATALOG_COLLECTION_NAME = 80;
export const MAX_CATALOG_COLLECTION_IMAGES = 2000;
const emojiSegmenter = new Intl.Segmenter();

export interface CatalogCollection {
  id: string;
  workspaceId: string;
  name: string;
  kind: 'manual' | 'smart';
  rule?: CatalogSmartRule | null;
  emoji?: string | null;
  lastUsedAt?: string | null;
  imageCount: number;
  /** Smart Collections with a color rule: images whose colors Studio still has to read. */
  colorPending?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogCollectionPatch {
  rule?: CatalogSmartRule;
  name?: string;
  emoji?: string | null;
  addImageIds?: string[];
  removeImageIds?: string[];
}

export interface CatalogSmartRule {
  q?: string;
  favorite?: boolean;
  unorganized?: boolean;
  providerId?: string;
  recipeId?: string;
  stylePresetId?: string;
  withinDays?: number;
  createdFrom?: string;
  createdTo?: string;
  /** Images whose palette has this color (Studio reads palettes on this computer). */
  color?: CatalogColorName;
}

export interface CatalogTrashWorkspaceFacet {
  workspaceId: string;
  name: string | null;
  count: number;
  totalFileSizeBytes: number;
}

export interface CatalogTrashSummaryFacet {
  totalCount: number;
  totalFileSizeBytes: number;
  workspaces: CatalogTrashWorkspaceFacet[];
}

export interface CatalogFacets {
  providers: { id: string; count: number }[];
  recipes: { id: string; count: number }[];
  styles: { presetId: string; name: string; count: number }[];
  trash?: CatalogTrashSummaryFacet;
}

const SMART_RULE_KEYS = new Set([
  'q',
  'favorite',
  'unorganized',
  'providerId',
  'recipeId',
  'stylePresetId',
  'withinDays',
  'createdFrom',
  'createdTo',
  'color',
]);

/** The complete saved-filter grammar, shared by HTTP, MCP and archive import. */
export function parseCatalogSmartRule(value: unknown): CatalogSmartRule {
  if (!isRecord(value) || Object.keys(value).some((key) => !SMART_RULE_KEYS.has(key))) {
    throw withServerText(
      new Error('Smart collection rules must contain only supported filter fields.'),
      serverText('library.fields'),
    );
  }
  const rule: CatalogSmartRule = {};
  for (const key of ['q', 'providerId', 'recipeId', 'stylePresetId'] as const) {
    if (!(key in value)) continue;
    const item = value[key];
    if (
      typeof item !== 'string' ||
      !item.trim() ||
      item.length > (key === 'q' ? 2000 : 200) ||
      /[\u0000-\u001f\u007f]/u.test(item)
    ) {
      throw new Error(`Invalid smart collection ${key}.`);
    }
    rule[key] = item.trim();
  }
  if (rule.q && parseCatalogSearch(rule.q).tags.length > MAX_CATALOG_TAGS) {
    throw new Error(`Use up to ${MAX_CATALOG_TAGS} tags in a smart collection rule.`);
  }
  for (const key of ['favorite', 'unorganized'] as const) {
    if (!(key in value)) continue;
    if (typeof value[key] !== 'boolean') throw new Error(`Invalid smart collection ${key}.`);
    rule[key] = value[key];
  }
  if ('color' in value) {
    if (!isCatalogColorName(value.color))
      throw withServerText(
        new Error('Invalid smart collection color.'),
        serverText('library.smartColor'),
      );
    rule.color = value.color;
  }
  if ('withinDays' in value) {
    if (
      typeof value.withinDays !== 'number' ||
      !Number.isInteger(value.withinDays) ||
      value.withinDays < 1 ||
      value.withinDays > 3650
    ) {
      throw withServerText(
        new Error('Use a rolling window of 1 to 3650 days.'),
        serverText('library.days'),
      );
    }
    rule.withinDays = value.withinDays;
  }
  for (const key of ['createdFrom', 'createdTo'] as const) {
    if (!(key in value)) continue;
    const item = value[key];
    if (
      typeof item !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(item) ||
      !Number.isFinite(Date.parse(item)) ||
      new Date(`${item.slice(0, 10)}T00:00:00.000Z`).toISOString().slice(0, 10) !==
        item.slice(0, 10)
    ) {
      throw withServerText(
        new Error('Use an ISO timestamp with a timezone for smart collection dates.'),
        serverText('library.date'),
      );
    }
    rule[key] = new Date(item).toISOString();
  }
  if (rule.createdFrom && rule.createdTo && rule.createdFrom >= rule.createdTo) {
    throw withServerText(
      new Error('The end date must be after the start date.'),
      serverText('library.range'),
    );
  }
  if (!Object.keys(rule).length) {
    throw withServerText(
      new Error('Choose at least one smart collection filter.'),
      serverText('library.filter'),
    );
  }
  return rule;
}

export function validateCollectionEmoji(value: unknown): string | null {
  if (value === null || value === '') return null;
  if (
    typeof value !== 'string' ||
    value.length > 32 ||
    [...emojiSegmenter.segment(value)].length !== 1 ||
    !/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(value)
  ) {
    throw withServerText(new Error('Choose one emoji.'), serverText('library.emoji'));
  }
  return value;
}

export interface CatalogCollectionSelection extends CatalogCollection {
  selectedImageCount: number;
  /** Selected images whose file is in this collection's folder; only with collection folders on. */
  folderImageCount?: number;
}

export function validateCatalogCollectionWorkspaceId(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Workspace id is required.');
  const workspaceId = value.trim();
  if (!workspaceId || workspaceId.length > 128 || /[\u0000-\u001f\u007f]/u.test(workspaceId)) {
    throw new Error('Workspace id is required.');
  }
  return workspaceId;
}

export function validateCatalogCollectionName(value: unknown): string {
  if (typeof value !== 'string')
    throw withServerText(new Error('Collection name is required.'), serverText('library.name'));
  const name = value.trim().replace(/\s+/gu, ' ').normalize('NFC');
  if (!name || name.length > MAX_CATALOG_COLLECTION_NAME) {
    throw withServerText(
      new Error(`Use a collection name of up to ${MAX_CATALOG_COLLECTION_NAME} characters.`),
      serverText('library.length', { max: MAX_CATALOG_COLLECTION_NAME }),
    );
  }
  if (/[\u0000-\u001f\u007f]/u.test(name)) {
    throw withServerText(
      new Error('Collection name cannot include control characters.'),
      serverText('library.control'),
    );
  }
  return name;
}

/** A name for a new or renamed collection must not be the id of one. */
export function refuseCatalogCollectionIdAsName(name: string): void {
  if (/^collection-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(name.trim())) {
    throw new Error("That is a collection id. Send the collection's name.");
  }
}

/** Tags and a collection that Studio applies to each Catalog Entry of a generation as it is saved. */
export interface LibraryOrganization {
  tags: string[];
  collection: string | null;
}

/** Throws on invalid input. Returns null when nothing is requested. */
export function parseLibraryOrganization(value: unknown): LibraryOrganization | null {
  if (value == null) return null;
  if (!isRecord(value)) throw new Error('Library organization must be an object.');
  const tags = [...new Set(validateCatalogTags(value.tags ?? []).map(normalizeImageHashtag))];
  const collection =
    value.collection == null ? null : validateCatalogCollectionName(value.collection);
  if (collection) refuseCatalogCollectionIdAsName(collection);
  return tags.length || collection ? { tags, collection } : null;
}

export function validateCatalogCollectionImageIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_CATALOG_COLLECTION_IMAGES) {
    throw withServerText(
      new Error(`Choose 1 to ${MAX_CATALOG_COLLECTION_IMAGES} images.`),
      serverText('library.images', { max: MAX_CATALOG_COLLECTION_IMAGES }),
    );
  }
  if (
    value.some(
      (id) =>
        typeof id !== 'string' ||
        !id.trim() ||
        id.length > 200 ||
        /[\u0000-\u001f\u007f]/u.test(id),
    )
  ) {
    throw new Error('Image ids must be non-empty text.');
  }
  return [...new Set(value.map((id) => id.trim()))];
}

/** One organize call: the same tag and collection changes for every image, all or nothing. */
export interface CatalogOrganizeInput {
  source: 'ui' | 'agent';
  workspaceId: string;
  imageIds: string[];
  addTags?: string[];
  removeTags?: string[];
  /** Created when the workspace has no collection of that name. */
  addToCollection?: string;
  removeFromCollection?: string;
}

/** At most this many images move to another workspace in one call. */
export const MAX_CATALOG_MOVE_IMAGES = 100;

/** One move call: every image goes to workspaceId, one image at a time. */
export interface CatalogMoveReference {
  id: string;
  operationId: string;
}

export interface CatalogMoveUndoResult {
  restored: string[];
  skipped: {
    id: string;
    reason: 'changed' | 'new_collections' | 'missing_workspace' | 'file_error';
  }[];
  missingCollections: string[];
  renamedCollections: { from: string; to: string }[];
}

export interface CatalogMoveInput {
  workspaceId: string;
  imageIds: string[];
}

/**
 * The outcome per image. A failed image did not move: its catalog row and its file stay where they
 * were, so retryImageIds can be sent again as they are.
 */
export interface CatalogMoveResult {
  workspaceId: string;
  /** fromWorkspaceId is the workspace each image left, so an Undo can send it back. */
  moved: (CatalogMoveReference & { filePath: string; fromWorkspaceId: string })[];
  skipped: { id: string; reason: 'already_in_workspace' | 'archived' | 'not_found' }[];
  failed: { id: string; error: string }[];
  retryImageIds: string[];
}

/** Throws on invalid input or more than MAX_CATALOG_MOVE_IMAGES images. */
export function parseCatalogMoveInput(value: unknown): CatalogMoveInput {
  if (
    !isRecord(value) ||
    Object.keys(value).some((key) => !['workspaceId', 'imageIds'].includes(key))
  )
    throw new Error('Send an object with only workspaceId, imageIds.');
  if (Array.isArray(value.imageIds) && value.imageIds.length > MAX_CATALOG_MOVE_IMAGES)
    throw withServerText(
      new Error(`Move 1 to ${MAX_CATALOG_MOVE_IMAGES} images per call.`),
      serverText('library.moves', { max: MAX_CATALOG_MOVE_IMAGES }),
    );
  return {
    workspaceId: validateCatalogCollectionWorkspaceId(value.workspaceId),
    imageIds: validateCatalogCollectionImageIds(value.imageIds),
  };
}

export type CatalogSuggestionKind = 'start' | 'style' | 'workflow' | 'word' | 'fileName' | 'visual';

/** Metadata-only proposals for the newest images of one workspace that are in no collection. */
export interface CatalogOrganizeSuggestion {
  total: number;
  scanned: number;
  ungrouped: number;
  /** Prompt-start groups found but not shown; they come up after the shown ones are applied. */
  moreGroups: number;
  /** References of the workspace in no collection; the dialog offers them when above zero. */
  references: number;
  /** Imported references only: whether groups by look need the similarity index, and how far it is. */
  visual?: { state: 'off' | 'indexing' | 'ready' | 'unavailable'; pending: number; left: number };
  groups: {
    /** English text for agents; the dialog builds its own line from `kind` and `detail`. */
    reason: string;
    kind: CatalogSuggestionKind;
    detail: string;
    collection: string;
    tags: string[];
    imageIds: string[];
    previewUrls: string[];
  }[];
}

/** The ids each change touched; images that already had a tag or membership are not listed. */
export interface CatalogOrganizeResult {
  operationId: string | null;
  workspaceId: string;
  imageCount: number;
  tags: { added: Record<string, string[]>; removed: Record<string, string[]> };
  collection: {
    id: string;
    name: string;
    created: boolean;
    imageCount: number;
    addedImageIds: string[];
  } | null;
  removedFrom: { id: string; name: string; removedImageIds: string[] } | null;
}

export interface CatalogOrganizeUndoResult extends CatalogOrganizeResult {
  operationId: string;
  alreadyUndone: boolean;
  skippedImageIds: string[];
}

export interface CatalogOrganizeHistoryEntry {
  operationId: string;
  source: CatalogOrganizeInput['source'];
  createdAt: string;
  undoneAt: string | null;
  counts: {
    tagsAdded: Record<string, number>;
    tagsRemoved: Record<string, number>;
    collection: { name: string; added: number } | null;
    removedFrom: { name: string; removed: number } | null;
  };
}

export class CatalogOrganizeConflict extends Error {
  constructor(readonly operationId: string) {
    super(
      `Undo the newer change ${operationId} first. Open Recent changes in Tags or Collections.`,
    );
  }
}

/** A rejected organize call. It changed nothing; `imageIds` names the images at fault. */
export class CatalogOrganizeError extends Error {
  constructor(
    message: string,
    readonly imageIds?: string[],
  ) {
    super(message);
  }
}

const ORGANIZE_KEYS = [
  'source',
  'workspaceId',
  'imageIds',
  'addTags',
  'removeTags',
  'addToCollection',
  'removeFromCollection',
];

/** A tag name as Studio stores it, so #Pick and pick are one name. */
function storedTagName(name: string) {
  try {
    return normalizeImageHashtag(name).toLowerCase();
  } catch {
    return name.toLowerCase();
  }
}

/** Throws on invalid input, on a call with no change and on one that adds and removes one name. */
export function parseCatalogOrganizeInput(value: unknown): CatalogOrganizeInput {
  if (!isRecord(value) || Object.keys(value).some((key) => !ORGANIZE_KEYS.includes(key))) {
    throw new Error(`Send an object with only ${ORGANIZE_KEYS.join(', ')}.`);
  }
  const tags = (list: unknown) => {
    const names = list === undefined ? [] : validateCatalogTags(list);
    return names.length ? names : undefined;
  };
  const collection = (name: unknown) =>
    name === undefined ? undefined : validateCatalogCollectionName(name);
  const input: CatalogOrganizeInput = {
    source: value.source as CatalogOrganizeInput['source'],
    workspaceId: validateCatalogCollectionWorkspaceId(value.workspaceId),
    imageIds: validateCatalogCollectionImageIds(value.imageIds),
    addTags: tags(value.addTags),
    removeTags: tags(value.removeTags),
    addToCollection: collection(value.addToCollection),
    removeFromCollection: collection(value.removeFromCollection),
  };
  if (input.source !== 'ui' && input.source !== 'agent')
    throw new Error('Source must be ui or agent.');
  if (!input.addTags && !input.removeTags && !input.addToCollection && !input.removeFromCollection)
    throw new Error('Set addTags, removeTags, addToCollection or removeFromCollection.');
  const removed = new Set(input.removeTags?.map(storedTagName));
  if (
    input.addTags?.some((name) => removed.has(storedTagName(name))) ||
    (input.addToCollection &&
      input.addToCollection.toLowerCase() === input.removeFromCollection?.toLowerCase())
  )
    throw withServerText(
      new Error('Do not add and remove the same tag or collection.'),
      serverText('library.overlap'),
    );
  return input;
}
