import { useMemo } from 'react';
import { useCodeExtensions } from './codeExtensionState';
import { codeExtensionUrl } from '../services/studio-api/codeExtensions';
import type { PreferredWorkflow } from '../packages/shared/src/workflowCatalog';
import { t, useT, type TranslationKey } from './i18n';
import { getRecipeShellTitle } from './recipeShellMetadata';
import {
  isExtensionDiscoveryEntry,
  workflowDiscoveryEntries,
  type WorkflowDiscoveryEntry,
} from './recipeDiscoveryProjection';

export function useWorkflowCards(entries?: WorkflowDiscoveryEntry[]) {
  const extensions = useCodeExtensions();
  const { language } = useT();
  return useMemo(
    () => entries ?? workflowDiscoveryEntries(extensions, language, codeExtensionUrl),
    [entries, extensions, language],
  );
}

export function workflowCardTitle(entry: WorkflowDiscoveryEntry) {
  return isExtensionDiscoveryEntry(entry)
    ? entry.title
    : getRecipeShellTitle(entry.targetRecipeId, entry.routeAliasId);
}
