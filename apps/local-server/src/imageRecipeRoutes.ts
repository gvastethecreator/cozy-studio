import { normalizeWorkspaceId } from '../../../packages/shared/src/workspaceContracts';
import { liveEditSource } from '../../../packages/shared/src/generationContracts';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import {
  COZY_RECIPE_INSPECT_MAX_BYTES,
  type ImageRecipeInspection,
  type ImageRecipeMetadata,
} from '../../../packages/shared/src/cozyRecipe';
import { serverText, type ServerMessageCode } from '../../../packages/shared/src/serverMessages';
import { isRecord, type CatalogImage } from '../../../packages/shared/src/types';
import { getCatalogImage } from './catalog';
import { getCatalogModel } from './catalogModels';
import { currentModelStorePath } from './models/modelStore';
import { getDb } from './db/connection';
import {
  extractImageMetadata,
  sniffImageExtension,
  stripGenerationMetadata,
} from './metadataEmbedder';

/** At most this many same-size Catalog Entries are hashed for one reference. */
const MAX_HASH_CANDIDATES = 200;
const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export interface ImageRecipeRoutesDependencies {
  getCatalogImage: (id: string) => CatalogImage | null;
  /** Live Catalog Entries whose recorded file size is exactly `bytes`. */
  listCatalogImagesBySize: (bytes: number, limit: number, sha256: string) => CatalogImage[];
}

export function listCatalogImagesBySize(bytes: number, limit: number, sha256: string) {
  // Rank known matches before the scan limit. The file itself is still verified below.
  const rows = getDb()
    .query(
      `SELECT id FROM catalog_images INDEXED BY idx_catalog_deleted_workspace_created_cover
       WHERE is_deleted = 0 AND file_size_bytes = ?
       ORDER BY CASE WHEN content_sha256 = ? THEN 0 ELSE 1 END, created_at DESC, rowid LIMIT ?`,
    )
    .all(bytes, sha256, limit) as { id: string }[];
  return rows
    .map((row) => getCatalogImage(row.id))
    .filter((image): image is CatalogImage => image !== null);
}

function fileSha256(filePath: string, expectedBytes: number) {
  try {
    if (!existsSync(filePath) || statSync(filePath).size !== expectedBytes) return null;
    return createHash('sha256').update(readFileSync(filePath)).digest('hex');
  } catch {
    return null;
  }
}

function attachmentHeader(filename: string) {
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename*=UTF-8''${encoded}`;
}

/** Read-only recipe inspection and metadata-free downloads (ADR 0015). */
export function createImageRecipeRoutes(deps: ImageRecipeRoutesDependencies) {
  const routes = new Hono();

  function inspect(
    recipe: ImageRecipeMetadata | null,
    workspaceId: string | undefined,
    output?: CatalogImage,
  ) {
    // Only the local output knows which original was edited. Never infer it from
    // re-encoded bytes or let portable metadata name a Library entry.
    const assets =
      output?.jobId &&
      output.origin === 'generated' &&
      recipe &&
      output.recipeId === recipe.recipeId &&
      output.generationConfig?.attachments;
    const local = Array.isArray(assets) ? assets : [];
    const input = local[0];
    const id = isRecord(input) && input.role === 'input' && input.sourceCatalogId;
    const original = typeof id === 'string' && id ? deps.getCatalogImage(id) : null;
    const live = liveEditSource(original, workspaceId);
    const references = (recipe?.references ?? []).map((reference, index) => {
      if (id && index === 0 && reference.role === 'input')
        return { ...reference, catalogImage: live };
      if (id && recipe?.workflow && index === 1 && reference.role === 'reference') {
        const guide = local[1];
        const url = isRecord(guide) && guide.sourceUrl;
        const verified =
          live &&
          isRecord(guide) &&
          guide.role === 'reference' &&
          typeof url === 'string' &&
          url.startsWith('/library/') &&
          url.includes('/.studio/inputs/' + reference.sha256 + '.') &&
          typeof guide.localPath === 'string' &&
          fileSha256(guide.localPath, reference.bytes) === reference.sha256;
        return { ...reference, catalogImage: null, ...(verified && { jobGuideUrl: url }) };
      }
      const candidates = deps
        .listCatalogImagesBySize(reference.bytes, MAX_HASH_CANDIDATES, reference.sha256)
        .sort(
          (left, right) =>
            Number(right.workspaceId === workspaceId) - Number(left.workspaceId === workspaceId),
        );
      const catalogImage =
        candidates.find(
          (image) =>
            !image.isDeleted &&
            image.sourceExists !== false &&
            fileSha256(image.filePath, reference.bytes) === reference.sha256,
        ) ?? null;
      return { ...reference, catalogImage };
    });
    return { recipe, references } satisfies ImageRecipeInspection;
  }

  routes.post('/recipe/inspect', async (c) => {
    const declared = Number(c.req.header('Content-Length') ?? 0);
    if (declared > COZY_RECIPE_INSPECT_MAX_BYTES)
      return c.json({ error: 'Choose an image up to 64 MiB.' }, 413);
    const bytes = Buffer.from(await c.req.arrayBuffer());
    if (bytes.length > COZY_RECIPE_INSPECT_MAX_BYTES)
      return c.json({ error: 'Choose an image up to 64 MiB.' }, 413);
    const extension = sniffImageExtension(bytes);
    if (!extension) return c.json({ error: 'Choose a PNG, JPEG or WebP image.' }, 400);
    return c.json(inspect(extractImageMetadata(bytes, extension), c.req.query('workspace_id')));
  });

  routes.get('/:id/recipe', (c) => {
    const image = deps.getCatalogImage(c.req.param('id'));
    const missing = (code: ServerMessageCode, error: string) =>
      c.json({ error, errorText: serverText(code) }, 404);
    if (!image) return missing('library.missing', 'Catalog image not found');
    if (image.isDeleted && image.sourceExists === false)
      return missing(
        'library.trashFileMissing',
        'This image is in Trash and its file is unavailable. Recover it from a backup or choose another image.',
      );
    if (image.isDeleted)
      return missing(
        'library.imageTrashed',
        'This image is in Trash. Restore it before reusing its settings.',
      );
    let bytes: Buffer;
    try {
      bytes = readFileSync(image.filePath);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR')
        return missing(
          'library.imageFileMissing',
          'The image file is missing. Put it back in its original folder or choose another image.',
        );
      return c.json(
        {
          error:
            'Studio could not read the image file. Check file permissions or choose another image.',
          errorText: serverText('library.imageUnreadable'),
        },
        422,
      );
    }
    const recipe = extractImageMetadata(bytes, path.extname(image.filePath));
    return c.json(
      inspect(
        recipe,
        c.req.query('workspace_id') ?? normalizeWorkspaceId(image.workspaceId),
        image,
      ),
    );
  });

  routes.get('/:id/original', (c) => {
    const image = deps.getCatalogImage(c.req.param('id'));
    if (!image) return c.json({ error: 'Not found' }, 404);
    const extension = path.extname(image.filePath).toLowerCase();
    const mimeType = MIME_TYPES[extension];
    if (!mimeType) return c.json({ error: 'Unsupported image format' }, 400);
    let bytes: Buffer;
    try {
      bytes = readFileSync(image.filePath);
      if (c.req.query('stripMetadata') === 'true')
        bytes = stripGenerationMetadata(bytes, extension);
    } catch (error) {
      if (!existsSync(image.filePath)) return c.json({ error: 'The image file is missing.' }, 404);
      return c.json(
        { error: error instanceof Error ? error.message : 'Could not read the image.' },
        422,
      );
    }
    return c.body(new Uint8Array(bytes), 200, {
      'Content-Type': mimeType,
      'Content-Disposition': attachmentHeader(path.basename(image.filePath)),
      'Cache-Control': 'no-store',
    });
  });

  // The entry's Model Attachment for the viewer, or with `download=1` for Export model (ADR 0023).
  routes.get('/:id/model', (c) => {
    const image = deps.getCatalogImage(c.req.param('id'));
    const model = image && getCatalogModel(image.id);
    if (!image || !model) return c.json({ error: 'This image has no 3D model.' }, 404);
    let bytes: Buffer;
    try {
      bytes = readFileSync(currentModelStorePath(model.sha256));
    } catch {
      return c.json({ error: 'The 3D model file is missing.' }, 404);
    }
    const stem =
      image.title?.replace(/[<>:"/\\|?*\p{Cc}]+/gu, ' ').trim() || path.parse(image.filePath).name;
    return c.body(new Uint8Array(bytes), 200, {
      'Content-Type': 'model/gltf-binary',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      ...(c.req.query('download') === '1' && {
        'Content-Disposition': attachmentHeader(`${stem}.glb`),
      }),
    });
  });

  return routes;
}
