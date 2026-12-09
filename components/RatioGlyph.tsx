import * as React from 'react';

import { getRatioShapeStyle } from '../utils/imageGenSizing';
import { cn } from '@/lib/utils';

/**
 * The real shape of an aspect ratio: a filled rectangle drawn at true proportions inside a fixed
 * box, so a row of glyphs lines up. The fill keeps 1:1 from reading as an empty checkbox.
 */
export function RatioGlyph({
  ratio,
  maxWidth = 28,
  maxHeight = 24,
  className,
}: {
  ratio: string;
  maxWidth?: number;
  maxHeight?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-slot="ratio-glyph"
      className={cn('inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: maxWidth, height: maxHeight }}
    >
      <span
        className="block rounded-[3px] border-[1.5px] border-current bg-[color-mix(in_srgb,currentColor_20%,transparent)]"
        style={getRatioShapeStyle(ratio, maxWidth, maxHeight)}
      />
    </span>
  );
}
