import { isWorkflowRecipeId } from '../packages/shared/src/extensionApi/manifest';
import type { BuiltInRecipeId } from '../types';

export type RegisteredRecipeId = BuiltInRecipeId;

const REGISTERED_RECIPE_ID_FLAGS = {
  'animation-sequence': true,
  remaster: true,
  'visual-perception': true,
  parallax: true,
  relight: true,
  layers: true,
  'new-view': true,
  'sprite-atlas': true,
  spritesheet: true,
  cinematic: true,
  'character-lab': true,
  character: true,
  styles: true,
  camera: true,
  timeline: true,
} as const satisfies Record<RegisteredRecipeId, true>;

export const REGISTERED_RECIPE_IDS = Object.keys(
  REGISTERED_RECIPE_ID_FLAGS,
) as RegisteredRecipeId[];

const KNOWN_RECIPE_IDS = new Set<RegisteredRecipeId>(REGISTERED_RECIPE_IDS);

/** A built-in workflow id. */
export function isRegisteredRecipeId(value: unknown): value is RegisteredRecipeId {
  return typeof value === 'string' && KNOWN_RECIPE_IDS.has(value as RegisteredRecipeId);
}

// Recipe ids that installed workflow extensions declare (ADR 0019), on or off. The extension list
// fills it in the browser; it stays empty where no list loads.
let extensionRecipeIds: ReadonlySet<string> = new Set();

export function setExtensionRecipeIds(ids: Iterable<string>) {
  extensionRecipeIds = new Set(ids);
}

/**
 * The extension recipe id a route segment names: the id itself, or the id followed by `/` and a
 * sub-path. Extension ids may hold `/` (`<extensionId>/<name>`), so the longest match wins.
 */
export function matchExtensionRecipeId(segment: string): string | null {
  let match: string | null = null;
  for (const id of extensionRecipeIds)
    if ((segment === id || segment.startsWith(`${id}/`)) && id.length > (match?.length ?? 0))
      match = id;
  return match;
}

/**
 * A recipe id worth keeping on a stored image or job: a built-in id, or any id a workflow
 * extension could declare, installed or not, so load recipe can still name what is missing.
 */
export function isStoredRecipeId(value: unknown): value is string {
  return isRegisteredRecipeId(value) || (typeof value === 'string' && isWorkflowRecipeId(value));
}

/** A built-in workflow id, or one an installed workflow extension declares. */
export function isKnownRecipeId(value: unknown): value is string {
  return (
    isRegisteredRecipeId(value) || (typeof value === 'string' && extensionRecipeIds.has(value))
  );
}
