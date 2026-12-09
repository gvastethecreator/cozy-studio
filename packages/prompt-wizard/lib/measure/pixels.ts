import type { MeasuredImage } from '../../types/session';
import {
  contrastRatio,
  deltaEOk,
  hexToRgb,
  rgbToHex,
  rgbToOklch,
  type PixelBuffer,
  type Rgb,
} from './color';

/** Longest side of the measured image. */
export const MEASURE_MAX_SIDE = 256;
export const HISTOGRAM_BINS = 32;
export const MAX_MEASURED_COLORS = 8;
/** Colors closer than this (ΔE_OK) count as one. */
export const PALETTE_MERGE_DELTA_E = 0.06;
/** Bins 0–9 are shadows, 10–21 midtones, 22–31 highlights (luma < 80, 80–175, ≥ 176). */
export const HISTOGRAM_BANDS = { midtonesStart: 10, highlightsStart: 22 } as const;

interface Cluster {
  r: number;
  g: number;
  b: number;
  count: number;
}

const meanColor = ({ r, g, b, count }: Cluster): Rgb => ({
  r: r / count,
  g: g / count,
  b: b / count,
});

/**
 * One pass over the pixels. Transparent pixels are skipped. The palette groups colors in a
 * 4-bit-per-channel grid, then merges groups that look the same; `area_pct` is their real share.
 */
export function measurePixels({ data, width, height }: PixelBuffer): MeasuredImage {
  if (data.length < width * height * 4)
    throw new Error('The pixel buffer is smaller than its size.');
  const bins = new Map<number, Cluster>();
  const histogram = Array.from({ length: HISTOGRAM_BINS }, () => 0);
  let counted = 0;
  let chromaSum = 0;
  let lumaSum = 0;
  let rgSum = 0;
  let rgSqSum = 0;
  let ybSum = 0;
  let ybSqSum = 0;
  for (let offset = 0; offset < width * height * 4; offset += 4) {
    if (data[offset + 3] < 8) continue;
    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    counted += 1;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lumaSum += luma / 255;
    const maxCh = Math.max(r, g, b);
    const minCh = Math.min(r, g, b);
    chromaSum += maxCh > 0 ? (maxCh - minCh) / maxCh : 0;
    const rg = r - g;
    const yb = 0.5 * (r + g) - b;
    rgSum += rg;
    rgSqSum += rg * rg;
    ybSum += yb;
    ybSqSum += yb * yb;
    histogram[Math.min(HISTOGRAM_BINS - 1, Math.floor((luma / 256) * HISTOGRAM_BINS))] += 1;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key);
    if (bin) {
      bin.r += r;
      bin.g += g;
      bin.b += b;
      bin.count += 1;
    } else bins.set(key, { r, g, b, count: 1 });
  }
  if (!counted) return { palette: [], histogram, w: width, h: height };

  const clusters: Cluster[] = [];
  for (const bin of [...bins.values()].sort((x, y) => y.count - x.count)) {
    const color = meanColor(bin);
    let nearest: Cluster | undefined;
    let distance = Infinity;
    for (const cluster of clusters) {
      const next = deltaEOk(color, meanColor(cluster));
      if (next < distance) [nearest, distance] = [cluster, next];
    }
    if (nearest && (distance < PALETTE_MERGE_DELTA_E || clusters.length >= MAX_MEASURED_COLORS)) {
      nearest.r += bin.r;
      nearest.g += bin.g;
      nearest.b += bin.b;
      nearest.count += bin.count;
    } else clusters.push({ ...bin });
  }
  const palette = clusters
    .sort((x, y) => y.count - x.count)
    .map((cluster) => ({
      hex: rgbToHex(meanColor(cluster)),
      area_pct: Math.round((cluster.count / counted) * 1000) / 10,
    }));
  const rgVar = Math.max(0, rgSqSum / counted - (rgSum / counted) ** 2);
  const ybVar = Math.max(0, ybSqSum / counted - (ybSum / counted) ** 2);
  const stdRoot = Math.sqrt(rgVar + ybVar);
  const meanRoot = Math.hypot(rgSum / counted, ybSum / counted);
  // Hasler–Süsstrunk M3 colorfulness normalized approximately to 0–100.
  const colorfulness = Math.min(100, Math.round(((stdRoot + 0.3 * meanRoot) / 110) * 100));
  const dominantHueDeg = palette[0] ? Math.round(rgbToOklch(hexToRgb(palette[0].hex)).h) : 0;
  const contrastRatioTopPair =
    palette.length >= 2
      ? Math.round(contrastRatio(hexToRgb(palette[0].hex), hexToRgb(palette[1].hex)) * 10) / 10
      : null;

  return {
    palette,
    histogram: histogram.map((count) => count / counted),
    facts: {
      meanSaturation: Math.round((chromaSum / counted) * 100),
      meanBrightness: Math.round((lumaSum / counted) * 100),
      colorfulness,
      dominantHueDeg,
      contrastRatioTopPair,
    },
    w: width,
    h: height,
  };
}

/** Shares of shadows, midtones and highlights, each 0–1. */
export function histogramBands(histogram: readonly number[]): {
  shadows: number;
  midtones: number;
  highlights: number;
} {
  const sum = (from: number, to: number) =>
    histogram.slice(from, to).reduce((total, value) => total + value, 0);
  return {
    shadows: sum(0, HISTOGRAM_BANDS.midtonesStart),
    midtones: sum(HISTOGRAM_BANDS.midtonesStart, HISTOGRAM_BANDS.highlightsStart),
    highlights: sum(HISTOGRAM_BANDS.highlightsStart, HISTOGRAM_BINS),
  };
}
