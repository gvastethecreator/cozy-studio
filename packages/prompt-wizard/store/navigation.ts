import { SessionMode, type Workspace } from '../types';
import { useUIStore } from './uiStore';
import { useWorkspaceStore } from './workspaceStore';

export interface WizardNavigation {
  project: string | null;
  session: string | null;
  view: SessionMode;
}

export function requiresSession(view: SessionMode) {
  return (
    view === SessionMode.ANALYZER ||
    view === SessionMode.VIDEO_ANALYZER ||
    view === SessionMode.EXTRACTOR
  );
}

export function resolveWizardNavigation(
  workspaces: readonly Workspace[],
  requested: WizardNavigation,
): WizardNavigation {
  const project = workspaces.find((item) => !item.isDeleted && item.id === requested.project);
  const session = project?.sessions.find(
    (item) =>
      !item.isDeleted &&
      !project.deletedSessionIds?.includes(item.id) &&
      item.id === requested.session,
  );
  const view =
    (!project && requested.view !== SessionMode.TRASH) ||
    (!session && requiresSession(requested.view))
      ? SessionMode.SESSIONS
      : requested.view;
  return { project: project?.id ?? null, session: session?.id ?? null, view };
}

export function readWizardNavigation(): WizardNavigation {
  const { activeWorkspaceId, currentSessionId } = useWorkspaceStore.getState();
  return {
    project: activeWorkspaceId,
    session: currentSessionId,
    view: useUIStore.getState().viewMode,
  };
}

export function navigateWizard(requested: WizardNavigation) {
  const workspace = useWorkspaceStore.getState();
  const next = resolveWizardNavigation(workspace.workspaces, requested);
  if (next.project !== workspace.activeWorkspaceId) workspace.setActiveWorkspaceId(next.project);
  if (next.session !== workspace.currentSessionId) workspace.setCurrentSessionId(next.session);
  const ui = useUIStore.getState();
  if (next.view !== ui.viewMode) ui.setViewMode(next.view);
  return next;
}
