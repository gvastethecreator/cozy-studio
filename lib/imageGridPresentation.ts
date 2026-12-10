import type { GeneratedImageWithConfig } from '../types';
import type { CatalogSortOption } from '../packages/shared/src';

export type ImageGridSortOption = CatalogSortOption;
export type ImageGridViewMode = 'grid' | 'mosaic' | 'list' | 'cards';

export const DEFAULT_THUMBNAIL_SIZE = 176;
export const DEFAULT_IMAGE_GRID_VIEW_MODE: ImageGridViewMode = 'mosaic';
export const MIN_THUMBNAIL_SIZE = 144;
export const MAX_THUMBNAIL_SIZE = 320;
export const THUMBNAIL_SIZE_STEP = 8;
export const IMAGE_GRID_COLUMN_GAP = 16;
/** The Library gap per Spacing preference: the value of `--space-4` in each preset. */
export const IMAGE_GRID_GAP_BY_SPACING = { tight: 14, comfortable: 16, spacious: 20 } as const;
/** Caption block under a Grid or Mosaic card image, in px: one muted prompt line. */
export const IMAGE_GRID_CAPTION_HEIGHT = 36;
/** Cards view: a title line, a file line (size, weight, format) and a badge line. */
export const IMAGE_GRID_CARDS_CAPTION_HEIGHT = 76;

/** Grid and Mosaic titles: always under the image, or only over it on hover and focus. */
export type ImageGridTitleMode = 'always' | 'hover';
export const DEFAULT_IMAGE_GRID_TITLE_MODE: ImageGridTitleMode = 'hover';

/** Library view preferences, kept per browser: view mode, thumbnail size and Grid/Mosaic titles. */
export interface LibraryViewPreferences {
  viewMode: ImageGridViewMode;
  thumbnailSize: number;
  titleMode: ImageGridTitleMode;
}

export const LIBRARY_VIEW_PREFERENCES_KEY = 'cozy-studio-library-view';

/** Reads stored preferences; a missing or invalid value falls back to its default. */
export function readLibraryViewPreferences(value: unknown): LibraryViewPreferences {
  const stored = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const viewMode = (['grid', 'mosaic', 'list', 'cards'] as const).find(
    (mode) => mode === stored.viewMode,
  );
  const size = Number(stored.thumbnailSize);
  return {
    viewMode: viewMode ?? DEFAULT_IMAGE_GRID_VIEW_MODE,
    thumbnailSize: Number.isFinite(size)
      ? Math.min(MAX_THUMBNAIL_SIZE, Math.max(MIN_THUMBNAIL_SIZE, size))
      : DEFAULT_THUMBNAIL_SIZE,
    titleMode: stored.titleMode === 'always' ? 'always' : DEFAULT_IMAGE_GRID_TITLE_MODE,
  };
}

export function resolveImageGridCaptionHeight(
  viewMode: ImageGridViewMode,
  titleMode: ImageGridTitleMode = 'always',
) {
  if (viewMode === 'cards') return IMAGE_GRID_CARDS_CAPTION_HEIGHT;
  // On hover the title floats over the image, so the card is the image alone.
  return titleMode === 'hover' ? 0 : IMAGE_GRID_CAPTION_HEIGHT;
}
export const IMAGE_GRID_MAX_COLUMNS = 12;
export const IMAGE_GRID_CARD_MIN_WIDTH = 256;
export const IMAGE_GRID_PRIORITY_VIEWPORT_OVERSCAN_PX = 96;
export const IMAGE_GRID_VIRTUAL_OVERSCAN_PX = 960;

export function resolveImageGridColumnCount({
  viewportWidth,
  thumbnailSize,
  itemCount,
  horizontalPadding,
  viewMode = DEFAULT_IMAGE_GRID_VIEW_MODE,
  gap = IMAGE_GRID_COLUMN_GAP,
}: {
  viewportWidth: number;
  thumbnailSize: number;
  itemCount: number;
  horizontalPadding?: number;
  viewMode?: ImageGridViewMode;
  gap?: number;
}) {
  if (viewMode === 'list') return 1;
  if (viewportWidth < 480) return 1;

  const resolvedHorizontalPadding = horizontalPadding ?? (viewportWidth >= 640 ? 64 : 24);
  const availableWidth = Math.max(MIN_THUMBNAIL_SIZE, viewportWidth - resolvedHorizontalPadding);
  const targetItemWidth =
    viewMode === 'cards' ? Math.max(thumbnailSize, IMAGE_GRID_CARD_MIN_WIDTH) : thumbnailSize;
  const columnCount = Math.floor((availableWidth + gap) / (targetItemWidth + gap));
  const cappedColumnCount = Math.max(1, Math.min(IMAGE_GRID_MAX_COLUMNS, columnCount));
  return Math.max(1, Math.min(cappedColumnCount, Math.max(1, itemCount)));
}

export function resolveImageGridTemplateColumns(
  columnCount: number,
  viewMode: ImageGridViewMode = DEFAULT_IMAGE_GRID_VIEW_MODE,
) {
  const safeColumnCount = Math.max(1, columnCount);
  if (viewMode === 'list') {
    return 'minmax(0, 1fr)';
  }

  return `repeat(${safeColumnCount}, minmax(0, 1fr))`;
}

export function resolveImageGridAspectRatio(
  image: Pick<GeneratedImageWithConfig, 'config' | 'width' | 'height'>,
) {
  if (
    typeof image.width === 'number' &&
    Number.isFinite(image.width) &&
    image.width > 0 &&
    typeof image.height === 'number' &&
    Number.isFinite(image.height) &&
    image.height > 0
  ) {
    return `${image.width} / ${image.height}`;
  }

  const aspectRatio = image.config.aspectRatio;
  return /^\d+:\d+$/.test(aspectRatio) ? aspectRatio.replace(':', ' / ') : '1 / 1';
}

export function resolveImageGridIntrinsicSize(
  image: Pick<GeneratedImageWithConfig, 'width' | 'height'>,
) {
  if (
    typeof image.width === 'number' &&
    Number.isFinite(image.width) &&
    image.width > 0 &&
    typeof image.height === 'number' &&
    Number.isFinite(image.height) &&
    image.height > 0
  ) {
    return { width: image.width, height: image.height };
  }

  return { width: undefined, height: undefined };
}

function resolveImageGridNumericRatio(
  image: Pick<GeneratedImageWithConfig, 'config' | 'width' | 'height'>,
) {
  if (
    typeof image.width === 'number' &&
    Number.isFinite(image.width) &&
    image.width > 0 &&
    typeof image.height === 'number' &&
    Number.isFinite(image.height) &&
    image.height > 0
  ) {
    return image.width / image.height;
  }
  const match = /^(\d+):(\d+)$/.exec(image.config.aspectRatio);
  if (!match) return 1;
  const width = Number(match[1]);
  const height = Number(match[2]);
  return width > 0 && height > 0 ? width / height : 1;
}

/** Frames this wide leave too little image height for an overlaid toolbar. */
export const IMAGE_GRID_WIDE_FRAME_RATIO = 1.6;

export function isWideImageGridFrame(
  image: Pick<GeneratedImageWithConfig, 'config' | 'width' | 'height'>,
  viewMode: ImageGridViewMode,
) {
  if (viewMode === 'grid' || viewMode === 'list') return false;
  return resolveImageGridNumericRatio(image) >= IMAGE_GRID_WIDE_FRAME_RATIO;
}

export function estimateImageGridItemHeight({
  image,
  thumbnailSize,
}: {
  image: Pick<GeneratedImageWithConfig, 'config' | 'width' | 'height'>;
  thumbnailSize: number;
}) {
  const ratio = resolveImageGridNumericRatio(image);
  return thumbnailSize / ratio;
}

export function shouldPriorityLoadImageGridItem({
  estimatedTop,
  viewportHeight,
}: {
  estimatedTop: number;
  viewportHeight: number;
}) {
  const priorityCutoff = Math.max(
    MIN_THUMBNAIL_SIZE * 2,
    viewportHeight + IMAGE_GRID_PRIORITY_VIEWPORT_OVERSCAN_PX,
  );
  return estimatedTop >= 0 && estimatedTop < priorityCutoff;
}

export function resolveImageGridItemWidth({
  containerWidth,
  columnCount,
  thumbnailSize,
  gap = IMAGE_GRID_COLUMN_GAP,
}: {
  containerWidth: number;
  columnCount: number;
  thumbnailSize: number;
  gap?: number;
}) {
  const safeColumnCount = Math.max(1, columnCount);
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return thumbnailSize;
  return Math.max(
    MIN_THUMBNAIL_SIZE,
    (containerWidth - gap * (safeColumnCount - 1)) / safeColumnCount,
  );
}

/** Rows view thumbnail: 60–112 px, following the size slider. */
export function resolveImageGridListThumbnailSize(thumbnailSize: number) {
  return Math.max(60, Math.min(112, Math.round(thumbnailSize * 0.42)));
}

/** A row is its thumbnail plus padding; narrow rows fold their columns into the name cell. */
export function estimateImageGridListItemHeight({
  thumbnailSize,
  viewportWidth,
}: {
  thumbnailSize: number;
  viewportWidth: number;
}) {
  const listThumbnailSize = resolveImageGridListThumbnailSize(thumbnailSize);
  return viewportWidth < 640 ? listThumbnailSize + 48 : Math.max(listThumbnailSize + 16, 84);
}

export function estimateImageGridCardItemHeight({
  image,
  itemWidth,
  viewMode,
  titleMode,
}: {
  image: Pick<GeneratedImageWithConfig, 'config' | 'width' | 'height'>;
  itemWidth: number;
  viewMode: ImageGridViewMode;
  titleMode?: ImageGridTitleMode;
}) {
  if (viewMode === 'list') return 104;
  const captionHeight = resolveImageGridCaptionHeight(viewMode, titleMode);
  if (viewMode === 'grid') return itemWidth + captionHeight;
  const ratio = resolveImageGridNumericRatio(image);
  return itemWidth / ratio + captionHeight;
}

export interface ImageGridVirtualWindow {
  startIndex: number;
  endIndex: number;
  beforeHeight: number;
  afterHeight: number;
  totalHeight: number;
}

export function resolveImageGridVirtualWindow({
  itemSizes,
  scrollTop,
  viewportHeight,
  overscanPx = IMAGE_GRID_VIRTUAL_OVERSCAN_PX,
}: {
  itemSizes: number[];
  scrollTop: number;
  viewportHeight: number;
  overscanPx?: number;
}): ImageGridVirtualWindow {
  const safeScrollTop = Math.max(0, Number.isFinite(scrollTop) ? scrollTop : 0);
  const safeViewportHeight = Math.max(1, Number.isFinite(viewportHeight) ? viewportHeight : 1);
  const safeOverscan = Math.max(0, Number.isFinite(overscanPx) ? overscanPx : 0);
  const minTop = Math.max(0, safeScrollTop - safeOverscan);
  const maxBottom = safeScrollTop + safeViewportHeight + safeOverscan;
  let totalHeight = 0;
  let beforeHeight = 0;
  let visibleHeight = 0;
  let startIndex = 0;
  let endIndex = 0;
  for (let index = 0; index < itemSizes.length; index += 1) {
    const size = Math.max(1, Number.isFinite(itemSizes[index]) ? itemSizes[index] : 1);
    if (totalHeight + size < minTop) {
      startIndex = index + 1;
      beforeHeight = totalHeight + size;
      endIndex = startIndex;
      visibleHeight = beforeHeight;
    } else if (totalHeight < maxBottom) {
      endIndex = index + 1;
      visibleHeight = totalHeight + size;
    }
    totalHeight += size;
  }

  return {
    startIndex,
    endIndex,
    beforeHeight,
    afterHeight: Math.max(0, totalHeight - visibleHeight),
    totalHeight,
  };
}
