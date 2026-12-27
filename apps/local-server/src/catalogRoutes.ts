import {
  errorServerText,
  serverText,
  withServerText,
} from '../../../packages/shared/src/serverMessages';
import { Hono, type HonoRequest } from 'hono';
import { rankedQuerySchema, type LibraryRanker } from '../../../packages/shared/src/catalogRanked';
import { referenceGroups } from './referenceGroups';
import {
  CATALOG_ORIGIN_FILTERS,
  ALREADY_IN_LIBRARY,
  CATALOG_PURGE_CONFIRMATION,
  CATALOG_SCOPES,
  CATALOG_SORT_OPTIONS,
  CatalogOrganizeError,
  CatalogOrganizeConflict,
  parseCatalogMoveInput,
  parseCatalogOrganizeInput,
  parseCatalogSmartRule,
  validateCatalogCollectionImageIds,
  validateCatalogCollectionName,
  refuseCatalogCollectionIdAsName,
  validateCatalogCollectionWorkspaceId,
  type CatalogCollectionPatch,
  type CatalogTagPatch,
  normalizeImageHashtag,
  validateTagColor,
  validateCollectionEmoji,
  isCatalogColorName,
  parseCatalogRenameInput,
  parseCatalogSearch,
  MAX_CATALOG_NAME_SUGGESTIONS,
} from '../../../packages/shared/src';

import type {
  CatalogBatchCommandResult,
  CatalogCommandFilter,
  CatalogMoveInput,
  CatalogMoveResult,
} from '../../../packages/shared/src';
import type { CatalogCommandResult } from './catalogCommands';
import type { StudioCatalogStore } from './catalogStore';
import type { WorkspaceFoldersResult } from './workspaceFolders';
import type {
  CollectionFolderApplyResult,
  CollectionFolderMembers,
  CollectionFolderPlan,
  CollectionFolderRenameRefusal,
  CollectionFolderSyncResult,
} from './collectionFolders';
import { studioMcpTools } from '../../../packages/shared/src/studioMcp';
import { getCatalogImage, moveCatalogImageFile } from './catalog';
import { previewWorkspaceMoves, undoWorkspaceMoves } from './workspaceMoveUndo';
import { collectionMoveScope, organizeUndoScope } from './collectionFolders';
import { serializeCatalogFileMoves, type undoFileMoveOperation } from './catalogFileMoves';
import { extractMetadata, type embedMetadata as embedMetadataFn } from './metadataEmbedder';
import type { getJob as getJobFn } from './db/jobs';
import { catalogImageMetadata, jobImageMetadata } from './providers/jobImageMetadata';
import {
  parseCatalogCursor,
  type updateCatalogImageFileSize as updateCatalogImageFileSizeFn,
} from './catalog';
import { scheduleCatalogColorAnalysis } from './catalogColors';
import { parseCatalogWildcard } from './catalogWildcards';
import { applyCatalogRename, previewCatalogRename, undoCatalogRename } from './catalogRename';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { getLibrary as getLibraryDefault } from './libraries';
import { getWorkspace } from './db/workspaces';
import { peekDefaultDb } from './db/connection';
import { storageVolume } from './studioStorage';
import { isPathInside } from './pathContainment';
import { isLocalStudioAction } from './localApiSecurity';
import { openContainingFolder as openContainingFolderDefault } from './openContainingFolder';
import { STUDIO_VERSION } from './studioVersion';

interface CatalogCommandsBoundary {
  update(
    id: string,
    patch: { isFavorite?: boolean; workspaceId?: string | null },
  ): CatalogCommandResult;
  softDelete(id: string): CatalogCommandResult;
  restore(id: string): CatalogCommandResult;
  moveImages(input: CatalogMoveInput): CatalogMoveResult;
  archiveByFilter(filters: CatalogCommandFilter): CatalogBatchCommandResult;
  restoreByFilter(
    filters: CatalogCommandFilter,
    options?: { keepDuplicates?: boolean },
  ): CatalogBatchCommandResult;
  purgeByFilter(filters: CatalogCommandFilter): CatalogBatchCommandResult;
}

export interface CreateCatalogRoutesDependencies {
  rankedSearch?: LibraryRanker;
  catalogStore: StudioCatalogStore;
  catalogCommands: CatalogCommandsBoundary;
  checkRestoreDuplicates?: () => boolean;
  embedMetadata: typeof embedMetadataFn;
  getJob: typeof getJobFn;
  updateCatalogImageFileSize: typeof updateCatalogImageFileSizeFn;
  publishEvent?: (type: string, payload: unknown) => void;
  getLibrary?: typeof getLibraryDefault;
  openContainingFolder?: typeof openContainingFolderDefault;
  /** Null when workspace is not the first output folder level. */
  applyWorkspaceFolders?: () => Promise<WorkspaceFoldersResult | null>;
  /** Moves the files of one File Move Log operation back. */
  undoFileMoves?: (operationId: string) => ReturnType<typeof undoFileMoveOperation>;
  /** Moves files to the folder of their Folder Collection after their collections change. */
  syncCollectionFolders?: (
    imageIds: readonly string[],
    formerFolder?: CollectionFolderMembers,
  ) => void;
  /** Renames a collection and moves its folder; a refusal keeps the old name (ADR 0018). */
  renameCollection?: (
    collectionId: string,
    patch: CatalogCollectionPatch & { name: string },
  ) => ReturnType<StudioCatalogStore['updateCollection']> | CollectionFolderRenameRefusal;
  /** A manual collection's workspace, folder and members, read before it is deleted. */
  readCollectionFolderMembers?: (collectionId: string) => CollectionFolderMembers | null;
  /** "Use as folder": null when the image is not in that manual collection. */
  chooseFolderCollection?: (
    imageId: string,
    collectionId: string,
  ) => CollectionFolderSyncResult | null;
  /** "Move images to collection folders": the plan, which moves nothing (ADR 0018). */
  previewCollectionFolders?: (workspaceId: string) => CollectionFolderPlan;
  /** Moves the planned files as one undoable operation; null while the folders do not apply. */
  applyCollectionFolders?: (workspaceId: string) => Promise<CollectionFolderApplyResult | null>;
  /** Starts reading missing palettes of a workspace (null: all) and returns how many are left. */
  scheduleColorAnalysis?: (workspaceId: string | null) => number;
  /**
   * Names from the enabled extension that contributes `imageNames`, keyed by image id; null when
   * none is enabled.
   */
  suggestImageNames?: (
    imageIds: string[],
  ) => Promise<{ extensionId: string; names: Record<string, string> } | null>;
}

async function readJsonRecord(request: { json: () => Promise<unknown> }) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('Expected an object.');
  }
  return body as Record<string, unknown>;
}

/** A purge without its confirm token answers code confirmation_required, like a reset. */
class ConfirmationRequiredError extends Error {}

function collectionError(error: unknown) {
  return {
    errorText: errorServerText(error),
    error: error instanceof Error ? error.message : 'Invalid collection',
  };
}

function jsonNotFound(c: { json: (payload: unknown, status: 404) => Response }) {
  return c.json(
    { error: 'Catalog image not found', errorText: serverText('library.missing') },
    404,
  );
}

/** A rule as JSON; undefined when it is missing or not a rule. */
function smartRuleFromQuery(value: string | null) {
  try {
    return value ? parseCatalogSmartRule(JSON.parse(value)) : undefined;
  } catch {
    return undefined;
  }
}

function catalogFiltersFromUrl(url: string) {
  const searchParams = new URL(url).searchParams;
  const scope = CATALOG_SCOPES.find((option) => option === searchParams.get('scope'));
  const origin = CATALOG_ORIGIN_FILTERS.find((option) => option === searchParams.get('origin'));
  const cursor = searchParams.get('cursor') || undefined;
  const color = searchParams.get('color');
  const rule = smartRuleFromQuery(searchParams.get('rule'));
  return {
    ...(searchParams.has('id') ? { id: searchParams.get('id')! } : {}),
    libraryId: searchParams.get('library_id'),
    workspaceId: searchParams.get('workspace_id'),
    ...(scope ? { scope } : {}),
    ...(origin ? { origin } : {}),
    recipeId: searchParams.has('recipe_id')
      ? searchParams.get('recipe_id') === 'default'
        ? null
        : searchParams.get('recipe_id')
      : undefined,
    sourceId: searchParams.get('source_id'),
    jobId: searchParams.get('job_id'),
    batchId: searchParams.get('batch_id'),
    ...(searchParams.has('has_model') && { hasModel: searchParams.get('has_model') === 'true' }),
    ...(searchParams.has('wildcard') ? { wildcard: searchParams.get('wildcard')! } : {}),
    collectionId: searchParams.get('collection_id') || undefined,
    unorganized: searchParams.get('unorganized') === 'true' || undefined,
    favorite: searchParams.has('favorite') ? searchParams.get('favorite') === 'true' : undefined,
    isDeleted: searchParams.get('deleted') === 'true',
    q: searchParams.get('q'),
    color: isCatalogColorName(color) ? color : undefined,
    ...(rule && { rule }),
    sort: CATALOG_SORT_OPTIONS.find((option) => option === searchParams.get('sort')),
    ...(cursor ? { cursor } : {}),
    offset: Number(searchParams.get('offset') || 0),
    limit: Number(searchParams.get('limit') || 50),
  };
}

function validateCatalogQueryParams(
  url: string,
  filters: ReturnType<typeof catalogFiltersFromUrl>,
  options: { allowCursor?: boolean } = {},
): string | null {
  const searchParams = new URL(url).searchParams;
  if (filters.wildcard !== undefined && !parseCatalogWildcard(filters.wildcard)) {
    return 'Invalid wildcard filter';
  }
  if (searchParams.has('sort') && !filters.sort) {
    return 'Invalid catalog sort';
  }
  if (searchParams.has('color') && !filters.color) {
    return 'Invalid catalog color';
  }
  if (searchParams.has('rule') && !filters.rule) {
    return 'Invalid smart collection rule';
  }
  if (searchParams.has('scope') && !filters.scope) {
    return 'Invalid catalog scope';
  }
  if (searchParams.has('origin') && !filters.origin) {
    return 'Invalid catalog origin';
  }
  if (options.allowCursor && filters.cursor) {
    const sort = filters.sort ?? 'desc';
    if ((sort !== 'desc' && sort !== 'asc') || !parseCatalogCursor(filters.cursor)) {
      return 'Invalid catalog cursor';
    }
  }
  return null;
}

async function readCatalogCommandFilter(
  request: { json: () => Promise<unknown> },
  action: 'archive' | 'restore' | 'purge',
) {
  const { confirm, keepDuplicates, ...raw } = await readJsonRecord(request);
  if (action === 'purge' && confirm !== CATALOG_PURGE_CONFIRMATION) {
    throw new ConfirmationRequiredError(
      `Send {"confirm":"${CATALOG_PURGE_CONFIRMATION}"} to permanently delete trashed images.`,
    );
  }
  if (
    (action !== 'purge' && confirm !== undefined) ||
    (keepDuplicates !== undefined &&
      (action !== 'restore' || typeof keepDuplicates !== 'boolean')) ||
    Object.keys(raw).some((key) => !['ids', 'workspaceId', 'batchId', 'isDeleted'].includes(key)) ||
    Object.keys(raw).length === 0 ||
    (raw.ids !== undefined &&
      (!Array.isArray(raw.ids) ||
        raw.ids.length === 0 ||
        raw.ids.some((id) => typeof id !== 'string' || id.trim().length === 0))) ||
    (raw.workspaceId !== undefined &&
      (typeof raw.workspaceId !== 'string' || raw.workspaceId.trim().length === 0)) ||
    (raw.batchId !== undefined &&
      (typeof raw.batchId !== 'string' || raw.batchId.trim().length === 0)) ||
    (raw.isDeleted !== undefined && typeof raw.isDeleted !== 'boolean')
  ) {
    throw new Error('Send a valid catalog command filter.');
  }
  const filter = {
    ids: Array.isArray(raw.ids) ? (raw.ids as string[]) : undefined,
    workspaceId: typeof raw.workspaceId === 'string' ? raw.workspaceId : undefined,
    batchId: typeof raw.batchId === 'string' ? raw.batchId : undefined,
    isDeleted: typeof raw.isDeleted === 'boolean' ? raw.isDeleted : undefined,
  } satisfies CatalogCommandFilter;
  return { filter, keepDuplicates: keepDuplicates === true };
}

// Each file needs its own durable move record. Keep those commits separate, but
// avoid flushing the same index pages every few pictures on a slow disk.
// Only synchronous commands may change the connection's checkpoint interval.
function runCatalogBatch<T>(count: number | undefined, run: () => T): T {
  const db = peekDefaultDb();
  if (!db?.filename || db.filename === ':memory:' || (count !== undefined && count < 32))
    return run();
  let freeBytes: number;
  try {
    // 8192 standard SQLite pages take 32 MiB. Leave room for other writes.
    freeBytes = storageVolume(path.dirname(db.filename)).libraryFreeBytes;
  } catch {
    return run();
  }
  if (freeBytes < 128 * 1024 * 1024) return run();
  const { wal_autocheckpoint: previous } = db
    .query<{ wal_autocheckpoint: number }, []>('PRAGMA wal_autocheckpoint')
    .get()!;
  if (!previous || previous >= 8192) return run();
  db.run('PRAGMA wal_autocheckpoint = 8192');
  try {
    return run();
  } finally {
    db.run(`PRAGMA wal_autocheckpoint = ${previous}`);
    // Do the remaining work here instead of stalling the next unrelated write.
    try {
      db.run('PRAGMA wal_checkpoint(PASSIVE)');
    } catch {
      // The moves already committed. The normal checkpoint will retry on a later write.
    }
  }
}

export function createCatalogRoutes({
  rankedSearch,
  catalogStore,
  catalogCommands,
  checkRestoreDuplicates = () => true,
  embedMetadata,
  getJob,
  updateCatalogImageFileSize,
  publishEvent,
  getLibrary = getLibraryDefault,
  openContainingFolder = openContainingFolderDefault,
  applyWorkspaceFolders,
  undoFileMoves,
  syncCollectionFolders,
  chooseFolderCollection,
  previewCollectionFolders,
  applyCollectionFolders,
  renameCollection,
  readCollectionFolderMembers,
  scheduleColorAnalysis = (workspaceId) =>
    scheduleCatalogColorAnalysis(workspaceId, { publishEvent }),
  suggestImageNames,
}: CreateCatalogRoutesDependencies) {
  const routes = new Hono();
  const syncMembers = (result: {
    collection?: { addedImageIds: string[] } | null;
    removedFrom?: { removedImageIds: string[] } | null;
  }) =>
    syncCollectionFolders?.([
      ...(result.collection?.addedImageIds ?? []),
      ...(result.removedFrom?.removedImageIds ?? []),
    ]);
  // Open windows refresh their Tags and Collections menus, including after agent changes.
  const publishOrganized = (changedCount: number, workspaceId?: string) =>
    publishEvent?.('catalog.batch_changed', {
      action: 'organize',
      changedCount,
      scope: workspaceId ? { kind: 'workspace', workspaceId } : { kind: 'all' },
    });

  routes.get('/tags', (c) => {
    try {
      if (c.req.query('scope') === 'all') {
        return c.json(catalogStore.listAllTags ? catalogStore.listAllTags() : []);
      }
      return c.json(
        catalogStore.listTags(validateCatalogCollectionWorkspaceId(c.req.query('workspace_id'))),
      );
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });
  routes.post('/tags', async (c) => {
    try {
      const body = await readJsonRecord(c.req);
      if (typeof body.name !== 'string')
        throw withServerText(new Error('Tag name is required.'), serverText('library.tagName'));
      return c.json(
        catalogStore.createTag(
          validateCatalogCollectionWorkspaceId(body.workspaceId),
          normalizeImageHashtag(body.name),
          validateTagColor(body.color ?? null),
        ),
        201,
      );
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });
  routes.patch('/tags/:name', async (c) => {
    try {
      const body = await readJsonRecord(c.req);
      const workspaceId = validateCatalogCollectionWorkspaceId(body.workspaceId);
      const patch: CatalogTagPatch = {};
      if (body.name !== undefined) {
        if (typeof body.name !== 'string')
          throw withServerText(new Error('Tag name is required.'), serverText('library.tagName'));
        patch.name = normalizeImageHashtag(body.name);
      }
      if (body.color !== undefined) patch.color = validateTagColor(body.color);
      if (!Object.keys(patch).length)
        throw withServerText(new Error('Send a name or color.'), serverText('library.tagEdit'));
      const updated = catalogStore.updateTag(workspaceId, c.req.param('name'), patch);
      if (!updated)
        return c.json({ error: 'Tag not found', errorText: serverText('library.tagMissing') }, 404);
      if (patch.name && patch.name !== c.req.param('name'))
        publishOrganized(updated.imageCount, workspaceId);
      return c.json(updated);
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });

  routes.get('/ranked', async (c) => {
    const workspace = c.req.query('workspace_id');
    if (!workspace || !getWorkspace(workspace))
      return c.json(
        { error: 'Unknown workspace.', errorText: serverText('library.workspace') },
        400,
      );
    try {
      if (rankedSearch) return c.json(await rankedSearch.status(workspace));
    } catch {
      /* Extension stopped. */
    }
    return c.json({ error: 'No active Library search extension.' }, 409);
  });

  routes.post('/ranked', async (c) => {
    const filters = catalogFiltersFromUrl(c.req.url);
    const error = validateCatalogQueryParams(c.req.url, filters);
    if (error) return c.json({ error }, 400);
    const workspaceId = filters.workspaceId;
    const query = rankedQuerySchema.safeParse(await c.req.json().catch(() => null));
    if (
      !query.success ||
      !workspaceId ||
      !getWorkspace(workspaceId) ||
      (filters.scope && filters.scope !== 'workspace') ||
      filters.isDeleted ||
      filters.origin === 'input' ||
      filters.cursor ||
      filters.sort ||
      parseCatalogSearch(filters.q ?? '').text ||
      !Number.isSafeInteger(filters.offset) ||
      filters.offset < 0 ||
      !Number.isSafeInteger(filters.limit) ||
      filters.limit < 1
    ) {
      return c.json({ error: 'Invalid workspace, filters or ranked query.' }, 400);
    }
    try {
      const search = rankedSearch;
      if (!search) return c.json({ error: 'Ranked search unavailable.' }, 409);
      const page = await catalogStore.queryRankedCatalog(
        { ...filters, workspaceId },
        query.data,
        search,
      );
      if (catalogStore.queryUsesColor?.(filters))
        return c.json({ ...page, colorPending: scheduleColorAnalysis(workspaceId) });
      return c.json(page);
    } catch {
      return c.json({ error: 'Ranked search is unavailable for this workspace or example.' }, 409);
    }
  });

  routes.get('/', (c) => {
    const filters = catalogFiltersFromUrl(c.req.url);
    const error = validateCatalogQueryParams(c.req.url, filters, { allowCursor: true });
    if (error) return c.json({ error }, 400);
    const page = catalogStore.queryCatalog(filters);
    // Palettes are read on demand: a query that uses color starts reading the missing ones and
    // reports how many are left; each finished batch reloads open Library views.
    const usesColor =
      catalogStore.queryUsesColor?.(filters) ?? Boolean(filters.color || filters.sort === 'color');
    if (filters.scope !== 'trash' && usesColor) {
      const colorPending = scheduleColorAnalysis(
        filters.scope === 'all' ? null : (filters.workspaceId ?? 'default'),
      );
      return c.json({ ...page, colorPending });
    }
    return c.json(page);
  });

  // Select all: the ids behind the Library's current query, not only its loaded pages.
  routes.get('/ids', (c) => {
    const filters = catalogFiltersFromUrl(c.req.url);
    const error = validateCatalogQueryParams(c.req.url, filters);
    if (error) return c.json({ error }, 400);
    return c.json(catalogStore.queryCatalogIds(filters));
  });

  routes.get('/collections', (c) => {
    try {
      const workspaceId = validateCatalogCollectionWorkspaceId(
        new URL(c.req.url).searchParams.get('workspace_id'),
      );
      const collections = catalogStore.listCollections(workspaceId);
      // A color rule counts only images whose palette is known. One background read per workspace
      // fills the missing ones; a list request during that read only reports what is left.
      if (!collections.some((collection) => collection.rule?.color)) return c.json(collections);
      const colorPending = scheduleColorAnalysis(workspaceId);
      return c.json(
        colorPending === 0
          ? collections
          : collections.map((collection) =>
              collection.rule?.color ? { ...collection, colorPending } : collection,
            ),
      );
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });

  routes.get('/suggestions', async (c) => {
    try {
      const workspaceId = validateCatalogCollectionWorkspaceId(c.req.query('workspace_id'));
      const source = c.req.query('source') ?? 'outputs';
      if (source !== 'outputs' && source !== 'references')
        throw new Error('Use source outputs or references.');
      if (source === 'outputs') return c.json(catalogStore.suggestOrganization(workspaceId));
      return c.json(await catalogStore.suggestReferences(workspaceId, referenceGroups));
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });

  routes.get('/unorganized-counts', (c) => c.json(catalogStore.countUnorganized()));

  routes.get('/facets', (c) => {
    try {
      const searchParams = new URL(c.req.url).searchParams;
      if (searchParams.get('scope') === 'trash') {
        const trash = catalogStore.listTrashFacets?.() ?? {
          totalCount: 0,
          totalFileSizeBytes: 0,
          workspaces: [],
        };
        return c.json({
          providers: [],
          recipes: [],
          styles: [],
          trash,
        });
      }
      if (searchParams.get('scope') === 'all') {
        return c.json(catalogStore.listFacets(null));
      }
      return c.json(
        catalogStore.listFacets(
          validateCatalogCollectionWorkspaceId(searchParams.get('workspace_id')),
        ),
      );
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });

  routes.post('/collections/selection', async (c) => {
    try {
      const body = await readJsonRecord(c.req);
      return c.json(
        catalogStore.listCollectionSelection(
          validateCatalogCollectionWorkspaceId(body.workspaceId),
          validateCatalogCollectionImageIds(body.imageIds),
        ),
      );
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });

  routes.post('/collections', async (c) => {
    try {
      const body = await readJsonRecord(c.req);
      const name = validateCatalogCollectionName(body.name);
      refuseCatalogCollectionIdAsName(name);
      const workspaceId = validateCatalogCollectionWorkspaceId(body.workspaceId);
      const input = {
        workspaceId,
        name,
        emoji: validateCollectionEmoji(body.emoji ?? null),
        ...(body.rule !== undefined && { rule: parseCatalogSmartRule(body.rule) }),
        imageIds:
          body.imageIds === undefined || (Array.isArray(body.imageIds) && !body.imageIds.length)
            ? []
            : validateCatalogCollectionImageIds(body.imageIds),
      };
      const created = await serializeCatalogFileMoves(workspaceId, () => {
        const collection = catalogStore.createCollection(input);
        if (collection.kind === 'manual' && input.imageIds.length)
          syncCollectionFolders?.(input.imageIds);
        return collection;
      });
      publishOrganized(created.imageCount, created.workspaceId);
      return c.json(created, 201);
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });

  routes.patch('/collections/:collectionId', async (c) => {
    try {
      const body = await readJsonRecord(c.req);
      const patch: CatalogCollectionPatch = {};
      if (body.rule !== undefined) patch.rule = parseCatalogSmartRule(body.rule);
      if (body.name !== undefined) {
        patch.name = validateCatalogCollectionName(body.name);
        refuseCatalogCollectionIdAsName(patch.name);
      }
      if (body.emoji !== undefined) patch.emoji = validateCollectionEmoji(body.emoji);
      if (body.addImageIds !== undefined) {
        patch.addImageIds = validateCatalogCollectionImageIds(body.addImageIds);
      }
      if (body.removeImageIds !== undefined) {
        patch.removeImageIds = validateCatalogCollectionImageIds(body.removeImageIds);
      }
      if (!Object.keys(patch).length) {
        throw new Error('Send a name, emoji, rule or image changes.');
      }
      const id = c.req.param('collectionId');
      const updated = await serializeCatalogFileMoves(collectionMoveScope(id), () => {
        const collection =
          patch.name !== undefined && renameCollection
            ? renameCollection(id, { ...patch, name: patch.name })
            : catalogStore.updateCollection(id, patch);
        if (collection && !('error' in collection))
          syncCollectionFolders?.([...(patch.addImageIds ?? []), ...(patch.removeImageIds ?? [])]);
        return collection;
      });
      if (!updated)
        return c.json(
          { error: 'Collection not found', errorText: serverText('library.collectionMissing') },
          404,
        );
      if ('error' in updated) return c.json(updated, 409);
      publishOrganized(updated.imageCount, updated.workspaceId);
      return c.json(updated);
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });

  routes.delete('/collections/:collectionId', (c) => {
    const id = c.req.param('collectionId');
    return serializeCatalogFileMoves(collectionMoveScope(id), () => {
      // Read first: the delete drops the members, and their files leave the collection folder.
      const former = readCollectionFolderMembers?.(id) ?? null;
      if (!catalogStore.deleteCollection(id)) {
        return c.json(
          { error: 'Collection not found', errorText: serverText('library.collectionMissing') },
          404,
        );
      }
      if (former?.imageIds.length) syncCollectionFolders?.(former.imageIds, former);
      publishOrganized(0, former?.workspaceId);
      return c.json({ ok: true });
    });
  });

  routes.get('/workspaces', (c) => {
    const searchParams = new URL(c.req.url).searchParams;
    return c.json(
      catalogStore.queryWorkspaceSummaries({
        libraryId: searchParams.get('library_id'),
        isDeleted: searchParams.get('deleted') === 'true',
      }),
    );
  });

  for (const action of ['archive', 'restore', 'purge'] as const) {
    routes.post(`/commands/${action}`, async (c) => {
      try {
        const { filter, keepDuplicates } = await readCatalogCommandFilter(c.req, action);
        if (action === 'restore' && !keepDuplicates && checkRestoreDuplicates())
          await catalogStore.prepareRestoreHashes(filter);
        return c.json(
          runCatalogBatch(filter.ids?.length, () =>
            action === 'restore'
              ? catalogCommands.restoreByFilter(filter, { keepDuplicates })
              : catalogCommands[`${action}ByFilter`](filter),
          ),
        );
      } catch (error) {
        return c.json(
          {
            ...collectionError(error),
            ...(error instanceof ConfirmationRequiredError && { code: 'confirmation_required' }),
          },
          400,
        );
      }
    });
  }

  routes.post('/commands/undo-file-moves', async (c) => {
    const body = await c.req.json().catch(() => null);
    const operationId = (body as { operationId?: unknown } | null)?.operationId;
    if (typeof operationId !== 'string' || !operationId.trim() || !undoFileMoves)
      return c.json({ error: 'Send the operationId of a file move.' }, 400);
    const result = await undoFileMoves(operationId.trim());
    if ('error' in result) {
      const messages = {
        unknown_operation: ['No file move has that operationId.', 404],
        already_undone: ['That file move was already undone.', 409],
        not_undoable: ['Rename the workspace again to undo a rename.', 409],
      } as const;
      const [error, status] = messages[result.error];
      return c.json({ error, code: result.error }, status);
    }
    if (result.movedCount)
      publishEvent?.('catalog.batch_changed', {
        action: 'move',
        changedCount: result.movedCount,
        scope: { kind: 'all' },
      });
    return c.json(result);
  });

  // Rename (ADR 0018): the preview moves nothing; apply needs its planToken.
  routes.post('/rename/preview', async (c) => {
    try {
      return c.json(previewCatalogRename(parseCatalogRenameInput(await readJsonRecord(c.req))));
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });

  routes.post('/commands/rename', async (c) => {
    let input;
    let planToken: unknown;
    try {
      const body = await readJsonRecord(c.req);
      planToken = body.planToken;
      input = parseCatalogRenameInput(body);
      if (typeof planToken !== 'string' || !planToken)
        throw new Error('Send the planToken of a rename preview.');
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
    const result = await applyCatalogRename(input, planToken as string);
    if ('error' in result)
      return c.json(
        {
          error: 'The Library changed since the preview. Check the new preview and apply again.',
          errorText: serverText('library.stale'),
          code: result.error,
          preview: result.preview,
        },
        409,
      );
    if (result.renamedCount)
      publishEvent?.('catalog.batch_changed', {
        action: 'rename',
        changedCount: result.renamedCount,
        scope: { kind: 'all' },
      });
    return c.json(result);
  });

  routes.post('/commands/rename/:operationId/undo', async (c) => {
    const result = await undoCatalogRename(c.req.param('operationId'));
    if ('error' in result)
      return result.error === 'already_undone'
        ? c.json(
            {
              error: 'That rename was already undone.',
              errorText: serverText('library.undone'),
              code: result.error,
            },
            409,
          )
        : c.json(
            {
              error: 'No rename has that operationId.',
              errorText: serverText('library.renameMissing'),
              code: result.error,
            },
            404,
          );
    if (result.movedCount || result.titleCount)
      publishEvent?.('catalog.batch_changed', {
        action: 'rename',
        changedCount: Math.max(result.movedCount, result.titleCount),
        scope: { kind: 'all' },
      });
    return c.json(result);
  });

  routes.post('/rename/suggest-names', async (c) => {
    try {
      const body = await readJsonRecord(c.req);
      const imageIds = body.imageIds;
      if (
        !Array.isArray(imageIds) ||
        !imageIds.length ||
        imageIds.length > MAX_CATALOG_NAME_SUGGESTIONS ||
        !imageIds.every((id) => typeof id === 'string' && id)
      )
        throw new Error(`Send 1-${MAX_CATALOG_NAME_SUGGESTIONS} imageIds.`);
      const result = await suggestImageNames?.(imageIds as string[]);
      if (!result)
        return c.json(
          {
            error: 'Enable an extension that proposes image names in Settings > Extensions.',
            errorText: serverText('library.suggestions'),
            code: 'no_names_extension',
          },
          409,
        );
      return c.json(result);
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });

  // The preview lists at most 50 moves; the counts cover all of them.
  routes.get('/collection-folders/preview', (c) => {
    try {
      const workspaceId = validateCatalogCollectionWorkspaceId(c.req.query('workspace_id'));
      const plan = previewCollectionFolders?.(workspaceId);
      if (!plan)
        return c.json(
          {
            error: 'Collection folders are not available.',
            errorText: serverText('library.folders'),
          },
          404,
        );
      const byCollection = new Map<string, number>();
      for (const move of plan.moves)
        byCollection.set(move.collection ?? '', (byCollection.get(move.collection ?? '') ?? 0) + 1);
      return c.json({
        workspaceId: plan.workspaceId,
        ready: plan.ready,
        moveCount: plan.moves.length,
        collections: [...byCollection].map(([name, count]) => ({ name: name || null, count })),
        moves: plan.moves.slice(0, 50),
        outsideCount: plan.outsideCount,
        missingCount: plan.missingCount,
      });
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });

  routes.post('/commands/apply-collection-folders', async (c) => {
    try {
      const body = await readJsonRecord(c.req);
      const workspaceId = validateCatalogCollectionWorkspaceId(body.workspaceId);
      const result = await applyCollectionFolders?.(workspaceId);
      if (!result)
        return c.json(
          {
            error: 'Turn on collection folders for this workspace and the workspace top folder.',
            errorText: serverText('library.enableFolders'),
          },
          409,
        );
      if (result.movedCount)
        publishEvent?.('catalog.batch_changed', {
          action: 'move',
          changedCount: result.movedCount,
          scope: { kind: 'workspace', workspaceId },
        });
      return c.json(result);
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });

  routes.post('/commands/apply-workspace-folders', async (c) => {
    const result = await applyWorkspaceFolders?.();
    if (!result)
      return c.json(
        {
          error: 'Turn on workspace folders in Settings before applying them.',
          errorText: serverText('library.saveFolders'),
        },
        409,
      );
    if (result.movedCount)
      publishEvent?.('catalog.batch_changed', {
        action: 'move',
        changedCount: result.movedCount,
        scope: { kind: 'all' },
      });
    return c.json(result);
  });

  routes.post('/commands/organize', async (c) => {
    try {
      const body = await c.req.json().catch(() => null);
      const input = parseCatalogOrganizeInput(body);
      const result = await serializeCatalogFileMoves(input.workspaceId, () => {
        const change = catalogStore.organizeImages(input);
        syncMembers(change);
        return change;
      });
      const changed = new Set([
        ...Object.values(result.tags.added).flat(),
        ...Object.values(result.tags.removed).flat(),
        ...(result.collection?.addedImageIds ?? []),
        ...(result.removedFrom?.removedImageIds ?? []),
      ]).size;
      if (changed) publishOrganized(changed, result.workspaceId);
      return c.json(result);
    } catch (error) {
      return c.json(
        {
          ...collectionError(error),
          ...(error instanceof CatalogOrganizeError &&
            error.imageIds && { imageIds: error.imageIds }),
        },
        // Input and organize errors are the caller's; a database failure is Studio's.
        error instanceof Error && error.name === 'SQLiteError' ? 500 : 400,
      );
    }
  });

  // Moves only to an existing workspace and never creates one.
  routes.post('/commands/move', async (c) => {
    try {
      const input = parseCatalogMoveInput(await c.req.json().catch(() => null));
      // A selection can leave several workspaces and enter another one.
      const result = await serializeCatalogFileMoves(null, () => {
        if (input.workspaceId !== 'default' && !getWorkspace(input.workspaceId)) return null;
        return runCatalogBatch(input.imageIds.length, () => catalogCommands.moveImages(input));
      });
      return result
        ? c.json(result)
        : c.json(
            {
              error: 'Unknown workspace.',
              errorText: serverText('library.workspace'),
              code: 'unknown_workspace',
            },
            404,
          );
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });

  routes.post('/commands/move/undo', async (c) => {
    const input = studioMcpTools.studio_undo_move.schema.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!input.success) return c.json({ error: 'Invalid move references.' }, 400);
    const { previewImageIds, moves } = input.data;
    if (previewImageIds) return c.json(previewWorkspaceMoves(previewImageIds));
    const result = await serializeCatalogFileMoves(null, () =>
      runCatalogBatch(moves!.length, () =>
        undoWorkspaceMoves(moves!, { getCatalogImage, moveCatalogImageFile }),
      ),
    );
    if (result.restored.length)
      publishEvent?.('catalog.batch_changed', {
        action: 'move',
        changedCount: result.restored.length,
        relocatedIds: result.restored,
        scope: { kind: 'selection' },
      });
    return c.json(result);
  });

  routes.get('/commands/organize/history', (c) => {
    try {
      const workspaceId = validateCatalogCollectionWorkspaceId(c.req.query('workspace_id'));
      return c.json(catalogStore.listOrganizeHistory(workspaceId, 20));
    } catch (error) {
      return c.json(collectionError(error), 400);
    }
  });

  routes.post('/commands/organize/:operationId/undo', async (c) => {
    try {
      const id = c.req.param('operationId');
      const result = await serializeCatalogFileMoves(organizeUndoScope(id), () => {
        const change = catalogStore.undoOrganize(id);
        if (change && !change.alreadyUndone) syncMembers(change);
        return change;
      });
      if (!result)
        return c.json(
          {
            error: 'Unknown or expired organize change.',
            errorText: serverText('library.expired'),
          },
          404,
        );
      if (!result.alreadyUndone) {
        publishOrganized(result.imageCount, result.workspaceId);
      }
      return c.json(result);
    } catch (error) {
      if (error instanceof CatalogOrganizeConflict)
        return c.json(
          {
            error: error.message,
            errorText: serverText('library.newer', { id: error.operationId }),
            code: 'newer_change',
            operationId: error.operationId,
          },
          409,
        );
      return c.json(collectionError(error), 500);
    }
  });

  routes.get('/:id', (c) => {
    const image = catalogStore.getCatalogImage(c.req.param('id'));
    if (!image) return jsonNotFound(c);
    return c.json(image);
  });

  // "Use as folder" (ADR 0018): the file moves to this collection's folder when the workspace has
  // collection folders on. A file that cannot move keeps the earlier Folder Collection.
  routes.post('/:id/folder-collection', async (c) => {
    const body = await c.req.json().catch(() => null);
    const collectionId = (body as { collectionId?: unknown } | null)?.collectionId;
    if (typeof collectionId !== 'string' || !collectionId)
      return c.json({ error: 'collectionId is required.' }, 400);
    const result = await serializeCatalogFileMoves(collectionMoveScope(collectionId), () =>
      chooseFolderCollection?.(c.req.param('id'), collectionId),
    );
    if (!result)
      return c.json(
        {
          error: 'The image is not in that manual collection.',
          errorText: serverText('library.membership'),
          code: 'not_member',
        },
        404,
      );
    if (result.failed.length)
      return c.json(
        {
          error: 'The file could not move. Nothing changed.',
          errorText: serverText('library.move'),
          ...result,
        },
        409,
      );
    const image = catalogStore.getCatalogImage(c.req.param('id'));
    publishOrganized(1, image?.workspaceId ?? undefined);
    return c.json(result);
  });

  routes.post('/:id/open-folder', async (c) => {
    if (!isLocalStudioAction(c.req)) {
      return c.json(
        {
          error: 'Open this image from Studio on this computer.',
          errorText: serverText('library.local'),
          code: 'local_action_unavailable',
        },
        403,
      );
    }
    const image = catalogStore.getCatalogImage(c.req.param('id'));
    if (!image || image.isDeleted) return jsonNotFound(c);
    const library = getLibrary(image.libraryId);
    if (
      !library ||
      !path.isAbsolute(image.filePath) ||
      !isPathInside(library.path, image.filePath)
    ) {
      return c.json(
        {
          error: 'The image must be inside its registered library.',
          errorText: serverText('library.outside'),
          code: 'unregistered_image_path',
        },
        400,
      );
    }
    let filePath: string;
    try {
      filePath = await realpath(image.filePath);
      if (!isPathInside(await realpath(library.path), filePath)) {
        return c.json(
          {
            error: 'The image must be inside its registered library.',
            errorText: serverText('library.outside'),
            code: 'unregistered_image_path',
          },
          400,
        );
      }
      if (!(await stat(filePath)).isFile()) throw new Error('Not a file.');
    } catch {
      return c.json(
        {
          error: 'The source image is no longer available.',
          errorText: serverText('library.source'),
          code: 'source_image_missing',
        },
        404,
      );
    }
    try {
      await openContainingFolder(filePath);
      return c.json({ ok: true });
    } catch {
      return c.json(
        {
          error: 'Could not open the containing folder.',
          errorText: serverText('library.open'),
          code: 'folder_open_failed',
        },
        500,
      );
    }
  });

  routes.patch('/:id', async (c) => {
    const body = await c.req
      .json<Record<string, unknown>>()
      .catch((): Record<string, unknown> => ({}));
    try {
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new Error('Expected an image update object.');
      }
      // Every tag write goes through the organize command.
      if (['tags', 'addTags', 'removeTags'].some((key) => key in body)) {
        throw new Error('Change tags with POST /api/catalog/commands/organize.');
      }
      const workspaceId: string | null | undefined =
        body.workspaceId === undefined || body.workspaceId === null
          ? body.workspaceId
          : validateCatalogCollectionWorkspaceId(body.workspaceId);
      // An unknown workspace throws before anything is written.
      const update = () =>
        catalogCommands.update(c.req.param('id'), {
          isFavorite: body.isFavorite as boolean | undefined,
          workspaceId,
        });
      const result =
        workspaceId === undefined ? update() : await serializeCatalogFileMoves(null, update);
      if (!result.ok) return jsonNotFound(c);
      return c.json(result.image);
    } catch (error) {
      return c.json(
        {
          errorText: errorServerText(error),
          error: error instanceof Error ? error.message : 'Invalid update',
        },
        400,
      );
    }
  });

  routes.delete('/:id', (c) => {
    const result = catalogCommands.softDelete(c.req.param('id'));
    if (!result.ok) return jsonNotFound(c);
    return c.json(result.image);
  });

  routes.post('/:id/restore', async (c) => {
    if (checkRestoreDuplicates())
      await catalogStore.prepareRestoreHashes({ ids: [c.req.param('id')] });
    const result = catalogCommands.restore(c.req.param('id'));
    if (!result.ok && result.reason === ALREADY_IN_LIBRARY) {
      return c.json(
        {
          error: 'These bytes are already in the Library; the image stays in the Trash.',
          errorText: serverText('library.duplicate'),
          code: ALREADY_IN_LIBRARY,
          duplicateOf: result.duplicateOf,
        },
        409,
      );
    }
    if (!result.ok) return jsonNotFound(c);
    return c.json(result.image);
  });

  routes.post('/:id/embed', async (c) => {
    const image = catalogStore.getCatalogImage(c.req.param('id'));
    if (!image) return jsonNotFound(c);
    const job = image.jobId ? getJob(image.jobId) : null;
    const metadata = job
      ? jobImageMetadata(job)
      : ((await extractMetadata(image.filePath)) ?? catalogImageMetadata(image));
    const result = await embedMetadata(image.filePath, {
      negativePrompt: image.negativePrompt,
      aspectRatio: image.aspectRatio,
      imageSize: image.imageSize,
      recipeId: image.recipeId,
      batchId: image.batchId,
      generatedAt: image.createdAt,
      studioVersion: STUDIO_VERSION,
      ...metadata,
      libraryId: image.libraryId,
      catalogId: image.id,
    });
    updateCatalogImageFileSize(image.id, result.bytesWritten);
    return c.json(result);
  });

  return routes;
}
