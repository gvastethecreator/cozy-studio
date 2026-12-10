import type { ImageRecipeInspection } from '../../packages/shared/src/cozyRecipe';
import { getStudioApiBase, request } from './http';

function workspaceQuery(workspaceId?: string) {
  return workspaceId ? `?workspace_id=${encodeURIComponent(workspaceId)}` : '';
}

/** Read embedded generation metadata from a dropped image file (ADR 0015). */
export function inspectDroppedImageRecipe(
  file: Blob,
  options?: { workspaceId?: string; signal?: AbortSignal },
) {
  return request<ImageRecipeInspection>(
    `/api/catalog/recipe/inspect${workspaceQuery(options?.workspaceId)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
      signal: options?.signal,
    },
  );
}

/** Read embedded generation metadata from a Library Catalog Entry (ADR 0015). */
export function getCatalogImageRecipe(
  imageId: string,
  options?: { workspaceId?: string; signal?: AbortSignal },
) {
  return request<ImageRecipeInspection>(
    `/api/catalog/${encodeURIComponent(imageId)}/recipe${workspaceQuery(options?.workspaceId)}`,
    { signal: options?.signal },
  );
}

/** Download URL for a Catalog Entry's original file, optionally stripped of generation metadata. */
export function catalogImageOriginalUrl(imageId: string, options?: { stripMetadata?: boolean }) {
  const query = options?.stripMetadata ? '?stripMetadata=true' : '';
  return `${getStudioApiBase()}/api/catalog/${encodeURIComponent(imageId)}/original${query}`;
}
