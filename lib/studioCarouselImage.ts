import type { GeneratedImageWithConfig } from '../types';

export function resolveStudioCarouselImage({
  activeCarouselId,
  modalImage,
  images,
}: {
  activeCarouselId: string | null;
  modalImage: GeneratedImageWithConfig | null;
  images: GeneratedImageWithConfig[];
}) {
  if (!activeCarouselId) return modalImage;
  return images.find((image) => image.id === activeCarouselId) ?? modalImage;
}

export function resolveStudioCarouselDisplaySrc({
  image,
  isComparing,
}: {
  image: GeneratedImageWithConfig;
  isComparing: boolean;
}) {
  const referenceSrc = image.config.attachments?.[0]?.dataUrl;
  return isComparing && referenceSrc ? referenceSrc : (image.sourceUrl ?? image.src);
}

/**
 * The viewer presents the cached grid thumbnail at once and swaps in the full original when it
 * loads, so a slow original never leaves the canvas empty. Without a separate thumbnail the
 * original itself is presented.
 */
export function resolveStudioCarouselPreviewSrc({
  image,
  isComparing,
}: {
  image: GeneratedImageWithConfig;
  isComparing: boolean;
}) {
  const original = resolveStudioCarouselDisplaySrc({ image, isComparing });
  return !isComparing && image.thumbnail && image.thumbnail !== original
    ? image.thumbnail
    : original;
}
