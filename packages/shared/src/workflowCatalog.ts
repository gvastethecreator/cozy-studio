/** Shared navigation order; workflow identities and routes remain unchanged. */
export const WORKFLOW_CATEGORIES = [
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
