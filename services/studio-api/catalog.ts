import { MAX_CATALOG_MOVE_IMAGES } from '../../packages/shared/src/catalogCollections';
import { CATALOG_PURGE_CONFIRMATION } from '../../packages/shared/src/types';
import type {
  CatalogBatchCommandResult,
  CatalogMoveResult,
  CatalogMoveReference,
  CatalogMoveUndoResult,
  CatalogCollection,
  CatalogCollectionPatch,
  CatalogCollectionSelection,
  CatalogColorName,
  CatalogSmartRule,
  CatalogFacets,
  CatalogOrganizeInput,
  CatalogOrganizeResult,
  CatalogOrganizeSuggestion,
  CatalogOrganizeUndoResult,
  CatalogOrganizeHistoryEntry,
  CatalogTag,
  CatalogTagPatch,
  CatalogCommandFilter,
  CatalogIdsPage,
  CatalogImage,
  CatalogOriginFilter,
  CatalogPage,
  CatalogScope,
  CatalogSortOption,
  CatalogWorkspaceSummary,
  CatalogRenameInput,
  CatalogRenamePreview,
  CatalogRenameResult,
  CatalogRenameUndoResult,
  StudioLibrary,
} from '../../packages/shared/src';
import { getStudioApiBase, request } from './http';
import {
  rankedStatusSchema,
  type RankedAction,
  type RankedQuery,
  type RankedStatus,
} from '../../packages/shared/src/catalogRanked';

export async function listLibraries() {
  return request<StudioLibrary[]>('/api/libraries');
}

export interface CatalogQueryParams {
  ranked?: RankedQuery;
  id?: string;
  workspaceId?: string;
  scope?: CatalogScope;
  origin?: CatalogOriginFilter;
  recipeId?: string | null;
  libraryId?: string;
  jobId?: string;
  batchId?: string;
  favorite?: boolean;
  collectionId?: string;
  /** Only images with no tags and no collection in their workspace. */
  unorganized?: boolean;
  /** Only images that keep a 3D model (ADR 0023). */
  hasModel?: boolean;
  /** Only images where this named color covers a real share of the picture. */
  color?: CatalogColorName;
  /** What a smart collection with this rule would match. */
  rule?: CatalogSmartRule;
  deleted?: boolean;
  q?: string;
  sort?: CatalogSortOption;
  cursor?: string;
  offset?: number;
  limit?: number;
}

export function buildCatalogQuery(params: CatalogQueryParams = {}) {
  const search = new URLSearchParams();
  if (params.id) search.set('id', params.id);
  if (params.workspaceId) search.set('workspace_id', params.workspaceId);
  if (params.scope) search.set('scope', params.scope);
  if (params.origin) search.set('origin', params.origin);
  if (params.collectionId) search.set('collection_id', params.collectionId);
  if (params.unorganized) search.set('unorganized', 'true');
  if (params.hasModel) search.set('has_model', 'true');
  if (params.color) search.set('color', params.color);
  if (params.rule) search.set('rule', JSON.stringify(params.rule));
  if (params.recipeId !== undefined) search.set('recipe_id', params.recipeId ?? 'default');
  if (params.libraryId) search.set('library_id', params.libraryId);
  if (params.jobId) search.set('job_id', params.jobId);
  if (params.batchId) search.set('batch_id', params.batchId);
  if (params.favorite !== undefined) search.set('favorite', String(params.favorite));
  if (params.deleted !== undefined) search.set('deleted', String(params.deleted));
  if (params.q) search.set('q', params.q);
  if (params.sort) search.set('sort', params.sort);
  if (params.cursor) search.set('cursor', params.cursor);
  if (params.offset !== undefined) search.set('offset', String(params.offset));
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  return search.size > 0 ? `?${search.toString()}` : '';
}

export async function queryCatalog(params: CatalogQueryParams = {}) {
  if (params.ranked) {
    return request<CatalogPage>(`/api/catalog/ranked${buildCatalogQuery(params)}`, {
      method: 'POST',
      body: JSON.stringify(params.ranked),
    });
  }
  return request<CatalogPage>(`/api/catalog${buildCatalogQuery(params)}`);
}

export function rankedSearchStatus(workspaceId: string) {
  return request<RankedStatus>(`/api/catalog/ranked${buildCatalogQuery({ workspaceId })}`);
}

export async function changeRankedSearch(
  extensionId: string,
  workspaceId: string,
  action: RankedAction,
  status: RankedStatus | null,
  confirm?: 'purge-index',
) {
  const base = '/api/ext/' + encodeURIComponent(extensionId);
  const post = (body: object) => ({
    method: 'POST',
    headers: { 'X-Requested-With': 'CozyStudio' },
    body: JSON.stringify(body),
  });
  if (action === 'activate' && status?.modelId)
    await request(base + '/runtime/download', post({ modelId: status.modelId }));
  if (action === 'disable' && status?.phase === 'downloading')
    await request(base + '/runtime/cancel', post({}));
  return rankedStatusSchema.parse(
    await request(base + '/search/action', post({ workspaceId, action, confirm })),
  );
}

/** Ids of every entry the query matches (capped at MAX_CATALOG_SELECT_IDS), for select all. */
export async function queryCatalogIds(
  params: Omit<CatalogQueryParams, 'offset' | 'limit' | 'ranked'>,
) {
  return request<CatalogIdsPage>(`/api/catalog/ids${buildCatalogQuery(params)}`);
}

export async function getCatalogImageDetail(imageId: string) {
  return request<CatalogImage>(`/api/catalog/${encodeURIComponent(imageId)}`);
}

export async function fetchCatalogModel(
  imageId: string,
  options: { signal?: AbortSignal; download?: boolean } = {},
) {
  const response = await fetch(
    `${getStudioApiBase()}/api/catalog/${encodeURIComponent(imageId)}/model${options.download ? '?download=1' : ''}`,
    { signal: options.signal },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Model request failed (${response.status}).`);
  return response;
}

export async function openCatalogImageFolder(imageId: string): Promise<void> {
  await request<{ ok: true }>(`/api/catalog/${encodeURIComponent(imageId)}/open-folder`, {
    method: 'POST',
    headers: { 'X-Requested-With': 'CozyStudio' },
  });
}

export async function queryCatalogWorkspaceSummaries(
  params: Pick<CatalogQueryParams, 'deleted'> = {},
) {
  const search = new URLSearchParams();
  if (params.deleted !== undefined) search.set('deleted', String(params.deleted));
  return request<CatalogWorkspaceSummary[]>(
    `/api/catalog/workspaces${search.size > 0 ? `?${search.toString()}` : ''}`,
  );
}

/** Favorite or workspace. Tags change through organizeCatalogImages. */
export async function updateCatalogImage(
  imageId: string,
  patch: { isFavorite?: boolean; workspaceId?: string | null },
) {
  return request<CatalogImage>(`/api/catalog/${encodeURIComponent(imageId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

/**
 * Moves images to an existing workspace, file and catalog entry together, in calls of up to
 * MAX_CATALOG_MOVE_IMAGES. A failed image did not move; its id is in retryImageIds.
 */
export async function moveCatalogImages(workspaceId: string, imageIds: string[]) {
  const total: CatalogMoveResult = {
    workspaceId,
    moved: [],
    skipped: [],
    failed: [],
    retryImageIds: [],
  };
  for (let start = 0; start < imageIds.length; start += MAX_CATALOG_MOVE_IMAGES) {
    const result = await request<CatalogMoveResult>('/api/catalog/commands/move', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId,
        imageIds: imageIds.slice(start, start + MAX_CATALOG_MOVE_IMAGES),
      }),
    });
    total.moved.push(...result.moved);
    total.skipped.push(...result.skipped);
    total.failed.push(...result.failed);
    total.retryImageIds.push(...result.retryImageIds);
  }
  return total;
}

export async function previewMoveUndo(imageIds: string[]) {
  const refs: (CatalogMoveReference & { fromWorkspaceId: string })[] = [];
  for (let i = 0; i < imageIds.length; i += MAX_CATALOG_MOVE_IMAGES) {
    const previewImageIds = imageIds.slice(i, i + MAX_CATALOG_MOVE_IMAGES);
    refs.push(
      ...(await request<typeof refs>('/api/catalog/commands/move/undo', {
        method: 'POST',
        body: JSON.stringify({ previewImageIds }),
      })),
    );
  }
  return refs;
}

export async function undoWorkspaceMoves(moved: CatalogMoveReference[]) {
  const result: CatalogMoveUndoResult = {
    restored: [],
    skipped: [],
    missingCollections: [],
    renamedCollections: [],
  };
  for (let end = moved.length; end > 0; end -= MAX_CATALOG_MOVE_IMAGES) {
    const moves = moved
      .slice(Math.max(0, end - MAX_CATALOG_MOVE_IMAGES), end)
      .map(({ id, operationId }) => ({ id, operationId }));
    const batch = await request<CatalogMoveUndoResult>('/api/catalog/commands/move/undo', {
      method: 'POST',
      body: JSON.stringify({ moves }),
    });
    result.restored.push(...batch.restored);
    result.skipped.push(...batch.skipped);
    result.missingCollections.push(...batch.missingCollections);
    result.renamedCollections.push(...batch.renamedCollections);
  }
  return result;
}

/** Moves existing Output Folder images into their workspace folders. */
export async function applyWorkspaceFolders() {
  return request<{
    matchedCount: number;
    movedCount: number;
    failed: { id: string; message: string }[];
    /** The File Move Log operation that undo-file-moves takes; null when nothing moved. */
    operationId: string | null;
  }>('/api/catalog/commands/apply-workspace-folders', { method: 'POST' });
}

/** Moves the files of one File Move Log operation back to where they were. */
export async function undoFileMoves(operationId: string) {
  return request<{
    operationId: string;
    movedCount: number;
    skipped: { id: string; reason: string }[];
  }>('/api/catalog/commands/undo-file-moves', {
    method: 'POST',
    body: JSON.stringify({ operationId }),
  });
}

/** New file names and titles for the images, in order; renames nothing. */
export async function previewCatalogRename(input: CatalogRenameInput, signal?: AbortSignal) {
  return request<CatalogRenamePreview>('/api/catalog/rename/preview', {
    method: 'POST',
    body: JSON.stringify(input),
    signal,
  });
}

/** Renames as the preview with this planToken showed; a changed Library answers 409 plan_stale. */
export async function renameCatalogImages(input: CatalogRenameInput, planToken: string) {
  return request<CatalogRenameResult>('/api/catalog/commands/rename', {
    method: 'POST',
    body: JSON.stringify({ ...input, planToken }),
  });
}

export async function undoCatalogRename(operationId: string) {
  return request<CatalogRenameUndoResult>(
    `/api/catalog/commands/rename/${encodeURIComponent(operationId)}/undo`,
    { method: 'POST' },
  );
}

/** Names from the enabled extension that proposes them, for a few images at a time. */
export async function suggestCatalogImageNames(imageIds: string[]) {
  return request<{ extensionId: string; names: Record<string, string> }>(
    '/api/catalog/rename/suggest-names',
    { method: 'POST', body: JSON.stringify({ imageIds }) },
  );
}

export interface CollectionFolderPreview {
  workspaceId: string;
  ready: boolean;
  moveCount: number;
  /** name null: back to the workspace folder. */
  collections: { name: string | null; count: number }[];
  moves: { imageId: string; from: string; to: string; collection: string | null }[];
  outsideCount: number;
  missingCount: number;
}

/** "Move images to collection folders" without moving anything (ADR 0018). */
export async function previewCollectionFolders(workspaceId: string) {
  return request<CollectionFolderPreview>(
    `/api/catalog/collection-folders/preview?workspace_id=${encodeURIComponent(workspaceId)}`,
  );
}

/** Moves the previewed files as one operation that undoFileMoves takes. */
export async function applyCollectionFolders(workspaceId: string) {
  return request<{
    matchedCount: number;
    movedCount: number;
    failed: { id: string; message: string }[];
    operationId: string | null;
  }>('/api/catalog/commands/apply-collection-folders', {
    method: 'POST',
    body: JSON.stringify({ workspaceId }),
  });
}

/** One transaction: a rejected call changes nothing and names the images at fault. */
export async function organizeCatalogImages(input: CatalogOrganizeInput) {
  return request<CatalogOrganizeResult>('/api/catalog/commands/organize', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getCatalogOrganizeSuggestions(
  workspaceId: string,
  source: 'outputs' | 'references' = 'outputs',
) {
  return request<CatalogOrganizeSuggestion>(
    `/api/catalog/suggestions?${new URLSearchParams({ workspace_id: workspaceId, source })}`,
  );
}

export async function deleteCatalogImage(imageId: string) {
  return request<CatalogImage>(`/api/catalog/${encodeURIComponent(imageId)}`, { method: 'DELETE' });
}

export async function undoCatalogOrganize(operationId: string) {
  return request<CatalogOrganizeUndoResult>(
    `/api/catalog/commands/organize/${encodeURIComponent(operationId)}/undo`,
    { method: 'POST' },
  );
}

export async function listCatalogOrganizeHistory(workspaceId: string) {
  return request<CatalogOrganizeHistoryEntry[]>(
    `/api/catalog/commands/organize/history?workspace_id=${encodeURIComponent(workspaceId)}`,
  );
}

export async function restoreCatalogImage(imageId: string) {
  return request<CatalogImage>(`/api/catalog/${encodeURIComponent(imageId)}/restore`, {
    method: 'POST',
  });
}

export async function archiveCatalogByFilter(filter: CatalogCommandFilter) {
  return request<CatalogBatchCommandResult>('/api/catalog/commands/archive', {
    method: 'POST',
    body: JSON.stringify(filter),
  });
}

/**
 * Archived images whose bytes are already a live image of their workspace stay in the Trash
 * (`skipped`); `keepDuplicates` restores them anyway, as Undo of a move to the Trash does.
 */
export async function restoreCatalogByFilter(
  filter: CatalogCommandFilter & { keepDuplicates?: boolean },
) {
  return request<CatalogBatchCommandResult>('/api/catalog/commands/restore', {
    method: 'POST',
    body: JSON.stringify(filter),
  });
}

export async function listCatalogCollections(workspaceId: string) {
  const search = new URLSearchParams({ workspace_id: workspaceId });
  return request<CatalogCollection[]>(`/api/catalog/collections?${search}`);
}

export async function getCatalogFacets(workspaceId?: string | null) {
  const query = workspaceId ? `workspace_id=${encodeURIComponent(workspaceId)}` : 'scope=all';
  return request<CatalogFacets>(`/api/catalog/facets?${query}`);
}

export async function getCatalogTrashFacets() {
  return request<CatalogFacets>('/api/catalog/facets?scope=trash');
}

export async function createCatalogCollection(input: {
  workspaceId: string;
  name: string;
  emoji?: string | null;
  imageIds?: string[];
  rule?: CatalogSmartRule;
}) {
  return request<CatalogCollection>('/api/catalog/collections', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export const CATALOG_ORGANIZATION_CHANGED = 'studio:catalog-organization-changed';

export function notifyCatalogOrganizationChanged(result?: CatalogOrganizeResult) {
  window.dispatchEvent(new CustomEvent(CATALOG_ORGANIZATION_CHANGED, { detail: result }));
}

/** Tag colors changed in one workspace: lists patch the colors and keep their counts. */
export const CATALOG_TAG_APPEARANCE_CHANGED = 'studio:catalog-tag-appearance-changed';

export interface CatalogTagAppearanceDetail {
  workspaceId: string;
  tagColors: { name: string; color: string | null }[];
}

export function notifyCatalogTagAppearanceChanged(detail: CatalogTagAppearanceDetail) {
  window.dispatchEvent(new CustomEvent(CATALOG_TAG_APPEARANCE_CHANGED, { detail }));
}

/** A `CustomEvent<WorkspaceAppearanceChangedEventPayload>` from an agent. */
export const WORKSPACE_APPEARANCE_CHANGED = 'studio:workspace-appearance-changed';

/** A `CustomEvent<string>` with the workspace id of a new Catalog Entry. */
export const CATALOG_WORKSPACE_SEEN = 'studio:catalog-workspace-seen';

export function listCatalogTags(workspaceId: string, options?: { scope?: 'all' }) {
  if (options?.scope === 'all' || workspaceId === '@all') {
    return request<CatalogTag[]>('/api/catalog/tags?scope=all');
  }
  return request<CatalogTag[]>(
    `/api/catalog/tags?${new URLSearchParams({ workspace_id: workspaceId })}`,
  );
}

export function createCatalogTag(input: {
  workspaceId: string;
  name: string;
  color: string | null;
}) {
  return request<CatalogTag>('/api/catalog/tags', { method: 'POST', body: JSON.stringify(input) });
}

export function updateCatalogTag(workspaceId: string, name: string, patch: CatalogTagPatch) {
  return request<CatalogTag>(`/api/catalog/tags/${encodeURIComponent(name)}`, {
    method: 'PATCH',
    body: JSON.stringify({ workspaceId, ...patch }),
  });
}

/** "Use as folder": moves the image's file to that collection's folder (ADR 0018). */
export async function setCatalogFolderCollection(imageId: string, collectionId: string) {
  return request<{ movedCount: number; failed: { id: string; message: string }[] }>(
    `/api/catalog/${encodeURIComponent(imageId)}/folder-collection`,
    { method: 'POST', body: JSON.stringify({ collectionId }) },
  );
}

export async function getCatalogCollectionSelection(workspaceId: string, imageIds: string[]) {
  return request<CatalogCollectionSelection[]>('/api/catalog/collections/selection', {
    method: 'POST',
    body: JSON.stringify({ workspaceId, imageIds }),
  });
}

export async function updateCatalogCollection(collectionId: string, patch: CatalogCollectionPatch) {
  return request<CatalogCollection>(
    `/api/catalog/collections/${encodeURIComponent(collectionId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
}

export async function deleteCatalogCollection(collectionId: string) {
  return request<{ ok: true }>(`/api/catalog/collections/${encodeURIComponent(collectionId)}`, {
    method: 'DELETE',
  });
}

export async function purgeCatalogByFilter(filter: CatalogCommandFilter) {
  return request<CatalogBatchCommandResult>('/api/catalog/commands/purge', {
    method: 'POST',
    body: JSON.stringify({ ...filter, confirm: CATALOG_PURGE_CONFIRMATION }),
  });
}
