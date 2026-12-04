import { useEffect, useRef, useState } from 'react';
import { parseAsString, parseAsStringEnum, useQueryStates } from 'nuqs';
import { useWorkspaceStore } from '../store/workspaceStore';
import { useUIStore } from '../store/uiStore';
import { SessionMode } from '../types';
import { navigateWizard, readWizardNavigation } from '../store/navigation';

const parsers = {
  project: parseAsString,
  session: parseAsString,
  view: parseAsStringEnum(Object.values(SessionMode)).withDefault(SessionMode.SESSIONS),
};

/** Resolve links after library hydration; store actions remain the UI's navigation seam. */
export function useNavigationUrlState() {
  const [query, setQuery] = useQueryStates(parsers, { clearOnDefault: true });
  const [hasInitialLink] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return Object.keys(parsers).some((key) => params.has(key));
  });
  const initial = useRef(true);
  const applyingUrl = useRef(false);
  const isHydrating = useWorkspaceStore((state) => state.isHydrating);
  const project = useWorkspaceStore((state) => state.activeWorkspaceId);
  const session = useWorkspaceStore((state) => state.currentSessionId);
  const view = useUIStore((state) => state.viewMode);

  useEffect(() => {
    if (isHydrating) return;
    applyingUrl.current = true;
    queueMicrotask(() => {
      applyingUrl.current = false;
    });
    if (initial.current && !hasInitialLink) {
      initial.current = false;
      void setQuery(navigateWizard(readWizardNavigation()), { history: 'replace' });
      return;
    }
    initial.current = false;
    const next = navigateWizard(query);
    if (
      query.project !== next.project ||
      query.session !== next.session ||
      query.view !== next.view
    ) {
      void setQuery(next, { history: 'replace' });
    }
  }, [isHydrating, hasInitialLink, query.project, query.session, query.view, setQuery]);

  useEffect(() => {
    if (isHydrating || applyingUrl.current) return;
    // Query changes apply above; only a store navigation action adds a history entry.
    void setQuery(navigateWizard({ project, session, view }), { history: 'push' });
  }, [isHydrating, project, session, view, setQuery]);
}
