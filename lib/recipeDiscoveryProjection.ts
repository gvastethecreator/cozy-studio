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
import { workflowAliases, getExtensionAlias } from './recipeIds';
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

/** An enabled owner supplies both the main card and its declared views. */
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
      const views = aliases.filter((alias) => alias.targetRecipeId === workflow.recipeId);
      for (const card of [{ id: null, labels: workflow.labels, card: workflow.card }, ...views]) {
        const id = card.id ?? workflow.recipeId;
        if (id === 'default' || id === 'styles' || seen.has(id)) continue;
        seen.add(id);
        const label = extensionWorkflowLabel(card, language);
        entries.push({
          kind: 'extension',
          id,
          targetRecipeId: workflow.recipeId,
          routeAliasId: card.id,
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

/** Replacing a recipe also retires every old shortcut the new owner did not declare. */
export function workflowDiscoveryEntries(
  extensions: readonly CodeExtensionListItem[],
  language: string,
  fileUrl: (extensionId: string, relativePath: string) => string,
): WorkflowDiscoveryEntry[] {
  const cards = extensionDiscoveryEntries(extensions, language, fileUrl);
  const owned = new Set(cards.map((card) => card.id));
  return [
    ...enabledDiscoveryEntries().filter(
      (entry) => !owned.has(entry.targetRecipeId) && !owned.has(entry.id),
    ),
    ...cards,
  ];
}

export function groupRecipeDiscoveryEntries<Entry extends WorkflowDiscoveryEntry>(
  entries: Entry[],
  includeDefault = false,
) {
  return WORKFLOW_CATEGORIES.map((category) => {
    const order = new Map<string, number>(category.workflows.map((id, index) => [id, index]));
    const group = entries.filter((entry) =>
      isExtensionDiscoveryEntry(entry) ? entry.category === category.id : order.has(entry.id),
    );
    // Keep established positions. New cards in a group follow manifest order.
    group.sort((a, b) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size));
    return { id: category.id, label: category.label, entries: group };
  }).filter((group) => group.entries.length > 0 || (includeDefault && group.id === 'create'));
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
