import { deltaEOk, hexToRgb } from '../../../lib/measure/color';
import type { MeasuredImage } from '../../../types';

/** Reference colors shown, largest area first. */
const MAX_BARS = 5;
/** The bar is full at this ΔE (OKLab); about 0.02 is a just-visible difference. */
export const FULL_BAR_DELTA_E = 0.2;

export type DeltaLevel = 'match' | 'close' | 'visible' | 'far';

export function deltaLevel(deltaE: number): DeltaLevel {
  if (deltaE < 0.03) return 'match';
  if (deltaE < 0.08) return 'close';
  if (deltaE < 0.16) return 'visible';
  return 'far';
}

export const DELTA_LEVEL_CLASS: Record<DeltaLevel, string> = {
  match: 'bg-app-success',
  close: 'bg-app-accent',
  visible: 'bg-app-warning',
  far: 'bg-app-danger',
};

export interface PaletteDelta {
  from: string;
  to: string;
  areaPct: number;
  deltaE: number;
}

/**
 * Each reference color against the closest color of the result, and the area-weighted mean.
 * Pure: the same colors always give the same bars.
 */
export function comparePalettes(
  reference: MeasuredImage['palette'],
  result: MeasuredImage['palette'],
): { rows: PaletteDelta[]; overall: number } {
  const colors = result.flatMap((item) => {
    try {
      return [{ hex: item.hex, rgb: hexToRgb(item.hex) }];
    } catch {
      return [];
    }
  });
  const rows: PaletteDelta[] = [];
  for (const item of reference) {
    if (!colors.length) break;
    let rgb;
    try {
      rgb = hexToRgb(item.hex);
    } catch {
      continue;
    }
    let best = colors[0];
    let bestDelta = Infinity;
    for (const candidate of colors) {
      const delta = deltaEOk(rgb, candidate.rgb);
      if (delta < bestDelta) {
        best = candidate;
        bestDelta = delta;
      }
    }
    rows.push({ from: item.hex, to: best.hex, areaPct: item.area_pct, deltaE: bestDelta });
  }
  const area = rows.reduce((sum, row) => sum + row.areaPct, 0);
  const overall = area ? rows.reduce((sum, row) => sum + row.deltaE * row.areaPct, 0) / area : 0;
  return { rows: rows.slice(0, MAX_BARS), overall };
}
