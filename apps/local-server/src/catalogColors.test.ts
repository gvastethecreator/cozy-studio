import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Database } from 'bun:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { catalogColorBit } from '../../../packages/shared/src/catalogColors';
import {
  nameOklabColor,
  readImageColors,
  rgbToOklab,
  scheduleCatalogColorAnalysis,
  waitForCatalogColorAnalysis,
  type CatalogImageColors,
} from './catalogColors';
import { openTestDatabase } from './db/testDatabase';

const testDb = vi.hoisted(() => ({ current: undefined as Database | undefined }));
vi.mock('./db/connection', () => ({ getDb: (db?: Database) => db ?? testDb.current }));

afterEach(() => {
  testDb.current = undefined;
});

function pixels(...parts: Array<[rgb: [number, number, number], count: number]>) {
  const bytes: number[] = [];
  for (const [rgb, count] of parts)
    for (let index = 0; index < count; index += 1) bytes.push(...rgb);
  return new Uint8Array(bytes);
}

describe('catalog colors', () => {
  it('names common colors the way people do', () => {
    const named = (hex: string) =>
      nameOklabColor(
        rgbToOklab(
          Number.parseInt(hex.slice(1, 3), 16),
          Number.parseInt(hex.slice(3, 5), 16),
          Number.parseInt(hex.slice(5, 7), 16),
        ),
      );
    expect(
      Object.fromEntries(
        [
          '#ff0000',
          '#800000',
          '#ff8c00',
          '#8b4513',
          '#ffd700',
          '#228b22',
          '#00ced1',
          '#1e40ff',
          '#87ceeb',
          '#8a2be2',
          '#ff69b4',
          '#ffffff',
          '#808080',
          '#0a0a0a',
        ].map((hex) => [hex, named(hex)]),
      ),
    ).toEqual({
      '#ff0000': 'red',
      '#800000': 'red',
      '#ff8c00': 'orange',
      '#8b4513': 'brown',
      '#ffd700': 'yellow',
      '#228b22': 'green',
      '#00ced1': 'teal',
      '#1e40ff': 'blue',
      '#87ceeb': 'blue',
      '#8a2be2': 'purple',
      '#ff69b4': 'pink',
      '#ffffff': 'white',
      '#808080': 'gray',
      '#0a0a0a': 'black',
    });
  });

  it('keeps a small accent and sorts by the subject, not the background', () => {
    // A red car (12 %) on a night-blue sky with a white moon.
    const colors = readImageColors(
      pixels([[12, 18, 60], 3200], [[208, 24, 24], 480], [[245, 245, 245], 320]),
    );
    expect(colors.palette.map((color) => color.name)).toEqual(['blue', 'red', 'white']);
    expect(colors.palette[1]).toMatchObject({ hex: '#d01818', share: 0.12 });
    expect(colors.colorMask).toBe(
      catalogColorBit('blue') | catalogColorBit('red') | catalogColorBit('white'),
    );
    // A product shot: mostly white, an orange object large enough to sort the image.
    const product = readImageColors(pixels([[250, 250, 250], 700], [[240, 140, 46], 300]));
    expect(Math.floor(product.colorSort / 1000)).toBe(1); // orange, not white
  });
  it('does not overlap a workspace palette read with a library-wide read', async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'studio-colors-'));
    try {
      testDb.current = openTestDatabase();
      testDb.current
        .query(
          `INSERT INTO libraries (id, name, path, is_default, created_at, kind)
           VALUES ('out', 'Output', ?, 0, '2026-12-10T00:00:00.000Z', 'output')`,
        )
        .run(root);
      for (const [id, workspaceId] of [
        ['all-image', 'ws-1'],
        ['workspace-image', 'ws-1'],
      ] as const) {
        const filePath = path.join(root, `${id}.png`);
        writeFileSync(filePath, id);
        testDb.current
          .query(
            `INSERT INTO catalog_images (id, library_id, file_path, public_url, mime_type, workspace_id, created_at)
             VALUES (?, 'out', ?, '/library/out/x.png', 'image/png', ?, '2026-12-10T00:00:00.000Z')`,
          )
          .run(id, filePath, workspaceId);
      }
      const colors: CatalogImageColors = { palette: [], colorMask: 0, colorSort: 0 };
      let releaseFirst!: () => void;
      let markStarted!: () => void;
      const firstStarted = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      let first = true;
      const readColors = vi.fn<(filePath: string) => Promise<CatalogImageColors>>(() => {
        if (first) {
          first = false;
          markStarted();
          return new Promise<typeof colors>((resolve) => {
            releaseFirst = () => resolve(colors);
          });
        }
        return Promise.resolve(colors);
      });
      scheduleCatalogColorAnalysis(null, { db: testDb.current, readColors });
      await firstStarted;
      scheduleCatalogColorAnalysis('ws-1', { db: testDb.current, readColors });
      try {
        expect(readColors).toHaveBeenCalledTimes(1);
      } finally {
        releaseFirst();
      }
      await waitForCatalogColorAnalysis();
      // The waiting run finishes without decoding anything twice: the '@all' run filled both
      // palettes, so the workspace run finds nothing left to read.
      expect(readColors).toHaveBeenCalledTimes(2);
      const decoded = readColors.mock.calls.map(([filePath]) => path.basename(filePath));
      expect(decoded.sort()).toEqual(['all-image.png', 'workspace-image.png']);
      const rows = testDb
        .current!.query('SELECT id, palette FROM catalog_images ORDER BY id')
        .all() as { id: string; palette: string | null }[];
      expect(rows).toHaveLength(2);
      expect(rows.every((row) => row.palette !== null)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
