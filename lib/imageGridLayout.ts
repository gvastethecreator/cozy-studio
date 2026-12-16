import type { GeneratedImageWithConfig } from '../types';
import {
  IMAGE_GRID_COLUMN_GAP,
  estimateImageGridListItemHeight,
  resolveImageGridCaptionHeight,
  resolveImageGridColumnCount,
  resolveImageGridItemWidth,
  type ImageGridTitleMode,
  type ImageGridViewMode,
} from './imageGridPresentation';

/** The card's 1px border on each side; the image frame sits inside it. */
const CARD_BORDER = 2;

type LayoutEntry = Pick<GeneratedImageWithConfig, 'id' | 'width' | 'height' | 'config'>;

/**
 * Where every loaded Library entry sits, in content pixels. The grid renders cards at exactly
 * these rects, so the same model answers windowing, marquee hit tests and Shift ranges without
 * reading the DOM.
 */
export interface ImageGridLayout {
  ids: string[];
  x: Float64Array;
  y: Float64Array;
  w: Float64Array;
  h: Float64Array;
  /** Indexes ordered by `y`, then by catalog order. */
  byTop: Int32Array;
  indexById: Map<string, number>;
  columnCount: number;
  itemWidth: number;
  maxItemHeight: number;
  totalHeight: number;
}

export interface ImageGridRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function entryRatio(entry: LayoutEntry) {
  if (
    typeof entry.width === 'number' &&
    Number.isFinite(entry.width) &&
    entry.width > 0 &&
    typeof entry.height === 'number' &&
    Number.isFinite(entry.height) &&
    entry.height > 0
  ) {
    return entry.width / entry.height;
  }
  // No known size: fall back to the requested ratio, then a square.
  const match = /^(\d+):(\d+)$/.exec(entry.config?.aspectRatio ?? '');
  const width = match ? Number(match[1]) : 0;
  const height = match ? Number(match[2]) : 0;
  return width > 0 && height > 0 ? width / height : 1;
}

export function computeImageGridLayout({
  entries,
  containerWidth,
  viewMode,
  thumbnailSize,
  viewportWidth,
  titleMode,
  gap: cardGap = IMAGE_GRID_COLUMN_GAP,
}: {
  entries: readonly LayoutEntry[];
  containerWidth: number;
  viewMode: ImageGridViewMode;
  thumbnailSize: number;
  viewportWidth: number;
  titleMode?: ImageGridTitleMode;
  /** Space between cards; it follows the Spacing preference. Rows use half of it. */
  gap?: number;
}): ImageGridLayout {
  const gap = viewMode === 'list' ? Math.round(cardGap / 2) : cardGap;
  const count = entries.length;
  const width = Math.max(1, containerWidth);
  const columnCount = resolveImageGridColumnCount({
    viewportWidth: width,
    thumbnailSize,
    horizontalPadding: 0,
    viewMode,
    gap,
  });
  const itemWidth =
    viewMode === 'list'
      ? width
      : resolveImageGridItemWidth({ containerWidth: width, columnCount, thumbnailSize, gap });
  const cellWidth = Math.floor(itemWidth);
  const caption = resolveImageGridCaptionHeight(viewMode, titleMode);
  const ids = new Array<string>(count);
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const w = new Float64Array(count);
  const h = new Float64Array(count);
  const indexById = new Map<string, number>();
  const columnLeft = (column: number) => Math.round(column * (itemWidth + gap));
  const cardHeight = (entry: LayoutEntry) =>
    Math.round((cellWidth - CARD_BORDER) / entryRatio(entry)) + CARD_BORDER + caption;
  let totalHeight = 0;
  let maxItemHeight = 0;

  if (viewMode === 'mosaic') {
    // Shortest column first: each card's place depends only on the cards before it, so a new
    // page never moves what is already on screen.
    const columnTops = new Array<number>(columnCount).fill(0);
    for (let index = 0; index < count; index += 1) {
      let column = 0;
      for (let candidate = 1; candidate < columnCount; candidate += 1) {
        if (columnTops[candidate] < columnTops[column]) column = candidate;
      }
      const height = cardHeight(entries[index]);
      x[index] = columnLeft(column);
      y[index] = columnTops[column];
      w[index] = cellWidth;
      h[index] = height;
      columnTops[column] += height + gap;
    }
    totalHeight = Math.max(0, ...columnTops.map((top) => top - gap));
  } else {
    const fixedHeight =
      viewMode === 'list'
        ? estimateImageGridListItemHeight({ thumbnailSize, viewportWidth })
        : viewMode === 'grid'
          ? cellWidth + caption
          : 0;
    let top = 0;
    for (let start = 0; start < count; start += columnCount) {
      const end = Math.min(count, start + columnCount);
      let rowHeight = fixedHeight;
      if (viewMode === 'cards') {
        for (let index = start; index < end; index += 1) {
          rowHeight = Math.max(rowHeight, cardHeight(entries[index]));
        }
      }
      for (let index = start; index < end; index += 1) {
        x[index] = viewMode === 'list' ? 0 : columnLeft(index - start);
        y[index] = top;
        w[index] = viewMode === 'list' ? Math.floor(width) : cellWidth;
        h[index] = rowHeight;
      }
      top += rowHeight + gap;
    }
    totalHeight = Math.max(0, top - gap);
  }

  for (let index = 0; index < count; index += 1) {
    ids[index] = entries[index].id;
    indexById.set(entries[index].id, index);
    if (h[index] > maxItemHeight) maxItemHeight = h[index];
  }
  const byTop = Int32Array.from({ length: count }, (_, index) => index).sort(
    (a, b) => y[a] - y[b] || a - b,
  );

  return {
    ids,
    x,
    y,
    w,
    h,
    byTop,
    indexById,
    columnCount,
    itemWidth: cellWidth,
    maxItemHeight,
    totalHeight,
  };
}

/** First position in `byTop` whose top is at or below `top`. */
function lowerBoundTop(layout: ImageGridLayout, top: number) {
  let low = 0;
  let high = layout.byTop.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (layout.y[layout.byTop[middle]] < top) low = middle + 1;
    else high = middle;
  }
  return low;
}

/**
 * Indexes of the cards that overlap `rect`, in catalog order. Binary search over tops, then a
 * scan of the cards that start inside the band: O(log n + k).
 */
export function findImageGridItemsInRect(layout: ImageGridLayout, rect: ImageGridRect) {
  const bottom = rect.y + rect.height;
  const right = rect.x + rect.width;
  const found: number[] = [];
  for (
    let position = lowerBoundTop(layout, rect.y - layout.maxItemHeight);
    position < layout.byTop.length;
    position += 1
  ) {
    const index = layout.byTop[position];
    if (layout.y[index] > bottom) break;
    if (
      layout.y[index] + layout.h[index] >= rect.y &&
      layout.x[index] <= right &&
      layout.x[index] + layout.w[index] >= rect.x
    ) {
      found.push(index);
    }
  }
  return found.sort((a, b) => a - b);
}

/** Cards to mount for a scroll position: the viewport plus `overscan` above and below. */
export function resolveImageGridLayoutWindow(
  layout: ImageGridLayout,
  scrollTop: number,
  viewportHeight: number,
  overscan: number,
) {
  return findImageGridItemsInRect(layout, {
    x: 0,
    y: Math.max(0, scrollTop - overscan),
    width: Number.POSITIVE_INFINITY,
    height: viewportHeight + overscan * 2,
  });
}

/** Ids of the cards a marquee rectangle touches. */
export function selectImageGridIdsInRect(layout: ImageGridLayout, rect: ImageGridRect) {
  return findImageGridItemsInRect(layout, rect).map((index) => layout.ids[index]);
}

/** Ids from the anchor to the target, both included, in catalog order. */
export function resolveImageGridRangeIds(
  layout: ImageGridLayout,
  anchorId: string | null,
  targetId: string,
) {
  const target = layout.indexById.get(targetId);
  if (target === undefined) return [];
  const anchor = (anchorId ? layout.indexById.get(anchorId) : undefined) ?? target;
  return layout.ids.slice(Math.min(anchor, target), Math.max(anchor, target) + 1);
}

/** The first card whose bottom is below `scrollTop`, with its offset from the viewport top. */
export function resolveImageGridAnchor(layout: ImageGridLayout, scrollTop: number) {
  let best = -1;
  for (
    let position = lowerBoundTop(layout, scrollTop - layout.maxItemHeight);
    position < layout.byTop.length;
    position += 1
  ) {
    const index = layout.byTop[position];
    if (layout.y[index] > scrollTop + layout.maxItemHeight) break;
    if (layout.y[index] + layout.h[index] <= scrollTop) continue;
    if (
      best < 0 ||
      layout.y[index] < layout.y[best] ||
      (layout.y[index] === layout.y[best] && index < best)
    ) {
      best = index;
    }
  }
  return best < 0 ? null : { id: layout.ids[best], offset: layout.y[best] - scrollTop };
}
