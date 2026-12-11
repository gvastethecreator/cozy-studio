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
import { isRegisteredRecipeId } from './recipeIds';
import { isWorkflowEnabled } from './workflowModuleState';

export interface RecipeDiscoveryProjection {
  entries: RecipeCatalogDisplayEntry[];
}

/** A workflow only an enabled extension provides, presented from its manifest (ADR 0019). */
export interface ExtensionDiscoveryEntry {
  kind: 'extension';
  id: string;
  targetRecipeId: string;
  routeAliasId: null;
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
  const seen = new Set<string>();
  return extensions.flatMap((extension) =>
    extension.state !== 'enabled'
      ? []
      : extension.workflows.flatMap((workflow) => {
          if (isRegisteredRecipeId(workflow.recipeId) || seen.has(workflow.recipeId)) return [];
          seen.add(workflow.recipeId);
          const label = extensionWorkflowLabel(workflow, language);
          return [
            {
              kind: 'extension' as const,
              id: workflow.recipeId,
              targetRecipeId: workflow.recipeId,
              routeAliasId: null,
              extensionId: extension.id,
              title: label.title,
              description: label.description,
              category: workflowCategoryId(workflow.category),
              icon: workflow.icon ?? null,
              cardUrl: workflow.card ? fileUrl(extension.id, workflow.card) : null,
            },
          ];
        }),
  );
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
    (entry) => entry.id !== 'styles' && isWorkflowEnabled(entry.id),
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
