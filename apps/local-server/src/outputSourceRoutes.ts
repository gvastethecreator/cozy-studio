import { serializeCatalogFileMoves } from './catalogFileMoves';
import { serverText } from '../../../packages/shared/src/serverMessages';
import type { Database } from 'bun:sqlite';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import { Exit, Schema } from 'effect';
import {
  detectExternalOutputSourceCandidates,
  importExternalOutputSourceFiles,
  listExternalOutputSourceFiles,
  readExternalOutputSourceRegistry,
  registerExternalOutputSource,
  removeExternalOutputSource,
  resolveExternalOutputSourceFile,
} from './outputSources';
import { encodeResizedWebpFromBytes } from './imagePipeline';
import { resolveThumbnailMaxEdge } from './libraryAssetVariants';
import { readComfyConnection, updateComfyManualSettings } from './providers/comfy/comfyConnection';
import { readEditableStudioSettings, type StudioSettingsStorage } from './studioSettingsStore';
import type { registerCatalogImage } from './catalog';
import type { publishEvent } from './events';
import type { StudioLibrary } from './libraries';
import { ensureThumbnailVariant as ensureThumbnailVariantDefault } from './libraryAssetVariants';
import type {
  CatalogBatchChangedEventPayload,
  EditableStudioSettings,
} from '../../../packages/shared/src';

interface OutputSourceRoutesDependencies {
  settingsStorage: StudioSettingsStorage;
  readSettings: () => EditableStudioSettings;
  readDefaultLibrary: () => Pick<StudioLibrary, 'id' | 'path'>;
  readDatabase?: () => Database | undefined;
  registerCatalogImage: typeof registerCatalogImage;
  publishEvent: typeof publishEvent;
  ensureThumbnailVariant?: typeof ensureThumbnailVariantDefault;
  /** Encodes a small WebP preview in memory; nothing is written to disk. */
  encodeSourceThumbnail?: (filePath: string, maxEdge: number) => Promise<Uint8Array>;
}

const SOURCE_THUMBNAIL_MAX_EDGE = 160;

async function encodeSourceThumbnailDefault(filePath: string, maxEdge: number) {
  const encoded = await encodeResizedWebpFromBytes(new Uint8Array(await readFile(filePath)), {
    maxEdge,
    quality: 80,
  });
  return encoded.bytes;
}

const RegisterOutputSourceBoundarySchema = Schema.Struct({
  label: Schema.optional(Schema.String),
  path: Schema.String,
  providerId: Schema.optional(Schema.NullOr(Schema.String)),
});

const UpdateComfyManualSettingsBoundarySchema = Schema.Struct({
  folder: Schema.optional(Schema.NullOr(Schema.String)),
  serverUrl: Schema.optional(Schema.NullOr(Schema.String)),
});

const ImportOutputSourceBoundarySchema = Schema.Struct({
  files: Schema.optional(Schema.Array(Schema.String)),
  importAllNew: Schema.optional(Schema.Boolean),
  limit: Schema.optional(Schema.Number),
  workspaceId: Schema.optional(Schema.NullOr(Schema.String)),
});

function decodeImportOutputSourceBody(rawBody: unknown) {
  const strict = Schema.decodeUnknownExit(ImportOutputSourceBoundarySchema)(rawBody);
  if (Exit.isSuccess(strict)) return strict.value;

  if (typeof rawBody !== 'object' || rawBody === null || Array.isArray(rawBody)) {
    return null;
  }

  const raw = rawBody as {
    files?: unknown;
    importAllNew?: unknown;
    limit?: unknown;
    workspaceId?: unknown;
  };

  if (
    raw.files !== undefined &&
    (!Array.isArray(raw.files) || raw.files.some((item) => typeof item !== 'string'))
  ) {
    return null;
  }
  const importAllNew = raw.importAllNew === true ? true : undefined;
  if (!raw.files && !importAllNew) {
    return null;
  }

  let limit: number | undefined;
  if (typeof raw.limit === 'number') {
    limit = raw.limit;
  } else if (typeof raw.limit === 'string') {
    const parsed = Number.parseInt(raw.limit, 10);
    if (!Number.isFinite(parsed)) {
      return null;
    }
    limit = parsed;
  } else if (raw.limit !== undefined) {
    return null;
  }

  let workspaceId: string | null | undefined;
  if (raw.workspaceId === undefined) {
    workspaceId = undefined;
  } else if (raw.workspaceId === null || typeof raw.workspaceId === 'string') {
    workspaceId = raw.workspaceId;
  } else {
    return null;
  }

  return {
    files: raw.files as string[] | undefined,
    importAllNew,
    limit,
    workspaceId,
  };
}

export function createOutputSourceRoutes({
  settingsStorage,
  readSettings,
  readDefaultLibrary,
  readDatabase,
  registerCatalogImage,
  publishEvent,
  ensureThumbnailVariant = ensureThumbnailVariantDefault,
  encodeSourceThumbnail = encodeSourceThumbnailDefault,
}: OutputSourceRoutesDependencies) {
  const routes = new Hono();

  routes.get('/', async (c) => {
    const settings = readSettings();
    const libraryDir = readDefaultLibrary().path;
    const registry = readExternalOutputSourceRegistry(settingsStorage);
    const registeredPaths = new Set(
      registry.sources.map((source) => {
        const resolved = path.resolve(source.path);
        return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
      }),
    );
    const { comfyInstalls, comfy } = await readComfyConnection({
      storage: settingsStorage,
      libraryDir,
      registeredPaths,
      probe: new URL(c.req.url).searchParams.get('probe') === '1',
    });
    return c.json({
      registry,
      candidates: detectExternalOutputSourceCandidates({
        libraryDir,
        settings,
      }),
      comfyInstalls,
      comfy,
    });
  });

  routes.put('/comfy', async (c) => {
    const rawBody = await c.req.json().catch(() => null);
    const decoded = Schema.decodeUnknownExit(UpdateComfyManualSettingsBoundarySchema)(rawBody);
    if (Exit.isFailure(decoded)) {
      return c.json(
        {
          error: 'Invalid request body',
          errorText: serverText('job.body'),
          code: 'invalid_request_body',
          reason: 'ComfyUI settings payload is invalid.',
        },
        400,
      );
    }
    const result = updateComfyManualSettings({
      storage: settingsStorage,
      libraryDir: readDefaultLibrary().path,
      input: decoded.value,
    });
    if (!result.ok) return c.json({ error: result.problem, code: result.problem }, 400);
    return c.json(result.manual);
  });

  routes.post('/', async (c) => {
    const rawBody = await c.req
      .json()
      .catch(() => ({ __invalidJson: true }) as { __invalidJson: true });
    if (rawBody && typeof rawBody === 'object' && '__invalidJson' in rawBody) {
      return c.json(
        {
          error: 'Invalid request body',
          errorText: serverText('job.body'),
          code: 'invalid_json',
          reason: 'Request body must be valid JSON.',
        },
        400,
      );
    }

    const decodedBody = Schema.decodeUnknownExit(RegisterOutputSourceBoundarySchema)(rawBody);
    if (Exit.isFailure(decodedBody)) {
      return c.json(
        {
          error: 'Invalid request body',
          errorText: serverText('job.body'),
          code: 'invalid_request_body',
          reason: 'Output source payload is invalid.',
        },
        400,
      );
    }

    const result = registerExternalOutputSource({
      storage: settingsStorage,
      libraryDir: readDefaultLibrary().path,
      input: decodedBody.value,
    });

    if (!result.ok) {
      return c.json(
        { error: result.reason, errorText: serverText(`source.${result.reason}`) },
        400,
      );
    }

    publishEvent('output-source.registered', result.source);
    return c.json(result.source, 201);
  });

  routes.delete('/:id', (c) => {
    const result = removeExternalOutputSource({
      storage: settingsStorage,
      sourceId: c.req.param('id'),
    });
    if (!result.ok)
      return c.json(
        { error: result.reason, errorText: serverText(`source.${result.reason}`) },
        404,
      );
    publishEvent('output-source.removed', result.source);
    return c.json(result.source);
  });

  routes.get('/:id/files', async (c) => {
    const url = new URL(c.req.url);
    const result = await listExternalOutputSourceFiles({
      storage: settingsStorage,
      sourceId: c.req.param('id'),
      limit: Number(url.searchParams.get('limit') || 500),
      // Settings asks for these: the new images, the latest first.
      onlyNew: url.searchParams.get('onlyNew') === '1',
      newestFirst: url.searchParams.get('onlyNew') === '1',
      database: readDatabase?.(),
    });
    if (!result.ok)
      return c.json(
        { error: result.reason, errorText: serverText(`source.${result.reason}`) },
        404,
      );
    return c.json({
      source: result.source,
      files: result.files,
      skippedNonImageCount: result.skippedNonImageCount,
      alreadyImportedCount: result.alreadyImportedCount,
      hasMore: result.hasMore,
    });
  });

  // Read-only preview for the Settings import list. The browser caches it; the UI adds the
  // file's size and date to the URL, so a changed file gets a new preview.
  routes.get('/:id/files/thumbnail', async (c) => {
    const url = new URL(c.req.url);
    const resolved = resolveExternalOutputSourceFile({
      storage: settingsStorage,
      sourceId: c.req.param('id'),
      relativePath: url.searchParams.get('path') ?? '',
    });
    if (!resolved.ok) {
      const missing = resolved.reason === 'source_not_found' || resolved.reason === 'not_a_file';
      return c.json(
        { error: resolved.reason, errorText: serverText(`source.${resolved.reason}`) },
        missing ? 404 : 400,
      );
    }
    const maxEdge = resolveThumbnailMaxEdge(
      url.searchParams.get('max') ?? SOURCE_THUMBNAIL_MAX_EDGE,
    );
    let bytes: Uint8Array;
    try {
      bytes = await encodeSourceThumbnail(resolved.filePath, maxEdge);
    } catch {
      return c.json({ error: 'thumbnail_failed' }, 422);
    }
    return new Response(bytes, {
      headers: {
        'Content-Type': 'image/webp',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=86400',
      },
    });
  });

  routes.post('/:id/import', async (c) => {
    const rawBody = await c.req
      .json()
      .catch(() => ({ __invalidJson: true }) as { __invalidJson: true });
    if (rawBody && typeof rawBody === 'object' && '__invalidJson' in rawBody) {
      return c.json(
        {
          error: 'Invalid request body',
          errorText: serverText('job.body'),
          code: 'invalid_json',
          reason: 'Request body must be valid JSON.',
        },
        400,
      );
    }

    const decodedBody = decodeImportOutputSourceBody(rawBody);
    if (!decodedBody) {
      return c.json(
        {
          error: 'Invalid request body',
          errorText: serverText('job.body'),
          code: 'invalid_request_body',
          reason: 'Output source import payload is invalid.',
        },
        400,
      );
    }

    const library = readDefaultLibrary();
    const result = await serializeCatalogFileMoves(null, () =>
      importExternalOutputSourceFiles({
        storage: settingsStorage,
        sourceId: c.req.param('id'),
        libraryDir: library.path,
        database: readDatabase?.(),
        input: decodedBody as {
          files?: string[];
          importAllNew?: boolean;
          limit?: number;
          workspaceId?: string | null;
        },
        registerCatalogImage: (input) => registerCatalogImage({ ...input, libraryId: library.id }),
        ensureThumbnailVariant,
        duplicatePolicy: readEditableStudioSettings(settingsStorage).duplicateImports,
      }),
    );
    if (!result.ok)
      return c.json(
        { error: result.reason, errorText: serverText(`source.${result.reason}`) },
        400,
      );
    publishEvent('output-source.imported', result.result);
    // Open Library windows listen for catalog events, so new imports appear without a reload.
    if (result.result.imported.length > 0) {
      publishEvent('catalog.batch_changed', {
        action: 'import',
        changedCount: result.result.imported.length,
        scope: decodedBody.workspaceId
          ? { kind: 'workspace', workspaceId: decodedBody.workspaceId }
          : { kind: 'all' },
      } satisfies CatalogBatchChangedEventPayload);
    }
    return c.json(result.result, 201);
  });

  return routes;
}
