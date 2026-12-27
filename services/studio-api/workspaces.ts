import { t } from '../../lib/i18n';
import type { Workspace } from '../../types';
import type {
  StudioWorkspace,
  StudioWorkspaceSortOrder,
  WorkspaceAccent,
  WorkspaceStyleRef,
} from '../../packages/shared/src';
import {
  DEFAULT_WORKSPACE_ID,
  normalizeWorkspaceStyleScope,
} from '../../packages/shared/src/workspaceContracts';
import { get } from '../../utils/idb';
import type {
  ArchiveReview,
  LibraryArchiveImportResult,
} from '../../packages/shared/src/libraryArchive';
import {
  getStudioApiBase,
  readAttachmentFilename,
  readLocalStudioErrorMessage,
  request,
} from './http';

export const WORKSPACES_INVALIDATED = 'studio:workspaces-invalidated';
export const WORKSPACE_CHANGED = 'studio:workspace-changed';
export const RECENT_STYLES_CHANGED = 'studio:recent-styles';

export function readRecentStyles(workspaceId: string) {
  return request<{ styles: WorkspaceStyleRef[] }>(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/recent-styles`,
  );
}

// Serialize selections and clears so a slow earlier request cannot undo the latest action.
let pending = Promise.resolve();
export function changeRecentStyles(workspaceId: string, use: WorkspaceStyleRef[] | 'clear') {
  const write = pending.then(async () => {
    await request(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/recent-styles`,
      use === 'clear' ? { method: 'DELETE' } : { method: 'POST', body: JSON.stringify(use) },
    );
    window.dispatchEvent(new Event(RECENT_STYLES_CHANGED));
  });
  pending = write.catch(() => {});
  return write;
}

export async function listWorkspaces() {
  return request<StudioWorkspace[]>('/api/workspaces');
}

export function mapStudioWorkspaceToUi(workspace: StudioWorkspace): Workspace {
  const createdAtMs = Date.parse(workspace.createdAt);
  return {
    id: workspace.id,
    name: workspace.name,
    createdAt: Number.isFinite(createdAtMs) ? createdAtMs : Date.now(),
    accent: workspace.accent ?? null,
    emoji: workspace.emoji ?? null,
    styleScope: normalizeWorkspaceStyleScope(workspace.styleScope),
    updatedAt: workspace.updatedAt,
    ...(workspace.folderName && { folderName: workspace.folderName }),
    ...(workspace.collectionFolders && { collectionFolders: true }),
  };
}

/** The workspaces Studio loads at every start, with the saved active workspace. */
export async function loadDurableWorkspacesFromApi(): Promise<{
  workspaces: Workspace[];
  activeWorkspaceId: string;
}> {
  const remote = await listWorkspaces();
  const workspaces = remote.map(mapStudioWorkspaceToUi);
  if (!workspaces.some((workspace) => workspace.id === DEFAULT_WORKSPACE_ID)) {
    workspaces.unshift({ id: DEFAULT_WORKSPACE_ID, name: 'Outputs', createdAt: Date.now() });
  }
  const storedActiveId = await get<string>('app-active-workspace-id');
  return {
    workspaces,
    activeWorkspaceId:
      storedActiveId && workspaces.some((workspace) => workspace.id === storedActiveId)
        ? storedActiveId
        : DEFAULT_WORKSPACE_ID,
  };
}

export async function reorderWorkspaces(ids: readonly string[]) {
  return request<StudioWorkspace[]>('/api/workspaces/order', {
    method: 'PUT',
    body: JSON.stringify({ ids }),
  });
}

export async function exportLibraryArchive(workspaceId: string, confirmOmissions?: string) {
  const query = confirmOmissions ? `?confirmOmissions=${encodeURIComponent(confirmOmissions)}` : '';
  const response = await fetch(
    `${getStudioApiBase()}/api/workspaces/${encodeURIComponent(workspaceId)}/export${query}`,
  );
  if (response.status === 409) return (await response.json()) as ArchiveReview;
  if (!response.ok)
    throw new Error(readLocalStudioErrorMessage(await response.text(), response.status));
  return {
    // Headers have already been sent if a source disappears during streaming.
    blob: await response.blob().catch(() => {
      throw new Error(t('settings.archive.interrupted'));
    }),
    filename: readAttachmentFilename(response, 'library.zip'),
    images: Number(response.headers.get('X-Archive-Images') ?? 0),
    missing: Number(response.headers.get('X-Archive-Missing') ?? 0),
  };
}

export function importLibraryArchive(file: File, name?: string) {
  const query = name === undefined ? '' : `?name=${encodeURIComponent(name)}`;
  return request<LibraryArchiveImportResult>(`/api/workspaces/import${query}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/zip' },
    body: file,
  });
}

export async function createWorkspace(input: {
  id?: string;
  name: string;
  filter?: Record<string, unknown>;
  sortOrder?: StudioWorkspaceSortOrder;
  accent?: WorkspaceAccent | null;
  emoji?: string | null;
}) {
  return request<StudioWorkspace>('/api/workspaces', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateWorkspace(
  id: string,
  patch: {
    name?: string;
    filter?: Record<string, unknown>;
    sortOrder?: StudioWorkspaceSortOrder;
    accent?: WorkspaceAccent | null;
    emoji?: string | null;
    styleScope?: readonly WorkspaceStyleRef[];
    collectionFolders?: boolean;
  },
) {
  return request<StudioWorkspace>(`/api/workspaces/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export async function deleteWorkspace(id: string) {
  return request<{ ok: boolean }>(`/api/workspaces/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
