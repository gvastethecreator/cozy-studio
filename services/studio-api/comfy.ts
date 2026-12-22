import type {
  ComfyModelDownloadStatus,
  ComfyModelSetupPlan,
  ComfyModelsResponse,
  ComfySetupRequest,
} from '../../packages/shared/src/comfyModels';
import { request } from './http';

/** The models of enabled presets: what ComfyUI lacks for each, the folder and the free space. */
export function getComfyModels() {
  return request<ComfyModelsResponse>('/api/comfy/models', { cache: 'no-store' });
}

/** The setup dialog: the models folder, each missing file, the size and the free space. */
export function getComfyModelSetup(providerId: string, installId?: string | null) {
  const query = installId ? `?installId=${encodeURIComponent(installId)}` : '';
  return request<ComfyModelSetupPlan>(
    `/api/comfy/setup/${encodeURIComponent(providerId)}${query}`,
    { cache: 'no-store' },
  );
}

/** Starts the download the user confirmed; Studio picks the files, pins and folder itself. */
export function startComfyModelDownload(providerId: string, installId: string) {
  return request<{ download: ComfyModelDownloadStatus }>('/api/comfy/downloads', {
    method: 'POST',
    body: JSON.stringify({ providerId, installId }),
  });
}

/** The one model download Studio runs, or the last one. */
export function getComfyModelDownload() {
  return request<{ download: ComfyModelDownloadStatus | null }>('/api/comfy/downloads', {
    cache: 'no-store',
  });
}

export function cancelComfyModelDownload() {
  return request<{ download: ComfyModelDownloadStatus | null }>('/api/comfy/downloads/cancel', {
    method: 'POST',
  });
}

export function openComfyModelsFolder(providerId: string, installId: string) {
  return request<{ ok: true }>(`/api/comfy/setup/${encodeURIComponent(providerId)}/open-folder`, {
    method: 'POST',
    body: JSON.stringify({ installId }),
  });
}

/** An agent's pending request to set up a ComfyUI provider. */
export function getComfySetupRequest() {
  return request<{ request: ComfySetupRequest | null }>('/api/comfy/setup-requests', {
    cache: 'no-store',
  });
}

export function dismissComfySetupRequest(id: string) {
  return request<{ request: null }>(`/api/comfy/setup-requests/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
