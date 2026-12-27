import { catalogBatch, beginCatalogWrites, trackCatalogProgress } from './catalogBatch';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, openSync, statSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { archiveEntries, readEntry } from './zipEntries';
import type { Database } from 'bun:sqlite';
import JSZip from 'jszip';
import { authoringSharp as sharp } from './sharpAuthoringAdapter';
import studioPackage from '../../../package.json';
import {
  LIBRARY_ARCHIVE_FORMAT,
  LIBRARY_ARCHIVE_TITLE_VERSION,
  LIBRARY_ARCHIVE_VERSION,
  LIBRARY_ARCHIVE_MODEL_VERSION,
  LIBRARY_ARCHIVE_MAX_BYTES,
  LIBRARY_ARCHIVE_IMAGE_PATH,
  LIBRARY_ARCHIVE_MODEL_MAX_BYTES,
  LIBRARY_ARCHIVE_MODEL_PATH,
  LIBRARY_ARCHIVE_VERSION_WITHOUT_MODELS,
  libraryArchiveManifest,
  portableGenerationConfig,
  portableImageMetadata,
  portableMetadataKey,
  type ArchiveReview,
  type LibraryArchiveImportResult,
  type LibraryArchiveManifest,
} from '../../../packages/shared/src/libraryArchive';
import { STUDIO_REFERENCE_IMPORT_MAX_PIXELS } from '../../../packages/shared/src/studioMcp';
import { normalizeWorkspaceStyleScope } from '../../../packages/shared/src/workspaceContracts';
import { getCatalogImage, listCatalogImageIds, registerCatalogImage } from './catalog';
import { createCatalogCollection, listCatalogCollections } from './catalogCollections';
import { computeImageDHash } from './catalogDHash';
import { localWildcardIndex } from './catalogWildcards';
import { extractImageMetadata } from './metadataEmbedder';
import { findContentDuplicate, prepareContentHashes, sha256Hex } from './contentIdentity';
import { getDb } from './db/connection';
import { createWorkspaceInDb, getWorkspaceFromDb, updateWorkspaceInDb } from './db/workspaces';
import { ensureDefaultLibrary, getLibrary } from './libraries';
import { resolveLibraryPathFromRoot } from './library';
import { resolveThumbnailMaxEdge, resolveLibraryThumbnailPath } from './libraryAssetVariants';
import { safePath } from './localExtensionInstall';
import { isPathInside } from './pathContainment';
import { startArchiveJournal } from './archiveJournal';
import { encodeResizedWebpFromBytes } from './imagePipeline';
import { mimeFromSignature } from './referenceImport';
import { getCatalogModel, type CatalogModelInput } from './catalogModels';
import { checkGlb } from './models/glbCheck';
import { modelStorePath } from './models/modelStore';

const MAX_MANIFEST_BYTES = 32 * 1024 * 1024;
const MAX_IMAGE_BYTES = 64 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 2 * LIBRARY_ARCHIVE_MAX_BYTES;
const EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
} as const;

export interface LibraryArchiveDependencies {
  database?: Database;
  library?: { id: string; path: string };
  /** Style pack ids installed here. Without it, import keeps every linked style. */
  installedStylePackIds?: () => Promise<ReadonlySet<string>>;
}

export class LibraryArchiveError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 500 = 400,
  ) {
    super(message);
  }
}

function reject(message: string): never {
  throw new LibraryArchiveError(message);
}

export async function exportLibraryArchive(
  workspaceId: string,
  deps: LibraryArchiveDependencies = {},
  { confirmOmissions, plan }: { confirmOmissions?: string; plan?: boolean } = {},
) {
  const database = getDb(deps.database);
  const workspace = getWorkspaceFromDb(database, workspaceId);
  if (!workspace) throw new LibraryArchiveError('Workspace not found.', 404);
  const ids = listCatalogImageIds({ workspaceId, isDeleted: false }, database);
  if (ids.length > 20_000) reject('Library archive supports up to 20,000 images.');
  const zip = new JSZip();
  const sources: Readable[] = [];
  const images: LibraryArchiveManifest['images'] = [];
  const missing: LibraryArchiveManifest['missing'] = [];
  const omissions: ArchiveReview['omissions'] = [];
  const excluded = new Set<string>();
  const modelFiles = new Set<string>();
  let totalBytes = 0;
  const current = database.query<{ file_path: string; library_id: string }, [string]>(
    'SELECT file_path, library_id FROM catalog_images WHERE id = ?',
  );
  const addStream = (file: string, filePath: string, imageId?: string) => {
    // Opening streams only when consumed avoids one file descriptor and buffer per catalog row.
    const source = Readable.from(
      (async function* () {
        // A client can pause between entries. Resolve the id and open the handle
        // in one turn so a move cannot replace the path between those two steps.
        try {
          if (imageId) {
            const row = current.get(imageId);
            const library = row && getLibrary(row.library_id, database);
            if (!row || !library || !isPathInside(library.path, row.file_path)) throw new Error();
            filePath = row.file_path;
          }
          yield* createReadStream(filePath, { fd: openSync(filePath, 'r') });
          if (imageId) {
            if (!current.get(imageId)) throw new Error();
            output.progress.done++;
          }
        } catch {
          throw new LibraryArchiveError(
            'An archive file became unavailable. Export the workspace again.',
            500,
          );
        }
      })(),
    );
    sources.push(source);
    zip.file(file, source, { createFolders: false });
  };
  // One membership is unambiguous. Only multiple memberships need a portable choice.
  const folders = new Map(
    database
      .query<{ id: string; name: string }, [string]>(`SELECT image.id, folder.name
    FROM catalog_collections folder
    JOIN catalog_images image INDEXED BY idx_catalog_images_folder_collection ON image.folder_collection_id = folder.id
    WHERE folder.workspace_id = ? AND image.is_deleted = 0 AND EXISTS (
      SELECT 1 FROM catalog_collection_images other
      WHERE other.image_id = image.id AND other.collection_id != folder.id
    )`)
      .all(workspaceId)
      .map((row) => [row.id, row.name]),
  );
  for await (const id of catalogBatch('scan', ids)) {
    const row = getCatalogImage(id, database)!;
    const library = getLibrary(row.libraryId, database);
    if (
      !library ||
      !isPathInside(library.path, row.filePath) ||
      !existsSync(row.filePath) ||
      !statSync(row.filePath).isFile()
    ) {
      omissions.push({ id, name: path.basename(row.filePath), reason: 'missing' });
      missing.push({ id, reason: 'file_missing' });
      continue;
    }
    const mimeType = row.mimeType as keyof typeof EXTENSIONS;
    const size = statSync(row.filePath).size;
    if (!Object.hasOwn(EXTENSIONS, mimeType) || size > MAX_IMAGE_BYTES) {
      excluded.add(id);
      omissions.push({
        id,
        name: path.basename(row.filePath),
        reason: size > MAX_IMAGE_BYTES ? 'tooLarge' : 'unsupported',
      });
      continue;
    }
    totalBytes += size;
    const file = `images/${id}.${EXTENSIONS[mimeType]}`;
    addStream(file, row.filePath, id);
    // A Model Attachment travels as `models/<sha256>.glb`, once per file (ADR 0023).
    const model = getCatalogModel(id, database);
    const modelPath = model ? modelStorePath(library.path, model.sha256) : null;
    const modelEntry =
      model && modelPath && existsSync(modelPath)
        ? {
            file: `models/${model.sha256}.glb`,
            sha256: model.sha256,
            sizeBytes: model.sizeBytes,
            format: 'glb' as const,
          }
        : null;
    if (modelPath && !modelEntry) {
      omissions.push({ id, name: path.basename(modelPath), reason: 'missing' });
    }
    if (modelEntry && !modelFiles.has(modelEntry.file)) {
      modelFiles.add(modelEntry.file);
      totalBytes += statSync(modelPath!).size;
      addStream(modelEntry.file, modelPath!);
    }
    images.push({
      ...portableImageMetadata(row),
      ...(folders.has(id) && { folderCollection: folders.get(id) }),
      ...(row.title && { title: row.title }),
      id,
      file,
      mimeType,
      ...(modelEntry && { model: modelEntry }),
    });
  }
  // Approval covers only this workspace and this exact set of omissions.
  if (omissions.length) {
    const token = createHash('sha256')
      .update(JSON.stringify([workspaceId, omissions]))
      .digest('hex');
    if (confirmOmissions !== token) {
      return { ready: false as const, images: images.length, omissions, confirmOmissions: token };
    }
  }
  const manifest = libraryArchiveManifest.parse({
    format: LIBRARY_ARCHIVE_FORMAT,
    version:
      workspace.collectionFolders || images.some((image) => image.folderCollection)
        ? LIBRARY_ARCHIVE_VERSION
        : images.some((image) => image.title)
          ? LIBRARY_ARCHIVE_TITLE_VERSION
          : modelFiles.size
            ? LIBRARY_ARCHIVE_MODEL_VERSION
            : LIBRARY_ARCHIVE_VERSION_WITHOUT_MODELS,
    exportedAt: new Date().toISOString(),
    studioVersion: studioPackage.version,
    workspace: {
      name: workspace.name,
      sortOrder: workspace.sortOrder,
      ...(workspace.collectionFolders && { collectionFolders: true }),
      ...(workspace.accent && { accent: workspace.accent }),
      ...(workspace.emoji && { emoji: workspace.emoji }),
      ...(workspace.styleScope.length && { styleScope: workspace.styleScope }),
    },
    images,
    missing,
    tags: database
      .query('SELECT name, color FROM catalog_tags WHERE workspace_id = ?')
      .all(workspaceId),
    collections: listCatalogCollections(workspaceId, database).map((collection) => ({
      name: collection.name,
      emoji: collection.emoji ?? null,
      ...(collection.kind === 'smart' && { rule: collection.rule }),
      imageIds:
        collection.kind === 'smart'
          ? []
          : (
              database
                .query(`SELECT member.image_id FROM catalog_collection_images member
        CROSS JOIN catalog_images image ON image.id = member.image_id
        WHERE member.collection_id = ? AND image.is_deleted = 0 AND COALESCE(image.workspace_id, 'default') = ?
        ORDER BY image.created_at DESC, image.id DESC`)
                .all(collection.id, workspaceId) as { image_id: string }[]
            )
              .map((member) => member.image_id)
              .filter((id) => !excluded.has(id)),
    })),
  });
  const json = JSON.stringify(manifest);
  const manifestBytes = Buffer.byteLength(json);
  if (
    manifestBytes > MAX_MANIFEST_BYTES ||
    totalBytes + manifestBytes + (images.length + 1) * 256 > LIBRARY_ARCHIVE_MAX_BYTES
  )
    reject('Library archive exceeds the 1 GiB import limit.');
  if (plan) return { ready: true as const, images: images.length, omissions };
  zip.file('manifest.json', json);
  const stream = zip.generateNodeStream({ streamFiles: true, compression: 'STORE' }) as Readable;
  const output = trackCatalogProgress('export', images.length);
  stream.on('end', () => output.close());
  stream.on('error', () => output.close());
  stream.on('close', () => {
    output.close();
    for (const source of sources) source.destroy();
  });
  const slug =
    workspace.name.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-|-$/g, '') || 'workspace';
  return {
    stream,
    filename: `${slug}-library-${manifest.exportedAt.slice(0, 10)}.zip`,
    images: images.length,
    missing: omissions.length,
  };
}

/** Only the manifest id and ZIP path change on restore. Object key order is immaterial. */
function archiveImageKey(image: LibraryArchiveManifest['images'][number], sha256: string) {
  const { id: _id, file: _file, ...metadata } = image;
  return sha256 + portableMetadataKey(metadata);
}

export async function importLibraryArchive(
  archive: Buffer,
  options: { name?: string } = {},
  deps: LibraryArchiveDependencies = {},
): Promise<LibraryArchiveImportResult> {
  if (archive.length > LIBRARY_ARCHIVE_MAX_BYTES) reject('Library archive exceeds 1 GiB.');
  const entries = archiveEntries(
    archive,
    (name) =>
      safePath(name) &&
      (name === 'manifest.json' ||
        name === 'images/' ||
        name === 'models/' ||
        LIBRARY_ARCHIVE_IMAGE_PATH.test(name) ||
        LIBRARY_ARCHIVE_MODEL_PATH.test(name)),
    reject,
  );
  const manifestEntry = entries.get('manifest.json');
  if (!manifestEntry) reject('Archive has no manifest.json.');
  const manifestBytes = readEntry(manifestEntry, MAX_MANIFEST_BYTES, reject);
  let manifest: LibraryArchiveManifest;
  try {
    manifest = libraryArchiveManifest.parse(JSON.parse(manifestBytes.toString('utf8')));
  } catch {
    reject('Invalid Library archive manifest or version.');
  }
  const listed = new Set(
    manifest.images.flatMap((image) =>
      image.model ? [image.file, image.model.file] : [image.file],
    ),
  );
  for (const file of listed)
    if (!entries.has(file)) reject('A manifest image or model is missing from the ZIP.');
  for (const file of entries.keys())
    if (file !== 'manifest.json' && file !== 'images/' && file !== 'models/' && !listed.has(file))
      reject('ZIP contains an unlisted image or model.');
  const database = getDb(deps.database);
  const name = options.name === undefined ? manifest.workspace.name : options.name.trim();
  if (!name || name.length > 128) reject('Workspace name must have 1 to 128 characters.');
  const library = deps.library ?? ensureDefaultLibrary();
  const linkedStyles = normalizeWorkspaceStyleScope(manifest.workspace.styleScope);
  const installedPacks = linkedStyles.length ? await deps.installedStylePackIds?.() : undefined;
  const styleScope = linkedStyles.filter(
    (ref) => !installedPacks || installedPacks.has(ref.packId),
  );
  const styleScopeSet = new Set(styleScope);
  const skippedStylePacks = [
    ...new Set(linkedStyles.filter((ref) => !styleScopeSet.has(ref)).map((ref) => ref.packId)),
  ];
  const workspaceId = randomUUID();
  const targets = new Map(
    manifest.images.map((image) => [
      image.id,
      resolveLibraryPathFromRoot(
        library.path,
        'outputs',
        'imports',
        workspaceId,
        `${randomUUID()}.${EXTENSIONS[image.mimeType]}`,
      ),
    ]),
  );
  const journal = startArchiveJournal(library, workspaceId);
  let committed = false;
  const imported: {
    image: LibraryArchiveManifest['images'][number];
    filePath: string;
    thumbnailPath: string | null;
    width: number;
    height: number;
    size: number;
    contentSha256: string;
    dhash: string;
    index: ReturnType<typeof localWildcardIndex>;
    model: CatalogModelInput | null;
  }[] = [];
  const skipped: LibraryArchiveImportResult['skipped'] = [];
  const duplicates: NonNullable<LibraryArchiveImportResult['duplicates']> = [];
  // Separate entries with the same bytes can have different history or organization. Only
  // identical portable entries share one restored id and the union of their collection links.
  const keptByEntry = new Map<string, string>();
  const repeatOf = new Map<string, { file: string; manifestId: string }>();
  let expanded = manifestBytes.length;
  // Each model file is read, checked and stored once, however many images name it.
  const models = new Map<string, CatalogModelInput | null>();
  const loadModel = (
    model: NonNullable<LibraryArchiveManifest['images'][number]['model']>,
    recipeId: string | null,
  ): CatalogModelInput | null => {
    if (!models.has(model.file)) {
      const entry = entries.get(model.file)!;
      let stored: CatalogModelInput | null = null;
      if (entry.size > LIBRARY_ARCHIVE_MODEL_MAX_BYTES) {
        skipped.push({ file: model.file, reason: 'Exceeds the 256 MiB model limit.' });
      } else {
        const bytes = readEntry(
          entry,
          Math.min(LIBRARY_ARCHIVE_MODEL_MAX_BYTES, MAX_EXPANDED_BYTES - expanded),
          reject,
        );
        expanded += bytes.length;
        const check = checkGlb(bytes);
        if (sha256Hex(bytes) !== model.sha256)
          skipped.push({ file: model.file, reason: 'The model does not match its manifest.' });
        else if (!check.ok) skipped.push({ file: model.file, reason: check.message });
        else {
          const target = modelStorePath(library.path, model.sha256);
          if (!existsSync(target)) journal.place(target, bytes, model.sha256);
          else if (!isPathInside(library.path, target) || !readFileSync(target).equals(bytes))
            reject('Existing model does not match the archive.');
          stored = {
            sha256: model.sha256,
            sizeBytes: bytes.length,
            stats: check.stats,
            sourceCatalogId: null,
            jobId: null,
            recipeId,
          };
        }
      }
      models.set(model.file, stored);
    }
    const stored = models.get(model.file);
    return stored ? { ...stored, recipeId } : null;
  };
  let writes: ReturnType<typeof beginCatalogWrites>;
  let finalizing: ReturnType<typeof trackCatalogProgress> | undefined;
  try {
    const modelPaths = new Set(
      manifest.images.flatMap(({ model }) =>
        model ? [modelStorePath(library.path, model.sha256)] : [],
      ),
    );
    journal.plan([...targets.values(), ...modelPaths]);
    // A thumbnail's cache key includes the original's write time. Keep only a few previews in memory.
    const previews = new Map<string, Uint8Array>();
    function flushPreviews() {
      journal.plan([...previews.keys()]);
      for (const [target, bytes] of previews) journal.place(target, bytes);
      previews.clear();
    }
    for await (const image of catalogBatch('import', manifest.images)) {
      const entry = entries.get(image.file)!;
      if (entry.size > MAX_IMAGE_BYTES) {
        // Structure is already checked. Skipped payloads are never inflated or CRC-verified.
        skipped.push({ file: image.file, reason: 'Exceeds the 64 MiB image limit.' });
        continue;
      }
      const bytes = readEntry(
        entry,
        Math.min(MAX_IMAGE_BYTES, MAX_EXPANDED_BYTES - expanded),
        reject,
      );
      expanded += bytes.length;
      const contentSha256 = sha256Hex(bytes);
      const key = archiveImageKey(image, contentSha256);
      const keptManifestId = keptByEntry.get(key);
      if (keptManifestId) {
        repeatOf.set(image.id, { file: image.file, manifestId: keptManifestId });
        continue;
      }
      let width: number;
      let height: number;
      let dhash: string;
      try {
        if (mimeFromSignature(bytes) !== image.mimeType)
          throw new Error('Not an image of the declared type.');
        const decoder = sharp(bytes, {
          limitInputPixels: STUDIO_REFERENCE_IMPORT_MAX_PIXELS,
          failOn: 'warning',
        });
        const metadata = await decoder.metadata();
        if (!metadata.width || !metadata.height) throw new Error('Invalid image dimensions.');
        // Decode once for validation and Duplicate Review, under the same pixel limit.
        dhash = await computeImageDHash(decoder);
        width = metadata.autoOrient.width;
        height = metadata.autoOrient.height;
      } catch (error) {
        const reason =
          error instanceof Error && /exceeds pixel limit/i.test(error.message)
            ? `> ${STUDIO_REFERENCE_IMPORT_MAX_PIXELS / 1_000_000} MP`
            : 'Not a valid image of the declared type.';
        skipped.push({ file: image.file, reason });
        continue;
      }
      const filePath = targets.get(image.id)!;
      if (!isPathInside(library.path, filePath) || existsSync(filePath))
        reject('Unsafe import destination.');
      journal.place(filePath, bytes, contentSha256);
      const thumbnail = resolveLibraryThumbnailPath(filePath, { libraryDir: library.path });
      if (!isPathInside(library.path, thumbnail)) reject('Unsafe thumbnail destination.');
      let thumbnailPath: string | null = thumbnail;
      if (!existsSync(thumbnail)) {
        const preview = await encodeResizedWebpFromBytes(bytes, {
          maxEdge: resolveThumbnailMaxEdge(),
          quality: 82,
        }).catch(() => null);
        if (preview) {
          previews.set(thumbnail, preview.bytes);
          if (previews.size >= 8) flushPreviews();
        } else thumbnailPath = null;
      }
      imported.push({
        image,
        filePath,
        thumbnailPath,
        width,
        height,
        size: bytes.length,
        contentSha256,
        dhash,
        index: localWildcardIndex(
          extractImageMetadata(bytes, '.' + EXTENSIONS[image.mimeType])?.wildcards,
        ),
        model: image.model ? loadModel(image.model, image.recipeId) : null,
      });
      keptByEntry.set(key, image.id);
    }
    flushPreviews();
    finalizing = trackCatalogProgress('import', manifest.images.length);
    finalizing.progress.done = manifest.images.length;
    writes = beginCatalogWrites(imported.length);
    await prepareContentHashes(
      database,
      imported.map((item) => item.size),
      { liveOnly: true },
    );
    const workspace = database.transaction(() => {
      let importedName = name;
      let collision = 0;
      while (
        database.query('SELECT 1 FROM workspaces WHERE name = ? COLLATE NOCASE').get(importedName)
      ) {
        collision += 1;
        const suffix = collision === 1 ? ' (imported)' : ` (imported ${collision})`;
        importedName = `${name.slice(0, 128 - suffix.length)}${suffix}`;
      }
      let created = createWorkspaceInDb(database, {
        id: workspaceId,
        name: importedName,
        sortOrder: manifest.workspace.sortOrder,
        accent: manifest.workspace.accent ?? null,
        emoji: manifest.workspace.emoji ?? null,
      });
      const { collectionFolders } = manifest.workspace;
      if (styleScope.length || collectionFolders)
        created =
          updateWorkspaceInDb(database, workspaceId, { styleScope, collectionFolders }) ?? created;
      const imageIds = new Map<string, string>();
      const batchIds = new Map<string, string>();
      const matches = new Map<string, ReturnType<typeof findContentDuplicate>>();
      for (const item of imported) {
        const { image } = item;
        if (image.batchId && !batchIds.has(image.batchId))
          batchIds.set(image.batchId, randomUUID());
        // Look up each digest before its first insert. A sibling in this ZIP must not hide
        // the original in another workspace when the next variant is filed.
        if (!matches.has(item.contentSha256)) {
          matches.set(
            item.contentSha256,
            findContentDuplicate(database, {
              sha256: item.contentSha256,
              workspaceId,
            }),
          );
        }
        const elsewhere = matches.get(item.contentSha256);
        const row = registerCatalogImage(
          {
            ...image,
            libraryId: library.id,
            workspaceId,
            filePath: item.filePath,
            thumbnailPath: item.thumbnailPath,
            width: item.width,
            height: item.height,
            fileSizeBytes: item.size,
            batchId: image.batchId ? batchIds.get(image.batchId) : null,
            generationConfig: {
              ...portableGenerationConfig({
                ...image.generationConfig,
                providerId: image.providerId,
              }),
              ...item.index,
            },
            contentSha256: item.contentSha256,
            dhash: item.dhash,
            model: item.model,
          },
          database,
        );
        if (image.title)
          database
            .query('UPDATE catalog_images SET title = ? WHERE id = ?')
            .run(image.title, row.id);
        imageIds.set(image.id, row.id);
        if (elsewhere?.kind === 'other_workspace') {
          duplicates.push({
            file: image.file,
            duplicateOf: elsewhere.id,
            duplicateIn: 'other_workspace',
            duplicateWorkspaceId: elsewhere.workspaceId,
          });
        }
      }
      for (const [manifestId, repeat] of repeatOf) {
        const keptId = imageIds.get(repeat.manifestId);
        if (!keptId) continue;
        imageIds.set(manifestId, keptId);
        duplicates.push({
          file: repeat.file,
          duplicateOf: keptId,
          duplicateIn: 'workspace',
          skipped: true,
        });
      }
      for (const tag of manifest.tags)
        database
          .query(`INSERT INTO catalog_tags (workspace_id, name, color) VALUES (?, ?, ?)
          ON CONFLICT(workspace_id, name) DO UPDATE SET color = excluded.color`)
          .run(workspaceId, tag.name, tag.color);
      const collectionIds = new Map<string, string>();
      for (const collection of manifest.collections) {
        const saved = createCatalogCollection(
          {
            ...collection,
            workspaceId,
            imageIds: [
              ...new Set(
                collection.imageIds.flatMap((id) => (imageIds.has(id) ? [imageIds.get(id)!] : [])),
              ),
            ],
          },
          database,
        );
        collectionIds.set(collection.name, saved.id);
      }
      for (const { id, folderCollection } of manifest.images) {
        const imageId = imageIds.get(id);
        if (imageId && folderCollection)
          database
            .query('UPDATE catalog_images SET folder_collection_id = ? WHERE id = ?')
            .run(collectionIds.get(folderCollection)!, imageId);
      }
      return created;
    })();
    committed = true;
    return {
      workspace,
      imported: imported.length,
      skipped,
      missing: manifest.missing,
      skippedStylePacks,
      ...(duplicates.length > 0 && { duplicates }),
    };
  } finally {
    journal.finish(database, committed);
    await writes?.close();
    finalizing?.close();
  }
}
