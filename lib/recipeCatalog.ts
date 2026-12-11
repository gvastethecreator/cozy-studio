import { buildCharacterLabParams, createCharacterLabViewDraft } from './characterLabDraft';
import type { GenerationProviderId, GenerationTaskKind } from '../packages/shared/src';
import type { RecipeId, BuiltInRecipeId } from '../types';
import {
  createRecipeDefaultParams,
  listRecipeModules,
  type RecipeModule,
  type RecipeParameterDescriptor,
} from './recipeModules';
import { CHARACTER_LAB_RECIPE_ALIASES, type RecipeAliasId } from './recipeAliases';
import type { WorkflowProviderRequirements } from '../packages/shared/src/providers/manifest';

type RegisteredRecipeId = BuiltInRecipeId;
export type RecipeCardImageKey = RegisteredRecipeId | RecipeAliasId;

export interface RecipeCatalogCardMetadata {
  id: RegisteredRecipeId;
  subtitle: string;
  tag: string;
  buttonText: string;
  accentColor: string;
  cardImageKey: RecipeCardImageKey;
}

export interface RecipeCatalogEntry {
  id: RegisteredRecipeId;
  targetRecipeId: RegisteredRecipeId;
  routeAliasId: null;
  isAlias: false;
  title: string;
  subtitle: string;
  description: string;
  tag: string;
  buttonText: string;
  accentColor: string;
  cardImageKey: RecipeCardImageKey;
  defaultTask: GenerationTaskKind;
  supportedTasks: GenerationTaskKind[];
  supportedProviders: GenerationProviderId[];
  requires: WorkflowProviderRequirements;
  parameters: RecipeParameterDescriptor[];
  defaultParams: Record<string, unknown>;
  parameterGroups: string[];
  requiredParameterIds: string[];
}

export interface RecipeCatalogAliasEntry {
  id: RecipeAliasId;
  targetRecipeId: RegisteredRecipeId;
  routeAliasId: RecipeAliasId;
  isAlias: true;
  title: string;
  subtitle: string;
  description: string;
  tag: string;
  buttonText: string;
  accentColor: string;
  cardImageKey: RecipeCardImageKey;
  defaultTask: GenerationTaskKind;
  supportedTasks: GenerationTaskKind[];
  supportedProviders: GenerationProviderId[];
  requires: WorkflowProviderRequirements;
  parameters: RecipeParameterDescriptor[];
  defaultParams: Record<string, unknown>;
  parameterGroups: string[];
  requiredParameterIds: string[];
}

export type RecipeCatalogDisplayEntry = RecipeCatalogEntry | RecipeCatalogAliasEntry;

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

const RECIPE_CARD_METADATA: Record<RegisteredRecipeId, RecipeCatalogCardMetadata> = {
  'animation-sequence': {
    id: 'animation-sequence',
    subtitle: 'Frame Animation',
    tag: 'GIF',
    buttonText: 'Open Animation',
    accentColor: 'amber',
    cardImageKey: 'timeline',
  },
  styles: {
    id: 'styles',
    subtitle: 'Style Transfer',
    tag: 'Fast',
    buttonText: 'Open Styles',
    accentColor: 'purple',
    cardImageKey: 'styles',
  },
  remaster: {
    id: 'remaster',
    subtitle: 'Image Restoration',
    tag: 'Enhance',
    buttonText: 'Open Tool',
    accentColor: 'amber',
    cardImageKey: 'remaster',
  },
  'visual-perception': {
    id: 'visual-perception',
    subtitle: 'Normals · Depth · Masks',
    tag: 'NB3',
    buttonText: 'Open Perception',
    accentColor: 'cyan',
    cardImageKey: 'visual-perception',
  },
  parallax: {
    id: 'parallax',
    subtitle: 'Depth layers · Motion',
    tag: '2.5D',
    buttonText: 'Open Parallax',
    accentColor: 'cyan',
    cardImageKey: 'parallax',
  },
  relight: {
    id: 'relight',
    subtitle: 'Key light · Preview',
    tag: 'Light',
    buttonText: 'Open Relight',
    accentColor: 'amber',
    cardImageKey: 'relight',
  },
  'new-view': {
    id: 'new-view',
    subtitle: 'Orbit · Tilt · Preview',
    tag: 'Camera',
    buttonText: 'Open New view',
    accentColor: 'teal',
    cardImageKey: 'new-view',
  },
  layers: {
    id: 'layers',
    subtitle: 'Background · Elements',
    tag: 'Layers',
    buttonText: 'Open Layers',
    accentColor: 'indigo',
    cardImageKey: 'layers',
  },
  camera: {
    id: 'camera',
    subtitle: 'Camera Guidance',
    tag: 'Control',
    buttonText: 'Open Viewfinder',
    accentColor: 'cyan',
    cardImageKey: 'camera',
  },
  cinematic: {
    id: 'cinematic',
    subtitle: 'Storyboard Creator',
    tag: 'Director',
    buttonText: 'Open Creator',
    accentColor: 'rose',
    cardImageKey: 'cinematic',
  },
  'character-lab': {
    id: 'character-lab',
    subtitle: 'Asset Workflow',
    tag: 'Lab',
    buttonText: 'Open Lab',
    accentColor: 'emerald',
    cardImageKey: 'character-lab',
  },
  timeline: {
    id: 'timeline',
    subtitle: 'Scene Extrapolation',
    tag: 'Temporal',
    buttonText: 'Open Timeline Frame',
    accentColor: 'teal',
    cardImageKey: 'timeline',
  },
  spritesheet: {
    id: 'spritesheet',
    subtitle: 'Game Assets',
    tag: 'Game Dev',
    buttonText: 'Configure Grid',
    accentColor: 'emerald',
    cardImageKey: 'spritesheet',
  },
  'sprite-atlas': {
    id: 'sprite-atlas',
    subtitle: 'Atlas Pipeline',
    tag: 'Runtime',
    buttonText: 'Open Workbench',
    accentColor: 'cyan',
    cardImageKey: 'spritesheet',
  },
  character: {
    id: 'character',
    subtitle: 'Sheet Designer',
    tag: 'Concept Art',
    buttonText: 'Open Designer',
    accentColor: 'indigo',
    cardImageKey: 'character',
  },
};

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
    const card = RECIPE_CARD_METADATA[module.id];
    return {
      id: module.id,
      targetRecipeId: module.id,
      routeAliasId: null,
      isAlias: false,
      title: toDisplayTitle(module),
      subtitle: card.subtitle,
      description: module.description,
      tag: card.tag,
      buttonText: card.buttonText,
      accentColor: card.accentColor,
      cardImageKey: card.cardImageKey,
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

function createRecipeAliasCatalog(catalog: RecipeCatalogEntry[] = RECIPE_CATALOG) {
  return CHARACTER_LAB_RECIPE_ALIASES.flatMap((alias): RecipeCatalogAliasEntry[] => {
    const targetEntry = catalog.find((entry) => entry.id === alias.targetRecipeId);
    if (!targetEntry) return [];

    return [
      {
        id: alias.id,
        targetRecipeId: alias.targetRecipeId,
        routeAliasId: alias.id,
        isAlias: true,
        title: alias.title,
        subtitle: alias.subtitle,
        description: alias.description,
        tag: alias.tag,
        buttonText: alias.buttonText,
        accentColor: alias.accentColor,
        cardImageKey: alias.cardImageKey,
        defaultTask: alias.defaultTask,
        supportedTasks: alias.supportedTasks,
        supportedProviders: targetEntry.supportedProviders,
        requires: targetEntry.requires,
        parameters: targetEntry.parameters,
        defaultParams: {
          ...targetEntry.defaultParams,
          ...buildCharacterLabParams(alias.view, createCharacterLabViewDraft(alias.view), '', 0),
        },
        parameterGroups: targetEntry.parameterGroups,
        requiredParameterIds: targetEntry.requiredParameterIds,
      },
    ];
  });
}

export const RECIPE_ALIAS_CATALOG = createRecipeAliasCatalog();

function createRecipeDiscoveryCatalog(
  catalog: RecipeCatalogEntry[] = RECIPE_CATALOG,
  aliases: RecipeCatalogAliasEntry[] = RECIPE_ALIAS_CATALOG,
) {
  return catalog.flatMap((entry): RecipeCatalogDisplayEntry[] => [
    entry,
    ...aliases.filter((alias) => alias.targetRecipeId === entry.id),
  ]);
}

export const RECIPE_DISCOVERY_CATALOG = createRecipeDiscoveryCatalog();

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
