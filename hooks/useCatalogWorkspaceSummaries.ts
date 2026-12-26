import { useCallback, useEffect, useRef, useState } from 'react';
import type { CatalogWorkspaceSummary } from '../packages/shared/src';
import type { WorkspaceChangedEventPayload } from '../packages/shared/src/types';
import { WORKSPACE_CHANGED } from '../services/studio-api/workspaces';
import { queryCatalogWorkspaceSummaries } from '../services/studio-api/catalog';

export function useCatalogWorkspaceSummaries() {
  const [summaries, setSummaries] = useState<CatalogWorkspaceSummary[]>([]);
  const [error, setError] = useState<Error | null>(null);
  const [isLoaded, setLoaded] = useState(false);
  const generation = useRef(0);
  const forgetWorkspace = useCallback((workspaceId: string) => {
    // A read started before the archive must not recreate the workspace as an import.
    generation.current += 1;
    setSummaries((current) => current.filter((summary) => summary.workspaceId !== workspaceId));
  }, []);
  useEffect(() => {
    // Drop the summary alongside the workspace, before the strip can import it again.
    const onChange = (event: Event) => {
      const change = (event as CustomEvent<WorkspaceChangedEventPayload>).detail;
      if ('deletedId' in change) forgetWorkspace(change.deletedId);
    };
    window.addEventListener(WORKSPACE_CHANGED, onChange);
    return () => window.removeEventListener(WORKSPACE_CHANGED, onChange);
  }, [forgetWorkspace]);
  const refresh = useCallback(async () => {
    const requestGeneration = ++generation.current;
    try {
      const next = await queryCatalogWorkspaceSummaries({ deleted: false });
      if (requestGeneration !== generation.current) return;
      setSummaries(next);
      setLoaded(true);
      setError(null);
    } catch (cause) {
      if (requestGeneration !== generation.current) return;
      const normalized = cause instanceof Error ? cause : new Error(String(cause));
      setError(normalized);
      throw normalized;
    }
  }, []);
  useEffect(() => {
    void refresh().catch(() => undefined);
    return () => {
      generation.current += 1;
    };
  }, [refresh]);
  return { summaries, isLoaded, error, refresh, forgetWorkspace };
}
