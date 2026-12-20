import type { z } from 'zod';
import type { CodeExtensionListWorkflow } from '../packages/shared/src/extensionApi/api';
import {
  checkWorkflowParams,
  compileWorkflowParamsSchema,
  partitionWorkflowParams,
} from '../packages/shared/src/extensionApi/workflows';
import { isRecord } from '../packages/shared/src/types';

// Shared by Create and the recipe rules loaded by the local server. Keep browser imports out.
const compiled = new WeakMap<CodeExtensionListWorkflow, z.ZodType | null>();
export function workflowParamsSchema(workflow: CodeExtensionListWorkflow) {
  if (!compiled.has(workflow)) compiled.set(workflow, compileWorkflowParamsSchema(workflow.schema));
  return compiled.get(workflow) ?? null;
}

/** A proposal must pass the schema unchanged by any draft repair. */
export function checkedWorkflowControls(workflow: CodeExtensionListWorkflow, controls: unknown) {
  const schema = workflowParamsSchema(workflow);
  if (!schema || !isRecord(controls)) return null;
  const result = checkWorkflowParams(schema, controls);
  return result.ok ? result.value : null;
}

/** The view's params: the saved ones with the schema defaults, or the defaults when they fail. */
export function readExtensionWorkflowParams(
  workflow: CodeExtensionListWorkflow,
  saved: unknown,
): Record<string, unknown> {
  const schema = workflowParamsSchema(workflow);
  if (!schema) return isRecord(saved) ? saved : {};
  const checked = checkWorkflowParams(schema, saved);
  if (checked.ok) return checked.value;
  if (isRecord(saved)) {
    const fitted = partitionWorkflowParams(schema, workflow.schema, saved);
    const partial = checkWorkflowParams(schema, fitted.params);
    if (partial.ok) return partial.value;
  }
  const defaults = checkWorkflowParams(schema, {});
  return defaults.ok ? defaults.value : {};
}
