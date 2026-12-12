import type { RecipeId } from '../types';
import { extractRecipeIdFromRecipeContext } from '../packages/shared/src/promptTransport';
import { isRegisteredRecipeId, type RegisteredRecipeId } from './recipeIds';
import { extensionWorkflowTitle } from './codeExtensionState';
import { resolveRecipeAlias } from './recipeAliases';
import { t, type TranslationKey } from './i18n';

const RECIPE_PROMPT_PLACEHOLDERS: Partial<Record<RegisteredRecipeId, TranslationKey>> = {
  remaster: 'composer.placeholder.remaster',
  'visual-perception': 'composer.placeholder.visual-perception',
  layers: 'composer.placeholder.layers',
  'new-view': 'composer.placeholder.new-view',
  relight: 'composer.placeholder.relight',
  character: 'composer.placeholder.character',
  spritesheet: 'composer.placeholder.spritesheet',
  camera: 'composer.placeholder.camera',
  cinematic: 'composer.placeholder.cinematic',
  timeline: 'composer.placeholder.timeline',
  styles: 'composer.placeholder.styles',
};

export function getRecipeShellTitle(recipeId: string, aliasId?: string | null) {
  if (!isRegisteredRecipeId(recipeId)) return extensionWorkflowTitle(recipeId) ?? recipeId;
  if (recipeId === 'character-lab') {
    const alias = resolveRecipeAlias(aliasId);
    return alias ? t(`recipe.characterLab.title.${alias.view}`) : t('recipe.characterLab.title');
  }
  return recipeId === 'styles' ? t('nav.styles') : t(`create.workflow.title.${recipeId}`);
}

export function getRecipePromptPlaceholder(recipeId: string | null | undefined) {
  const key = isRegisteredRecipeId(recipeId) ? RECIPE_PROMPT_PLACEHOLDERS[recipeId] : undefined;
  return key ? t(key) : undefined;
}

export function parseRecipeIdFromContext(context: string = ''): RecipeId {
  const recipeId = extractRecipeIdFromRecipeContext(context);
  return isRegisteredRecipeId(recipeId) ? recipeId : null;
}
