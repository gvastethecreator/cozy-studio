import type { GenerationTaskKind } from '../packages/shared/src';
import type { RecipeId, BuiltInRecipeId } from '../types';
import { getExtensionAlias } from './recipeIds';

type RegisteredRecipeId = BuiltInRecipeId;

export type RecipeAliasId = string;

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
  return RECIPE_ALIAS_BY_ID.get(aliasId as BuiltInRecipeAliasId) ?? null;
}

export function resolveWorkflowAlias(aliasId: string | null | undefined) {
  return getExtensionAlias(aliasId) ?? resolveRecipeAlias(aliasId);
}

export function resolveRecipeAliasHashSegment(segment: string | null | undefined) {
  if (!segment) return null;
  const key = normalizeHashSegment(segment);
  return getExtensionAlias(key) ?? RECIPE_ALIAS_BY_HASH_SEGMENT.get(key) ?? null;
}

export function resolveRecipeRouteHashSegment(recipeId: string, aliasId?: string | null) {
  const alias = resolveWorkflowAlias(aliasId);
  return alias?.targetRecipeId === recipeId ? alias.id : recipeId;
}
