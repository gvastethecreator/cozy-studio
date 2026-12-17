import { useCallback, useEffect, useRef, useState } from 'react';
import { resetStudioData as requestStudioResetData } from '../services/studio-api/runtime';
import { clearAll as clearAllIndexedDb } from '../utils/idb';
import { t } from '../lib/i18n';

interface UseStudioResetProps {
  addToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  resetStudioState: () => void;
  refreshRuntime: () => Promise<unknown>;
  clearGenerationState: () => void;
  ui: StudioUiResetActions;
}

export interface StudioUiResetActions {
  setActiveRecipe: (recipeId: null) => void;
  setToolbarInteraction: (isInteracting: boolean) => void;
  setKeyPopoverOpen: (isOpen: boolean) => void;
  closeModal: () => void;
  navigateToStudio: () => void;
  clearSelectedJob: () => void;
  resetViewState: () => void;
}

export function resetStudioUi(actions: StudioUiResetActions) {
  actions.setActiveRecipe(null);
  actions.setToolbarInteraction(false);
  actions.setKeyPopoverOpen(false);
  actions.closeModal();
  actions.navigateToStudio();
  actions.clearSelectedJob();
  actions.resetViewState();
}

interface PerformStudioResetOptions {
  addToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  resetStudioState: () => void;
  refreshRuntime: () => Promise<unknown>;
  clearGenerationState: () => void;
  clearUiState: () => void;
  requestStudioReset?: () => Promise<unknown>;
  clearIndexedDb?: () => Promise<unknown>;
  startTransition?: (callback: () => void) => void;
}

export async function performStudioReset({
  addToast,
  resetStudioState,
  refreshRuntime,
  clearGenerationState,
  clearUiState,
  requestStudioReset = requestStudioResetData,
  clearIndexedDb = clearAllIndexedDb,
  startTransition = (callback) => callback(),
}: PerformStudioResetOptions) {
  try {
    await requestStudioReset();
  } catch (error) {
    addToast(error instanceof Error ? error.message : t('studio.reset.failed'), 'error');
    return false;
  }

  // The server wiped the Library. The screen must follow even if the browser cache cannot clear.
  try {
    await clearIndexedDb();
  } catch {
    // Cached browser data only; the Library on disk is already new.
  }
  clearGenerationState();

  startTransition(() => {
    resetStudioState();
    clearUiState();
  });

  try {
    await refreshRuntime();
  } catch (error) {
    addToast(error instanceof Error ? error.message : t('studio.reset.failed'), 'error');
    return false;
  }
  addToast(t('studio.reset.done'), 'success');
  return true;
}

/**
 * Own the destructive studio reset choreography behind one seam so the app
 * shell only provides adapters for local UI state and generation state.
 */
export function useStudioReset({
  addToast,
  resetStudioState,
  refreshRuntime,
  clearGenerationState,
  ui,
}: UseStudioResetProps) {
  const [isResettingStudio, setIsResettingStudio] = useState(false);
  const resettingRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const {
    setActiveRecipe,
    setToolbarInteraction,
    setKeyPopoverOpen,
    closeModal,
    navigateToStudio,
    clearSelectedJob,
    resetViewState,
  } = ui;

  const clearUiState = useCallback(
    () =>
      resetStudioUi({
        setActiveRecipe,
        setToolbarInteraction,
        setKeyPopoverOpen,
        closeModal,
        navigateToStudio,
        clearSelectedJob,
        resetViewState,
      }),
    [
      setActiveRecipe,
      setToolbarInteraction,
      setKeyPopoverOpen,
      closeModal,
      navigateToStudio,
      clearSelectedJob,
      resetViewState,
    ],
  );

  const resetStudio = useCallback(async () => {
    if (resettingRef.current) return;
    resettingRef.current = true;

    setIsResettingStudio(true);

    try {
      await performStudioReset({
        addToast,
        resetStudioState,
        refreshRuntime,
        clearGenerationState,
        clearUiState,
      });
    } finally {
      resettingRef.current = false;
      if (isMountedRef.current) {
        setIsResettingStudio(false);
      }
    }
  }, [addToast, clearGenerationState, clearUiState, refreshRuntime, resetStudioState]);

  return {
    isResettingStudio,
    resetStudio,
  };
}
