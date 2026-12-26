import type { GeneratedImageWithConfig } from '../types';
import {
  IMAGE_GRID_COLUMN_GAP,
  IMAGE_GRID_VIRTUAL_OVERSCAN_PX,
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

interface LayoutContinuation {
  entries: readonly LayoutEntry[];
  containerWidth: number;
  viewMode: ImageGridViewMode;
  thumbnailSize: number;
  viewportWidth: number;
  titleMode?: ImageGridTitleMode;
  gap: number;
  columnTops: number[];
  nextRowTop: number;
}

const layoutContinuations = new WeakMap<ImageGridLayout, LayoutContinuation>();

function canExtendLayout(
  previous: LayoutContinuation | undefined,
  params: {
    entries: readonly LayoutEntry[];
    containerWidth: number;
    viewMode: ImageGridViewMode;
    thumbnailSize: number;
    viewportWidth: number;
    titleMode?: ImageGridTitleMode;
    gap: number;
  },
): previous is LayoutContinuation {
  if (!previous) return false;
  if (
    previous.containerWidth !== params.containerWidth ||
    previous.viewMode !== params.viewMode ||
    previous.thumbnailSize !== params.thumbnailSize ||
    previous.viewportWidth !== params.viewportWidth ||
    previous.titleMode !== params.titleMode ||
    previous.gap !== params.gap
  ) {
    return false;
  }
  const prevEntries = previous.entries;
  const prevCount = prevEntries.length;
  if (prevCount === 0 || params.entries.length < prevCount) return false;
  // Cards mode row height depends on all cards in the trailing row; only extend on row boundaries.
  if (params.viewMode === 'cards' && prevCount % previous.columnTops.length !== 0) {
    return false;
  }
  for (let i = 0; i < prevCount; i += 1) {
    if (prevEntries[i] !== params.entries[i]) return false;
  }
  return true;
}

export function computeImageGridLayout({
  entries,
  containerWidth,
  viewMode,
  thumbnailSize,
  viewportWidth,
  titleMode,
  gap: cardGap = IMAGE_GRID_COLUMN_GAP,
  previousLayout,
  columns,
}: {
  /** A compact panel can request a fixed column count. */
  columns?: number;
  entries: readonly LayoutEntry[];
  containerWidth: number;
  viewMode: ImageGridViewMode;
  thumbnailSize: number;
  viewportWidth: number;
  titleMode?: ImageGridTitleMode;
  /** Space between cards; it follows the Spacing preference. Rows use half of it. */
  gap?: number;
  /** Prior layout to extend in place when new entries were appended with identical geometry. */
  previousLayout?: ImageGridLayout | null;
}): ImageGridLayout {
  const prevContinuation = previousLayout ? layoutContinuations.get(previousLayout) : undefined;
  const extending =
    previousLayout &&
    columns === undefined &&
    canExtendLayout(prevContinuation, {
      entries,
      containerWidth,
      viewMode,
      thumbnailSize,
      viewportWidth,
      titleMode,
      gap: cardGap,
    });
  if (extending && entries.length === prevContinuation.entries.length) {
    return previousLayout;
  }

  const gap = viewMode === 'list' ? Math.round(cardGap / 4) : cardGap;
  const count = entries.length;
  const width = Math.max(1, containerWidth);
  const columnCount = extending
    ? previousLayout.columnCount
    : (columns ??
      resolveImageGridColumnCount({
        viewportWidth: width,
        thumbnailSize,
        horizontalPadding: 0,
        viewMode,
        gap,
      }));
  const itemWidth =
    viewMode === 'list'
      ? width
      : resolveImageGridItemWidth({ containerWidth: width, columnCount, thumbnailSize, gap });
  const cellWidth = extending ? previousLayout.itemWidth : Math.floor(itemWidth);
  const caption = resolveImageGridCaptionHeight(viewMode, titleMode);
  const prevCount = extending ? prevContinuation.entries.length : 0;

  const ids = extending ? previousLayout.ids.slice() : new Array<string>(count);
  ids.length = count;
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const w = new Float64Array(count);
  const h = new Float64Array(count);
  const indexById = extending ? new Map(previousLayout.indexById) : new Map<string, number>();
  if (extending) {
    x.set(previousLayout.x);
    y.set(previousLayout.y);
    w.set(previousLayout.w);
    h.set(previousLayout.h);
  }

  const columnLeft = (column: number) => Math.round(column * (itemWidth + gap));
  const cardHeight = (entry: LayoutEntry) =>
    Math.round((cellWidth - CARD_BORDER) / entryRatio(entry)) + CARD_BORDER + caption;
  const columnTops = extending
    ? prevContinuation.columnTops.slice()
    : new Array<number>(columnCount).fill(0);
  let nextRowTop = extending ? prevContinuation.nextRowTop : 0;
  let totalHeight = extending ? previousLayout.totalHeight : 0;
  let maxItemHeight = extending ? previousLayout.maxItemHeight : 0;

  if (viewMode === 'mosaic') {
    // Shortest column first: each card's place depends only on the cards before it, so a new
    // page never moves what is already on screen.
    for (let index = prevCount; index < count; index += 1) {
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
    totalHeight = 0;
    for (let c = 0; c < columnTops.length; c += 1) {
      if (columnTops[c] - gap > totalHeight) totalHeight = columnTops[c] - gap;
    }
  } else {
    const fixedHeight =
      viewMode === 'list'
        ? estimateImageGridListItemHeight({ thumbnailSize, viewportWidth })
        : viewMode === 'grid'
          ? cellWidth + caption
          : 0;
    let start = prevCount;
    if (extending && viewMode === 'grid' && prevCount > 0 && prevCount % columnCount !== 0) {
      const rowStartCol = prevCount % columnCount;
      const partialRowY = nextRowTop - fixedHeight - gap;
      const fillEnd = Math.min(count, prevCount + (columnCount - rowStartCol));
      for (let index = prevCount; index < fillEnd; index += 1) {
        x[index] = columnLeft(rowStartCol + (index - prevCount));
        y[index] = partialRowY;
        w[index] = cellWidth;
        h[index] = fixedHeight;
      }
      start = fillEnd;
    }
    for (; start < count; start += columnCount) {
      const end = Math.min(count, start + columnCount);
      let rowHeight = fixedHeight;
      if (viewMode === 'cards') {
        for (let index = start; index < end; index += 1) {
          rowHeight = Math.max(rowHeight, cardHeight(entries[index]));
        }
      }
      for (let index = start; index < end; index += 1) {
        x[index] = viewMode === 'list' ? 0 : columnLeft(index - start);
        y[index] = nextRowTop;
        w[index] = viewMode === 'list' ? Math.floor(width) : cellWidth;
        h[index] = rowHeight;
      }
      nextRowTop += rowHeight + gap;
    }
    totalHeight = Math.max(0, nextRowTop - gap);
  }

  for (let index = prevCount; index < count; index += 1) {
    ids[index] = entries[index].id;
    indexById.set(entries[index].id, index);
    if (h[index] > maxItemHeight) maxItemHeight = h[index];
  }

  let byTop: Int32Array;
  if (extending && viewMode === 'mosaic') {
    const tailLen = count - prevCount;
    const tail = new Int32Array(tailLen);
    for (let i = 0; i < tailLen; i += 1) tail[i] = prevCount + i;
    tail.sort((a, b) => y[a] - y[b] || a - b);
    byTop = new Int32Array(count);
    const prevByTop = previousLayout.byTop;
    let i = 0;
    let j = 0;
    let out = 0;
    while (i < prevCount && j < tailLen) {
      const a = prevByTop[i];
      const b = tail[j];
      if (y[a] < y[b] || (y[a] === y[b] && a < b)) {
        byTop[out++] = a;
        i += 1;
      } else {
        byTop[out++] = b;
        j += 1;
      }
    }
    while (i < prevCount) byTop[out++] = prevByTop[i++];
    while (j < tailLen) byTop[out++] = tail[j++];
  } else {
    byTop = new Int32Array(count);
    for (let i = 0; i < count; i += 1) byTop[i] = i;
    if (viewMode === 'mosaic' && count > 1) {
      byTop.sort((a, b) => y[a] - y[b] || a - b);
    }
  }

  const layout: ImageGridLayout = {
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
  layoutContinuations.set(layout, {
    entries,
    containerWidth,
    viewMode,
    thumbnailSize,
    viewportWidth,
    titleMode,
    gap: cardGap,
    columnTops,
    nextRowTop,
  });
  return layout;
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

export interface QuantizedImageGridWindow {
  indices: number[];
  renderedTop: number;
  renderedBottom: number;
  layout: ImageGridLayout;
  focusedIndex: number | null;
}

/**
 * Hysteresis-buffered virtual window for Library scrolling. Keeps the mounted card set unchanged
 * while the viewport stays inside the overscan band, shifts in ~200 px steps so each commit
 * mounts a small slice, and retains the focused card when it leaves the viewport.
 */
export function resolveQuantizedImageGridWindow(
  previous: QuantizedImageGridWindow | null,
  {
    layout,
    scrollTop,
    viewportHeight,
    overscanPx = IMAGE_GRID_VIRTUAL_OVERSCAN_PX,
    focusedIndex = null,
  }: {
    layout: ImageGridLayout;
    scrollTop: number;
    viewportHeight: number;
    overscanPx?: number;
    focusedIndex?: number | null;
  },
): QuantizedImageGridWindow {
  const safeTop = Math.max(0, Number.isFinite(scrollTop) ? scrollTop : 0);
  const safeHeight = Math.max(1, Number.isFinite(viewportHeight) ? viewportHeight : 1);
  const safeOverscan = Math.max(240, Number.isFinite(overscanPx) ? overscanPx : 0);
  const shiftStep = Math.min(200, Math.round(safeOverscan * 0.45));
  const triggerMargin = Math.max(0, safeOverscan - shiftStep);
  const safeFocused =
    focusedIndex !== null && focusedIndex >= 0 && focusedIndex < layout.ids.length
      ? focusedIndex
      : null;

  if (
    previous &&
    previous.layout === layout &&
    previous.focusedIndex === safeFocused &&
    safeTop - triggerMargin >= previous.renderedTop &&
    safeTop + safeHeight + triggerMargin <= previous.renderedBottom
  ) {
    return previous;
  }

  const renderedTop = Math.max(0, safeTop - safeOverscan);
  const renderedBottom = Math.max(
    renderedTop + safeHeight,
    Math.min(layout.totalHeight + safeOverscan, safeTop + safeHeight + safeOverscan),
  );
  const indices: number[] = [];
  for (
    let pos = lowerBoundTop(layout, renderedTop - layout.maxItemHeight);
    pos < layout.byTop.length;
    pos += 1
  ) {
    const idx = layout.byTop[pos];
    if (layout.y[idx] > renderedBottom) break;
    if (layout.y[idx] + layout.h[idx] >= renderedTop) {
      indices.push(idx);
    }
  }
  if (safeFocused !== null && !indices.includes(safeFocused)) {
    indices.push(safeFocused);
  }
  indices.sort((a, b) => a - b);

  if (
    previous &&
    previous.layout === layout &&
    previous.focusedIndex === safeFocused &&
    previous.indices.length === indices.length &&
    previous.indices.every((v, i) => v === indices[i])
  ) {
    return {
      ...previous,
      renderedTop,
      renderedBottom,
    };
  }

  return {
    indices,
    renderedTop,
    renderedBottom,
    layout,
    focusedIndex: safeFocused,
  };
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
