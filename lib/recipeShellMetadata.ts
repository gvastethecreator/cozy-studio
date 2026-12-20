import type { RecipeId } from '../types';
import { extractRecipeIdFromRecipeContext } from '../packages/shared/src/promptTransport';
import type { WORKFLOW_MODULES } from '../packages/shared/src/workflowModules';
import {
  enabledExtensionWorkflow,
  getExtensionAlias,
  isRegisteredRecipeId,
  type RegisteredRecipeId,
} from './recipeIds';
import { extensionWorkflowTitle } from './codeExtensionState';
import { extensionWorkflowLabel } from '../packages/shared/src/extensionApi/manifest';
import { getLanguage, t, type TranslationKey } from './i18n';

const RECIPE_PROMPT_PLACEHOLDERS: Partial<Record<RegisteredRecipeId, TranslationKey>> = {
  remaster: 'composer.placeholder.remaster',
  relight: 'composer.placeholder.relight',
  character: 'composer.placeholder.character',
  spritesheet: 'composer.placeholder.spritesheet',
  camera: 'composer.placeholder.camera',
  cinematic: 'composer.placeholder.cinematic',
  timeline: 'composer.placeholder.timeline',
  styles: 'composer.placeholder.styles',
};

export function getRecipeShellTitle(recipeId: string, aliasId?: string | null) {
  const view = getExtensionAlias(aliasId);
  if (view?.targetRecipeId === recipeId) return extensionWorkflowLabel(view, getLanguage()).title;
  const owner = enabledExtensionWorkflow(recipeId);
  if (owner) return extensionWorkflowLabel(owner, getLanguage()).title;
  if (!isRegisteredRecipeId(recipeId)) return extensionWorkflowTitle(recipeId) ?? recipeId;
  return recipeId === 'styles' ? t('nav.styles') : t(`create.workflow.title.${recipeId}`);
}

/** The name of a built-in workflow module in the UI language. */
export function getWorkflowModuleTitle(module: (typeof WORKFLOW_MODULES)[number]) {
  return getRecipeShellTitle(module.recipeIds[0]);
}

export function getRecipePromptPlaceholder(recipeId: string | null | undefined) {
  if (enabledExtensionWorkflow(recipeId)) return undefined;
  const key = isRegisteredRecipeId(recipeId) ? RECIPE_PROMPT_PLACEHOLDERS[recipeId] : undefined;
  return key ? t(key) : undefined;
}

export function parseRecipeIdFromContext(context: string = ''): RecipeId {
  const recipeId = extractRecipeIdFromRecipeContext(context);
  return isRegisteredRecipeId(recipeId) ? recipeId : null;
}
