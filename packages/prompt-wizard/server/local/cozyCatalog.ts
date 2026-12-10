import { createHash } from 'node:crypto';
import { LibraryError } from './errors';
import type { LocalLibrary } from './library';

/** The bytes of one live Cozy Library image. */
export interface CatalogImageBytes {
  mimeType: string;
  /** Absent for older Library entries that never recorded their size. */
  width?: number;
  height?: number;
  bytes: Uint8Array;
}

/**
 * Cozy's catalog, injected by Cozy (`appFactory.ts`); this package imports nothing from
 * apps/. A session image is a catalog id, and the server reads its bytes by that id.
 */
export interface OrganizerCatalogImageSummary {
  id: string;
  workspaceId: string;
  prompt: string | null;
  origin: string;
  tags: string[];
  thumbnailUrl: string | null;
}

export interface CozyCatalogAccess {
  /** The bytes of a live Library image, or null when it was deleted or its file is gone. */
  readImage(catalogImageId: string): Promise<CatalogImageBytes | null>;
  /** Cozy's reference import: the image enters the Library catalog once and gets an id. */
  importImage(input: { name: string; mimeType: string; base64: string }): Promise<{
    catalogImageId: string;
    mimeType: string;
    width: number;
    height: number;
  }>;
  /**
   * The copy an agent receives, at most `maxEdge` px on the long edge, as WebP. The image comes
   * back unchanged when it is small enough, animated, or the copy would be larger.
   */
  analysisCopy(
    image: { mimeType: string; bytes: Uint8Array },
    maxEdge: number,
  ): Promise<CatalogImageBytes>;
  /**
   * Lists live images + existing vocabulary for Cozy Organizer planning. A scope query pages the
   * catalog up to `limit` (at most 500) and says `truncated` when more images matched. `imageIds`
   * are looked up one by one, all of them; missing or trashed ids are left out.
   */
  queryForOrganizer?(filter: {
    workspaceIds?: string[];
    imageIds?: string[];
    unorganizedOnly?: boolean;
    limit?: number;
  }): {
    images: OrganizerCatalogImageSummary[];
    existingTagsByWorkspace: Record<string, string[]>;
    existingCollectionsByWorkspace: Record<string, string[]>;
    truncated: boolean;
  };
  /**
   * One contact sheet for an Organizer agent batch: the images' analysis copies in a numbered grid
   * (cell 1 top-left, reading order), as WebP. `placed` lists the ids drawn, in cell order; an
   * image whose file cannot be read is left out.
   */
  organizerContactSheet?(
    imageIds: string[],
    layout: { columns: number; cell: number },
  ): Promise<CatalogImageBytes & { placed: string[] }>;
  /**
   * Before a run undo: the newest active change in any of these operations' workspaces that is
   * not one of them (it blocks the undo), and the operations whose history row is gone.
   */
  checkOrganizeUndo?(operationIds: string[]): {
    blockingOperationId: string | null;
    missingOperationIds: string[];
  };
  /** Executes one validated <=100-image batch through Studio's catalog organize command. */
  applyOrganizeBatch?(input: {
    source: 'ui' | 'agent';
    workspaceId: string;
    imageIds: string[];
    addTags?: string[];
    addToCollection?: string;
  }): {
    operationId: string | null;
    changedCount: number;
  };
  /**
   * Reverses one organize operation via undoCatalogOrganize. Null when its history row is gone.
   * Throws `CatalogOrganizeConflict` when a newer change in that workspace must be undone first.
   */
  undoOrganizeBatch?(operationId: string): {
    alreadyUndone: boolean;
    skippedImageIds: string[];
  } | null;
}

/** A Cozy catalog id (a UUID); anything else is not looked up. */
export const CATALOG_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export const sha256Hex = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/**
 * The bytes of a session image. A session migrated from v3 without a catalog id keeps its own
 * bytes (`media.imageId`); every other session reads its catalog image. Null when it is gone.
 */
export async function readSessionImage(
  library: LocalLibrary,
  catalog: CozyCatalogAccess | undefined,
  media: unknown,
): Promise<CatalogImageBytes | null> {
  if (!media || typeof media !== 'object') return null;
  const { imageId, catalogImageId } = media as { imageId?: unknown; catalogImageId?: unknown };
  if (typeof imageId === 'string') return library.readImage(imageId);
  if (typeof catalogImageId !== 'string') return null;
  if (!catalog) throw new LibraryError('invalid', 'cozyLibraryUnavailable');
  return catalog.readImage(catalogImageId);
}
