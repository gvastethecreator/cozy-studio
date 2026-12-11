import { createHash, randomUUID } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ALREADY_IN_LIBRARY, type CatalogImage } from '../../../packages/shared/src/types';
import { normalizeImageHashtag } from '../../../packages/shared/src/catalogTags';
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
import { findContentDuplicate, hashFileContentSync } from './contentIdentity';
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
    fileSizeBytes?: number | null;
    workspaceId?: string | null;
    tags?: string[];
    generationConfig?: Record<string, unknown> | null;
    origin: 'imported';
    contentSha256?: string;
  }) => CatalogImage;
  copyFile?: typeof copyFileSync;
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

function toSafeAssetFileName(sourceId: string, relativePath: string) {
  const normalizedRelativePath = relativePath.replaceAll('\\', '/');
  const parsed = path.parse(relativePath);
  const stem = parsed.name.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'asset';
  const pathHash = createHash('sha1').update(normalizedRelativePath).digest('hex').slice(0, 8);
  return `${sourceId}-${stem}-${pathHash}${parsed.ext.toLowerCase()}`;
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

function readImportedIndex(
  database: Database | undefined,
  sourceId: string,
): Map<string, number | null> {
  if (!database) return new Map();
  try {
    const rows = database
      .query(
        // A purged catalog entry no longer counts as imported, so the file can come back.
        `SELECT i.relative_path, i.size_bytes FROM external_import_index i
         JOIN catalog_images c ON c.id = i.catalog_image_id
         WHERE i.source_id = ?`,
      )
      .all(sourceId) as { relative_path: string; size_bytes: number | null }[];
    return new Map(rows.map((row) => [row.relative_path, row.size_bytes]));
  } catch {
    return new Map();
  }
}

function recordImportedIndex(
  database: Database | undefined,
  entry: {
    sourceId: string;
    relativePath: string;
    sizeBytes: number;
    modifiedAt: string | null;
    catalogId: string;
    importedAt: string;
  },
) {
  if (!database) return;
  try {
    database
      .query(
        `INSERT OR REPLACE INTO external_import_index
         (source_id, relative_path, size_bytes, modified_at, catalog_image_id, imported_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.sourceId,
        entry.relativePath,
        entry.sizeBytes,
        entry.modifiedAt,
        entry.catalogId,
        entry.importedAt,
      );
  } catch {
    /* Non-fatal if older isolated test harness has no external_import_index table. */
  }
}

export function listExternalOutputSourceFiles({
  storage,
  sourceId,
  limit = 100,
  onlyNew = false,
  database,
  readDir = readdirSync,
  statPath = statSync,
}: ListExternalOutputSourceFilesDependencies) {
  const source = findRegisteredSource(storage, sourceId);
  if (!source) return { ok: false as const, reason: 'source_not_found' as const };
  const sourcePath = source.path;
  const importedIndex = readImportedIndex(database, sourceId);

  const files: ExternalOutputSourceFile[] = [];
  let skippedNonImageCount = 0;
  let alreadyImportedCount = 0;
  const maxFiles = clampLimit(limit, 100, 2000);

  function walk(currentPath: string) {
    if (files.length >= maxFiles) return;
    for (const entry of readDir(currentPath, { withFileTypes: true })) {
      const entryPath = path.join(currentPath, entry.name);
      if (entry.isDirectory()) {
        walk(entryPath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!isImageFile(entryPath)) {
        skippedNonImageCount += 1;
        continue;
      }
      const stat = statPath(entryPath);
      const relativePath = path.relative(sourcePath, entryPath).replaceAll(path.sep, '/');
      const indexedSize = importedIndex.get(relativePath);
      const alreadyImported =
        importedIndex.has(relativePath) && (indexedSize === null || indexedSize === stat.size);
      if (alreadyImported) {
        alreadyImportedCount += 1;
        // In onlyNew mode imported files do not use up the limit, so new files past them are found.
        if (onlyNew) continue;
      }
      files.push({
        relativePath,
        fileName: entry.name,
        sizeBytes: stat.size,
        modifiedAt: stat.mtime ? stat.mtime.toISOString() : null,
        mimeType: mimeForPath(entryPath),
        ...(alreadyImported ? { alreadyImported: true } : {}),
      });
      if (files.length >= maxFiles) return;
    }
  }

  try {
    walk(sourcePath);
  } catch {
    return { ok: false as const, reason: 'source_unavailable' as const };
  }

  return {
    ok: true as const,
    source,
    files,
    skippedNonImageCount,
    alreadyImportedCount,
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

export async function importExternalOutputSourceFiles({
  storage,
  sourceId,
  libraryDir,
  input,
  database,
  registerCatalogImage,
  copyFile = copyFileSync,
  ensureThumbnailVariant = ensureThumbnailVariantDefault,
  makeDir = mkdirSync,
  statPath = statSync,
  readDir = readdirSync,
  now = new Date().toISOString(),
  duplicatePolicy = DEFAULT_DUPLICATE_IMPORT_POLICY,
}: ImportExternalOutputSourceFilesDependencies) {
  const source = findRegisteredSource(storage, sourceId);
  if (!source) return { ok: false as const, reason: 'source_not_found' as const };

  const importedIndex = readImportedIndex(database, sourceId);
  let requestedFiles = Array.isArray(input.files) ? input.files : [];
  if (input.importAllNew && requestedFiles.length === 0) {
    const listed = listExternalOutputSourceFiles({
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

  for (const relativePath of requestedFiles.slice(0, maxFiles)) {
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

    try {
      const stat = statPath(sourceFile);
      if (!stat.isFile()) {
        skipped.push({ sourceFile: relativePath, reason: 'not_a_file' });
        continue;
      }

      const indexedSize = importedIndex.get(normalizedRel);
      if (importedIndex.has(normalizedRel) && (indexedSize === null || indexedSize === stat.size)) {
        alreadyImportedCount += 1;
        skipped.push({ sourceFile: relativePath, reason: 'already_imported' });
        continue;
      }

      // Content Identity: the duplicate import policy decides what happens to bytes the Library
      // already holds. By default a live entry of the workspace is linked, an archived one comes
      // back from the Trash and one in another workspace is imported with a note.
      const contentSha256 = database ? hashFileContentSync(sourceFile) : '';
      const duplicate = contentSha256
        ? findContentDuplicate(database!, {
            sha256: contentSha256,
            fileSizeBytes: stat.size,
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
            modifiedAt: stat.mtime ? stat.mtime.toISOString() : null,
            catalogId: existing.id,
            importedAt: now,
          });
          importedIndex.set(normalizedRel, stat.size);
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

      // First import copies cleanly into managed Library storage; re-imports of edited size keep distinct names.
      const destination = reserveOutputPath(
        destinationDir,
        path.join(destinationDir, toSafeAssetFileName(source.id, normalizedRel)),
        resolveLibraryPathFromRoot(libraryDir, 'state', 'output-reservations'),
        `external-import:${randomUUID()}`,
      );
      copyFile(sourceFile, destination, constants.COPYFILE_EXCL);
      let thumbnailPath: string | null = null;

      try {
        thumbnailPath = await ensureThumbnailVariant(destination, { libraryDir });
      } catch {
        thumbnailPath = null;
      }

      const importedMeta = readImportedImageMetadata(destination);

      const tags = ['external-output-source', source.providerId ?? 'unknown-provider', source.id];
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
        prompt: importedMeta?.prompt ?? `Imported from ${source.label}: ${normalizedRel}`,
        ...(importedMeta?.negativePrompt ? { negativePrompt: importedMeta.negativePrompt } : {}),
        mimeType: mimeForPath(destination),
        fileSizeBytes: stat.size,
        workspaceId: input.workspaceId ?? null,
        origin: 'imported',
        ...(contentSha256 && { contentSha256 }),
        tags,
        generationConfig: {
          ...(importedMeta?.model ? { executionModel: importedMeta.model } : {}),
          ...(importedMeta?.seed !== null && importedMeta?.seed !== undefined
            ? { seed: importedMeta.seed }
            : {}),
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
        modifiedAt: stat.mtime ? stat.mtime.toISOString() : null,
        catalogId: image.id,
        importedAt: now,
      });
      importedIndex.set(normalizedRel, stat.size);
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
        reason: error instanceof Error ? error.message : String(error),
      });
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
