import type { StudioExtensionList } from '../../packages/shared/src/extensionUsage';
import type { CodeExtensionListItem } from '../../packages/shared/src/extensionApi/api';
import type {
  ExtensionRuntimeFolderOptions,
  ExtensionRuntimeStatus,
} from '../../packages/shared/src/extensionApi/runtime';
import { getStudioApiBase, request } from './http';

// Code extensions (ADR 0016): Settings → Extensions management and the `/api/ext/<id>/` door.

const hostPath = (id: string, action = '') =>
  `/api/ext-host/extensions/${encodeURIComponent(id)}${action ? `/${action}` : ''}`;

export function authorizeAnalysis(
  id: string,
  input:
    | import('../../packages/shared/src/extensionApi/analysis').AnalysisInput
    | { confirmationId: string },
) {
  return request<{ id: string }>(hostPath(id, 'analysis/authorize'), {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listCodeExtensions() {
  return request<StudioExtensionList>('/api/ext-host/extensions');
}

export interface WorkflowOutputReview {
  reviewId: string;
  jobId: string;
  workspaceId: string;
  workspaceName: string;
  thumbnail: string;
  width: number;
  height: number;
  mimeType: string;
}

export function reviewWorkflowOutput(
  id: string,
  input: { workspaceId: string; recipeId: string; runId: string; jobId: string; file: string },
) {
  return request<WorkflowOutputReview>(hostPath(id, 'output-review'), {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function answerWorkflowOutput(id: string, reviewId: string, accept: boolean) {
  return request<{ catalogId: string } | null>(hostPath(id, 'output-review'), {
    method: 'POST',
    body: JSON.stringify({ reviewId, accept }),
  });
}

export interface LibrarySaveReview {
  reviewId: string;
  width: number;
  height: number;
  bytes: number;
  title: string | null;
  relation: string | null;
  workspaceId: string;
  workspaceName: string;
  source: { id: string; name: string; thumbnailUrl: string | null } | null;
  thumbnail: string;
}

// API 1.20.0: Studio's own save dialog. The review id stays in Studio's page.
export function reviewLibrarySave(
  id: string,
  input: {
    file: Blob;
    workspaceId: string;
    sourceImageId: string | null;
    title?: string;
    relation?: string;
  },
) {
  const query = new URLSearchParams({ workspaceId: input.workspaceId });
  if (input.sourceImageId) query.set('sourceImageId', input.sourceImageId);
  if (input.title) query.set('title', input.title);
  if (input.relation) query.set('relation', input.relation);
  return request<LibrarySaveReview>(hostPath(id, 'library-save/review') + '?' + query, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png' },
    body: input.file,
  });
}

export function answerLibrarySave(id: string, reviewId: string, accept: boolean) {
  return request<{ catalogId: string } | null>(hostPath(id, 'library-save/answer'), {
    method: 'POST',
    body: JSON.stringify({ reviewId, accept }),
  });
}

/** The user's answer in the trust dialog: exactly the version and permissions it showed. */
export function enableCodeExtension(
  extension: Pick<CodeExtensionListItem, 'id' | 'version' | 'permissions'>,
  workflowSha256?: string,
  providerApprovalId?: string,
) {
  return request<CodeExtensionListItem>(hostPath(extension.id, 'enable'), {
    method: 'POST',
    body: JSON.stringify({
      version: extension.version,
      permissions: extension.permissions,
      workflowSha256,
      providerApprovalId,
    }),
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

/* Model runtime (`ctx.runtime`): status and folder options are agent paths too; the folder,
   the download, the removal and confirming an agent request are the user's clicks. */

export function getExtensionRuntime(id: string) {
  return request<ExtensionRuntimeStatus>(hostPath(id, 'runtime'));
}

export function getExtensionRuntimeFolders(id: string, modelId?: string) {
  return request<ExtensionRuntimeFolderOptions>(
    hostPath(id, `runtime/folders${modelId ? `?modelId=${encodeURIComponent(modelId)}` : ''}`),
  );
}

export function setExtensionRuntimeFolder(id: string, folder: string | null) {
  return request<ExtensionRuntimeStatus>(hostPath(id, 'runtime/folder'), {
    method: 'PUT',
    body: JSON.stringify({ folder }),
  });
}

export function downloadExtensionRuntimeModel(id: string, modelId: string) {
  return request<ExtensionRuntimeStatus>(hostPath(id, 'runtime/download'), {
    method: 'POST',
    body: JSON.stringify({ modelId }),
  });
}

export function cancelExtensionRuntimeDownload(id: string) {
  return request<ExtensionRuntimeStatus>(hostPath(id, 'runtime/cancel'), { method: 'POST' });
}

export function removeExtensionRuntimeModel(id: string, modelId: string) {
  return request<ExtensionRuntimeStatus>(
    hostPath(id, `runtime/models/${encodeURIComponent(modelId)}`),
    { method: 'DELETE' },
  );
}

export function answerExtensionRuntimeRequest(id: string, requestId: string, confirm: boolean) {
  const path = `runtime/requests/${encodeURIComponent(requestId)}`;
  return request<ExtensionRuntimeStatus>(hostPath(id, confirm ? `${path}/confirm` : path), {
    method: confirm ? 'POST' : 'DELETE',
  });
}

/** Absolute URL of a path under `/api/ext/<id>/`. */
export function codeExtensionUrl(id: string, relativePath: string) {
  const clean = relativePath.replace(/^\/+/, '');
  return `${getStudioApiBase()}/api/ext/${encodeURIComponent(id)}/${clean}`;
}

export async function readExtensionBadge(id: string, path: string, signal: AbortSignal) {
  const result = await request<{ imageIds: unknown }>(
    '/api/ext/' + encodeURIComponent(id) + '/' + path,
    { signal },
  );
  return Array.isArray(result.imageIds)
    ? result.imageIds.filter(
        (item): item is string => typeof item === 'string' && item.length <= 512,
      )
    : [];
}
