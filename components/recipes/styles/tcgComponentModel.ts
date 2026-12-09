export interface TcgStyleEntry {
  id: string;
  presetId?: string;
}

export interface TcgFinish {
  id: string;
  name: string;
  summary: string;
  caution?: string;
  masks: readonly string[];
  [key: string]: unknown;
}

export interface TcgLayout {
  id: string;
  name: string;
  summary: string;
  [key: string]: unknown;
}

export interface TcgRecipe {
  id: string;
  name: string;
  summary: string;
  secondaryScope: string;
  finishId: string;
  layoutId: string;
  primaryStyleId: string;
  secondaryStyleId: string;
  promptDraft: string;
  [key: string]: unknown;
}

/** Declarative component atlas loaded at runtime from an extension's `files.components` JSON. */
export interface TcgComponentAtlas {
  presetIdPrefix?: string;
  styles: readonly TcgStyleEntry[];
  finishes: readonly TcgFinish[];
  layouts: readonly TcgLayout[];
  recipes: readonly TcgRecipe[];
}

export function tcgPresetIdForSourceId(atlas: TcgComponentAtlas, sourceId: string): string {
  const match = /^TCG-S(\d{3})$/.exec(sourceId);
  const index = match ? Number(match[1]) : NaN;
  const entry = Number.isInteger(index) && index >= 1 ? atlas.styles[index - 1] : undefined;
  if (!entry || entry.id !== sourceId) {
    throw new Error(`Unknown TCG style: ${sourceId}`);
  }
  if (entry.presetId) return entry.presetId;
  const prefix = atlas.presetIdPrefix ?? 'TCG-';
  return `${prefix}${String(index + 100).padStart(3, '0')}`;
}

export function resolveTcgRecipe(atlas: TcgComponentAtlas, recipeId: string) {
  const recipe = atlas.recipes.find((entry) => entry.id === recipeId);
  if (!recipe) throw new Error(`Unknown TCG recipe: ${recipeId}`);
  const finish = atlas.finishes.find((entry) => entry.id === recipe.finishId);
  const layout = atlas.layouts.find((entry) => entry.id === recipe.layoutId);
  if (!finish || !layout) throw new Error(`Incomplete TCG recipe: ${recipeId}`);
  return {
    recipe,
    finish,
    layout,
    primaryPresetId: tcgPresetIdForSourceId(atlas, recipe.primaryStyleId),
    secondaryPresetId: tcgPresetIdForSourceId(atlas, recipe.secondaryStyleId),
  };
}

export function buildTcgRecipeArtPrompt(
  atlas: TcgComponentAtlas,
  recipeId: string,
  subjectPrompt: string,
): string {
  const subject = subjectPrompt.trim();
  if (!subject) throw new Error('Describe the card subject before generating its artwork.');
  const { recipe } = resolveTcgRecipe(atlas, recipeId);
  // Layout, lettering and surface finish are composed after the art is generated.
  return `${subject}\n\n${recipe.promptDraft}`;
}
