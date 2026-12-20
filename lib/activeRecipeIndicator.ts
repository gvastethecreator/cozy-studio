import type { RecipeId, BuiltInRecipeId } from '../types';
import { enabledExtensionWorkflow, getExtensionAlias } from './recipeIds';
import { extensionWorkflowLabel } from '../packages/shared/src/extensionApi/manifest';
import { workflowCategoryId } from '../packages/shared/src/workflowCatalog';
import { getLanguage, t, type TranslationKey } from './i18n';

type RegisteredRecipeId = BuiltInRecipeId;

export interface ActiveRecipeIndicator {
  id: string;
  title: string;
  summary: string;
  toneClassName: string;
  dotClassName: string;
}

export function getActiveRecipeIndicator(
  recipeId: RecipeId | null | undefined,
): ActiveRecipeIndicator | null {
  const alias = getExtensionAlias(recipeId);
  const workflow = enabledExtensionWorkflow(alias?.targetRecipeId ?? recipeId);
  if (workflow && recipeId) {
    const label = extensionWorkflowLabel(alias ?? workflow, getLanguage());
    return {
      id: recipeId,
      title: label.title,
      summary:
        label.description || t(`create.workflow.group.${workflowCategoryId(workflow.category)}`),
      toneClassName:
        'border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] text-[color:var(--wb-ink)]',
      dotClassName: 'bg-[color:var(--wb-accent-fill)]',
    };
  }
  if (!Object.hasOwn(ACTIVE_RECIPE_INDICATORS, recipeId ?? '')) return null;
  const indicator = ACTIVE_RECIPE_INDICATORS[recipeId as RegisteredRecipeId];
  return { ...indicator, title: t(indicator.title), summary: t(indicator.summary) };
}
