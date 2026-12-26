import type { GenerationTaskSpec } from '../../../../../packages/shared/src/generationContracts';
import {
  checkWorkflowParams,
  checkWorkflowContribution,
  applyWorkflowContribution,
  workflowReferences,
  checkExtensionWorkflowSpec,
} from '../../../../../packages/shared/src/extensionApi/workflows';
import type { ExtensionHost } from './extensionHost';
import type { RunApproval } from './workflowRuns';

export interface ExtensionWorkflowIssue {
  code: 'workflow_unavailable' | 'workflow_spec_invalid';
  message: string;
}

/** Only Default and Styles can proceed without an extension (ADR 0019). */
export function checkUnclaimedWorkflow(
  recipeId: string | null | undefined,
): { issue: ExtensionWorkflowIssue } | null {
  if (!recipeId || recipeId === 'styles') return null;
  return {
    issue: {
      code: 'workflow_unavailable',
      message: `Workflow ${recipeId} is unavailable. Check Settings → Extensions.`,
    },
  };
}

/** Null hands the spec to the built-in checks. An enabled owner always takes precedence. */
export async function checkExtensionWorkflowIntake(
  host: Pick<ExtensionHost, 'findWorkflow' | 'workflowSchema'> &
    Partial<Pick<ExtensionHost, 'runs'>>,
  spec: GenerationTaskSpec,
  workspaceId?: string,
  model?: string | null,
): Promise<{ issue: ExtensionWorkflowIssue | null; run?: RunApproval } | null> {
  if (!spec.recipeId) return null;
  const listing = await host.findWorkflow(spec.recipeId);
  if (!listing) return checkUnclaimedWorkflow(spec.recipeId);
  if (!listing.enabled) {
    return {
      issue: {
        code: 'workflow_unavailable',
        message: `${listing.extensionTitle} ${listing.reason ?? 'is turned off'}. The user enables it in Settings → Extensions.`,
      },
    };
  }
  const schema = await host.workflowSchema(listing);
  if (!schema)
    return {
      issue: {
        code: 'workflow_unavailable',
        message: `${listing.extensionTitle} has no readable parameter schema for ${listing.workflow.recipeId}.`,
      },
    };
  const message = checkExtensionWorkflowSpec(listing.workflow, schema.schema, spec, model);
  if (!message && listing.workflow.runs) {
    if (host.runs && workspaceId) {
      try {
        const result = await host.runs.validate(listing.extensionId, spec, workspaceId);
        if (typeof result === 'string')
          return { issue: { code: 'workflow_spec_invalid', message: result } };
        if (result.isCurrent())
          return {
            issue: null,
            run: { ...result, singleDispatch: listing.workflow.runs.singleDispatch },
          };
      } catch {
        // An unavailable participant cannot approve a dispatch. Do not expose its private errors.
      }
    }
    return {
      issue: { code: 'workflow_unavailable', message: 'This workflow could not validate the run.' },
    };
  }
  return { issue: message ? { code: 'workflow_spec_invalid', message } : null };
}

/** Page and agent builds can propose a task. Only this checked build supplies its text. */
export async function instructionWorkflow(
  host: Pick<ExtensionHost, 'findWorkflow' | 'workflowSchema' | 'buildWorkflowSpec'>,
  recipeId: string,
  original: GenerationTaskSpec,
) {
  const owner = await host.findWorkflow(recipeId);
  if (!owner?.enabled || !owner.workflow.instructionFields) return null;
  const { workflow, extensionId, version } = owner;
  const schema = await host.workflowSchema(owner);
  if (!schema) throw new Error('Workflow schema unavailable.');
  async function propose(spec: GenerationTaskSpec, proposals?: Map<string, unknown>) {
    const params = checkWorkflowParams(schema!.schema, spec.recipeParams ?? {});
    if (!params.ok) throw new Error(params.message);
    const input = {
      recipeId,
      task: spec.task,
      prompt: spec.prompt,
      negativePrompt: spec.negativePrompt,
      params: params.value,
      outputBackground: spec.output.background,
      references: workflowReferences(
        workflow,
        spec.assets
          .filter((asset) => asset.role !== 'mask')
          .map((asset, i) => ({ id: asset.catalogId ?? String(i), name: asset.name ?? '' })),
      ),
    };
    // Variants with identical builder inputs share one IPC call in this batch only.
    // Each job still checks the proposal and applies it to its own assets and controls.
    const key = proposals && JSON.stringify([extensionId, version, input]);
    const proposal =
      (key && proposals?.get(key)) ?? (await host.buildWorkflowSpec(recipeId, input));
    const checked = checkWorkflowContribution(workflow, input, proposal);
    if (!checked.ok) throw new Error(checked.message);
    if (checked.value.task !== spec.task)
      throw new Error('The workflow changed the reviewed task.');
    if (key) proposals?.set(key, proposal);
    return checked.value;
  }
  const paths = workflow.conditionalInstructions
    ? (await propose(original)).instructionFields
    : workflow.instructionFields;
  return {
    paths,
    async rebuild(spec: GenerationTaskSpec, proposals?: Map<string, unknown>) {
      const contribution = await propose(spec, proposals);
      // Start from Studio's base intent. Never append to caller-provided instructions.
      spec.quality = {
        subject: null,
        composition: null,
        lighting: null,
        qualityPresetId: null,
        style: null,
        color: null,
        materials: null,
        constraints:
          spec.output.mimeType === 'image/gif'
            ? ['', 'Generate an animated GIF with coherent motion and a seamless loop.']
            : [],
        negative: [],
        referenceRoles: spec.assets.map((asset) => ({
          role: asset.role,
          assetName: asset.name,
          instruction:
            asset.role === 'mask'
              ? 'White pixels are editable; black pixels must be preserved.'
              : '',
        })),
      };
      // Keep run approval and saved controls bound to the original values.
      applyWorkflowContribution(
        spec,
        workflow,
        original.recipeParams ?? {},
        contribution,
        spec.output.background,
      );
      // An edit input keeps its role when the workflow proposes it as a reference.
      spec.quality?.referenceRoles.forEach((entry, i) => {
        entry.role = spec.assets[i]?.role ?? entry.role;
      });
    },
  };
}
