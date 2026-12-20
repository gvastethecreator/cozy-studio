import { isWorkflowRecipeId } from './extensionApi/manifest';

/** Shared navigation order. Extensions supply the cards in each group. */
export const WORKFLOW_CATEGORIES = [
  { id: 'create', label: 'Create & Edit' },
  { id: 'character', label: 'Character' },
  { id: 'story', label: 'Camera & Story' },
  { id: 'animation', label: 'Animation' },
  { id: 'game-assets', label: 'Game Assets' },
] as const;

export type PreferredWorkflow = string;
export type WorkflowCategoryId = (typeof WORKFLOW_CATEGORIES)[number]['id'];

/** A picker group id; an extension workflow with an unknown or missing one shows under `create`. */
export function workflowCategoryId(value: unknown): WorkflowCategoryId {
  return WORKFLOW_CATEGORIES.find((category) => category.id === value)?.id ?? 'create';
}

/** Preserve a saved recipe or view alias even when its extension is unavailable. */
export function isPreferredWorkflow(value: unknown): value is PreferredWorkflow {
  return (
    typeof value === 'string' &&
    isWorkflowRecipeId(value) &&
    value !== 'styles' &&
    value !== 'studio' &&
    !value.startsWith('recipe-') &&
    !Object.hasOwn(Object.prototype, value)
  );
}
