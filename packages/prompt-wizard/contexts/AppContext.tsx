import React, { createContext, useEffect } from 'react';
import { adoptLibrarySettings, useSettingsStore } from '../store/settingsStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { useAppStore } from '../store';
import { navigateWizard, readWizardNavigation } from '../store/navigation';
import { useNavigationUrlState } from '../hooks/useNavigationUrlState';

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
  const addBootStep = useWorkspaceStore((s) => s.addBootStep);

  useEffect(() => {
    void loadTrash();
    window.addEventListener('vpa-storage-update', loadTrash);
    return () => window.removeEventListener('vpa-storage-update', loadTrash);
  }, [loadTrash]);

  useEffect(() => {
    let disposed = false;
    const initData = async () => {
      setIsHydrating(true);
      addBootStep('Cargando base de datos local...');
      await loadData();
      if (disposed) return;
      navigateWizard(readWizardNavigation());
      addBootStep('Modo Local Activo.');
      setIsHydrating(false);
      setIsLoading(false);
    };
    void initData();

    const handleStorageUpdate = (e: any) => {
      if (e.detail?.source === 'sync' || e.detail?.source === 'import') {
        void loadData().then(() => navigateWizard(readWizardNavigation()));
        void adoptLibrarySettings().catch((error) =>
          useSettingsStore.setState({ settingsError: String(error.message || error) }),
        );
      }
    };
    window.addEventListener('vpa-storage-update', handleStorageUpdate);
    let channel: BroadcastChannel | undefined;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('vpa-workspace-writes');
      channel.onmessage = () => {
        window.dispatchEvent(
          new CustomEvent('vpa-storage-update', { detail: { type: 'WRITE', source: 'sync' } }),
        );
      };
    }
    return () => {
      window.removeEventListener('vpa-storage-update', handleStorageUpdate);
      channel?.close();
      disposed = true;
    };
  }, [loadData, addBootStep, setIsHydrating, setIsLoading]);

  return (
    <AppContext.Provider value={undefined}>
      {standalone && <StandaloneNavigation />}
      {children}
    </AppContext.Provider>
  );
};
