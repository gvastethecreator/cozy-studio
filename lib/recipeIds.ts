import type {
  CodeExtensionListItem,
  CodeExtensionListWorkflow,
} from '../packages/shared/src/extensionApi/api';
import { isWorkflowRecipeId, workflowRouteIds } from '../packages/shared/src/extensionApi/manifest';
import type { BuiltInRecipeId } from '../types';

export type RegisteredRecipeId = BuiltInRecipeId;

const REGISTERED_RECIPE_ID_FLAGS = {
  remaster: true,
  relight: true,
  layers: true,
  spritesheet: true,
  cinematic: true,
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
const extensionRecipes = new Map<
  string,
  { workflow: CodeExtensionListWorkflow; enabled: boolean }
>();

type WorkflowList = readonly Pick<CodeExtensionListItem, 'state' | 'workflows'>[];

export function workflowAliases(extensions: WorkflowList) {
  const owners = extensions
    .filter((item) => item.state === 'enabled')
    .flatMap((item) => item.workflows);
  const routes = new Set<string>();
  const conflicts = new Set<string>();
  for (const workflow of owners) {
    for (const id of workflowRouteIds(workflow)) {
      if (routes.has(id)) conflicts.add(id);
      routes.add(id);
    }
  }
  return owners.flatMap((workflow) =>
    (workflow.views ?? []).flatMap((view) => {
      if (
        !view.alias ||
        !view.labels ||
        conflicts.has(workflow.recipeId) ||
        isRegisteredRecipeId(view.alias)
      )
        return [];
      const hashSegments = [view.alias, workflow.recipeId + '/' + view.mode];
      if (hashSegments.some((id) => conflicts.has(id))) return [];
      return [
        {
          id: view.alias,
          targetRecipeId: workflow.recipeId,
          view: view.mode,
          hashSegments,
          labels: view.labels,
          card: view.card ?? workflow.card,
        },
      ];
    }),
  );
}

const extensionAliases = new Map<string, ReturnType<typeof workflowAliases>[number]>();
export function getExtensionAlias(segment: string | null | undefined) {
  return segment ? extensionAliases.get(segment) : undefined;
}

export function setExtensionRecipes(extensions: WorkflowList) {
  extensionAliases.clear();
  for (const alias of workflowAliases(extensions)) {
    for (const segment of alias.hashSegments) extensionAliases.set(segment, alias);
  }
  extensionRecipes.clear();
  for (const extension of extensions) {
    const enabled = extension.state === 'enabled';
    for (const workflow of extension.workflows) {
      // Prefer the enabled owner, but keep disabled workflows for routing and labels.
      if (enabled || !extensionRecipes.has(workflow.recipeId))
        extensionRecipes.set(workflow.recipeId, { workflow, enabled });
    }
  }
}

export function getExtensionRecipe(id: unknown) {
  return typeof id === 'string' ? extensionRecipes.get(id) : undefined;
}

/** The workflow an enabled extension declares for a recipe id, from the loaded list. */
export function enabledExtensionWorkflow(recipeId: string | null | undefined) {
  const entry = getExtensionRecipe(recipeId);
  return entry?.enabled ? entry.workflow : null;
}

/**
 * The extension recipe id a route segment names: the id itself, or the id followed by `/` and a
 * sub-path. Extension ids may hold `/` (`<extensionId>/<name>`), so the longest match wins.
 */
export function matchExtensionRecipeId(segment: string): string | null {
  let match: string | null = null;
  for (const id of extensionRecipes.keys())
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
