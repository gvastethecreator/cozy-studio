import type {
  ComfyManualSettings,
  ExternalOutputSourceFile,
  ExternalOutputSourcesResponse,
  ImportExternalOutputSourceInput,
  ImportExternalOutputSourceResult,
  ListExternalOutputSourceFilesResponse,
  RegisteredExternalOutputSource,
  RegisterExternalOutputSourceInput,
  UpdateComfyManualSettingsInput,
} from '../../packages/shared/src';
import { resolveStudioApiBase } from '../studioRuntime';
import { request } from './http';

export async function getExternalOutputSources(options?: { probe?: boolean }) {
  const query = options?.probe ? '?probe=1' : '';
  return request<ExternalOutputSourcesResponse>(`/api/output-sources${query}`);
}

export async function registerExternalOutputSource(input: RegisterExternalOutputSourceInput) {
  return request<RegisteredExternalOutputSource>('/api/output-sources', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** Saves the ComfyUI folder or server URL set by hand; `null` clears a field. */
export async function updateComfyManualSettings(input: UpdateComfyManualSettingsInput) {
  return request<ComfyManualSettings>('/api/output-sources/comfy', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

/** Forgets a registered folder. Its files and the images already imported stay. */
export async function removeExternalOutputSource(sourceId: string) {
  return request<RegisteredExternalOutputSource>(
    `/api/output-sources/${encodeURIComponent(sourceId)}`,
    { method: 'DELETE' },
  );
}

export async function listExternalOutputSourceFiles(
  sourceId: string,
  { limit = 500, onlyNew = false }: { limit?: number; onlyNew?: boolean } = {},
) {
  const search = new URLSearchParams({ limit: String(limit), ...(onlyNew && { onlyNew: '1' }) });
  return request<ListExternalOutputSourceFilesResponse>(
    `/api/output-sources/${sourceId}/files?${search.toString()}`,
  );
}

/** Preview URL for one file in a registered source; size and date make a changed file a new URL. */
export function getExternalOutputSourceThumbnailUrl(
  sourceId: string,
  file: ExternalOutputSourceFile,
) {
  const search = new URLSearchParams({
    path: file.relativePath,
    v: `${file.sizeBytes}-${file.modifiedAt ?? ''}`,
  });
  return `${resolveStudioApiBase()}/api/output-sources/${encodeURIComponent(sourceId)}/files/thumbnail?${search.toString()}`;
}

export async function importExternalOutputSourceFiles(
  sourceId: string,
  input: ImportExternalOutputSourceInput,
) {
  return request<ImportExternalOutputSourceResult>(`/api/output-sources/${sourceId}/import`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
