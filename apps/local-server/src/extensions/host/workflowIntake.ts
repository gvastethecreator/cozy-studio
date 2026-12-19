import type { GenerationTaskSpec } from '../../../../../packages/shared/src/generationContracts';
import { checkExtensionWorkflowSpec } from '../../../../../packages/shared/src/extensionApi/workflows';
import { getRecipeBehavior } from '../../../../../lib/recipeModules/registry';
import type { ExtensionHost } from './extensionHost';
import type { RunApproval } from './workflowRuns';

export interface ExtensionWorkflowIssue {
  code: 'workflow_unavailable' | 'workflow_spec_invalid';
  message: string;
}

/**
 * Job intake's check for workflow extensions (ADR 0019), for every spec whoever built it. Null when
 * no extension takes the recipe id, so the built-in checks apply; otherwise the issue, if any.
 * A built-in workflow keeps working while the extension that claims its id is off.
 */
export async function checkExtensionWorkflowIntake(
  host: Pick<ExtensionHost, 'findWorkflow' | 'workflowSchema'> &
    Partial<Pick<ExtensionHost, 'runs'>>,
  spec: GenerationTaskSpec,
  workspaceId?: string,
): Promise<{ issue: ExtensionWorkflowIssue | null; run?: RunApproval } | null> {
  if (!spec.recipeId) return null;
  const listing = await host.findWorkflow(spec.recipeId);
  if (!listing) return null;
  if (!listing.enabled) {
    if (getRecipeBehavior(spec.recipeId)?.module) return null;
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
