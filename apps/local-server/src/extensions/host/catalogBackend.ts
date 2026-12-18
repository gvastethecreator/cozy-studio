import type { CatalogImage } from '../../../../../packages/shared/src';
import type {
  ExtensionCatalogImage,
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
import { listWorkspaces } from '../../db/workspaces';
import { getLibrary } from '../../libraries';
import { isPathInside } from '../../pathContainment';
import {
  composeContactSheet,
  fitImage,
import { readImageSize } from '../../sharpAuthoringAdapter';

/** What `ctx.catalog` may do in Studio. Every Library change goes through organize and undo. */
export interface ExtensionCatalogBackend {
  workspaces(): { id: string; name: string }[];
  page(query: ExtensionCatalogPageQuery): Promise<ExtensionCatalogPage>;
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

/** A rename's title, else the file name without its folder or extension; never a path. */
export function catalogImageName(image: Pick<CatalogImage, 'id' | 'title' | 'filePath'>) {
  const file = image.filePath
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.[^.]*$/, '');
  return image.title || file || image.id;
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
 * The Studio catalog behind `ctx.catalog`. It reuses the catalog access in
 */
export function createExtensionCatalogBackend({
  getCatalogImage,
  syncCollectionFolders,
}: {
  getCatalogImage: (id: string) => CatalogImage | null;
  /** Files follow their Folder Collection, as after an organize in the UI (ADR 0018). */
  syncCollectionFolders?: (imageIds: readonly string[]) => void;
}): ExtensionCatalogBackend {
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
    checkUndo: (operationIds) => access.checkOrganizeUndo!(operationIds),
  };
}
