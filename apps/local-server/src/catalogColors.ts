// Image palettes for the Library's color filter and sort. No model: a 64-pixel copy of each image,
// k-means in OKLab (perceptually even), and each palette color filed under one named color.
// Studio reads palettes on demand, in bounded batches, when a Library or agent query uses color.
import type { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import {
  CATALOG_COLORS,
  catalogColorBit,
  type CatalogColorName,
  type CatalogPaletteColor,
} from '../../../packages/shared/src/catalogColors';
import { getDb } from './db/connection';
import { authoringSharp } from './sharpAuthoringAdapter';

const PALETTE_SIZE = 6;
const KMEANS_ITERATIONS = 8;
/** Colors under this share of the image are dropped from the stored palette. */
const MIN_PALETTE_SHARE = 0.03;
/**
 * A named color counts for the filter when its clusters together cover this share of the image:
 * enough for a small subject, such as a red car on a night street.
 */
const FILTER_MIN_SHARE = 0.05;
/** A chromatic color this large sorts the image, even on a larger white or black background. */
const SORT_CHROMATIC_SHARE = 0.2;
const BATCH_SIZE = 40;

type Lab = [number, number, number];

function toLinear(channel: number) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** sRGB bytes to OKLab (Björn Ottosson's matrices). */
export function rgbToOklab(r: number, g: number, b: number): Lab {
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** The named color of one OKLab color. Hue angles follow OKLCH, where sRGB red sits near 29°. */
export function nameOklabColor([lightness, a, b]: Lab): CatalogColorName {
  const chroma = Math.hypot(a, b);
  if (chroma < 0.04) {
    if (lightness >= 0.86) return 'white';
    if (lightness < 0.32) return 'black';
    return 'gray';
  }
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  if (
    hue >= 20 &&
    hue < 110 &&
    ((lightness < 0.6 && chroma < 0.14) || (lightness < 0.82 && chroma < 0.08))
  ) {
    return 'brown';
  }
  if (hue >= 335 || hue < 12) return lightness > 0.55 ? 'pink' : 'red';
  if (hue < 42) return 'red';
  if (hue < 75) return 'orange';
  if (hue < 115) return 'yellow';
  if (hue < 165) return 'green';
  if (hue < 215) return 'teal';
  if (hue < 280) return 'blue';
  return 'purple';
}

function distance(left: Lab, right: Lab) {
  return (left[0] - right[0]) ** 2 + (left[1] - right[1]) ** 2 + (left[2] - right[2]) ** 2;
}

function hex(r: number, g: number, b: number) {
  return `#${[r, g, b].map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
}

export interface CatalogImageColors {
  palette: CatalogPaletteColor[];
  colorMask: number;
  colorSort: number;
}

/**
 * The palette of raw RGB pixels (3 bytes each). Deterministic: the first center is the mean color
 * and each next one is the pixel farthest from every center so far, so small bright accents
 * (a red car at night) get their own cluster.
 */
export function readImageColors(pixels: Uint8Array): CatalogImageColors {
  const count = Math.floor(pixels.length / 3);
  if (count === 0) return { palette: [], colorMask: 0, colorSort: Number.MAX_SAFE_INTEGER };
  const labs: Lab[] = new Array(count);
  const mean: Lab = [0, 0, 0];
  for (let index = 0; index < count; index += 1) {
    const lab = rgbToOklab(pixels[index * 3]!, pixels[index * 3 + 1]!, pixels[index * 3 + 2]!);
    labs[index] = lab;
    mean[0] += lab[0] / count;
    mean[1] += lab[1] / count;
    mean[2] += lab[2] / count;
  }
  const centers: Lab[] = [mean];
  const nearest = labs.map((lab) => distance(lab, mean));
  while (centers.length < PALETTE_SIZE) {
    let farthest = 0;
    for (let index = 1; index < count; index += 1) {
      if (nearest[index]! > nearest[farthest]!) farthest = index;
    }
    // Every pixel already sits on a center: the image has fewer colors than the palette.
    if (nearest[farthest]! < 1e-6) break;
    const center: Lab = [...labs[farthest]!];
    centers.push(center);
    for (let index = 0; index < count; index += 1) {
      nearest[index] = Math.min(nearest[index]!, distance(labs[index]!, center));
    }
  }
  const assignment = new Int32Array(count);
  for (let iteration = 0; iteration < KMEANS_ITERATIONS; iteration += 1) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (let index = 0; index < count; index += 1) {
      let best = 0;
      let bestDistance = Infinity;
      for (let center = 0; center < centers.length; center += 1) {
        const value = distance(labs[index]!, centers[center]!);
        if (value < bestDistance) {
          bestDistance = value;
          best = center;
        }
      }
      assignment[index] = best;
      const sum = sums[best]!;
      sum[0] += labs[index]![0];
      sum[1] += labs[index]![1];
      sum[2] += labs[index]![2];
      sum[3] += 1;
    }
    sums.forEach(([l, a, b, members], center) => {
      if (members) centers[center] = [l! / members!, a! / members!, b! / members!];
    });
  }
  // The stored hex is the mean of the cluster's own sRGB pixels, not a converted center.
  const clusters = centers.map(() => ({ r: 0, g: 0, b: 0, members: 0 }));
  for (let index = 0; index < count; index += 1) {
    const cluster = clusters[assignment[index]!]!;
    cluster.r += pixels[index * 3]!;
    cluster.g += pixels[index * 3 + 1]!;
    cluster.b += pixels[index * 3 + 2]!;
    cluster.members += 1;
  }
  const shares = new Map<CatalogColorName, number>();
  const palette = clusters
    .map((cluster, center) => {
      const share = cluster.members / count;
      const name = nameOklabColor(centers[center]!);
      if (share > 0) shares.set(name, (shares.get(name) ?? 0) + share);
      return {
        hex: cluster.members
          ? hex(
              cluster.r / cluster.members,
              cluster.g / cluster.members,
              cluster.b / cluster.members,
            )
          : '#000000',
        share,
        name,
        lightness: centers[center]![0],
      };
    })
    .filter((color) => color.share >= MIN_PALETTE_SHARE)
    .sort((left, right) => right.share - left.share);
  let colorMask = 0;
  for (const [name, share] of shares)
    if (share >= FILTER_MIN_SHARE) colorMask |= catalogColorBit(name);
  const neutral = new Set<CatalogColorName>(['white', 'gray', 'black']);
  const lead =
    palette.find((color) => !neutral.has(color.name) && color.share >= SORT_CHROMATIC_SHARE) ??
    palette[0];
  const colorSort = lead
    ? CATALOG_COLORS.indexOf(lead.name) * 1000 +
      Math.round((1 - Math.min(1, Math.max(0, lead.lightness))) * 999)
    : Number.MAX_SAFE_INTEGER;
  return {
    palette: palette.map(({ hex: value, share, name }) => ({
      hex: value,
      share: Math.round(share * 1000) / 1000,
      name,
    })),
    colorMask,
    colorSort,
  };
}

export async function readImageFileColors(filePath: string) {
  const { data } = await authoringSharp(filePath)
    .flatten({ background: '#ffffff' })
    .resize(64, 64, { fit: 'inside' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  return readImageColors(new Uint8Array(data.buffer, data.byteOffset, data.length));
}

function scopeClause(workspaceId: string | null) {
  return workspaceId === null
    ? { clause: 'is_deleted = 0', params: [] as string[] }
    : { clause: "is_deleted = 0 AND COALESCE(workspace_id, 'default') = ?", params: [workspaceId] };
}

export function countPendingCatalogColors(workspaceId: string | null, db?: Database) {
  const { clause, params } = scopeClause(workspaceId);
  const row = getDb(db)
    .query(
      `SELECT COUNT(*) AS pending FROM catalog_images INDEXED BY idx_catalog_pending_colors WHERE ${clause} AND palette IS NULL`,
    )
    .get(...params) as { pending: number };
  return row.pending;
}

/** Reads the palettes of up to `limit` live images that have none. Returns how many it read. */
export async function analyzeCatalogColorBatch(
  workspaceId: string | null,
  {
    limit = BATCH_SIZE,
    db,
    readColors = readImageFileColors,
  }: {
    limit?: number;
    db?: Database;
    readColors?: (filePath: string) => Promise<CatalogImageColors>;
  } = {},
) {
  const database = getDb(db);
  const { clause, params } = scopeClause(workspaceId);
  const rows = database
    .query(`SELECT id, file_path, thumbnail_path FROM catalog_images INDEXED BY idx_catalog_pending_colors
      WHERE ${clause} AND palette IS NULL ORDER BY created_at DESC, id ASC LIMIT ?`)
    .all(...params, limit) as Array<{
    id: string;
    file_path: string;
    thumbnail_path: string | null;
  }>;
  const write = database.query(
    'UPDATE catalog_images SET palette = ?, color_mask = ?, color_sort = ? WHERE id = ? AND palette IS NULL',
  );
  for (const row of rows) {
    // The thumbnail holds the same colors and decodes much faster than a full PNG.
    const source =
      row.thumbnail_path && existsSync(row.thumbnail_path) ? row.thumbnail_path : row.file_path;
    try {
      if (!existsSync(source)) throw new Error('missing');
      const colors = await readColors(source);
      write.run(JSON.stringify(colors.palette), colors.colorMask, colors.colorSort, row.id);
    } catch {
      // An unreadable image stays out of color filters; '' keeps it from being read again.
      write.run('', 0, null, row.id);
    }
  }
  return rows.length;
}

const running = new Map<string, Promise<void>>();

function colorScopesOverlap(left: string, right: string) {
  return left === right || left === '@all' || right === '@all';
}

/**
 * Starts reading the missing palettes of one workspace (null: every workspace) unless a run for it
 * is already going, and returns how many images still have none. Each finished batch publishes
 * `catalog.batch_changed`, so open Library views reload with the new colors.
 */
export function scheduleCatalogColorAnalysis(
  workspaceId: string | null,
  {
    publishEvent,
    db,
    readColors,
  }: {
    publishEvent?: (type: string, payload: unknown) => void;
    db?: Database;
    readColors?: (filePath: string) => Promise<CatalogImageColors>;
  } = {},
) {
  const pending = countPendingCatalogColors(workspaceId, db);
  const key = workspaceId ?? '@all';
  if (pending === 0 || running.has(key)) return pending;
  const overlapping = [...running]
    .filter(([scope]) => colorScopesOverlap(scope, key))
    .map(([, run]) => run);
  // `run` names itself inside `finally`: the assignment always lands before the first await ends.
  let run!: Promise<void>;
  run = (async () => {
    try {
      // A Library-wide read covers every workspace. Scope reads queue behind it instead of
      // decoding the same images twice; non-overlapping workspaces still run together.
      if (overlapping.length) await Promise.all(overlapping);
      for (;;) {
        const read = await analyzeCatalogColorBatch(workspaceId, { db, readColors });
        if (read === 0) break;
        publishEvent?.('catalog.batch_changed', {
          action: 'colors',
          changedCount: read,
          scope: workspaceId ? { kind: 'workspace', workspaceId } : { kind: 'all' },
        });
      }
    } catch (error) {
      console.warn('[catalog-colors] palette reading stopped:', error);
    } finally {
      if (running.get(key) === run) running.delete(key);
    }
  })();
  running.set(key, run);
  return pending;
}

/** Test seam: waits for every running palette read. */
export function waitForCatalogColorAnalysis() {
  return Promise.all([...running.values()]);
}
