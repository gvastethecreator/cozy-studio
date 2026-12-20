import { getExtensionAlias } from './recipeIds';

export type RecipeAliasId = string;

// These saved links identify the view inside the original editor. Only a manifest can open one.
export const CHARACTER_LAB_RECIPE_ALIASES = [
  { id: 'character-poses', view: 'poses' },
  { id: 'character-sprites', view: 'spritesheets' },
  { id: 'character-scenes', view: 'scenes' },
  { id: 'character-variants', view: 'special' },
  { id: 'character-transforms', view: 'effects' },
] as const;

export function resolveRecipeAlias(aliasId: string | null | undefined) {
  const alias = getExtensionAlias(aliasId);
  return (
    alias &&
    CHARACTER_LAB_RECIPE_ALIASES.find((item) => item.id === alias.id && item.view === alias.view)
  );
}

function normalizeHashSegment(segment: string) {
  try {
    return decodeURIComponent(segment)
      .trim()
      .toLowerCase()
      .replace(/^recipe-/, '');
  } catch {
    return segment
      .trim()
      .toLowerCase()
      .replace(/^recipe-/, '');
  }
}

export const resolveWorkflowAlias = getExtensionAlias;

export function resolveRecipeAliasHashSegment(segment: string | null | undefined) {
  if (!segment) return null;
  const key = normalizeHashSegment(segment);
  return getExtensionAlias(key) ?? null;
}

export function resolveRecipeRouteHashSegment(recipeId: string, aliasId?: string | null) {
  const alias = resolveWorkflowAlias(aliasId);
  return alias?.targetRecipeId === recipeId ? alias.id : recipeId;
}
