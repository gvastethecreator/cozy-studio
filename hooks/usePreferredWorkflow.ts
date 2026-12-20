import { useCallback, useEffect, useRef } from 'react';
import type { PreferredWorkflow } from '../packages/shared/src/workflowCatalog';
import { resolveWorkflowAlias, type RecipeAliasId } from '../lib/recipeAliases';
import type { RecipeId } from '../types';
import { isWorkflowEnabled } from '../lib/workflowModuleState';
import { currentCodeExtensions } from '../lib/codeExtensionState';

export function usePreferredWorkflow(
  preferred: PreferredWorkflow | undefined,
  navigateToDefault: () => void,
  navigateToRecipe: (id: string, aliasId?: RecipeAliasId | null) => void,
  hasInitialLibraryLink: boolean,
) {
  const waiting = useRef(!window.location.hash && !hasInitialLibraryLink);
  const initialHash = useRef(window.location.hash);
  const latest = useRef(preferred);
  // Runs before the effect below that calls open(), so open() reads the current preference.
  useEffect(() => {
    latest.current = preferred;
  }, [preferred]);
  const open = useCallback(() => {
    const id = latest.current;
    if (!id) {
      waiting.current = true;
      initialHash.current = window.location.hash;
      return;
    }
    waiting.current = false;
    // A preferred workflow with no active owner falls back to Create.
    if (id === 'default' || !isWorkflowEnabled(id)) navigateToDefault();
    else {
      const alias = resolveWorkflowAlias(id);
      navigateToRecipe(alias?.targetRecipeId ?? (id as string), alias?.id);
    }
  }, [navigateToDefault, navigateToRecipe]);
  useEffect(() => {
    const cancel = () => {
      waiting.current = false;
    };
    window.addEventListener('studio-navigation', cancel);
    return () => window.removeEventListener('studio-navigation', cancel);
  }, []);
  useEffect(() => {
    if (!preferred || !waiting.current || window.location.hash !== initialHash.current) return;
    if (isWorkflowEnabled(preferred)) {
      open();
      return;
    }
    // A disabled module can have an extension owner that is still loading at startup.
    let cancelled = false;
    void currentCodeExtensions().then(() => {
      if (!cancelled && waiting.current && window.location.hash === initialHash.current) open();
    });
    return () => {
      cancelled = true;
    };
  }, [preferred, open]);
  return open;
}
