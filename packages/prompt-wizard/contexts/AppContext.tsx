import React, { createContext, useEffect } from 'react';
import { adoptLibrarySettings } from '../store/settingsStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { useAppStore } from '../store';
import { navigateWizard, readWizardNavigation } from '../store/navigation';
import { useNavigationUrlState } from '../hooks/useNavigationUrlState';
import { onLibraryChanged, onOwnTrashWrite } from '../services/storage';

export { useAppStore };

const AppContext = createContext(undefined);

function StandaloneNavigation() {
  useNavigationUrlState();
  return null;
}

export const AppProvider: React.FC<{ children: React.ReactNode; standalone: boolean }> = ({
  children,
  standalone,
}) => {
  const loadTrash = useWorkspaceStore((s) => s.loadTrash);
  const loadData = useWorkspaceStore((s) => s.loadData);
  const setIsHydrating = useWorkspaceStore((s) => s.setIsHydrating);
  const setIsLoading = useWorkspaceStore((s) => s.setIsLoading);

  useEffect(() => {
    void loadTrash();
    return onOwnTrashWrite(() => void loadTrash());
  }, [loadTrash]);

  useEffect(() => {
    let disposed = false;
    const initData = async () => {
      setIsHydrating(true);
      await loadData();
      if (disposed) return;
      navigateWizard(readWizardNavigation());
      setIsHydrating(false);
      setIsLoading(false);
    };
    void initData();

    // Another tab, an agent (MCP) or an erase changed the library: read it again. Own writes
    // never get here, so a save does not reload what this tab already shows.
    const unsubscribe = onLibraryChanged(() => {
      void loadData().then(() => {
        if (!disposed) navigateWizard(readWizardNavigation());
      });
      void loadTrash();
      void adoptLibrarySettings().catch(() => undefined);
    });
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [loadData, loadTrash, setIsHydrating, setIsLoading]);

  return (
    <AppContext.Provider value={undefined}>
      {standalone && <StandaloneNavigation />}
      {children}
    </AppContext.Provider>
  );
};
