import { readFile } from 'node:fs/promises';
import { STUDIO_REFERENCE_IMPORT_MAX_PIXELS } from '../../../../../packages/shared/src/studioMcp';
import type { CatalogImage } from '../../../../../packages/shared/src';
import { readableFileTitle } from '../../../../../packages/shared/src/imageFileTitle';
import type {
  ExtensionCatalogImage,
  ExtensionCatalogSource,
  ExtensionCatalogPage,
  ExtensionCatalogPageQuery,
  ExtensionContactSheet,
  ExtensionOrganizeInput,
  ExtensionOrganizeResult,
  ExtensionUndoCheck,
} from '../../../../../packages/shared/src/extensionApi/api';
import { queryCatalogDetails } from '../../catalog';
import {
  collectionChangedImageIds,
  listCatalogCollections,
  organizeCatalogImages,
  undoCatalogOrganize,
} from '../../catalogCollections';
import { serializeCatalogFileMoves } from '../../catalogFileMoves';
import { organizeUndoScope } from '../../collectionFolders';
import { listCatalogTags } from '../../catalogTags';
import { getDb } from '../../db/connection';
import { listWorkspaces } from '../../db/workspaces';
import { getLibrary } from '../../libraries';
import { isPathInside } from '../../pathContainment';
import { authoringSharp, type OverlayOptions, readImageSize } from '../../sharpAuthoringAdapter';

/** What `ctx.catalog` may do in Studio. Every Library change goes through organize and undo. */
export interface ExtensionCatalogBackend {
  workspaces(): { id: string; name: string }[];
  page(query: ExtensionCatalogPageQuery): Promise<ExtensionCatalogPage>;
  source(id: string): ExtensionCatalogSource | null;
  image(id: string): Promise<ExtensionCatalogImage | null>;
  /** Host-only. Resolve before bounded image processing, never project these paths over IPC. */
  imageSource(id: string, workspaceId: string): { root: string; filePath: string } | null;
  imageBytes(
    id: string,
    options?: { maxEdge?: number },
  ): Promise<{ mimeType: string; bytes: Uint8Array } | null>;
  tags(workspaceId: string): string[];
  collections(workspaceId: string): string[];
  contactSheet(
    imageIds: string[],
    layout: { columns: number; cell: number },
  ): Promise<ExtensionContactSheet>;
  organize(input: ExtensionOrganizeInput): Promise<ExtensionOrganizeResult>;
  undo(operationId: string): Promise<{ alreadyUndone: boolean; skippedImageIds: string[] } | null>;
  checkUndo(operationIds: string[]): ExtensionUndoCheck;
}

/**
 * The name the Library shows: a rename's title, else the file name a person chose (an import keeps
 * the original one). A file that Studio named keeps its own name; never a path.
 */
export function catalogImageName(
  image: Pick<CatalogImage, 'id' | 'title' | 'filePath' | 'importedFrom'>,
) {
  const chosen = readableFileTitle(image.importedFrom?.file ?? image.filePath);
  const file = image.filePath
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.[^.]*$/, '');
  return image.title || chosen || file || image.id;
}

/** Ids and metadata only: an extension never sees a file path. */
export function toExtensionCatalogImage(image: CatalogImage): ExtensionCatalogImage {
  return {
    id: image.id,
    workspaceId: image.workspaceId || 'default',
    prompt: image.prompt,
    origin: image.origin ?? null,
    tags: image.tags,
    mimeType: image.mimeType,
    width: image.width,
    height: image.height,
    createdAt: image.createdAt,
    // Imported images have no thumbnail file; `host.library.thumbnail` resizes the image itself.
    thumbnailUrl: image.thumbnailUrl ?? image.publicUrl ?? null,
    name: catalogImageName(image),
  };
}

/**
 * A JPEG copy fitted inside `maxEdge` pixels, upright, with transparency on white: what
 * `ctx.catalog.imageBytes(id, { maxEdge })` returns. Null when sharp cannot read the image.
 */
async function fitImage(bytes: Uint8Array, maxEdge: number): Promise<Buffer | null> {
  try {
    return await authoringSharp(bytes, { limitInputPixels: STUDIO_REFERENCE_IMPORT_MAX_PIXELS })
      .autoOrient()
      .resize(maxEdge, maxEdge, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 90 })
      .toBuffer();
  } catch {
    return null;
  }
}

/**
 * The contact sheet behind `ctx.catalog.contactSheet`: each image fitted into a numbered cell (1 at
 * the top-left, reading order) on a dark canvas, as WebP. An image sharp cannot read is left out of
 * `placed`.
 */
async function composeContactSheet(
  sources: { id: string; bytes: Uint8Array }[],
  { columns, cell }: { columns: number; cell: number },
) {
  const placed: string[] = [];
  const tiles: OverlayOptions[] = [];
  const label = (index: number) =>
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="30"><rect width="44" height="30" rx="6" fill="#000" fill-opacity="0.78"/><text x="22" y="21" font-family="Arial, Helvetica, sans-serif" font-size="18" font-weight="700" fill="#fff" text-anchor="middle">${index}</text></svg>`,
    );
  for (const source of sources) {
    let tile: Buffer;
    try {
      tile = await authoringSharp(source.bytes, {
        limitInputPixels: STUDIO_REFERENCE_IMPORT_MAX_PIXELS,
      })
        .autoOrient()
        .resize(cell - 8, cell - 8, { fit: 'contain', background: '#1b1b1f' })
        .png()
        .toBuffer();
    } catch {
      continue;
    }
    const slot = placed.length;
    placed.push(source.id);
    const left = (slot % columns) * cell;
    const top = Math.floor(slot / columns) * cell;
    tiles.push({ input: tile, left: left + 4, top: top + 4 });
    tiles.push({ input: label(slot + 1), left: left + 8, top: top + 8 });
  }
  const width = columns * cell;
  const height = Math.max(1, Math.ceil(placed.length / columns)) * cell;
  const bytes = await authoringSharp({
    create: { width, height, channels: 3, background: '#0e0e10' },
  })
    .composite(tiles)
    .webp({ quality: 82 })
    .toBuffer();
  return { mimeType: 'image/webp', bytes, width, height, placed };
}

/** The display names of the styles an image was made with: its enabled style slots, else its one style. */
function appliedStyleNames(image: CatalogImage): string[] {
  const params = image.generationConfig?.recipeParams;
  const slots =
    params && typeof params === 'object' && !Array.isArray(params)
      ? (params as { selectedStyles?: unknown }).selectedStyles
      : undefined;
  const names = Array.isArray(slots)
    ? slots.flatMap((slot) =>
        slot &&
        typeof slot === 'object' &&
        (slot as { enabled?: unknown }).enabled !== false &&
        typeof (slot as { presetName?: unknown }).presetName === 'string'
          ? [(slot as { presetName: string }).presetName.trim()]
          : [],
      )
    : [];
  const named = names.filter(Boolean);
  return named.length ? named : image.styleName ? [image.styleName] : [];
}

export function createCatalogReads(getCatalogImage: (id: string) => CatalogImage | null) {
  return {
    async readImage(catalogImageId: string) {
      const image = getCatalogImage(catalogImageId);
      if (!image || image.isDeleted) return null;
      const library = getLibrary(image.libraryId);
      if (!library || !isPathInside(library.path, image.filePath)) return null;
      try {
        const bytes = await readFile(image.filePath);
        return {
          mimeType: image.mimeType,
          ...(image.width && image.height ? { width: image.width, height: image.height } : {}),
          bytes,
        };
      } catch {
        return null;
      }
    },
    readImageSource(catalogImageId: string): ExtensionCatalogSource | null {
      const image = getCatalogImage(catalogImageId);
      if (!image || image.isDeleted) return null;
      return {
        catalogImageId: image.id,
        // An imported input keeps its file name in `prompt`; it was not made with a prompt.
        prompt: image.origin === 'input' ? null : image.prompt?.trim() || null,
        aspectRatio: image.aspectRatio,
        recipeId: image.recipeId,
        styleNames: appliedStyleNames(image),
      };
    },
    checkOrganizeUndo(operationIds: string[]): ExtensionUndoCheck {
      const database = getDb();
      const wanted = new Set(operationIds);
      const rows = operationIds.length
        ? (database
            .query(
              `SELECT rowid AS seq, id, workspace_id FROM catalog_organize_history
               WHERE id IN (${operationIds.map(() => '?').join(', ')})`,
            )
            .all(...operationIds) as { seq: number; id: string; workspace_id: string }[])
        : [];
      const found = new Set(rows.map((row) => row.id));
      const oldestByWorkspace = new Map<string, number>();
      for (const row of rows) {
        const oldest = oldestByWorkspace.get(row.workspace_id);
        if (oldest === undefined || row.seq < oldest)
          oldestByWorkspace.set(row.workspace_id, row.seq);
      }
      let blockingOperationId: string | null = null;
      for (const [workspaceId, oldest] of oldestByWorkspace) {
        const newer = database
          .query(
            `SELECT id FROM catalog_organize_history
             WHERE workspace_id = ? AND undone_at IS NULL AND rowid > ? ORDER BY rowid DESC`,
          )
          .all(workspaceId, oldest) as { id: string }[];
        const blocker = newer.find((row) => !wanted.has(row.id));
        if (blocker) {
          blockingOperationId = blocker.id;
          break;
        }
      }
      return {
        blockingOperationId,
        missingOperationIds: operationIds.filter((id) => !found.has(id)),
      };
    },
  };
}

export function createExtensionCatalogBackend({
  getCatalogImage,
  syncCollectionFolders,
}: {
  getCatalogImage: (id: string) => CatalogImage | null;
  /** Files follow their Folder Collection, as after an organize in the UI (ADR 0018). */
  syncCollectionFolders?: (imageIds: readonly string[]) => void;
}): ExtensionCatalogBackend {
  const access = createCatalogReads(getCatalogImage);
  const live = (id: string) => {
    const image = getCatalogImage(id);
    return image && !image.isDeleted ? image : null;
  };
  /** A row saved without a size gets it from its file for this answer; the row stays as it is. */
  const sized = async (image: CatalogImage) => {
    const projected = toExtensionCatalogImage(image);
    if (image.width && image.height) return projected;
    const library = getLibrary(image.libraryId);
    if (!library || !isPathInside(library.path, image.filePath)) return projected;
    return { ...projected, ...(await readImageSize(image.filePath)) };
  };
  return {
    workspaces: () => listWorkspaces().map(({ id, name }) => ({ id, name })),
    async page({ workspaceId, unorganized, cursor, limit }) {
      const page = queryCatalogDetails({
        workspaceId,
        ...(unorganized ? { unorganized: true } : {}),
        sort: 'desc',
        limit: Math.max(1, Math.min(200, limit ?? 50)),
        ...(cursor ? { cursor } : {}),
      });
      const images: ExtensionCatalogImage[] = [];
      // One file at a time: a page can hold 200 rows.
      for (const image of page.images) images.push(await sized(image));
      return {
        images,
        nextCursor: page.hasMore ? (page.nextCursor ?? null) : null,
      };
    },
    source: (id) => access.readImageSource(id),
    image: async (id) => {
      const image = live(id);
      return image ? sized(image) : null;
    },
    imageSource(id, workspaceId) {
      const image = live(id);
      if (!image || image.id !== id || (image.workspaceId || 'default') !== workspaceId)
        return null;
      const library = getLibrary(image.libraryId);
      return library && isPathInside(library.path, image.filePath)
        ? { root: library.path, filePath: image.filePath }
        : null;
    },
    async imageBytes(id, options) {
      const read = await access.readImage(id);
      if (!read) return null;
      if (!options?.maxEdge) return { mimeType: read.mimeType, bytes: new Uint8Array(read.bytes) };
      const small = await fitImage(read.bytes, options.maxEdge);
      return small ? { mimeType: 'image/jpeg', bytes: new Uint8Array(small) } : null;
    },
    tags: (workspaceId) => listCatalogTags(workspaceId).map((tag) => tag.name),
    collections: (workspaceId) =>
      listCatalogCollections(workspaceId).map((collection) => collection.name),
    async contactSheet(imageIds, layout) {
      const sheet = await composeContactSheet(
        await Promise.all(
          imageIds.map(async (id) => {
            const read = await access.readImage(id);
            return read ? { id, bytes: read.bytes } : null;
          }),
        ).then((items) => items.filter((item) => item !== null)),
        layout,
      );
      return { ...sheet, bytes: new Uint8Array(sheet.bytes) };
    },
    organize(input) {
      return serializeCatalogFileMoves(input.workspaceId, () => {
        const result = organizeCatalogImages({
          source: input.source ?? 'ui',
          workspaceId: input.workspaceId,
          imageIds: input.imageIds,
          addTags: input.addTags ?? [],
          removeTags: input.removeTags ?? [],
          ...(input.addToCollection ? { addToCollection: input.addToCollection } : {}),
          ...(input.removeFromCollection
            ? { removeFromCollection: input.removeFromCollection }
            : {}),
        });
        syncCollectionFolders?.(collectionChangedImageIds(result));
        const changed = new Set([
          ...Object.values(result.tags.added).flat(),
          ...Object.values(result.tags.removed).flat(),
          ...(result.collection?.addedImageIds ?? []),
          ...(result.removedFrom?.removedImageIds ?? []),
        ]);
        return { operationId: result.operationId, changedCount: changed.size };
      });
    },
    undo(operationId) {
      return serializeCatalogFileMoves(organizeUndoScope(operationId), () => {
        const result = undoCatalogOrganize(operationId);
        if (result && !result.alreadyUndone)
          syncCollectionFolders?.(collectionChangedImageIds(result));
        return result
          ? { alreadyUndone: result.alreadyUndone, skippedImageIds: result.skippedImageIds }
          : null;
      });
    },
    checkUndo: (ids) => access.checkOrganizeUndo(ids),
  };
}
