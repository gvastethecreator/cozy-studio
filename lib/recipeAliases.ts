import type { GenerationTaskKind } from '../packages/shared/src';
import type { RecipeId, BuiltInRecipeId } from '../types';
import { enabledExtensionWorkflow, getExtensionAlias, isRegisteredRecipeId } from './recipeIds';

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

function builtInAlias(alias: RecipeAlias | undefined) {
  return alias &&
    isRegisteredRecipeId(alias.targetRecipeId) &&
    !enabledExtensionWorkflow(alias.targetRecipeId)
    ? alias
    : null;
}

export function resolveRecipeAlias(aliasId: string | null | undefined) {
  if (!aliasId) return null;
  return builtInAlias(RECIPE_ALIAS_BY_ID.get(aliasId as BuiltInRecipeAliasId));
}

export function resolveWorkflowAlias(aliasId: string | null | undefined) {
  return getExtensionAlias(aliasId) ?? resolveRecipeAlias(aliasId);
}

export function resolveRecipeAliasHashSegment(segment: string | null | undefined) {
  if (!segment) return null;
  const key = normalizeHashSegment(segment);
  return getExtensionAlias(key) ?? builtInAlias(RECIPE_ALIAS_BY_HASH_SEGMENT.get(key));
}

export function resolveRecipeRouteHashSegment(recipeId: string, aliasId?: string | null) {
  const alias = resolveWorkflowAlias(aliasId);
  return alias?.targetRecipeId === recipeId ? alias.id : recipeId;
}
