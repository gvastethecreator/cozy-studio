import { getExtensionAlias } from './recipeIds';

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
