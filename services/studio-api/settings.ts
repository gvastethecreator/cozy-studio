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
    body: JSON.stringify(patch),
  });
}
