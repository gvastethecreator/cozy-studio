import type { PreferredWorkflow } from '../packages/shared/src/workflowCatalog';
import { t, type TranslationKey } from './i18n';
import { getRecipeShellTitle } from './recipeShellMetadata';
import {
  isExtensionDiscoveryEntry,
  type WorkflowDiscoveryEntry,
} from './recipeDiscoveryProjection';

export function workflowCardTitle(entry: WorkflowDiscoveryEntry) {
  return isExtensionDiscoveryEntry(entry)
    ? entry.title
    : getRecipeShellTitle(entry.targetRecipeId, entry.routeAliasId);
}
