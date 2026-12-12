import type { RecipeId } from '../types';
import { extractRecipeIdFromRecipeContext } from '../packages/shared/src/promptTransport';
import { isRegisteredRecipeId, type RegisteredRecipeId } from './recipeIds';
import { extensionWorkflowTitle } from './codeExtensionState';
import { resolveRecipeAlias } from './recipeAliases';
import { t } from './i18n';

const RECIPE_SHELL_TITLES: Record<RegisteredRecipeId, string> = {
  'animation-sequence': 'Animation Sequence',
  styles: 'Styles',
  remaster: 'Remaster',
  'visual-perception': 'Visual Perception',
  parallax: 'Parallax 2.5D',
  relight: 'Relight',
  layers: 'Layers',
  'new-view': 'New view',
  spritesheet: 'Sprite Sheet',
  'sprite-atlas': 'Sprite Atlas',
  cinematic: 'Cinematic Storyboard',
  'character-lab': 'Character Lab',
  character: 'Character Sheet',
  camera: 'Camera View',
  timeline: 'Timeline Frame',
};

const RECIPE_PROMPT_PLACEHOLDERS: Partial<Record<RegisteredRecipeId, string>> = {
  remaster: 'Describe what to restore or change in the source image…',
  'visual-perception':
    'Optional focus note (e.g. "only the glass bottles", "remove foreground fence")…',
  layers: 'Optional note for every layer (e.g. "keep the film grain")…',
  'new-view': 'Optional note for the new view (e.g. "keep the sign readable")…',
  relight: 'Optional note for the new light (e.g. "keep the lamp glow on the left")…',
  character: 'Describe the character, identity, and details for the reference sheet…',
  spritesheet: 'Describe the character and action for the sprite sheet…',
  camera: 'Describe the subject and scene to frame from this camera angle…',
  cinematic: 'Describe the scene and story for this storyboard…',
  timeline: 'Describe what happens around the selected frame…',
  styles: 'Describe the image to create with your style mix…',
};

export function getRecipeShellTitle(recipeId: string, aliasId?: string | null) {
  if (recipeId === 'character-lab') {
    const alias = resolveRecipeAlias(aliasId);
    return alias ? t(`recipe.characterLab.title.${alias.view}`) : t('recipe.characterLab.title');
  }
  return isRegisteredRecipeId(recipeId)
    ? RECIPE_SHELL_TITLES[recipeId]
    : (extensionWorkflowTitle(recipeId) ?? recipeId);
}

export function getRecipePromptPlaceholder(recipeId: string | null | undefined) {
  return isRegisteredRecipeId(recipeId) ? RECIPE_PROMPT_PLACEHOLDERS[recipeId] : undefined;
}

export function parseRecipeIdFromContext(context: string = ''): RecipeId {
  const recipeId = extractRecipeIdFromRecipeContext(context);
  return isRegisteredRecipeId(recipeId) ? recipeId : null;
}
