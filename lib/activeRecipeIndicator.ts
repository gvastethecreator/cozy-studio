import type { RecipeId } from '../types';
import { enabledExtensionWorkflow, getExtensionAlias } from './recipeIds';
import { extensionWorkflowLabel } from '../packages/shared/src/extensionApi/manifest';
import { workflowCategoryId } from '../packages/shared/src/workflowCatalog';
import { getLanguage, t } from './i18n';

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
  if (recipeId !== 'styles') return null;
  return {
    id: 'styles',
    title: t('nav.styles'),
    summary: t('composer.indicator.summary.styles'),
    toneClassName: 'border-fuchsia-400/2 bg-fuchsia-500/10 text-fuchsia-100',
    dotClassName: 'bg-fuchsia-300',
  };
}
