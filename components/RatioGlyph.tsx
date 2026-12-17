import * as React from 'react';

import { getRatioShapeStyle } from '../utils/imageGenSizing';
import { cn } from '@/lib/utils';

/**
 * The real shape of an aspect ratio, drawn at true proportions inside a fixed box so a row of
 * glyphs lines up. Crop corners around a soft fill read as a frame, so 1:1 never looks like a
 * checkbox.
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
  const shape = getRatioShapeStyle(ratio, maxWidth, maxHeight);
  const width = parseFloat(shape.width);
  const height = parseFloat(shape.height);
  const arm = Math.max(2.5, Math.min(width, height) * 0.38);
  return (
    <span
      aria-hidden="true"
      data-slot="ratio-glyph"
      className={cn('inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: maxWidth, height: maxHeight }}
    >
      {/* Inline size and colour: a select trigger styles every icon inside it. */}
      <svg
        className="block text-current"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{ width, height }}
      >
        <rect
          x={2}
          y={2}
          width={Math.max(0, width - 4)}
          height={Math.max(0, height - 4)}
          rx={1}
          fill="currentColor"
          fillOpacity={0.25}
        />
        <path
          d={`M0.75 ${arm}V0.75H${arm}M${width - arm} 0.75H${width - 0.75}V${arm}M${width - 0.75} ${height - arm}V${height - 0.75}H${width - arm}M${arm} ${height - 0.75}H0.75V${height - arm}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
