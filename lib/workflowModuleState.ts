import { WORKFLOW_MODULES, type WorkflowModuleId } from '../packages/shared/src/workflowModules';
import { enabledExtensionWorkflow, getExtensionAlias, isRegisteredRecipeId } from './recipeIds';

export function isRecipeEnabled(recipeId: string | null | undefined) {
  return (
    !recipeId ||
    recipeId === 'default' ||
    isRegisteredRecipeId(recipeId) ||
    Boolean(enabledExtensionWorkflow(recipeId))
  );
}

export function isWorkflowEnabled(workflowId: string | null | undefined) {
  return isRecipeEnabled(getExtensionAlias(workflowId)?.targetRecipeId ?? workflowId);
}
