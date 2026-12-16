import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../lib/i18n';
import { computeImageGridLayout } from '../lib/imageGridLayout';
import {
  resolveImageGridCaptionHeight,
  type ImageGridTitleMode,
  type ImageGridViewMode,
} from '../lib/imageGridPresentation';
import type { ImageGenerationConfig } from '../types';
import { Skeleton } from './ui/skeleton';

/** Width over height. Mixed shapes, so a mosaic reads as a mosaic before its images arrive. */
const RATIOS = [1, 3 / 4, 4 / 3, 1, 2 / 3, 16 / 9, 1, 4 / 5];
const ENTRIES = Array.from({ length: 60 }, (_, index) => ({
  id: String(index),
  width: RATIOS[index % RATIOS.length] * 100,
  height: 100,
  config: {} as ImageGenerationConfig,
}));

/** The Library while its first page loads: placeholders where the cards will sit. */
export function LibraryLoadingGrid({
  viewMode,
  titleMode,
  thumbnailSize,
  gap,
}: {
  viewMode: ImageGridViewMode;
  titleMode: ImageGridTitleMode;
  thumbnailSize: number;
  gap: number;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const layout = useMemo(
    () =>
      computeImageGridLayout({
        entries: ENTRIES,
        containerWidth: size.width,
        viewMode,
        thumbnailSize,
        viewportWidth: size.width,
        titleMode,
        gap,
      }),
    [size.width, viewMode, thumbnailSize, titleMode, gap],
  );
  const caption = viewMode === 'list' ? 0 : resolveImageGridCaptionHeight(viewMode, titleMode);
  return (
    <div className="library-loading" role="status" aria-label={t('library.loadingImages')}>
      <div ref={ref} className="library-loading-surface" aria-hidden="true">
        {size.width > 0
          ? ENTRIES.map((entry, index) =>
              layout.y[index] < size.height ? (
                <div
                  key={entry.id}
                  className="library-loading-card"
                  style={{
                    width: layout.w[index],
                    height: layout.h[index],
                    transform: `translate3d(${layout.x[index]}px, ${layout.y[index]}px, 0)`,
                  }}
                >
                  <Skeleton className="min-h-0 flex-1" width="100%" />
                  {caption > 0 ? (
                    <div className="library-loading-caption" style={{ height: caption }}>
                      <Skeleton shape="text" width="62%" height={11} />
                      <Skeleton shape="text" width="38%" height={9} />
                    </div>
                  ) : null}
                </div>
              ) : null,
            )
          : null}
      </div>
    </div>
  );
}
