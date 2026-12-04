import type { StylePresetCatalogSearchFilters } from './stylePresetManifests';

export const STYLE_SEARCH_TASK_FILTERS = [
  { id: '', labelKey: 'styleCatalog.taskAll' },
  { id: 'image_generate', labelKey: 'styleCatalog.taskImage' },
  { id: 'image_edit', labelKey: 'styleCatalog.taskEdit' },
  { id: 'style_preset_card', labelKey: 'styleCatalog.taskCards' },
  { id: 'sprite_sheet', labelKey: 'styleCatalog.taskSprites' },
  { id: 'texture_generate', labelKey: 'styleCatalog.taskTextures' },
] as const;

export interface BuildStyleSearchFiltersInput {
  query?: string;
  packId?: string;
  categoryId?: string;
  categoryName?: string;
  domain?: string;
  tag?: string;
  task?: string;
  limit?: number;
}

function cleanOptional(value?: string) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function buildStyleSearchFilters({
  query,
  packId,
  categoryId,
  categoryName,
  domain,
  tag,
  task,
  limit = 80,
}: BuildStyleSearchFiltersInput = {}): StylePresetCatalogSearchFilters {
  return {
    query: cleanOptional(query),
    packId: cleanOptional(packId),
    categoryId: cleanOptional(categoryId),
    categoryName: cleanOptional(categoryName),
    domain: cleanOptional(domain),
    tag: cleanOptional(tag),
    task: cleanOptional(task),
    limit,
  };
}
