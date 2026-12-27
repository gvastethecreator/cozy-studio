import type {
  EditableStudioSettings,
  EditableStudioSettingsPatch,
} from '../../packages/shared/src';
import { request } from './http';

export async function getEditableStudioSettings(signal?: AbortSignal) {
  return request<EditableStudioSettings & { initialLanguagePending?: boolean }>('/api/settings', {
    signal,
  });
}

export async function getInitialStudioSettings(
  language: EditableStudioSettings['language'],
  signal: AbortSignal,
) {
  const settings = await getEditableStudioSettings(signal);
  if (!settings.initialLanguagePending) return settings;
  // An explicit choice or another tab can win between the read and this request.
  return request<EditableStudioSettings>('/api/settings?initialLanguage=1', {
    method: 'PATCH',
    signal,
    body: JSON.stringify({ language }),
  });
}

export async function updateEditableStudioSettings(patch: EditableStudioSettingsPatch) {
  return request<EditableStudioSettings>('/api/settings', {
    method: 'PATCH',
    // A confirmed folder change must survive a reload while the request is in flight.
    keepalive: patch.mcpAllowedImportRoots !== undefined,
    body: JSON.stringify(patch),
  });
}
