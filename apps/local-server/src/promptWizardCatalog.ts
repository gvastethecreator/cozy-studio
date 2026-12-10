import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { COZY_WORKSPACE_NAME } from '../../../packages/prompt-wizard/domain/integrations/cozy';
import type { CozyCatalogAccess } from '../../../packages/prompt-wizard/server/local/cozyCatalog';
import type { CatalogImage } from '../../../packages/shared/src';
import {
  STUDIO_REFERENCE_IMPORT_MAX_PIXELS,
  type StudioReferenceImportInput,
} from '../../../packages/shared/src/studioMcp';
import {
  listCatalogCollections,
  organizeCatalogImages,
  undoCatalogOrganize,
} from './catalogCollections';
import { queryCatalogDetails } from './catalog';
import { listCatalogTags } from './catalogTags';
import { getDb } from './db/connection';
import { createWorkspaceInDb, listWorkspacesFromDb } from './db/workspaces';
import { ensureDefaultLibrary, getLibrary } from './libraries';
import { importStudioReference } from './referenceImport';
import { authoringSharp, type OverlayOptions } from './sharpAuthoringAdapter';

interface PromptWizardCatalogDependencies {
  getCatalogImage: (id: string) => CatalogImage | null;
}

/**
 * Uploads and pastes go to the Library workspace "Prompt Wizard", found by name like the
 * generation path does (`cozyGeneration.ensureWorkspace`) and created with the same id when missing.
 */
function wizardWorkspaceId(database: ReturnType<typeof getDb>) {
  const wanted = COZY_WORKSPACE_NAME.toLowerCase();
  const found = listWorkspacesFromDb(database).find(
    (workspace) => workspace.name.trim().toLowerCase() === wanted,
  );
  if (found) return found.id;
  const id = `ws-${createHash('sha256').update(wanted).digest('hex').slice(0, 12)}`;
  return database.transaction(() => {
    const raced = listWorkspacesFromDb(database).find((workspace) => workspace.id === id);
    return (raced ?? createWorkspaceInDb(database, { id, name: COZY_WORKSPACE_NAME })).id;
  })();
}

const isInside = (root: string, filePath: string) => {
  const relative = path.relative(path.resolve(root), path.resolve(filePath));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
};

/**
 * A Cozy Organizer contact sheet: each image fitted into a numbered cell (1 at the top-left,
 * reading order) on a dark canvas, as WebP. An image sharp cannot read is left out of `placed`.
 */
export async function composeContactSheet(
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

/**
 * What Prompt Wizard's server may do with Cozy's catalog. It reads a live Library image by
 * id and imports a new reference through Cozy's own reference import. It never deletes or moves.
 */
export function createPromptWizardCatalog({
  getCatalogImage,
}: PromptWizardCatalogDependencies): CozyCatalogAccess {
  return {
    async readImage(catalogImageId) {
      const image = getCatalogImage(catalogImageId);
      if (!image || image.isDeleted) return null;
      const library = getLibrary(image.libraryId);
      if (!library || !isInside(library.path, image.filePath)) return null;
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
    async importImage({ name, mimeType, base64 }) {
      const bytes = Buffer.from(base64, 'base64');
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      // The same image and name give the same request, so a retry reuses the first import.
      const requestId = `reference-pw-${createHash('sha256').update(`${sha256}\0${name}`).digest('hex').slice(0, 40)}`;
      const library = ensureDefaultLibrary();
      const database = getDb();
      const imported = await importStudioReference(
        {
          requestId,
          name,
          mimeType: mimeType as StudioReferenceImportInput['mimeType'],
          base64,
          sha256,
        },
        {
          database,
          library: { id: library.id, path: library.path },
          // A reused entry (same bytes already in the Library) stays in its own workspace.
          workspaceId: wizardWorkspaceId(database),
        },
      );
      const entry = getCatalogImage(imported.catalogImageId);
      if (!entry?.width || !entry.height) throw new Error('Reference import could not be saved.');
      return {
        catalogImageId: imported.catalogImageId,
        mimeType: imported.mimeType,
        width: entry.width,
        height: entry.height,
      };
    },
    async analysisCopy(image, maxEdge) {
      // An animated GIF would lose its frames.
      if (image.mimeType === 'image/gif') return image;
      const source = authoringSharp(image.bytes, {
        limitInputPixels: STUDIO_REFERENCE_IMPORT_MAX_PIXELS,
      });
      const { width, height } = await source.metadata();
      if (!width || !height) return image;
      if (Math.max(width, height) <= maxEdge) return { ...image, width, height };
      const { data, info } = await source
        .autoOrient()
        .resize(maxEdge, maxEdge, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85, alphaQuality: 100 })
        .toBuffer({ resolveWithObject: true });
      return data.length < image.bytes.length
        ? { mimeType: 'image/webp', bytes: data, width: info.width, height: info.height }
        : { ...image, width, height };
    },
    queryForOrganizer({ workspaceIds, imageIds, unorganizedOnly, limit = 500 }) {
      const database = getDb();
      const cap = Math.max(1, Math.min(500, limit));
      const collected: CatalogImage[] = [];
      let truncated = false;
      if (imageIds && imageIds.length > 0) {
        // Explicit ids are all looked up: the caller caps how many it sends.
        for (const id of new Set(imageIds)) {
          const item = getCatalogImage(id);
          if (item && !item.isDeleted) collected.push(item);
        }
      } else {
        const targets = workspaceIds && workspaceIds.length > 0 ? workspaceIds : [null];
        for (const wsId of targets) {
          let cursor: string | null = null;
          // Page with the catalog cursor up to the cap; say when more images matched.
          do {
            if (collected.length >= cap) {
              truncated = true;
              break;
            }
            const page = queryCatalogDetails({
              ...(wsId ? { workspaceId: wsId } : { scope: 'all' }),
              ...(unorganizedOnly ? { unorganized: true } : {}),
              sort: 'desc',
              limit: Math.min(200, cap - collected.length),
              ...(cursor ? { cursor } : {}),
            });
            collected.push(...page.images);
            cursor = page.hasMore ? (page.nextCursor ?? null) : null;
            if (page.hasMore && !cursor) truncated = true;
          } while (cursor);
          if (truncated) break;
        }
      }
      const wsSet = new Set(collected.map((img) => img.workspaceId || 'default'));
      const existingTagsByWorkspace: Record<string, string[]> = {};
      const existingCollectionsByWorkspace: Record<string, string[]> = {};
      for (const wsId of wsSet) {
        existingTagsByWorkspace[wsId] = listCatalogTags(wsId, database).map((t) => t.name);
        existingCollectionsByWorkspace[wsId] = listCatalogCollections(wsId, database).map(
          (c) => c.name,
        );
      }
      return {
        images: collected.map((img) => ({
          id: img.id,
          workspaceId: img.workspaceId || 'default',
          prompt: img.prompt,
          origin: img.origin,
          tags: img.tags,
          thumbnailUrl: img.thumbnailUrl,
        })),
        existingTagsByWorkspace,
        existingCollectionsByWorkspace,
        truncated,
      };
    },
    async organizerContactSheet(imageIds, layout) {
      const sources: { id: string; bytes: Uint8Array }[] = [];
      for (const id of imageIds) {
        const image = getCatalogImage(id);
        if (!image || image.isDeleted) continue;
        const library = getLibrary(image.libraryId);
        if (!library || !isInside(library.path, image.filePath)) continue;
        try {
          sources.push({ id, bytes: await readFile(image.filePath) });
        } catch {
          /* A missing file is left out of the sheet. */
        }
      }
      return composeContactSheet(sources, layout);
    },
    checkOrganizeUndo(operationIds) {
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
    applyOrganizeBatch(input) {
      const result = organizeCatalogImages(input);
      const changedCount = new Set([
        ...Object.values(result.tags.added).flat(),
        ...(result.collection?.addedImageIds ?? []),
      ]).size;
      return { operationId: result.operationId, changedCount };
    },
    undoOrganizeBatch(operationId) {
      const result = undoCatalogOrganize(operationId);
      if (!result) return null;
      return { alreadyUndone: result.alreadyUndone, skippedImageIds: result.skippedImageIds };
    },
  };
}
