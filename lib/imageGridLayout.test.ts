import { describe, expect, it } from 'vitest';
import {
  computeImageGridLayout,
  resolveImageGridAnchor,
  resolveImageGridLayoutWindow,
  resolveImageGridRangeIds,
  selectImageGridIdsInRect,
} from './imageGridLayout';

const entry = (id: string, width: number, height: number) => ({
  id,
  width,
  height,
  config: { aspectRatio: '1:1' } as never,
});

describe('image grid layout', () => {
  it('places mosaic cards in the shortest column from known sizes, so pages never move', () => {
    const entries = [
      entry('tall', 500, 1000),
      entry('wide', 1000, 500),
      entry('square', 800, 800),
      entry('next', 800, 800),
    ];
    const layout = computeImageGridLayout({
      entries,
      containerWidth: 2 * 300 + 16,
      viewMode: 'mosaic',
      thumbnailSize: 300,
      viewportWidth: 1920,
    });
    expect(layout.columnCount).toBe(2);
    expect(layout.itemWidth).toBe(300);
    // Card = border + image at the frame width (298 px) + 36 px caption.
    expect(Array.from(layout.h)).toEqual([634, 187, 336, 336]);
    // `square` fills the short right column; `next` still fits there before `tall` ends.
    expect(Array.from(layout.x)).toEqual([0, 316, 316, 316]);
    expect(Array.from(layout.y)).toEqual([0, 0, 203, 555]);
    expect(layout.totalHeight).toBe(891);

    const withPage = computeImageGridLayout({
      entries: [...entries, entry('page-2', 800, 800)],
      containerWidth: 2 * 300 + 16,
      viewMode: 'mosaic',
      thumbnailSize: 300,
      viewportWidth: 1920,
    });
    expect(Array.from(withPage.y).slice(0, 4)).toEqual(Array.from(layout.y));
  });

  it('answers windowing, marquee, range and anchor questions from the model', () => {
    const entries = Array.from({ length: 3000 }, (_, index) => entry(`id-${index}`, 1024, 1024));
    const layout = computeImageGridLayout({
      entries,
      containerWidth: 4 * 200 + 3 * 16,
      viewMode: 'grid',
      thumbnailSize: 200,
      viewportWidth: 1920,
    });
    const row = 200 + 36 + 16;
    expect(layout.columnCount).toBe(4);
    expect(layout.totalHeight).toBe(750 * row - 16);

    const window = resolveImageGridLayoutWindow(layout, 100 * row, 2 * row - 16, 0);
    expect(window[0]).toBe(400);
    expect(window.at(-1)).toBe(407);

    // A box over the gap between the first two columns of rows 10-11 touches only those cards.
    expect(
      selectImageGridIdsInRect(layout, { x: 190, y: 10 * row + 10, width: 30, height: row }),
    ).toEqual(['id-40', 'id-41', 'id-44', 'id-45']);
    expect(resolveImageGridRangeIds(layout, 'id-7', 'id-4')).toEqual([
      'id-4',
      'id-5',
      'id-6',
      'id-7',
    ]);
    expect(resolveImageGridAnchor(layout, 5 * row + 20)).toEqual({ id: 'id-20', offset: -20 });
  });
});
