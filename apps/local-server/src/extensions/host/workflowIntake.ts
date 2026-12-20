import type { GenerationTaskSpec } from '../../../../../packages/shared/src/generationContracts';
import { checkExtensionWorkflowSpec } from '../../../../../packages/shared/src/extensionApi/workflows';
import { isRegisteredRecipeId } from '../../../../../lib/recipeIds';
import type { ExtensionHost } from './extensionHost';
import type { RunApproval } from './workflowRuns';

export interface ExtensionWorkflowIssue {
  code: 'workflow_unavailable' | 'workflow_spec_invalid';
  message: string;
}

/** Only Default and registered recipes can proceed without an extension (ADR 0019). */
export function checkUnclaimedWorkflow(
  recipeId: string | null | undefined,
): { issue: ExtensionWorkflowIssue } | null {
  if (!recipeId || isRegisteredRecipeId(recipeId)) return null;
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
): Promise<{ issue: ExtensionWorkflowIssue | null; run?: RunApproval } | null> {
  if (!spec.recipeId) return null;
  const listing = await host.findWorkflow(spec.recipeId);
  if (!listing) return checkUnclaimedWorkflow(spec.recipeId);
  if (!listing.enabled) {
    if (isRegisteredRecipeId(spec.recipeId)) return null;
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
  const message = checkExtensionWorkflowSpec(listing.workflow, schema.schema, spec);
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
