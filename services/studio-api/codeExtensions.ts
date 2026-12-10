import type {
  CodeExtensionListItem,
  CodeExtensionsResponse,
} from '../../packages/shared/src/extensionApi/api';
import { getStudioApiBase, request } from './http';

// Code extensions (ADR 0016): Settings → Extensions management and the `/api/ext/<id>/` door.

const hostPath = (id: string, action = '') =>
  `/api/ext-host/extensions/${encodeURIComponent(id)}${action ? `/${action}` : ''}`;

export function listCodeExtensions() {
  return request<CodeExtensionsResponse>('/api/ext-host/extensions');
}

/** The user's answer in the trust dialog: exactly the version and permissions it showed. */
export function enableCodeExtension(
  extension: Pick<CodeExtensionListItem, 'id' | 'version' | 'permissions'>,
) {
  return request<CodeExtensionListItem>(hostPath(extension.id, 'enable'), {
    method: 'POST',
    body: JSON.stringify({ version: extension.version, permissions: extension.permissions }),
  });
}

export function disableCodeExtension(id: string) {
  return request<void>(hostPath(id, 'disable'), { method: 'POST' });
}

export function reloadCodeExtension(id: string) {
  return request<void>(hostPath(id, 'reload'), { method: 'POST' });
}

export function removeCodeExtension(id: string) {
  return request<void>(hostPath(id), { method: 'DELETE' });
}

export function eraseCodeExtensionData(id: string) {
  return request<{ backup: string; files: number }>(hostPath(id, 'erase-data'), {
    method: 'POST',
  });
}

/** Absolute URL of a path under `/api/ext/<id>/`. */
export function codeExtensionUrl(id: string, relativePath: string) {
  const clean = relativePath.replace(/^\/+/, '');
  return `${getStudioApiBase()}/api/ext/${encodeURIComponent(id)}/${clean}`;
}
