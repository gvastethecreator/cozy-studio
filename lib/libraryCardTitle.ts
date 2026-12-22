import { readableFileTitle } from '../packages/shared/src/imageFileTitle';
import { t } from './i18n';
import type { GeneratedImageWithConfig } from '../types';
import { getActiveRecipeIndicator } from './activeRecipeIndicator';
import { isStoredRecipeId } from './recipeIds';
import { extensionWorkflowTitle } from './codeExtensionState';

/** A removed workflow keeps its last known name, or its stored id if the label has expired. */
export function storedWorkflowTitle(recipeId: string | null | undefined) {
  if (!isStoredRecipeId(recipeId) || recipeId === 'default') return null;
  return extensionWorkflowTitle(recipeId) ?? getActiveRecipeIndicator(recipeId)?.title ?? recipeId;
}

/** The style names saved with an image's generation config, in order. */
export function libraryImageStyleNames(config: GeneratedImageWithConfig['config']) {
  return styleNames(config.recipeParams);
}

function styleNames(recipeParams: Record<string, unknown> | null | undefined) {
  const selected = Array.isArray(recipeParams?.selectedStyles) ? recipeParams.selectedStyles : [];
  const names = selected.flatMap((style: unknown) => {
    const name = (style as { presetName?: unknown } | null)?.presetName;
    return typeof name === 'string' && name.trim() ? [name.trim()] : [];
  });
  if (names.length) return names;
  const preset = recipeParams?.presetName;
  return typeof preset === 'string' && preset.trim() ? [preset.trim()] : [];
}

/**
 * The card title: the name a rename gave it, else a readable file name, else the style and
 * workflow, else the prompt. Many prompts
 * open with the same technical instruction, so the prompt alone often reads the same on every card.
 */
export function libraryCardTitle(
  image: Pick<
    GeneratedImageWithConfig,
    'localPath' | 'config' | 'styleName' | 'title' | 'importedFrom'
  >,
) {
  if (image.title) return image.title;
  const prompt = image.config.prompt?.trim() || t('library.untitledImage');
  const fileTitle = readableFileTitle(image.importedFrom?.file ?? image.localPath);
  if (fileTitle) return fileTitle;
  const recipeId = image.config.recipeId;
  const recipe = recipeId === 'styles' ? null : storedWorkflowTitle(recipeId);
  const styles = image.styleName ? [image.styleName] : styleNames(image.config.recipeParams);
  if (styles.length) return [styles.join(' + '), recipe].filter(Boolean).join(' · ');
  return recipe ? `${recipe} · ${prompt}` : prompt;
}
