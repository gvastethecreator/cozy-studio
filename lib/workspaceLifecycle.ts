import type { StudioSectionView } from '../hooks/useHashRouter';

export const DEFAULT_WORKSPACE_ID = 'default';

/** Window event that opens the header workspace switcher, e.g. from an empty workspace. */
export const OPEN_WORKSPACE_SWITCHER = 'studio:open-workspace-switcher';

export function isDefaultWorkspace(workspaceId: string) {
  return workspaceId === DEFAULT_WORKSPACE_ID;
}

export interface RunWorkspaceSwitchLifecycleArgs {
  workspaceId: string;
  currentView: StudioSectionView;
  setActiveWorkspace: (workspaceId: string) => void;
  onViewChange: (view: 'studio' | 'recipes') => void;
}

/**
 * Workspace lifecycle invariant: workspace switch always keeps Studio view as
 * the stable landing surface.
 */
export function runWorkspaceSwitchLifecycle({
  workspaceId,
  currentView,
  setActiveWorkspace,
  onViewChange,
}: RunWorkspaceSwitchLifecycleArgs) {
  setActiveWorkspace(workspaceId);
  if (currentView !== 'studio') {
    onViewChange('studio');
  }
}

export interface RunWorkspaceDeleteLifecycleArgs {
  workspaceId: string;
  onDeleted?: (workspaceId: string) => void | Promise<void>;
  deleteWorkspace: (workspaceId: string) => void | Promise<void>;
}

// The server checks jobs and trashes images. Only clear local state once it succeeds.
export async function runWorkspaceDeleteLifecycle({
  workspaceId,
  onDeleted,
  deleteWorkspace,
}: RunWorkspaceDeleteLifecycleArgs) {
  await deleteWorkspace(workspaceId);
  await onDeleted?.(workspaceId);
}
