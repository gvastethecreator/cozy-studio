import {
  RECIPE_DISCOVERY_CATALOG,
  type RecipeCatalogDisplayEntry,
  type RecipeCatalogSearchFilters,
} from './recipeCatalog';
import {
  WORKFLOW_CATEGORIES,
  getWorkflowCategory,
  workflowCategoryId,
  type WorkflowCategoryId,
} from '../packages/shared/src/workflowCatalog';
import type { CodeExtensionListItem } from '../packages/shared/src/extensionApi/api';
import { extensionWorkflowLabel } from '../packages/shared/src/extensionApi/manifest';
import { isRegisteredRecipeId, workflowAliases, getExtensionAlias } from './recipeIds';
import { isWorkflowEnabled } from './workflowModuleState';

export interface RecipeDiscoveryProjection {
  entries: RecipeCatalogDisplayEntry[];
}

/** A workflow only an enabled extension provides, presented from its manifest (ADR 0019). */
export interface ExtensionDiscoveryEntry {
  kind: 'extension';
  id: string;
  targetRecipeId: string;
  routeAliasId: string | null;
  extensionId: string;
  title: string;
  description: string;
  category: WorkflowCategoryId;
  icon: string | null;
  cardUrl: string | null;
}

export type WorkflowDiscoveryEntry = RecipeCatalogDisplayEntry | ExtensionDiscoveryEntry;

export function isExtensionDiscoveryEntry(
  entry: WorkflowDiscoveryEntry,
): entry is ExtensionDiscoveryEntry {
  return 'kind' in entry && entry.kind === 'extension';
}

/**
 * Picker entries for the workflows of enabled extensions that no built-in workflow has. An
 * extension that takes over a built-in id keeps that workflow's place and card.
 */
export function extensionDiscoveryEntries(
  extensions: readonly CodeExtensionListItem[],
  language: string,
  /** The URL of a file under the extension's folder. */
  fileUrl: (extensionId: string, relativePath: string) => string,
): ExtensionDiscoveryEntry[] {
  const aliases = workflowAliases(extensions);
  const entries: ExtensionDiscoveryEntry[] = [];
  const seen = new Set<string>();
  for (const extension of extensions) {
    if (extension.state !== 'enabled') continue;
    for (const workflow of extension.workflows) {
      if (seen.has(workflow.recipeId)) continue;
      seen.add(workflow.recipeId);
      const views = aliases.filter((alias) => alias.targetRecipeId === workflow.recipeId);
      const cards = isRegisteredRecipeId(workflow.recipeId)
        ? views
        : [{ id: null, labels: workflow.labels, card: workflow.card }, ...views];
      for (const card of cards) {
        const label = extensionWorkflowLabel(card, language);
        const alias = card.id;
        entries.push({
          kind: 'extension',
          id: alias ?? workflow.recipeId,
          targetRecipeId: workflow.recipeId,
          routeAliasId: alias,
          extensionId: extension.id,
          title: label.title,
          description: label.description,
          category: workflowCategoryId(workflow.category),
          icon: workflow.icon ?? null,
          cardUrl: card.card ? fileUrl(extension.id, card.card) : null,
        });
      }
    }
  }
  return entries;
}

export function groupRecipeDiscoveryEntries<Entry extends WorkflowDiscoveryEntry>(
  entries: Entry[],
) {
  return WORKFLOW_CATEGORIES.map((category) => ({
    id: category.id,
    label: category.label,
    entries: [
      ...category.workflows.flatMap((id) =>
        entries.filter((entry) => !isExtensionDiscoveryEntry(entry) && entry.id === id),
      ),
      ...entries.filter(
        (entry) => isExtensionDiscoveryEntry(entry) && entry.category === category.id,
      ),
    ],
  })).filter((group) => group.entries.length > 0);
}

function normalize(value?: string) {
  return value?.trim().toLowerCase() ?? '';
}

function recipeMatchesFilters(
  entry: RecipeCatalogDisplayEntry,
  filters: RecipeCatalogSearchFilters,
  query: string,
  parameterId: string,
) {
  if (filters.task && !entry.supportedTasks.includes(filters.task)) return false;
  if (filters.providerId && !entry.supportedProviders.includes(filters.providerId)) return false;
  if (
    parameterId &&
    !entry.parameters.some((parameter) => normalize(parameter.id) === parameterId)
  ) {
    return false;
  }

  if (!query) return true;

  const searchableText = [
    getWorkflowCategory(entry.id)?.label ?? '',
    entry.id,
    entry.targetRecipeId,
    entry.routeAliasId ?? '',
    entry.title,
    entry.subtitle,
    entry.description,
    entry.tag,
    entry.defaultTask,
    ...entry.supportedTasks,
    ...entry.supportedProviders,
    ...entry.parameters.flatMap((parameter) => [parameter.id, parameter.label, parameter.kind]),
  ]
    .join(' ')
    .toLowerCase();

  return searchableText.includes(query);
}

/** Recipes and aliases whose workflow module is on. */
function enabledDiscoveryEntries() {
  return RECIPE_DISCOVERY_CATALOG.filter(
    (entry) => entry.id !== 'styles' && !getExtensionAlias(entry.id) && isWorkflowEnabled(entry.id),
  );
}

export function createRecipeDiscoveryProjection(
  entries: RecipeCatalogDisplayEntry[] = enabledDiscoveryEntries(),
): RecipeDiscoveryProjection {
  return { entries };
}

export function createRecipesGridProjection(
  entries: RecipeCatalogDisplayEntry[] = enabledDiscoveryEntries(),
): RecipeDiscoveryProjection {
  return { entries };
}

export function searchRecipeDiscoveryProjection(
  filters: RecipeCatalogSearchFilters = {},
  projection = createRecipeDiscoveryProjection(),
) {
  const limit = filters.limit && filters.limit > 0 ? filters.limit : undefined;
  const results: RecipeCatalogDisplayEntry[] = [];
  const query = normalize(filters.query);
  const parameterId = normalize(filters.parameterId);

  for (const entry of projection.entries) {
    if (!recipeMatchesFilters(entry, filters, query, parameterId)) continue;

    results.push(entry);
    if (limit && results.length >= limit) break;
  }

  return results;
}
