import type { ServerText } from './serverMessages';

import {
  isStyleCollection,
  isStyleCollectionFamily,
  type StyleCollection,
  type StyleCollectionFamily,
} from './styleCollections';
import { isRecord } from './types';
import {
  CODE_EXTENSION_PERMISSIONS,
  areExtensionTranslations,
  isWorkflowRecipeId,
  type ExtensionAsset,
  type CodeExtensionManifest,
  type CodeExtensionPermission,
  type ExtensionTranslations,
} from './extensionApi/manifest';
// Cozy Extensions (ADR 0011): versioned declarative content packages. A style-pack extension holds
// data files and images only, never code. Code extensions (ADR 0016) use `./extensionApi`.

export const EXTENSION_SCHEMA_VERSION = 1 as const;
export const EXTENSION_MANIFEST_FILE = 'extension.json' as const;
export const EXTENSION_KINDS = ['style-pack'] as const;
export const STYLE_PACK_ACCENTS = [
  'sky',
  'rose',
  'cyan',
  'indigo',
  'fuchsia',
  'red',
  'amber',
  'emerald',
  'violet',
  'lime',
  'blue',
  'orange',
  'pink',
  'teal',
  'green',
] as const;

export type StylePackAccent = (typeof STYLE_PACK_ACCENTS)[number];

export type ExtensionKind = (typeof EXTENSION_KINDS)[number];

/** Compiled files of a style-pack extension, relative to its root. */
export interface StylePackExtensionFiles {
  pack: string;
  runtime: string;
  search: string;
  thumbnails: string;
  /** Retired presets kept so old favorites still resolve; only packs that retired presets. */
  archived?: string;
  /** Cover, description and sample cards shown before a pack is opened or installed. */
  preview?: string;
  /** Optional declarative component atlas (e.g. card layouts, finishes and recipes). */
  components?: string;
  /** Optional wildcard lists in the compiled format of ADR 0021 (`schemaVersion: 1`). */
  wildcards?: string;
  /** Optional helpers compiled from the pack's SKILL.md folders (ADR 0021, `schemaVersion: 1`). */
  helpers?: string;
}

export type { ExtensionAsset } from './extensionApi/manifest';

/** What a style-pack extension shows in the catalogue before its files load. */
export interface StylePackSummary {
  /** Style pack id used by preset manifests, such as `fixture_pack_a`. */
  id: string;
  name: string;
  description: string;
  cardTitle?: string;
  cardDescription?: string;
  /** Lowercase words that identify this pack in style search. */
  tags?: string[];
  presetCount: number;
  /** Generic Studio icon key for this pack (never a pack id lookup). */
  icon?: string;
  /** Generic Studio accent color token for this pack. */
  accent?: StylePackAccent;
  /** Optional numeric sort rank in Studio's pack lists. */
  displayOrder?: number;
  /** Optional display title override shown in pack lists (e.g. series prefix). */
  displayTitle?: string;
  /** Optional short display labels keyed by raw source category name. */
  categoryDisplayNames?: Record<string, string>;
  /** Optional category icon keys keyed by normalized category id. */
  categoryIcons?: Record<string, string>;
  /** Extra preset thumbnail key prefixes belonging to this pack's cards. */
  presetThumbnailPrefixes?: string[];
  /** Optional style collection families declared by this pack. */
  collectionFamilies?: StyleCollectionFamily[];
  /** Optional style collections this pack contributes to Studio's explorer. */
  collections?: StyleCollection[];
  /** Optional count of items in `files.components` for UI tab badges before load. */
  componentsCount?: number;
  /** Optional count of lists in `files.wildcards`, for badges before the file loads. */
  wildcardsCount?: number;
  /** Optional count of helpers in `files.helpers`, for badges before the file loads. */
  helpersCount?: number;
  /** Style browser landing data this pack contributes; Studio sums it across installed packs. */
  landing?: StylePackLanding;
  /**
   * Presets copied from other packs, keyed by the copy's preset id. Studio
   * hides a copy while its source pack is installed.
   */
  copiedFrom?: Record<string, StylePresetSource>;
  /**
   * Marks a private project pack, such as the styles of one game. Studio lists it under Projects
   * instead of the style collections and suggests it to workspaces whose name holds this name.
   */
  project?: StylePackProject;
}

export interface StylePackProject {
  name: string;
}

export interface StylePresetSource {
  packId: string;
  presetId: string;
  /** The source preset's category, so style collections can resolve the copy. */
  category?: string;
}

export interface StylePackLandingFolder {
  presetCount: number;
  /** Thumbnail keys, best first. */
  imageKeys: string[];
  /** Copied presets in this count by source pack; Studio drops them while that pack is installed. */
  copiedFromPackCounts?: Record<string, number>;
}

export interface StylePackLanding {
  /** Images for the pack's own landing folder. */
  imageKeys: string[];
  /** This pack's share of each style collection, by collection id. */
  collections: Record<string, StylePackLandingFolder>;
}

export interface ExtensionManifest {
  schemaVersion: typeof EXTENSION_SCHEMA_VERSION;
  /** `publisher.name`, lowercase. Preset global ids are `<id>/<presetId>`. */
  id: string;
  kind: ExtensionKind;
  version: string;
  /** Compatible Studio versions, as a semver range. */
  studio: string;
  title: string;
  files: StylePackExtensionFiles;
  stylePack: StylePackSummary;
  assets: ExtensionAsset[];
}

export type ExtensionManifestParseResult =
  | { ok: true; manifest: ExtensionManifest }
  | { ok: false; issues: string[] };

const EXTENSION_ID_PATTERN = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const STYLE_PACK_FILE_KEYS = ['pack', 'runtime', 'search', 'thumbnails'] as const;

function isSafeRelativePath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.startsWith('/') &&
    !value.includes('\\') &&
    !value.split('/').includes('..')
  );
}

// Shared with the release packer. Change only when older readers cannot parse new entries.
export const OFFICIAL_CODE_INDEX = 'index-api-1.38.json';

/** Optional download layers of an extension; `cards` holds the full-quality style cards. */
export const EXTENSION_LAYERS = ['cards'] as const;
export type ExtensionLayerName = (typeof EXTENSION_LAYERS)[number];

/** A zip release asset that extracts into `<extension root>/<name>/`. */
export interface ExtensionReleaseLayer {
  name: ExtensionLayerName;
  archive: string;
  sha256: string;
  bytes: number;
}

/**
 * Reserved publisher signature over a code extension's sha256 list (ADR 0016 → Trust and signing).
 * Studio accepts and records it but does not enforce it until remote publishing starts.
 */
export interface ExtensionReleaseSignature {
  alg: 'ed25519';
  keyId: string;
  value: string;
}

export interface ExtensionReleaseEntry {
  id: string;
  version: string;
  title: string;
  /** What a code release does, as in its manifest. */
  description?: string;
  /** A code release's translated title and description, as in its manifest. */
  labels?: ExtensionTranslations;
  tag: string;
  archive: string;
  sha256: string;
  bytes: number;
  /** Absent means `style-pack`. */
  kind?: 'style-pack' | 'code';
  signature?: ExtensionReleaseSignature;
  /** Generic Studio icon key shown before install; `comfy` for a ComfyUI launcher. */
  icon?: string;
  /** A starter pack or a first-party workflow offered on a fresh install. */
  default?: boolean;
  /** Offered only to people who already have it, such as a retired pack that still gets updates. */
  unlisted?: boolean;
  /** Preview for the user's review. The verified archive must match before installation. */
  workflowOffer?: { recipeIds: string[]; permissions: CodeExtensionPermission[] };
  layers?: ExtensionReleaseLayer[];
  /** Small zip with the pack's preview.json and the images it names, for browsing before install. */
  preview?: ExtensionReleaseAsset;
}

export interface WorkflowOffer {
  id: string;
  /** Only the official index identifies starters. Installed copies may lack this flag. */
  default?: boolean;
  title: string;
  labels?: ExtensionTranslations;
  version: string;
  publisher: string;
  source: string;
  sha256: string;
  recipeIds: string[];
  permissions: CodeExtensionPermission[];
}

export interface WorkflowOffersResponse {
  state: 'idle' | 'installing' | 'ready' | 'offline' | 'failed';
  available: WorkflowOffer[];
  pendingRecipeIds: string[];
}

/** Frozen recipe ids of the workflows that moved from Studio to extensions: on by default first. */
export const REMOVED_STARTER_RECIPE_IDS = [
  'remaster',
  'character',
  'camera',
  'spritesheet',
  'timeline',
  'visual-perception',
  'relight',
] as const;
export const REMOVED_OPTIONAL_RECIPE_IDS = [
  'sprite-atlas',
  'animation-sequence',
  'character-lab',
  'cinematic',
] as const;

export type WorkflowUpgradeReview =
  | { action: 'dismiss' }
  | { action: 'complete'; recipeIds: string[] };

export interface ExtensionReleaseAsset {
  archive: string;
  sha256: string;
  bytes: number;
}

/** preview.json: what the pack browser shows. Image paths are relative to the preview root. */
export interface StylePackPreview {
  schemaVersion: 1;
  title: string;
  description: string;
  icon?: string;
  tags?: string[];
  presetCount: number;
  categories: { name: string; presetCount: number }[];
  cover: string | null;
  samples: { presetId: string; name: string; image: string }[];
}

const ICON_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const ACCENT_SET = new Set<string>(STYLE_PACK_ACCENTS);

function isOptionalIconName(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === 'string' && ICON_NAME_PATTERN.test(value));
}

function isOptionalStringRecord(value: unknown): value is Record<string, string> | undefined {
  return (
    value === undefined ||
    (isRecord(value) && Object.values(value).every((entry) => typeof entry === 'string'))
  );
}

function isOptionalTagList(value: unknown) {
  return (
    value === undefined ||
    (Array.isArray(value) && value.every((tag) => typeof tag === 'string' && tag.trim() !== ''))
  );
}

export function parseStylePackPreview(value: unknown): StylePackPreview | null {
  if (!isRecord(value) || value.schemaVersion !== 1) return null;
  const { title, description, icon, tags, presetCount, categories, cover, samples } = value;
  if (
    typeof title !== 'string' ||
    typeof description !== 'string' ||
    !isOptionalIconName(icon) ||
    !isOptionalTagList(tags) ||
    typeof presetCount !== 'number' ||
    !Array.isArray(categories) ||
    !categories.every(
      (category) =>
        isRecord(category) &&
        typeof category.name === 'string' &&
        typeof category.presetCount === 'number',
    ) ||
    !(cover === null || isSafeRelativePath(cover)) ||
    !Array.isArray(samples) ||
    !samples.every(
      (sample) =>
        isRecord(sample) &&
        typeof sample.presetId === 'string' &&
        typeof sample.name === 'string' &&
        isSafeRelativePath(sample.image),
    )
  )
    return null;
  return value as unknown as StylePackPreview;
}

function isReleaseAsset(value: unknown) {
  return (
    isRecord(value) &&
    typeof value.archive === 'string' &&
    value.archive.endsWith('.zip') &&
    !value.archive.includes('/') &&
    typeof value.sha256 === 'string' &&
    SHA256_PATTERN.test(value.sha256) &&
    typeof value.bytes === 'number' &&
    Number.isInteger(value.bytes) &&
    value.bytes > 0
  );
}

export interface ExtensionReleaseIndex {
  schemaVersion: typeof EXTENSION_SCHEMA_VERSION;
  extensions: ExtensionReleaseEntry[];
}

export type ExtensionReleaseIndexParseResult =
  | { ok: true; index: ExtensionReleaseIndex }
  | { ok: false; issues: string[] };

export function parseExtensionReleaseIndex(value: unknown): ExtensionReleaseIndexParseResult {
  if (!isRecord(value)) return { ok: false, issues: ['release index must be an object'] };
  if (value.schemaVersion !== EXTENSION_SCHEMA_VERSION)
    return { ok: false, issues: ['unsupported schemaVersion'] };
  if (!Array.isArray(value.extensions))
    return { ok: false, issues: ['extensions must be an array'] };
  const issues: string[] = [];
  value.extensions.forEach((entry, index) => {
    if (
      !isRecord(entry) ||
      typeof entry.id !== 'string' ||
      !EXTENSION_ID_PATTERN.test(entry.id) ||
      typeof entry.version !== 'string' ||
      !SEMVER_PATTERN.test(entry.version) ||
      typeof entry.title !== 'string' ||
      typeof entry.tag !== 'string' ||
      entry.tag === '' ||
      typeof entry.archive !== 'string' ||
      !entry.archive.endsWith('.zip') ||
      entry.archive.includes('/') ||
      typeof entry.sha256 !== 'string' ||
      !SHA256_PATTERN.test(entry.sha256) ||
      typeof entry.bytes !== 'number' ||
      !Number.isInteger(entry.bytes) ||
      entry.bytes <= 0
    )
      issues.push(`extensions[${index}] needs id, version, title, tag, archive, sha256 and bytes`);
    else if (entry.description !== undefined && typeof entry.description !== 'string')
      issues.push(`extensions[${index}].description must be a string`);
    else if (!areExtensionTranslations(entry.labels))
      issues.push(`extensions[${index}].labels.es needs a title and an optional description`);
    else if (!isOptionalIconName(entry.icon))
      issues.push(`extensions[${index}].icon must be a lowercase icon key`);
    else if (entry.default !== undefined && typeof entry.default !== 'boolean')
      issues.push(`extensions[${index}].default must be a boolean`);
    else if (entry.unlisted !== undefined && typeof entry.unlisted !== 'boolean')
      issues.push(`extensions[${index}].unlisted must be a boolean`);
    else if (entry.kind !== undefined && entry.kind !== 'style-pack' && entry.kind !== 'code')
      issues.push(`extensions[${index}].kind must be style-pack or code`);
    else if (
      entry.workflowOffer !== undefined &&
      !(
        entry.kind === 'code' &&
        isRecord(entry.workflowOffer) &&
        Array.isArray(entry.workflowOffer.recipeIds) &&
        entry.workflowOffer.recipeIds.length > 0 &&
        entry.workflowOffer.recipeIds.every(
          (id) => typeof id === 'string' && isWorkflowRecipeId(id),
        ) &&
        Array.isArray(entry.workflowOffer.permissions) &&
        entry.workflowOffer.permissions.includes('workflows.contribute') &&
        entry.workflowOffer.permissions.every((permission) =>
          CODE_EXTENSION_PERMISSIONS.includes(permission),
        )
      )
    )
      issues.push(
        `extensions[${index}].workflowOffer needs a code release with recipe ids and permissions`,
      );
    else if (
      entry.signature !== undefined &&
      !(
        isRecord(entry.signature) &&
        entry.signature.alg === 'ed25519' &&
        typeof entry.signature.keyId === 'string' &&
        typeof entry.signature.value === 'string'
      )
    )
      issues.push(`extensions[${index}].signature needs alg ed25519, keyId and value`);
    else if (entry.preview !== undefined && !isReleaseAsset(entry.preview))
      issues.push(`extensions[${index}].preview needs archive, sha256 and bytes`);
    else if (entry.layers !== undefined) {
      if (!Array.isArray(entry.layers)) issues.push(`extensions[${index}].layers must be an array`);
      else
        entry.layers.forEach((layer, layerIndex) => {
          if (
            !isRecord(layer) ||
            !EXTENSION_LAYERS.includes(layer.name as ExtensionLayerName) ||
            typeof layer.archive !== 'string' ||
            !layer.archive.endsWith('.zip') ||
            layer.archive.includes('/') ||
            typeof layer.sha256 !== 'string' ||
            !SHA256_PATTERN.test(layer.sha256) ||
            typeof layer.bytes !== 'number' ||
            !Number.isInteger(layer.bytes) ||
            layer.bytes <= 0
          )
            issues.push(
              `extensions[${index}].layers[${layerIndex}] needs a known name, archive, sha256 and bytes`,
            );
        });
    }
  });
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, index: value as unknown as ExtensionReleaseIndex };
}

/** Compares two semver strings by their numeric parts; pre-release tags sort before releases. */
export function compareExtensionVersions(a: string, b: string) {
  const [aCore, aPre] = a.split('-', 2);
  const [bCore, bPre] = b.split('-', 2);
  const aParts = aCore.split('.').map(Number);
  const bParts = bCore.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (aParts[i] ?? 0) - (bParts[i] ?? 0);
    if (diff !== 0) return diff;
  }
  if (aPre === bPre) return 0;
  if (aPre === undefined) return 1;
  if (bPre === undefined) return -1;
  return aPre.localeCompare(bPre);
}

/**
 * The Studio API path of a file inside an installed extension. Browsers cache these files, so a page
 * passes the installed version: an updated extension gets a new address and shows at once.
 */
export function extensionFilePath(extensionId: string, relativePath: string, version?: string) {
  const encoded = relativePath.split('/').map(encodeURIComponent).join('/');
  const query = version ? `?v=${encodeURIComponent(version)}` : '';
  return `/api/extensions/${encodeURIComponent(extensionId)}/files/${encoded}${query}`;
}

/**
 * The style-pack extension that serves each pack id (the first source wins, matching the backend
 * listing) and the copied presets each pack hides because their source pack is installed.
 */
export function resolveStylePackExtensions(extensions: readonly ExtensionManifest[]) {
  const byPackId = new Map<string, ExtensionManifest>();
  for (const extension of extensions) {
    if (extension.kind !== 'style-pack' || byPackId.has(extension.stylePack.id)) continue;
    byPackId.set(extension.stylePack.id, extension);
  }
  const hiddenPresetIds = new Map<string, Set<string>>();
  for (const { stylePack } of byPackId.values()) {
    const hidden = Object.entries(stylePack.copiedFrom ?? {})
      .filter(([, source]) => source.packId !== stylePack.id && byPackId.has(source.packId))
      .map(([presetId]) => presetId);
    if (hidden.length > 0) hiddenPresetIds.set(stylePack.id, new Set(hidden));
  }
  return { byPackId, hiddenPresetIds };
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isStylePackLanding(value: unknown): value is StylePackLanding {
  return (
    isRecord(value) &&
    isStringArray(value.imageKeys) &&
    isRecord(value.collections) &&
    Object.values(value.collections).every(
      (folder) =>
        isRecord(folder) &&
        typeof folder.presetCount === 'number' &&
        Number.isInteger(folder.presetCount) &&
        folder.presetCount >= 0 &&
        isStringArray(folder.imageKeys) &&
        (folder.copiedFromPackCounts === undefined ||
          (isRecord(folder.copiedFromPackCounts) &&
            Object.values(folder.copiedFromPackCounts).every(
              (count) => Number.isInteger(count) && (count as number) >= 0,
            ))),
    )
  );
}

export function parseExtensionManifest(value: unknown): ExtensionManifestParseResult {
  if (!isRecord(value)) return { ok: false, issues: ['extension.json must be an object'] };
  const issues: string[] = [];
  const { schemaVersion, id, kind, version, studio, title, files, stylePack, assets = [] } = value;

  if (schemaVersion !== EXTENSION_SCHEMA_VERSION) issues.push('unsupported schemaVersion');
  if (typeof id !== 'string' || !EXTENSION_ID_PATTERN.test(id))
    issues.push('id must be a lowercase publisher.name');
  if (!EXTENSION_KINDS.includes(kind as ExtensionKind)) issues.push('unknown kind');
  if (typeof version !== 'string' || !SEMVER_PATTERN.test(version))
    issues.push('version must be semver');
  if (typeof studio !== 'string' || studio.trim() === '') issues.push('studio range is required');
  if (typeof title !== 'string' || title.trim() === '') issues.push('title is required');

  if (!isRecord(files)) issues.push('files must be an object');
  else
    for (const key of STYLE_PACK_FILE_KEYS)
      if (!isSafeRelativePath(files[key])) issues.push(`files.${key} must be a relative path`);
  if (isRecord(files) && files.archived !== undefined && !isSafeRelativePath(files.archived))
    issues.push('files.archived must be a relative path');
  if (isRecord(files) && files.preview !== undefined && !isSafeRelativePath(files.preview))
    issues.push('files.preview must be a relative path');
  if (isRecord(files) && files.components !== undefined && !isSafeRelativePath(files.components))
    issues.push('files.components must be a relative path');
  if (isRecord(files) && files.wildcards !== undefined && !isSafeRelativePath(files.wildcards))
    issues.push('files.wildcards must be a relative path');
  if (isRecord(files) && files.helpers !== undefined && !isSafeRelativePath(files.helpers))
    issues.push('files.helpers must be a relative path');

  if (
    !isRecord(stylePack) ||
    typeof stylePack.id !== 'string' ||
    stylePack.id === '' ||
    typeof stylePack.name !== 'string' ||
    typeof stylePack.description !== 'string' ||
    typeof stylePack.presetCount !== 'number' ||
    !Number.isInteger(stylePack.presetCount) ||
    stylePack.presetCount < 0
  )
    issues.push('stylePack needs id, name, description and presetCount');
  else if (!isOptionalTagList(stylePack.tags))
    issues.push('stylePack.tags must be a list of words');
  else if (!isOptionalIconName(stylePack.icon))
    issues.push('stylePack.icon must be a lowercase icon key');
  else if (
    stylePack.accent !== undefined &&
    (typeof stylePack.accent !== 'string' || !ACCENT_SET.has(stylePack.accent))
  )
    issues.push('stylePack.accent must be a known accent color');
  else if (
    stylePack.displayOrder !== undefined &&
    (typeof stylePack.displayOrder !== 'number' || !Number.isFinite(stylePack.displayOrder))
  )
    issues.push('stylePack.displayOrder must be a finite number');
  else if (stylePack.displayTitle !== undefined && typeof stylePack.displayTitle !== 'string')
    issues.push('stylePack.displayTitle must be a string');
  else if (!isOptionalStringRecord(stylePack.categoryDisplayNames))
    issues.push('stylePack.categoryDisplayNames must map category names to strings');
  else if (!isOptionalStringRecord(stylePack.categoryIcons))
    issues.push('stylePack.categoryIcons must map category ids to icon keys');
  else if (
    stylePack.presetThumbnailPrefixes !== undefined &&
    !isStringArray(stylePack.presetThumbnailPrefixes)
  )
    issues.push('stylePack.presetThumbnailPrefixes must be a list of prefixes');
  else if (
    stylePack.collectionFamilies !== undefined &&
    (!Array.isArray(stylePack.collectionFamilies) ||
      !stylePack.collectionFamilies.every(isStyleCollectionFamily))
  )
    issues.push('stylePack.collectionFamilies must be valid collection families');
  else if (
    stylePack.collections !== undefined &&
    (!Array.isArray(stylePack.collections) || !stylePack.collections.every(isStyleCollection))
  )
    issues.push('stylePack.collections must be valid style collections');
  else if (
    stylePack.componentsCount !== undefined &&
    (typeof stylePack.componentsCount !== 'number' ||
      !Number.isInteger(stylePack.componentsCount) ||
      stylePack.componentsCount < 0)
  )
    issues.push('stylePack.componentsCount must be a non-negative integer');
  else if (
    stylePack.wildcardsCount !== undefined &&
    (typeof stylePack.wildcardsCount !== 'number' ||
      !Number.isInteger(stylePack.wildcardsCount) ||
      stylePack.wildcardsCount < 0)
  )
    issues.push('stylePack.wildcardsCount must be a non-negative integer');
  else if (
    stylePack.helpersCount !== undefined &&
    (typeof stylePack.helpersCount !== 'number' ||
      !Number.isInteger(stylePack.helpersCount) ||
      stylePack.helpersCount < 0)
  )
    issues.push('stylePack.helpersCount must be a non-negative integer');
  else if (stylePack.landing !== undefined && !isStylePackLanding(stylePack.landing))
    issues.push('stylePack.landing needs imageKeys and collections');
  else if (
    stylePack.copiedFrom !== undefined &&
    !(
      isRecord(stylePack.copiedFrom) &&
      Object.values(stylePack.copiedFrom).every(
        (source) =>
          isRecord(source) &&
          typeof source.packId === 'string' &&
          typeof source.presetId === 'string' &&
          (source.category === undefined || typeof source.category === 'string'),
      )
    )
  )
    issues.push('stylePack.copiedFrom maps preset ids to a source packId and presetId');
  else if (
    stylePack.project !== undefined &&
    !(
      isRecord(stylePack.project) &&
      typeof stylePack.project.name === 'string' &&
      stylePack.project.name.trim() !== ''
    )
  )
    issues.push('stylePack.project needs a name');

  if (!Array.isArray(assets)) issues.push('assets must be an array');
  else
    assets.forEach((asset, index) => {
      if (
        !isRecord(asset) ||
        typeof asset.name !== 'string' ||
        typeof asset.optional !== 'boolean' ||
        typeof asset.sha256 !== 'string' ||
        !SHA256_PATTERN.test(asset.sha256) ||
        typeof asset.bytes !== 'number' ||
        !Number.isInteger(asset.bytes) ||
        asset.bytes < 0
      )
        issues.push(`assets[${index}] needs name, optional, sha256 and bytes`);
    });

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, manifest: value as unknown as ExtensionManifest };
}

/* Response contracts of the `/api/extensions` routes. */

/** A folder that looked like an extension but failed validation. */
export interface InvalidExtensionFolder {
  folder: string;
  issues: string[];
}

/** Where an installed extension comes from: downloaded from a source, or read from a local folder. */
export interface ExtensionOrigin {
  from: 'download' | 'local';
  folder: string;
}

export interface InstalledExtensionsResponse {
  extensions: ExtensionManifest[];
  /** Optional layers on disk per extension id, such as `cards`. */
  installedLayers: Record<string, string[]>;
  origins: Record<string, ExtensionOrigin>;
  invalid: InvalidExtensionFolder[];
}

export interface AvailableExtension extends ExtensionReleaseEntry {
  installedVersion: string | null;
  installedLayers: string[];
  installedFrom: ExtensionOrigin['from'] | null;
  updateAvailable: boolean;
}

export interface AvailableExtensionSource {
  id: string;
  repo: string;
  /** What the panel shows: the GitHub repository, or the private hub's host. */
  label: string;
  extensions: AvailableExtension[];
  error: string | null;
  errorText?: ServerText;
}

/** Extensions published by each remote source, with their installed state. */
export interface AvailableExtensionsResponse {
  tokenConfigured: boolean;
  sources: AvailableExtensionSource[];
}

export interface ExtensionInstallResponse {
  /** A style-pack manifest, or a code extension manifest (ADR 0016). */
  extension: ExtensionManifest | CodeExtensionManifest;
  installedLayers: string[];
}

export type DefaultStylePackState =
  | { state: 'idle' | 'installing' | 'installed' | 'skipped' }
  | { state: 'unavailable' | 'failed'; error: string };

export interface StylePackPreviewResponse {
  preview: StylePackPreview;
  /** API path prefix for the preview's relative image paths. */
  imageBase: string;
}

/** The private hub unlocked in this Studio; the password never comes back. */
export interface ExtensionHubState {
  configured: boolean;
  url: string | null;
}

export interface ExtensionHubUnlockResponse {
  configured: true;
  url: string;
  packs: number;
}
