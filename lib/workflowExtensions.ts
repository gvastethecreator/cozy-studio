import type { z } from 'zod';
import type {
  CodeExtensionListItem,
  CodeExtensionListWorkflow,
  WorkflowBuildInput,
} from '../packages/shared/src/extensionApi/api';
import {
  applyWorkflowContribution,
  checkWorkflowContribution,
  checkWorkflowParams,
  compileWorkflowParamsSchema,
  partitionWorkflowParams,
  workflowOutputBackground,
  workflowReferences,
} from '../packages/shared/src/extensionApi/workflows';
import type { GenerationTaskSpec } from '../packages/shared/src/generationContracts';
import { isRecord } from '../packages/shared/src/types';
import { t } from './i18n';

// Create's side of workflow extensions (ADR 0019 → D-c, D-d). An enabled extension that owns a
// recipe id replaces that workflow's view, and its UI `buildSpec` proposes the spec; Studio checks
// the answer and builds the spec itself, as it does for MCP.

const BUILD_SPEC_DEADLINE_MS = 10_000;

export interface ExtensionWorkflowClaim {
  extension: CodeExtensionListItem;
  workflow: CodeExtensionListWorkflow;
}

/** The enabled extension that owns a recipe id; at most one does. */
export function findExtensionWorkflow(
  extensions: readonly CodeExtensionListItem[],
  recipeId: string | null | undefined,
): ExtensionWorkflowClaim | null {
  if (!recipeId) return null;
  for (const extension of extensions) {
    if (extension.state !== 'enabled') continue;
    const workflow = extension.workflows.find((item) => item.recipeId === recipeId);
    if (workflow) return { extension, workflow };
  }
  return null;
}

/** An installed extension that declares a recipe id, on or off; the enabled owner comes first. */
export function findInstalledExtensionWorkflow(
  extensions: readonly CodeExtensionListItem[],
  recipeId: string | null | undefined,
): ExtensionWorkflowClaim | null {
  const claim = findExtensionWorkflow(extensions, recipeId);
  if (claim || !recipeId) return claim;
  for (const extension of extensions) {
    const workflow = extension.workflows.find((item) => item.recipeId === recipeId);
    if (workflow) return { extension, workflow };
  }
  return null;
}

const compiled = new WeakMap<CodeExtensionListWorkflow, z.ZodType | null>();
function paramsSchema(workflow: CodeExtensionListWorkflow) {
  if (!compiled.has(workflow)) compiled.set(workflow, compileWorkflowParamsSchema(workflow.schema));
  return compiled.get(workflow) ?? null;
}

/** A proposal must pass the schema unchanged by any draft repair. */
export function checkedWorkflowControls(workflow: CodeExtensionListWorkflow, controls: unknown) {
  const schema = paramsSchema(workflow);
  if (!schema || !isRecord(controls)) return null;
  const result = checkWorkflowParams(schema, controls);
  return result.ok ? result.value : null;
}

/** The view's params: the saved ones with the schema defaults, or the defaults when they fail. */
export function readExtensionWorkflowParams(
  workflow: CodeExtensionListWorkflow,
  saved: unknown,
): Record<string, unknown> {
  const schema = paramsSchema(workflow);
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

function withDeadline<T>(
  value: T | Promise<T>,
  title: string,
  slowKey: 'extensions.run.slowSpec' | 'extensions.run.slowUpgrade' = 'extensions.run.slowSpec',
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    Promise.resolve(value),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(t(slowKey, { title }))), BUILD_SPEC_DEADLINE_MS);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Runs the workflow's UI `buildSpec` and applies the checked answer to a spec Studio built as for
 * Default. Throws a message the user can act on; intake checks the spec again.
 */
export async function applyExtensionWorkflowSpec(
  spec: GenerationTaskSpec,
  { extension, workflow }: ExtensionWorkflowClaim,
  {
    prompt,
    params,
    attachments,
    outputBackground,
  }: {
    prompt: string;
    params: unknown;
    outputBackground?: 'workflow' | 'transparent';
    attachments: readonly { id: string; name: string }[];
  },
) {
  const title = extension.title;
  const schema = paramsSchema(workflow);
  if (!schema) throw new Error(t('extensions.run.noSchema', { title }));
  const checkedParams = checkWorkflowParams(schema, params ?? {});
  if (!checkedParams.ok) throw new Error(`${title}: ${checkedParams.message}`);
  if (attachments.some(({ id }) => id.startsWith('mask-')))
    throw new Error(t('extensions.run.noMask', { title }));
  const input: WorkflowBuildInput = {
    recipeId: workflow.recipeId,
    // A direct upscale already requires an edit. Otherwise the workflow chooses its task.
    task: spec.task === 'image_edit' || spec.task === 'model_generate' ? spec.task : null,
    prompt,
    negativePrompt: spec.negativePrompt ?? null,
    outputBackground: workflowOutputBackground(
      workflow,
      spec.output.background,
      checkedParams.value,
      outputBackground,
    ),
    params: checkedParams.value,
    references: workflowReferences(workflow, attachments),
  };
  const contribution = await proposeWorkflowSpec({ extension, workflow }, input);
  return applyWorkflowContribution(
    spec,
    workflow,
    checkedParams.value,
    contribution,
    input.outputBackground,
  );
}

/** Snapshot the checked proposal before review. Never call extension code again to dispatch it. */
export async function proposeWorkflowSpec(
  { extension, workflow }: ExtensionWorkflowClaim,
  input: WorkflowBuildInput,
) {
  const title = extension.title;
  const { loadExtensionUi } = await import('../components/extensions/hostRuntime');
  const part = (await loadExtensionUi(extension)).workflows?.[workflow.recipeId];
  if (typeof part?.buildSpec !== 'function') throw new Error(t('extensions.run.noPart', { title }));
  let answer: unknown;
  try {
    answer = structuredClone(await withDeadline(part.buildSpec(structuredClone(input)), title));
  } catch (error) {
    throw new Error(
      t('extensions.run.buildFailed', {
        title,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
  }
  const checked = checkWorkflowContribution(workflow, input, answer);
  if (!checked.ok) throw new Error(t('extensions.run.refused', { title, error: checked.message }));
  return checked.value;
}

/**
 * Load recipe for an image made with an older `paramsVersion` (ADR 0019 → D-e): runs the workflow's
 * optional UI `upgradeParams` with the same page and 10 second limit as `buildSpec`. Returns null
 * when the workflow has none. Throws a message the user can read when it throws, answers with
 * something that is not an object, or takes too long; the caller then keeps the saved keys that
 * still fit.
 */
export async function upgradeExtensionWorkflowParams(
  { extension, workflow }: ExtensionWorkflowClaim,
  controls: Record<string, unknown>,
  fromVersion: number,
): Promise<Record<string, unknown> | null> {
  const { loadExtensionUi } = await import('../components/extensions/hostRuntime');
  const part = (await loadExtensionUi(extension)).workflows?.[workflow.recipeId];
  if (typeof part?.upgradeParams !== 'function') return null;
  const answer = await withDeadline(
    part.upgradeParams(structuredClone(controls), fromVersion),
    extension.title,
    'extensions.run.slowUpgrade',
  );
  if (!isRecord(answer) || Array.isArray(answer)) throw new Error(t('extensions.run.notSettings'));
  return answer;
}

/** The saved controls reduced to the keys the workflow's schema accepts, with the dropped names. */
export function fitExtensionWorkflowParams(
  workflow: CodeExtensionListWorkflow,
  controls: Record<string, unknown>,
) {
  const schema = paramsSchema(workflow);
  return schema
    ? partitionWorkflowParams(schema, workflow.schema, controls)
    : { params: controls, dropped: [] as string[] };
}
