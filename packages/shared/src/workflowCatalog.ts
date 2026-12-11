/** Shared navigation order. Default includes the optional style tools. */
export const WORKFLOW_CATEGORIES = [
  {
    id: 'create',
    label: 'Create & Edit',
  },
  {
    workflows: [
      'character-poses',
      'character-sprites',
      'character-scenes',
      'character-variants',
      'character-transforms',
    ],
  },
] as const;

export type PreferredWorkflow = (typeof WORKFLOW_CATEGORIES)[number]['workflows'][number];
export type WorkflowCategoryId = (typeof WORKFLOW_CATEGORIES)[number]['id'];

/** A picker group id; an extension workflow with an unknown or missing one shows under `create`. */
export function workflowCategoryId(value: unknown): WorkflowCategoryId {
  return WORKFLOW_CATEGORIES.find((category) => category.id === value)?.id ?? 'create';
}

export function isPreferredWorkflow(value: unknown): value is PreferredWorkflow {
  return (
    typeof value === 'string' &&
    WORKFLOW_CATEGORIES.some((category) =>
      (category.workflows as readonly string[]).includes(value),
    )
  );
}

export function getWorkflowCategory(id: string) {
  return WORKFLOW_CATEGORIES.find((category) =>
    (category.workflows as readonly string[]).includes(id),
  );
}
