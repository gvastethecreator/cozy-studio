import type {
  CreateSavedStyleMixInput,
  SavedStyleMix,
  UpdateSavedStyleMixInput,
} from '../../packages/shared/src/savedStyleMixes';
import { request } from './http';

export async function listSavedStyleMixes(options: { signal?: AbortSignal } = {}) {
  return request<{ mixes: SavedStyleMix[] }>('/api/styles/mixes', {
    signal: options.signal,
  });
}

export async function createSavedStyleMix(input: CreateSavedStyleMixInput) {
  return request<SavedStyleMix>('/api/styles/mixes', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateSavedStyleMix(id: string, patch: UpdateSavedStyleMixInput) {
  return request<SavedStyleMix>(`/api/styles/mixes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function deleteSavedStyleMix(id: string) {
  return request<SavedStyleMix>(`/api/styles/mixes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
