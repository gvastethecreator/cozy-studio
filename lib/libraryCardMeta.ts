import type { GeneratedImageWithConfig } from '../types';
import { formatBytes } from './i18n';
import { getActiveRecipeIndicator } from './activeRecipeIndicator';
import { libraryImageStyleNames } from './libraryCardTitle';
import { providerBrandChipLabel } from './providerBrand';
import { isRegisteredRecipeId } from './recipeIds';
import { extensionWorkflowTitle } from './codeExtensionState';

type MetaImage = Pick<
  GeneratedImageWithConfig,
  | 'width'
  | 'height'
  | 'fileSizeBytes'
  | 'mimeType'
  | 'providerId'
  | 'providerModel'
  | 'config'
  | 'styleName'
>;

const isPositive = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/** The facts Library cards and rows show about an image file and how it was made. */
export interface LibraryImageFacts {
  /** "1024×1536", or null when the size is unknown. */
  resolution: string | null;
  /** "1.2 MB", or null when the size on disk is unknown. */
  fileSize: string | null;
  /** "PNG", "JPEG", "WEBP"… */
  format: string | null;
  provider: string | null;
  model: string | null;
  /** The workflow title, or null for a plain Create image. */
  recipe: string | null;
  style: string | null;
}

export function readLibraryImageFacts(image: MetaImage): LibraryImageFacts {
  const recipeId = image.config.recipeId;
  const recipe =
    recipeId && recipeId !== 'styles' && isRegisteredRecipeId(recipeId)
      ? (getActiveRecipeIndicator(recipeId)?.title ?? null)
      : extensionWorkflowTitle(recipeId);
  const styles = image.styleName ? [image.styleName] : libraryImageStyleNames(image.config);
  return {
    resolution:
      isPositive(image.width) && isPositive(image.height) ? `${image.width}×${image.height}` : null,
    fileSize: isPositive(image.fileSizeBytes) ? formatBytes(image.fileSizeBytes) : null,
    format: image.mimeType?.split('/')[1]?.replace(/^x-/, '').toUpperCase() || null,
    provider: image.providerId ? providerBrandChipLabel(image.providerId) : null,
    model: image.providerModel?.trim() || null,
    recipe,
    style: styles.length ? styles.join(' + ') : null,
  };
}
