import type { GenerationProviderId, GenerationTaskKind } from '../packages/shared/src';
import {
  createRecipeDefaultParams,
  listRecipeModules,
  type RecipeModule,
  type RecipeParameterDescriptor,
} from './recipeModules';
import type { WorkflowProviderRequirements } from '../packages/shared/src/providers/manifest';

export interface RecipeCatalogEntry {
  id: string;
  targetRecipeId: string;
  routeAliasId: null;
  isAlias: false;
  title: string;
  subtitle: string;
  description: string;
  tag: string;
  buttonText: string;
  accentColor: string;
  cardImageKey: string;
  defaultTask: GenerationTaskKind;
  supportedTasks: GenerationTaskKind[];
  supportedProviders: GenerationProviderId[];
  requires: WorkflowProviderRequirements;
  parameters: RecipeParameterDescriptor[];
  defaultParams: Record<string, unknown>;
  parameterGroups: string[];
  requiredParameterIds: string[];
}

export type RecipeCatalogDisplayEntry = RecipeCatalogEntry;

export interface RecipeCatalogSearchFilters {
  query?: string;
  task?: GenerationTaskKind;
  providerId?: GenerationProviderId;
  parameterId?: string;
  limit?: number;
}

export interface RecipeCatalogValidation {
  valid: boolean;
  errors: string[];
}

function toDisplayTitle(module: RecipeModule) {
  return module.title.toUpperCase();
}

function normalize(value?: string) {
  return value?.trim().toLowerCase() ?? '';
}

function getParameterGroups(parameters: RecipeParameterDescriptor[]) {
  return [
    ...new Set(parameters.flatMap((parameter) => (parameter.group ? [parameter.group] : []))),
  ];
}

function createRecipeCatalog(modules: RecipeModule[] = listRecipeModules()) {
  return modules.map((module): RecipeCatalogEntry => {
    return {
      id: module.id,
      targetRecipeId: module.id,
      routeAliasId: null,
      isAlias: false,
      title: toDisplayTitle(module),
      subtitle: 'Style Transfer',
      description: module.description,
      tag: 'Fast',
      buttonText: 'Open Styles',
      accentColor: 'purple',
      cardImageKey: module.id,
      defaultTask: module.defaultTask,
      supportedTasks: module.supportedTasks,
      supportedProviders: module.supportedProviders,
      requires: module.requires,
      parameters: module.parameters,
      defaultParams: createRecipeDefaultParams(module),
      parameterGroups: getParameterGroups(module.parameters),
      requiredParameterIds: module.parameters.reduce<string[]>((acc, parameter) => {
        if (parameter.required) acc.push(parameter.id);
        return acc;
      }, []),
    };
  });
}

export const RECIPE_CATALOG = createRecipeCatalog();

// Extension views are discovered from the installed manifests, never from the core catalog.
export const RECIPE_DISCOVERY_CATALOG = RECIPE_CATALOG;

export function validateRecipeCatalog(catalog: RecipeCatalogEntry[] = RECIPE_CATALOG) {
  const errors: string[] = [];
  const seenIds = new Set<string>();
  const moduleIds = new Set(listRecipeModules().map((module) => module.id));

  for (const entry of catalog) {
    if (seenIds.has(entry.id)) errors.push(`Duplicate Recipe Module catalog id: ${entry.id}`);
    seenIds.add(entry.id);
    if (!moduleIds.has(entry.id)) errors.push(`Recipe catalog entry has no module: ${entry.id}`);
    if (!new Set(entry.supportedTasks).has(entry.defaultTask)) {
      errors.push(`Recipe Module ${entry.id} default task is not supported: ${entry.defaultTask}`);
    }
    if (entry.supportedProviders.length === 0) {
      errors.push(`Recipe Module ${entry.id} has no supported providers.`);
    }

    const parameterIds = new Set<string>();
    for (const parameter of entry.parameters) {
      if (parameterIds.has(parameter.id)) {
        errors.push(`Recipe Module ${entry.id} has duplicate parameter: ${parameter.id}`);
      }
      parameterIds.add(parameter.id);
      if (parameter.kind === 'enum' && (!parameter.options || parameter.options.length === 0)) {
        errors.push(`Recipe Module ${entry.id} enum parameter has no options: ${parameter.id}`);
      }
      if (parameter.control === 'slider' && parameter.kind !== 'number') {
        errors.push(`Recipe Module ${entry.id} slider parameter is not numeric: ${parameter.id}`);
      }
      if (parameter.required && entry.defaultParams[parameter.id] !== undefined) {
        errors.push(
          `Recipe Module ${entry.id} required parameter should not have static default: ${parameter.id}`,
        );
      }
    }
  }

  for (const moduleId of moduleIds) {
    if (!seenIds.has(moduleId)) errors.push(`Recipe Module is missing from catalog: ${moduleId}`);
  }

  return { valid: errors.length === 0, errors } satisfies RecipeCatalogValidation;
}

export function searchRecipeCatalog(
  filters: RecipeCatalogSearchFilters = {},
  catalog: readonly RecipeCatalogDisplayEntry[] = RECIPE_CATALOG,
) {
  const query = normalize(filters.query);
  const parameterId = normalize(filters.parameterId);
  const limit = filters.limit && filters.limit > 0 ? filters.limit : undefined;
  const results: RecipeCatalogDisplayEntry[] = [];

  for (const entry of catalog) {
    const searchableText = [
      entry.id,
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

    if (query && !searchableText.includes(query)) continue;
    const supportedTasksSet = new Set(entry.supportedTasks);
    const supportedProvidersSet = new Set(entry.supportedProviders);
    if (filters.task && !supportedTasksSet.has(filters.task)) continue;
    if (filters.providerId && !supportedProvidersSet.has(filters.providerId)) continue;
    if (
      parameterId &&
      !entry.parameters.some((parameter) => normalize(parameter.id) === parameterId)
    ) {
      continue;
    }

    results.push(entry);
    if (limit && results.length >= limit) break;
  }

  return results;
}
