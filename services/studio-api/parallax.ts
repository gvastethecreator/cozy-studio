import type { ParallaxDepthModelStatus } from '../../packages/shared/src/parallax';
import { getStudioApiBase, request } from './http';

export function getParallaxDepthModel(signal?: AbortSignal) {
  return request<ParallaxDepthModelStatus>('/api/parallax/depth-model', { signal });
}

/** `null` returns to the default folder inside the Studio data folder. */
export function setParallaxDepthModelFolder(folder: string | null) {
  return request<ParallaxDepthModelStatus>('/api/parallax/depth-model/folder', {
    method: 'PUT',
    body: JSON.stringify({ folder }),
  });
}

/** Starts the pinned download. Call it only from the user's Download click. */
export function downloadParallaxDepthModel() {
  return request<ParallaxDepthModelStatus>('/api/parallax/depth-model/download', {
    method: 'POST',
  });
}

export function cancelParallaxDepthModelDownload() {
  return request<ParallaxDepthModelStatus>('/api/parallax/depth-model/cancel', { method: 'POST' });
}

export function removeParallaxDepthModel() {
  return request<ParallaxDepthModelStatus>('/api/parallax/depth-model', { method: 'DELETE' });
}

/** Absolute URL the depth worker fetches the verified model file from. */
export function parallaxDepthModelFileUrl() {
  return `${getStudioApiBase()}/api/parallax/depth-model/file`;
}
