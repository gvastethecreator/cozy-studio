import { catalogBatch, trackCatalogProgress } from './catalogBatch';
import { createHash, randomUUID } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import { existsSync, lstatSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { ALREADY_IN_LIBRARY, type CatalogImage } from '../../../packages/shared/src/types';
import { normalizeImageHashtag } from '../../../packages/shared/src/catalogTags';
import { COZY_RECIPE_INSPECT_MAX_BYTES } from '../../../packages/shared/src/cozyRecipe';
import {
  DEFAULT_DUPLICATE_IMPORT_POLICY,
  type DuplicateImportPolicy,
  type EditableStudioSettings,
} from '../../../packages/shared/src/studioSettings';
import type { GenerationProviderId } from '../../../packages/shared/src/generationContracts';
import {
  createDefaultExternalOutputSourceRegistry,
  normalizeExternalOutputSourceRegistry,
  sanitizeRegisterExternalOutputSourceInput,
  type ExternalOutputSourceCandidate,
  type ExternalOutputSourceFile,
  type ExternalOutputSourceRegistry,
  type ImportedExternalOutputAsset,
  type ImportExternalOutputSourceInput,
  type ImportExternalOutputSourceResult,
  type RegisterExternalOutputSourceInput,
} from '../../../packages/shared/src/outputSources';
import { getCatalogImage, restoreCatalogImage } from './catalog';
import { prepareImageDHash } from './catalogDHash';
import { localWildcardIndex } from './catalogWildcards';
import { storageErrorCode } from '../../../packages/shared/src/serverMessages';
import { placeManagedFile } from './managedFile';
import { extractImageMetadata } from './metadataEmbedder';
import { authoringSharp } from './sharpAuthoringAdapter';
import {
  findContentDuplicate,
  hashFileContent,
  hashFileContentSync,
  prepareContentHashes,
  sameFileVersion,
} from './contentIdentity';
import { resolveLibraryPathFromRoot } from './library';
import { isPathInside } from './pathContainment';
import { reserveOutputPath } from './outputDestination';
import { ensureThumbnailVariant as ensureThumbnailVariantDefault } from './libraryAssetVariants';
import type { StudioSettingsStorage } from './studioSettingsStore';
import { isAbsolutePlatformPath } from './platformHome';
import { detectOutputSourceFolders, readImportedImageMetadata } from './outputSourceAdapters';

export const EXTERNAL_OUTPUT_SOURCES_KEY = 'external_output_sources';

export interface DetectExternalOutputSourcesInput {
  libraryDir: string;
  settings: EditableStudioSettings;
  env?: Record<string, string | undefined>;
  pathExists?: (sourcePath: string) => boolean;
}

export interface RegisterExternalOutputSourceDependencies {
  storage: StudioSettingsStorage;
  libraryDir: string;
  input: RegisterExternalOutputSourceInput;
  now?: string;
  pathExists?: (sourcePath: string) => boolean;
}

export interface ListExternalOutputSourceFilesDependencies {
  storage: StudioSettingsStorage;
  sourceId: string;
  limit?: number;
  /** Lists only files not imported yet; imported files do not count toward the limit. */
  onlyNew?: boolean;
  /** Reads the whole folder and lists its latest files, instead of the first ones by name. */
  newestFirst?: boolean;
  database?: Database;
  readDir?: typeof readdirSync;
  statPath?: typeof statSync;
}

export interface ImportExternalOutputSourceFilesDependencies {
  storage: StudioSettingsStorage;
  sourceId: string;
  libraryDir: string;
  input: ImportExternalOutputSourceInput;
  database?: Database;
  registerCatalogImage: (input: {
    filePath: string;
    thumbnailPath?: string | null;
    prompt?: string | null;
    negativePrompt?: string | null;
    mimeType: string;
    width?: number;
    height?: number;
    fileSizeBytes?: number | null;
    workspaceId?: string | null;
    tags?: string[];
    generationConfig?: Record<string, unknown> | null;
    origin: 'imported';
    contentSha256?: string;
    dhash?: string | null;
  }) => CatalogImage;
  ensureThumbnailVariant?: typeof ensureThumbnailVariantDefault;
  makeDir?: typeof mkdirSync;
  statPath?: typeof statSync;
  readDir?: typeof readdirSync;
  now?: string;
  /** Settings `duplicateImports`; the defaults are the user's decisions (link, import, restore). */
  duplicatePolicy?: DuplicateImportPolicy;
}

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

function toStableId(sourcePath: string) {
  const canonicalPath = process.platform === 'win32' ? sourcePath.toLowerCase() : sourcePath;
  return `source-${createHash('sha256').update(canonicalPath).digest('hex').slice(0, 24)}`;
}

function normalizePath(sourcePath: string) {
  return path.resolve(sourcePath);
}

function inferProviderId(sourcePath: string): GenerationProviderId | null {
  const normalized = sourcePath.replace(/\\/g, '/').toLowerCase();
  if (normalized.includes('/.codex/')) return 'codex';
  if (normalized.includes('comfy')) return 'comfy';
  if (normalized.includes('fal')) return 'fal';
  if (normalized.includes('google') || normalized.includes('nano-banana')) return 'google';
  return null;
}

function inferLabel(sourcePath: string, providerId: GenerationProviderId | null) {
  if (providerId === 'codex') return 'Codex generated images';
  if (providerId === 'comfy') return 'Comfy output';
  if (providerId === 'fal') return 'fal.ai output';
  if (providerId === 'google') return 'Google Nano Banana output';
  if (providerId === 'antigravity') return 'Antigravity image output';
  return path.basename(sourcePath) || 'External output source';
}

function safeExists(sourcePath: string, pathExists: (sourcePath: string) => boolean) {
  try {
    return pathExists(sourcePath);
  } catch {
    return false;
  }
}

function defaultPathExists(sourcePath: string) {
  return existsSync(sourcePath) && statSync(sourcePath).isDirectory();
}

function mimeForPath(sourcePath: string) {
  const ext = path.extname(sourcePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'image/png';
}

function findRegisteredSource(storage: StudioSettingsStorage, sourceId: string) {
  return readExternalOutputSourceRegistry(storage).sources.find((source) => source.id === sourceId);
}

function isImageFile(filePath: string) {
  return IMAGE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function toSafeAssetFileName(sourceId: string, relativePath: string, extension: string) {
  const normalizedRelativePath = relativePath.replaceAll('\\', '/');
  const parsed = path.parse(relativePath);
  const stem = parsed.name.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'asset';
  const pathHash = createHash('sha1').update(normalizedRelativePath).digest('hex').slice(0, 8);
  return `${sourceId}-${stem}-${pathHash}${extension}`;
}

function resolveSourceFile(sourceRoot: string, relativePath: string) {
  const resolved = path.resolve(sourceRoot, relativePath);
  return isPathInside(sourceRoot, resolved) ? resolved : null;
}

function splitEnvPaths(value: string | undefined) {
  if (!value) return [];
  return value.split(path.delimiter).flatMap((entry) => {
    const trimmed = entry.trim();
    return trimmed ? [trimmed] : [];
  });
}

function clampLimit(value: number | undefined, fallback: number, max: number) {
  const numeric = Number.isFinite(value) ? Math.floor(value as number) : fallback;
  return Math.min(Math.max(numeric, 1), max);
}

export function readExternalOutputSourceRegistry(
  storage: StudioSettingsStorage,
): ExternalOutputSourceRegistry {
  const raw = storage.getSetting(EXTERNAL_OUTPUT_SOURCES_KEY);
  if (!raw) return createDefaultExternalOutputSourceRegistry();

  try {
    return normalizeExternalOutputSourceRegistry(JSON.parse(raw));
  } catch {
    return createDefaultExternalOutputSourceRegistry();
  }
}

function writeExternalOutputSourceRegistry(
  storage: StudioSettingsStorage,
  registry: ExternalOutputSourceRegistry,
  updatedAt: string,
) {
  storage.setSetting(EXTERNAL_OUTPUT_SOURCES_KEY, JSON.stringify(registry), updatedAt);
}

export function detectExternalOutputSourceCandidates({
  libraryDir,
  settings,
  env = process.env,
  pathExists = defaultPathExists,
}: DetectExternalOutputSourcesInput): ExternalOutputSourceCandidate[] {
  if (!settings.autoDetectOutputSources) return [];

  const homeDir = os.homedir();
  // Tool folders (ComfyUI today) come from their own detectors, so a folder that does not exist
  // is never offered here as a "missing" guess.
  const detectedDirs = detectOutputSourceFolders({ libraryDir, env, homeDir, pathExists });
  const candidatePaths = [
    settings.preferredOutputPath,
    ...splitEnvPaths(env.STUDIO_EXTERNAL_OUTPUT_SOURCES),
    ...detectedDirs,
    path.join(homeDir, '.codex', 'generated_images'),
  ].filter((sourcePath): sourcePath is string => Boolean(sourcePath));

  const libraryPath = normalizePath(libraryDir);
  const seen = new Set<string>();
  const candidates: ExternalOutputSourceCandidate[] = [];

  for (const sourcePath of candidatePaths) {
    if (!isAbsolutePlatformPath(sourcePath)) continue;
    const normalizedPath = normalizePath(sourcePath);
    const id = toStableId(normalizedPath);
    if (seen.has(id)) continue;
    seen.add(id);

    const exists = safeExists(normalizedPath, pathExists);
    const isInsideStudioLibrary = isPathInside(libraryPath, normalizedPath, {
      allowRoot: true,
      eitherView: true,
    });
    const providerId = inferProviderId(normalizedPath);
    candidates.push({
      id,
      label: inferLabel(normalizedPath, providerId),
      path: normalizedPath,
      providerId,
      status: isInsideStudioLibrary ? 'blocked' : exists ? 'detected' : 'missing',
      reason: isInsideStudioLibrary
        ? 'Path is inside the Studio Library; it is already managed storage.'
        : exists
          ? 'Detected as a read-only import candidate. Register before import.'
          : 'Path does not exist yet.',
      exists,
      isInsideStudioLibrary,
    });
  }

  return candidates;
}

export function registerExternalOutputSource({
  storage,
  libraryDir,
  input,
  now = new Date().toISOString(),
  pathExists = defaultPathExists,
}: RegisterExternalOutputSourceDependencies) {
  const sanitized = sanitizeRegisterExternalOutputSourceInput(input);
  if (!sanitized.path) {
    return { ok: false as const, reason: 'path_required' as const };
  }

  if (!isAbsolutePlatformPath(sanitized.path)) {
    return { ok: false as const, reason: 'path_must_be_absolute' as const };
  }
  const normalizedPath = normalizePath(sanitized.path);
  if (
    isPathInside(normalizePath(libraryDir), normalizedPath, { allowRoot: true, eitherView: true })
  ) {
    return { ok: false as const, reason: 'inside_studio_library' as const };
  }
  if (!safeExists(normalizedPath, pathExists)) {
    return { ok: false as const, reason: 'path_not_found' as const };
  }

  const registry = readExternalOutputSourceRegistry(storage);
  const providerId = sanitized.providerId ?? inferProviderId(normalizedPath);
  const existing = registry.sources.find(
    (source) => path.relative(normalizePath(source.path), normalizedPath) === '',
  );
  const id = existing?.id ?? toStableId(normalizedPath);
  const source = {
    id,
    label: sanitized.label ?? existing?.label ?? inferLabel(normalizedPath, providerId),
    path: normalizedPath,
    providerId,
    status: 'registered' as const,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  const sources = [...registry.sources.filter((item) => item.id !== id), source].sort((a, b) =>
    a.label.localeCompare(b.label),
  );
  const nextRegistry = {
    schemaVersion: registry.schemaVersion,
    sources,
  };

  writeExternalOutputSourceRegistry(storage, nextRegistry, now);
  return { ok: true as const, registry: nextRegistry, source };
}

/**
 * Forgets a registered folder. Only the registry changes: the folder, its files, the copies already
 * in the Library and the import records stay, so adding the folder again finds them as imported.
 */
export function removeExternalOutputSource({
  storage,
  sourceId,
  now = new Date().toISOString(),
}: {
  storage: StudioSettingsStorage;
  sourceId: string;
  now?: string;
}) {
  const registry = readExternalOutputSourceRegistry(storage);
  const source = registry.sources.find((item) => item.id === sourceId);
  if (!source) return { ok: false as const, reason: 'source_not_found' as const };
  const sources = registry.sources.filter((item) => item !== source);
  writeExternalOutputSourceRegistry(storage, { ...registry, sources }, now);
  return { ok: true as const, source };
}

async function findImportedFile(
  database: Database | undefined,
  sourceId: string,
  relativePath: string,
  sizeBytes: number,
  sourceFile: string,
  contentSha256?: string,
  modifiedAt?: string | null,
) {
  if (!database) return null;
  // Only hash indexed candidates of matching size. A purged entry no longer counts.
  const row = database
    .query(
      `SELECT i.source_sha256, i.modified_at, i.catalog_image_id, c.content_sha256, c.file_path,
              COALESCE(c.workspace_id, 'default') AS workspace_id, c.is_deleted
       FROM external_import_index i JOIN catalog_images c ON c.id = i.catalog_image_id
       WHERE i.source_id = ? AND i.relative_path = ? AND (i.size_bytes IS NULL OR i.size_bytes = ?)`,
    )
    .get(sourceId, relativePath, sizeBytes) as {
    source_sha256: string | null;
    modified_at: string | null;
    catalog_image_id: string;
    content_sha256: string | null;
    file_path: string;
    workspace_id: string;
    is_deleted: number;
  } | null;
  if (!row) return null;
  // Same size and same modification time as the recorded import: the file is unchanged.
  // Listings then skip re-reading every imported file; a replacement changes its mtime.
  const unchangedOnDisk = Boolean(modifiedAt) && row.modified_at === modifiedAt;
  if (unchangedOnDisk && row.source_sha256 && contentSha256 === undefined) return row;
  const actual = contentSha256 ?? (await hashFileContent(sourceFile));
  if (!actual) return null;
  if (row.source_sha256) return actual === row.source_sha256 ? row : null;
  if (unchangedOnDisk) {
    // An import from before schema 44 whose copy later got embedded metadata: the source
    // file itself is untouched, so its current bytes are the baseline.
    database
      .query(
        `UPDATE external_import_index SET source_sha256 = ?
         WHERE source_id = ? AND relative_path = ? AND catalog_image_id = ? AND source_sha256 IS NULL`,
      )
      .run(actual, sourceId, relativePath, row.catalog_image_id);
    return row;
  }

  // Before schema 44 the linked copy is the only evidence of the original bytes. Never
  // adopt a replacement in the external folder as the baseline for a previous import.
  const original = row.content_sha256 || (await hashFileContent(row.file_path));
  if (actual !== original) return null;
  database
    .query(
      `UPDATE external_import_index SET source_sha256 = ?
       WHERE source_id = ? AND relative_path = ? AND catalog_image_id = ? AND source_sha256 IS NULL`,
    )
    .run(original, sourceId, relativePath, row.catalog_image_id);
  return row;
}

function recordImportedIndex(
  database: Database | undefined,
  entry: {
    sourceId: string;
    relativePath: string;
    sizeBytes: number;
    sourceSha256: string;
    modifiedAt: string | null;
    catalogId: string;
    importedAt: string;
  },
) {
  if (!database) return;
  database
    .query(
      `INSERT OR REPLACE INTO external_import_index
       (source_id, relative_path, size_bytes, source_sha256, modified_at, catalog_image_id, imported_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      entry.sourceId,
      entry.relativePath,
      entry.sizeBytes,
      entry.sourceSha256 || null,
      entry.modifiedAt,
      entry.catalogId,
      entry.importedAt,
    );
}

export async function listExternalOutputSourceFiles({
  storage,
  sourceId,
  limit = 100,
  onlyNew = false,
  newestFirst = false,
  database,
  readDir = readdirSync,
  statPath = statSync,
}: ListExternalOutputSourceFilesDependencies) {
  const source = findRegisteredSource(storage, sourceId);
  if (!source) return { ok: false as const, reason: 'source_not_found' as const };
  const sourcePath = source.path;

  const files: ExternalOutputSourceFile[] = [];
  let skippedNonImageCount = 0;
  let alreadyImportedCount = 0;
  let hasMore = false;
  const scan = trackCatalogProgress('scan');
  let lastYield = performance.now();
  const maxFiles = clampLimit(limit, 100, 2000);

  async function walk(currentPath: string) {
    for (const entry of readDir(currentPath, { withFileTypes: true })) {
      // Settings lists every folder when it opens: a large one lets other requests through.
      if (performance.now() - lastYield >= 32) {
        await new Promise<void>((resolve) => setTimeout(resolve, 1));
        lastYield = performance.now();
      }
      const entryPath = path.join(currentPath, entry.name);
      if (entry.isDirectory()) {
        await walk(entryPath);
        if (hasMore) return;
        continue;
      }
      if (!entry.isFile()) continue;
      if (!isImageFile(entryPath)) {
        skippedNonImageCount += 1;
        continue;
      }
      const stat = statPath(entryPath);
      const relativePath = path.relative(sourcePath, entryPath).replaceAll(path.sep, '/');
      const alreadyImported = await findImportedFile(
        database,
        sourceId,
        relativePath,
        stat.size,
        entryPath,
        undefined,
        stat.mtime ? stat.mtime.toISOString() : null,
      );
      scan.progress.done++;
      if (alreadyImported) {
        alreadyImportedCount += 1;
        // In onlyNew mode imported files do not use up the limit, so new files past them are found.
        if (onlyNew) continue;
      }
      if (!newestFirst && files.length >= maxFiles) {
        hasMore = true;
        return;
      }
      files.push({
        relativePath,
        fileName: entry.name,
        sizeBytes: stat.size,
        modifiedAt: stat.mtime ? stat.mtime.toISOString() : null,
        mimeType: mimeForPath(entryPath),
        ...(alreadyImported ? { alreadyImported: true } : {}),
      });
    }
  }

  try {
    await walk(sourcePath);
  } catch {
    return { ok: false as const, reason: 'source_unavailable' as const };
  } finally {
    scan.close();
  }
  if (newestFirst) {
    files.sort((a, b) => (b.modifiedAt ?? '').localeCompare(a.modifiedAt ?? ''));
    hasMore = files.length > maxFiles;
    files.splice(maxFiles);
  }

  return {
    ok: true as const,
    source,
    files,
    skippedNonImageCount,
    alreadyImportedCount,
    hasMore,
  };
}

/** Resolves one image file inside a registered source; nothing outside the source resolves. */
export function resolveExternalOutputSourceFile({
  storage,
  sourceId,
  relativePath,
  statPath = statSync,
}: {
  storage: StudioSettingsStorage;
  sourceId: string;
  relativePath: string;
  statPath?: typeof statSync;
}) {
  const source = findRegisteredSource(storage, sourceId);
  if (!source) return { ok: false as const, reason: 'source_not_found' as const };
  const filePath = resolveSourceFile(source.path, relativePath.replaceAll('\\', '/'));
  if (!filePath) return { ok: false as const, reason: 'path_outside_source' as const };
  if (!isImageFile(filePath))
    return { ok: false as const, reason: 'unsupported_file_type' as const };
  try {
    const stat = statPath(filePath);
    if (stat.isFile()) return { ok: true as const, filePath };
  } catch {
    /* A missing file reads as not_a_file below. */
  }
  return { ok: false as const, reason: 'not_a_file' as const };
}

// Two requests can overlap while a thumbnail or a dHash is being prepared. Wait before
// checking the index so only one import of the same bytes needs to reserve and copy a file.
const activeImports = new WeakMap<Database, Map<string, Promise<void>>>();

async function acquireImport(database: Database, sha256: string) {
  const importingByHash = activeImports.get(database) ?? new Map<string, Promise<void>>();
  activeImports.set(database, importingByHash);
  const previous = importingByHash.get(sha256);
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  importingByHash.set(sha256, current);
  if (previous) await previous;
  return () => {
    if (importingByHash.get(sha256) === current) importingByHash.delete(sha256);
    release();
  };
}

export async function importExternalOutputSourceFiles({
  storage,
  sourceId,
  libraryDir,
  input,
  database,
  registerCatalogImage,
  ensureThumbnailVariant = ensureThumbnailVariantDefault,
  makeDir = mkdirSync,
  statPath = statSync,
  readDir = readdirSync,
  now = new Date().toISOString(),
  duplicatePolicy = DEFAULT_DUPLICATE_IMPORT_POLICY,
}: ImportExternalOutputSourceFilesDependencies) {
  const source = findRegisteredSource(storage, sourceId);
  if (!source) return { ok: false as const, reason: 'source_not_found' as const };

  let requestedFiles = Array.isArray(input.files) ? input.files : [];
  const onlyNew = input.importAllNew && requestedFiles.length === 0;
  if (onlyNew) {
    const listed = await listExternalOutputSourceFiles({
      storage,
      sourceId,
      limit: 2000,
      onlyNew: true,
      database,
      readDir,
      statPath,
    });
    if (!listed.ok) return listed;
    requestedFiles = listed.files.map((file) => file.relativePath);
  }
  if (requestedFiles.length === 0 && !input.importAllNew) {
    return { ok: false as const, reason: 'files_required' as const };
  }

  const maxFiles = clampLimit(input.limit, Math.max(requestedFiles.length, 1), 500);
  // New files this request left for the next one (a lower bound when the listing hit its cap).
  const remainingCount = input.importAllNew ? Math.max(requestedFiles.length - maxFiles, 0) : 0;
  const destinationDir = resolveLibraryPathFromRoot(libraryDir, 'outputs', 'external', source.id);
  makeDir(destinationDir, { recursive: true });

  const imported: ImportedExternalOutputAsset[] = [];
  const skipped: ImportExternalOutputSourceResult['skipped'] = [];
  let alreadyImportedCount = 0;
  let alreadyInLibraryCount = 0;
  const workspaceId = input.workspaceId || 'default';

  for await (const relativePath of catalogBatch('import', requestedFiles.slice(0, maxFiles))) {
    const normalizedRel = relativePath.replaceAll('\\', '/');
    const sourceFile = resolveSourceFile(source.path, normalizedRel);
    if (!sourceFile) {
      skipped.push({ sourceFile: relativePath, reason: 'path_outside_source' });
      continue;
    }
    if (!isImageFile(sourceFile)) {
      skipped.push({ sourceFile: relativePath, reason: 'unsupported_file_type' });
      continue;
    }

    let releaseImport: (() => void) | undefined;
    try {
      const stat = statPath(sourceFile);
      if (!stat.isFile()) {
        skipped.push({ sourceFile: relativePath, reason: 'not_a_file' });
        continue;
      }

      const before = database ? statPath(sourceFile, { bigint: true }) : null;
      const contentSha256 = database ? await hashFileContent(sourceFile) : '';
      if (database && contentSha256) releaseImport = await acquireImport(database, contentSha256);
      const indexed = await findImportedFile(
        database,
        sourceId,
        normalizedRel,
        stat.size,
        sourceFile,
        contentSha256,
        stat.mtime ? stat.mtime.toISOString() : null,
      );
      // Incremental scans follow the source across workspaces. Explicit selections
      // honor the destination workspace, Trash and the user's copy policy.
      if (
        indexed &&
        (onlyNew ||
          (indexed.workspace_id === workspaceId &&
            !indexed.is_deleted &&
            duplicatePolicy.sameWorkspace === 'link'))
      ) {
        alreadyImportedCount += 1;
        skipped.push({ sourceFile: relativePath, reason: 'already_imported' });
        continue;
      }

      // Content Identity: the duplicate import policy decides what happens to bytes the Library
      // already holds. By default a live entry of the workspace is linked, an archived one comes
      // back from the Trash and one in another workspace is imported with a note.
      if (database && before) {
        await prepareContentHashes(database, [stat.size], { outputsOnly: true });
        const after = statPath(sourceFile, { bigint: true });
        if (!contentSha256 || before.size !== BigInt(stat.size) || !sameFileVersion(before, after))
          throw new Error('The source image changed or could not be read. Try again.');
      }
      const duplicate = contentSha256
        ? findContentDuplicate(database!, {
            sha256: contentSha256,
            workspaceId,
            outputsOnly: true,
          })
        : null;
      const reuse =
        duplicate &&
        (duplicate.kind === 'workspace'
          ? duplicatePolicy.sameWorkspace === 'link'
          : duplicate.kind === 'trash'
            ? duplicatePolicy.trash === 'restore'
            : duplicatePolicy.otherWorkspace === 'skip');
      if (duplicate && reuse) {
        const existing =
          duplicate.kind === 'trash'
            ? restoreCatalogImage(duplicate.id, database)
            : getCatalogImage(duplicate.id, database);
        if (existing) {
          recordImportedIndex(database, {
            sourceId: source.id,
            relativePath: normalizedRel,
            sizeBytes: stat.size,
            sourceSha256: contentSha256,
            modifiedAt: stat.mtime ? stat.mtime.toISOString() : null,
            catalogId: existing.id,
            importedAt: now,
          });
          if (duplicate.kind !== 'trash') {
            alreadyInLibraryCount += 1;
            skipped.push({
              sourceFile: relativePath,
              reason: ALREADY_IN_LIBRARY,
              duplicateOf: existing.id,
              duplicateIn: duplicate.kind,
            });
          } else {
            imported.push({
              sourceFile: relativePath,
              catalogId: existing.id,
              filePath: existing.filePath,
              publicUrl: existing.publicUrl,
              duplicateOf: existing.id,
              duplicateIn: duplicate.kind,
            });
          }
          continue;
        }
      }

      // A valid header alone can still leave a permanently broken tile.
      // Decode before reserving a destination, including for files with no thumbnail.
      const bytes = await readFile(sourceFile);
      let metadata;
      try {
        const decoder = authoringSharp(bytes);
        metadata = await decoder.metadata();
        await decoder.resize(1, 1).raw().toBuffer();
      } catch {
        throw new Error('Could not read the image. Check the file and try again.');
      }
      // Keep the source name for indexing and duplicate checks. Only the copy
      // takes its extension from the decoded format.
      const extension =
        metadata.format === 'jpeg' && path.extname(sourceFile).toLowerCase() === '.jpg'
          ? '.jpg'
          : '.' + metadata.format;
      if (!IMAGE_EXTENSIONS.has(extension)) {
        skipped.push({ sourceFile: relativePath, reason: 'unsupported_file_type' });
        continue;
      }
      const size = metadata.autoOrient;

      // Replacements keep distinct names even when the size did not change.
      // A crash can leave a complete copy between reservation and catalog registration.
      let copied = false;
      const destination = reserveOutputPath(
        destinationDir,
        path.join(destinationDir, toSafeAssetFileName(source.id, normalizedRel, extension)),
        resolveLibraryPathFromRoot(libraryDir, 'state', 'output-reservations'),
        'external-import:' + (contentSha256 || randomUUID()),
        (candidate) => {
          if (
            !database ||
            database.query('SELECT 1 FROM catalog_images WHERE file_path = ?').get(candidate)
          )
            return false;
          if (!existsSync(candidate)) return true;
          const file = lstatSync(candidate);
          if (
            !file.isFile() ||
            file.nlink !== 1 ||
            file.size !== stat.size ||
            hashFileContentSync(candidate) !== contentSha256
          )
            return false;
          copied = true;
          return true;
        },
      );
      if (!copied) placeManagedFile(destination, bytes);
      let thumbnailPath: string | null = null;

      try {
        thumbnailPath = await ensureThumbnailVariant(destination, { libraryDir });
      } catch {
        thumbnailPath = null;
      }

      const importedMeta = readImportedImageMetadata(destination);
      // Share dHash's buffer with the recipe reader. A missing recipe never blocks import.
      const recipe =
        bytes.length <= COZY_RECIPE_INSPECT_MAX_BYTES
          ? extractImageMetadata(bytes, path.extname(destination))
          : null;

      const prompt = importedMeta?.prompt ?? (recipe?.resolvedPrompt || recipe?.prompt || null);
      const negativePrompt = importedMeta?.negativePrompt ?? recipe?.negativePrompt;
      const model = importedMeta?.model ?? recipe?.model;
      const seed = importedMeta?.seed ?? recipe?.seed ?? null;

      // The source is a fact of the import (`importedFrom` on catalog rows), not a tag.
      const tags: string[] = [];
      const subfolder = normalizedRel.includes('/') ? normalizedRel.split('/')[0] : null;
      if (subfolder) {
        try {
          tags.push(normalizeImageHashtag(subfolder));
        } catch {
          /* Ignore folder names that do not sanitize to a tag. */
        }
      }

      const image = registerCatalogImage({
        filePath: destination,
        thumbnailPath,
        prompt: prompt ?? `Imported from ${source.label}: ${normalizedRel}`,
        ...(negativePrompt ? { negativePrompt } : {}),
        ...size,
        mimeType: mimeForPath(destination),
        fileSizeBytes: stat.size,
        workspaceId: input.workspaceId ?? null,
        origin: 'imported',
        ...(contentSha256 && { contentSha256 }),
        dhash: await prepareImageDHash(bytes, database, contentSha256),
        tags,
        generationConfig: {
          ...localWildcardIndex(recipe?.wildcards),
          ...(model ? { executionModel: model } : {}),
          ...(seed !== null ? { seed } : {}),
          importedFromExternalOutputSource: {
            sourceId: source.id,
            sourceLabel: source.label,
            sourcePath: source.path,
            relativePath: normalizedRel,
            importedAt: now,
          },
        },
      });
      recordImportedIndex(database, {
        sourceId: source.id,
        relativePath: normalizedRel,
        sizeBytes: stat.size,
        sourceSha256: contentSha256,
        modifiedAt: stat.mtime ? stat.mtime.toISOString() : null,
        catalogId: image.id,
        importedAt: now,
      });
      imported.push({
        sourceFile: relativePath,
        catalogId: image.id,
        filePath: image.filePath,
        publicUrl: image.publicUrl,
        ...(duplicate && {
          duplicateOf: duplicate.id,
          duplicateIn: duplicate.kind,
          duplicateWorkspaceId: duplicate.workspaceId,
        }),
      });
    } catch (error) {
      skipped.push({
        sourceFile: relativePath,
        reason: storageErrorCode(error) ?? (error instanceof Error ? error.message : String(error)),
      });
    } finally {
      releaseImport?.();
    }
  }

  return {
    ok: true as const,
    result: {
      sourceId: source.id,
      imported,
      skipped,
      ...(alreadyImportedCount > 0 ? { alreadyImportedCount } : {}),
      ...(alreadyInLibraryCount > 0 ? { alreadyInLibraryCount } : {}),
      ...(remainingCount > 0 ? { remainingCount } : {}),
    },
  };
}
