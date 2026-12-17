// Which optional workflow modules are on (ADR 0011). main.tsx registers them before React mounts so
// navigation, routing and chunk preloading can check a module synchronously. A change in
// Settings > Extensions takes effect after a reload.
import {
  findWorkflowModuleForRecipe,
  findWorkflowModuleForWorkflow,
  WORKFLOW_MODULES,
  type WorkflowModuleId,
} from '../packages/shared/src/workflowModules';
import { getExtensionRecipe } from './recipeIds';

const disabledModules = new Set<WorkflowModuleId>();
const hiddenModules = new Set<WorkflowModuleId>();

/** `hidden` are the unpublished modules: they are off too and no list shows them. */
export function registerDisabledWorkflowModules(
  ids: readonly WorkflowModuleId[],
  hidden: readonly WorkflowModuleId[] = [],
) {
  disabledModules.clear();
  hiddenModules.clear();
  for (const id of ids) disabledModules.add(id);
  for (const id of hidden) {
    hiddenModules.add(id);
    disabledModules.add(id);
  }
}

/** The modules that Settings, onboarding and pickers list: all but the unpublished ones. */
export function listVisibleWorkflowModules() {
  return WORKFLOW_MODULES.filter((module) => !hiddenModules.has(module.id));
}

export function isWorkflowModuleHidden(id: WorkflowModuleId) {
  return hiddenModules.has(id);
}

/** Whether an optional module is on, for modules that are not navigation workflows. */
export function isWorkflowModuleEnabled(id: WorkflowModuleId) {
  return !disabledModules.has(id);
}

/** False when the recipe belongs to a module that is turned off. Core recipes are always on. */
export function isRecipeEnabled(recipeId: string | null | undefined) {
  const workflowModule = findWorkflowModuleForRecipe(recipeId);
  return !workflowModule || !disabledModules.has(workflowModule.id);
}

/** Navigation can still open an extension that owns the id of a disabled built-in module. */
export function isWorkflowEnabled(workflowId: string | null | undefined) {
  const workflowModule = findWorkflowModuleForWorkflow(workflowId);
  if (!workflowModule || !disabledModules.has(workflowModule.id)) return true;
  return workflowModule.recipeIds.some((recipeId) => {
    const entry = getExtensionRecipe(recipeId);
    return (
      entry?.enabled &&
      (recipeId === workflowId || (workflowId && entry.workflow.aliases?.includes(workflowId)))
    );
  });
}
