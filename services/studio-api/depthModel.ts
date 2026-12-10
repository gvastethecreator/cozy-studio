import type { DepthModelStatus } from '../../packages/shared/src/depthModel';
import { getStudioApiBase, request } from './http';

export function getDepthModel(signal?: AbortSignal) {
  return request<DepthModelStatus>('/api/depth-model', { signal });
}

/** `null` returns to the default folder inside the Studio data folder. */
export function setDepthModelFolder(folder: string | null) {
  return request<DepthModelStatus>('/api/depth-model/folder', {
    method: 'PUT',
    body: JSON.stringify({ folder }),
  });
}

/** Starts the pinned download. Call it only from the user's Download click. */
export function downloadDepthModel() {
  return request<DepthModelStatus>('/api/depth-model/download', {
    method: 'POST',
  });
}

export function cancelDepthModelDownload() {
  return request<DepthModelStatus>('/api/depth-model/cancel', { method: 'POST' });
}

export function removeDepthModel() {
  return request<DepthModelStatus>('/api/depth-model', { method: 'DELETE' });
}

/** Absolute URL the depth worker fetches the verified model file from. */
export function depthModelFileUrl() {
  return `${getStudioApiBase()}/api/depth-model/file`;
}
