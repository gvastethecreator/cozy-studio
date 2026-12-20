import type { RecipeId } from '../types';
import { extractRecipeIdFromRecipeContext } from '../packages/shared/src/promptTransport';
import type { WORKFLOW_MODULES } from '../packages/shared/src/workflowModules';
import { getExtensionAlias, isStoredRecipeId } from './recipeIds';
import { extensionWorkflowTitle } from './codeExtensionState';
import { extensionWorkflowLabel } from '../packages/shared/src/extensionApi/manifest';
import { getLanguage, t } from './i18n';

export function getRecipeShellTitle(recipeId: string, aliasId?: string | null) {
  const view = getExtensionAlias(aliasId);
  if (view?.targetRecipeId === recipeId) return extensionWorkflowLabel(view, getLanguage()).title;
  return recipeId === 'styles' ? t('nav.styles') : (extensionWorkflowTitle(recipeId) ?? recipeId);
}

/** The name of a built-in workflow module in the UI language. */

export function getRecipePromptPlaceholder(recipeId: string | null | undefined) {
  return recipeId === 'styles' ? t('composer.placeholder.styles') : undefined;
}

export function parseRecipeIdFromContext(context: string = ''): RecipeId {
  const recipeId = extractRecipeIdFromRecipeContext(context);
  return isStoredRecipeId(recipeId) && !Object.hasOwn(Object.prototype, recipeId) ? recipeId : null;
}
