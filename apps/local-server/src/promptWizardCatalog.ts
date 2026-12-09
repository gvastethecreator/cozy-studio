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
import { authoringSharp } from './sharpAuthoringAdapter';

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
      if (imageIds && imageIds.length > 0) {
        for (const id of imageIds.slice(0, cap)) {
          const item = getCatalogImage(id);
          if (item && !item.isDeleted) collected.push(item);
        }
      } else {
        const targets = workspaceIds && workspaceIds.length > 0 ? workspaceIds : [null];
        for (const wsId of targets) {
          if (collected.length >= cap) break;
          const page = queryCatalogDetails({
            ...(wsId ? { workspaceId: wsId } : { scope: 'all' }),
            ...(unorganizedOnly ? { unorganized: true } : {}),
            sort: 'desc',
            limit: Math.min(200, cap - collected.length),
          });
          collected.push(...page.images);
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
