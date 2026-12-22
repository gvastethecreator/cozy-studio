import { useCallback, useEffect, useRef } from 'react';
import { resolveWorkflowAlias, type RecipeAliasId } from '../lib/recipeAliases';
import { canUseRecipe } from '../lib/recipeIdentity';
import { currentCodeExtensions } from '../lib/codeExtensionState';
import { storedWorkflowTitle } from '../lib/libraryCardTitle';
import { addToastToStore } from '../contexts/toastStore';
import { t } from '../lib/i18n';

/** Opens the workflow the user picked in Settings once, when Studio starts without a link. */
export function usePreferredWorkflow(
  preferred: string | undefined,
  navigateToDefault: () => void,
  navigateToRecipe: (id: string, aliasId?: RecipeAliasId | null) => void,
  hasInitialLibraryLink: boolean,
) {
  const waiting = useRef(!window.location.hash && !hasInitialLibraryLink);
  const initialHash = useRef(window.location.hash);
  const open = useCallback(() => {
    const id = preferred;
    if (!id) return;
    waiting.current = false;
    if (id === 'default') return navigateToDefault();
    const alias = resolveWorkflowAlias(id);
    const target = alias?.targetRecipeId ?? id;
    if (!canUseRecipe(target)) {
      navigateToDefault();
      const name = storedWorkflowTitle(target);
      if (name) addToastToStore(t('extensions.view.workflowMissing', { name }), 'warning');
      return;
    }
    navigateToRecipe(target, alias?.id);
  }, [navigateToDefault, navigateToRecipe, preferred]);
  useEffect(() => {
    const cancel = () => {
      waiting.current = false;
    };
    window.addEventListener('studio-navigation', cancel);
    return () => window.removeEventListener('studio-navigation', cancel);
  }, []);
  useEffect(() => {
    if (!preferred || !waiting.current || window.location.hash !== initialHash.current) return;
    if (preferred === 'default') {
      open();
      return;
    }
    // Both the preferred id and its view may come from the first extension list.
    let cancelled = false;
    void currentCodeExtensions().then(() => {
      if (!cancelled && waiting.current && window.location.hash === initialHash.current) open();
    });
    return () => {
      cancelled = true;
    };
  }, [preferred, open]);
}
