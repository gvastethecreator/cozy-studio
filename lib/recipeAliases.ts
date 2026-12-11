import type { GenerationTaskKind } from '../packages/shared/src';
import type { RecipeId } from '../types';

type RegisteredRecipeId = Exclude<RecipeId, null>;

export type RecipeAliasId =
  | 'character-poses'
  | 'character-sprites'
  | 'character-scenes'
  | 'character-variants'
  | 'character-transforms';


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

export function resolveRecipeAlias(aliasId: string | null | undefined) {
  if (!aliasId) return null;
  return RECIPE_ALIAS_BY_ID.get(aliasId as RecipeAliasId) ?? null;
}

export function resolveRecipeAliasHashSegment(segment: string | null | undefined) {
  if (!segment) return null;
  return RECIPE_ALIAS_BY_HASH_SEGMENT.get(normalizeHashSegment(segment)) ?? null;
}

export function resolveRecipeRouteHashSegment(
  recipeId: RegisteredRecipeId,
  aliasId?: string | null,
) {
  const alias = resolveRecipeAlias(aliasId);
  return alias?.targetRecipeId === recipeId ? alias.id : recipeId;
}
