import type {
  EditableStudioSettings,
  EditableStudioSettingsPatch,
} from '../../packages/shared/src';
import { request } from './http';

export async function getEditableStudioSettings(signal?: AbortSignal) {
  return request<EditableStudioSettings>('/api/settings', { signal });
}

export async function updateEditableStudioSettings(patch: EditableStudioSettingsPatch) {
  return request<EditableStudioSettings>('/api/settings', {
    method: 'PATCH',
    // A confirmed folder change must survive a reload while the request is in flight.
    keepalive: patch.mcpAllowedImportRoots !== undefined,
    body: JSON.stringify(patch),
  });
}
