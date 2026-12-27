import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openTestDatabase } from './db/testDatabase';
import type { Database } from 'bun:sqlite';

import { describe, expect, it, vi } from 'vitest';

import { buildCatalogWorkspaceClause } from './catalogWorkspaceClause';
import { purgeCatalogImage, queryCatalog } from './catalog';
import {
  applyCatalogTagChanges,
  formatCatalogSearchTag,
} from '../../../packages/shared/src/catalogTags';
import { catalogColorBit } from '../../../packages/shared/src/catalogColors';

const testDb = vi.hoisted(() => ({ current: undefined as Database | undefined }));
vi.mock('./db/connection', () => ({ getDb: (db?: Database) => db ?? testDb.current }));

describe('buildCatalogWorkspaceClause', () => {
  it('filters and sorts the complete catalog before paging, with stable ties', async () => {
    const database = openTestDatabase();
    testDb.current = database;
    try {
      database.run(
        "INSERT INTO libraries (id, name, path, created_at, kind) VALUES ('lib', 'Library', '/library', 'x', 'library')",
      );
      const insert = database.query(`INSERT INTO catalog_images
        (id, workspace_id, prompt, aspect_ratio, is_favorite, is_deleted, tags, created_at,library_id,file_path,public_url,mime_type)
        VALUES (?, ?, ?, ?, ?, ?, '[]', ?, 'lib', '/missing-' || hex(randomblob(16)) || '.png', '', 'image/png')`);
      insert.run('old', null, 'Zulu', '2:3', 1, 0, '2026-01-01');
      insert.run('middle', 'default', 'Alpha', '16:9', 1, 0, '2026-02-01');
      insert.run('tie', 'default', 'Alpha', '16:9', 1, 0, '2026-02-01');
      insert.run('new', 'default', 'Beta', '1:1', 0, 0, '2026-03-01');
      insert.run('other', 'other', 'Alpha', '1:1', 1, 0, '2025-01-01');
      insert.run('deleted', 'default', 'Alpha', '1:1', 1, 1, '2025-01-01');

      const first = queryCatalog(
        { workspaceId: 'default', favorite: true, sort: 'asc', limit: 1 },
        database,
      );
      expect(first.images.map((image) => image.id)).toEqual(['old']);
      expect(first.total).toBe(3);
      expect(first.hasMore).toBe(true);
      const second = queryCatalog(
        { workspaceId: 'default', favorite: true, sort: 'asc', limit: 1, offset: 1 },
        database,
      );
      const third = queryCatalog(
        { workspaceId: 'default', favorite: true, sort: 'asc', limit: 1, offset: 2 },
        database,
      );
      expect([...first.images, ...second.images, ...third.images].map((image) => image.id)).toEqual(
        ['old', 'middle', 'tie'],
      );
      expect(third.hasMore).toBe(false);
      expect(
        queryCatalog({ workspaceId: 'default', favorite: true, q: 'Alpha' }, database).total,
      ).toBe(2);
      // Palettes as Studio stores them: 'tie' is not read yet, so it matches no color and sorts last.
      const setColors = (id: string, mask: number, sortKey: number) =>
        database
          .query(
            'UPDATE catalog_images SET palette = ?, color_mask = ?, color_sort = ? WHERE id = ?',
          )
          .run('[]', mask, sortKey, id);
      setColors('new', catalogColorBit('red') | catalogColorBit('white'), 400);
      setColors('middle', catalogColorBit('blue'), 6300);
      setColors('old', catalogColorBit('white'), 9050);
      expect(
        queryCatalog({ workspaceId: 'default', color: 'white' }, database).images.map(
          (image) => image.id,
        ),
      ).toEqual(['new', 'old']);
      const expected = {
        desc: ['new', 'tie', 'middle', 'old'],
        asc: ['old', 'middle', 'tie', 'new'],
        prompt: ['middle', 'tie', 'new', 'old'],
        prompt_desc: ['old', 'new', 'tie', 'middle'],
        ratio: ['middle', 'tie', 'new', 'old'],
        color: ['new', 'middle', 'old', 'tie'],
        id: ['middle', 'new', 'old', 'tie'],
      } as const;
      for (const sort of Object.keys(expected) as Array<keyof typeof expected>) {
        expect(
          queryCatalog({ workspaceId: 'default', sort }, database).images.map((image) => image.id),
        ).toEqual(expected[sort]);
      }
      const setTags = (id: string, tags: string[]) =>
        database
          .query('UPDATE catalog_images SET tags = ? WHERE id = ?')
          .run(JSON.stringify(tags), id);
      setTags(
        'old',
        applyCatalogTagChanges(['imported reference', 'ACCIÓN'], {
          addTags: ['jefe', 'bosque', 'pixel_art', 'acción'],
        }),
      );
      setTags('middle', ['jefe']);
      setTags('tie', ['jefe', 'bosque']);
      setTags('new', ['jefecito', 'pixelXart']);
      setTags('other', ['jefe', 'bosque']);
      setTags('deleted', ['jefe', 'bosque']);
      expect(database.query('SELECT tags FROM catalog_images WHERE id = ?').get('old')).toEqual({
        tags: '["imported reference","ACCIÓN","jefe","bosque","pixel_art","acción"]',
      });
      const tagged = queryCatalog(
        { workspaceId: 'default', q: '#JEFE #bosque', sort: 'asc', limit: 1 },
        database,
      );
      expect(tagged.images.map((image) => image.id)).toEqual(['old']);
      expect(tagged.total).toBe(2);
      expect(tagged.hasMore).toBe(true);
      expect(
        queryCatalog(
          { workspaceId: 'default', q: '#jefe #bosque', sort: 'asc', limit: 1, offset: 1 },
          database,
        ).images.map((image) => image.id),
      ).toEqual(['tie']);
      expect(queryCatalog({ workspaceId: 'default', q: '#jefe' }, database).total).toBe(3);
      expect(queryCatalog({ workspaceId: 'default', q: 'Alpha #jefe' }, database).total).toBe(2);
      expect(
        queryCatalog(
          { workspaceId: 'default', q: '#pixel_art #ACCIO\u0301N' },
          database,
        ).images.map((image) => image.id),
      ).toEqual(['old']);
      expect(queryCatalog({ workspaceId: 'default', q: '#jefe%' }, database).total).toBe(0);
      expect(
        queryCatalog({ workspaceId: 'default', q: '#"imported reference"' }, database).images.map(
          (image) => image.id,
        ),
      ).toEqual(['old']);
      setTags('old', ['ACCIÓN']);
      expect(
        queryCatalog(
          { workspaceId: 'default', q: formatCatalogSearchTag('ACCIÓN') },
          database,
        ).images.map((image) => image.id),
      ).toEqual(['old']);
      database.run("UPDATE catalog_images SET title = 'Árbol [café] 🌳' WHERE id = 'new'");
      expect(queryCatalog({ q: 'a\u0301rbol [CAFÉ] 🌳' }, database).total).toBe(1);
      expect(await purgeCatalogImage('new')).toBeNull();
      expect((await purgeCatalogImage('deleted'))?.id).toBe('deleted');
      expect(
        database.query("SELECT id FROM catalog_images WHERE id IN ('new', 'deleted')").all(),
      ).toEqual([{ id: 'new' }]);
    } finally {
      testDb.current = undefined;
    }
  });

  it('treats the default workspace as default plus legacy null entries', () => {
    expect(buildCatalogWorkspaceClause('default')).toEqual({
      clause: "COALESCE(workspace_id, 'default') = ?",
      params: ['default'],
    });
  });

  it('keeps named workspaces exact and skips empty filters', () => {
    expect(buildCatalogWorkspaceClause('concepts')).toEqual({
      clause: "COALESCE(workspace_id, 'default') = ?",
      params: ['concepts'],
    });
    expect(buildCatalogWorkspaceClause(undefined)).toBeNull();
  });

  it('keeps catalog page queries on explicit summary columns', () => {
    const source = readFileSync(fileURLToPath(new URL('./catalog.ts', import.meta.url)), 'utf8');

    const summaryColumns = source.match(
      /const CATALOG_IMAGE_SUMMARY_COLUMNS = \[[\s\S]*?\]\.join/,
    )?.[0];

    expect(summaryColumns).toBeTruthy();
    expect(summaryColumns).not.toContain('generation_config');
    expect(source).toContain('options.includeGenerationConfig ?');
    expect(source).toContain('includeGenerationConfig: true');
    expect(source).toContain('portablePrompt(row.prompt)');
    expect(source).toContain('prompt.slice(0, 240)');
    expect(source).toContain("detailLevel: summary ? 'summary' : 'detail'");
  });

  it('keeps workspace aggregation free of large prompt payloads', () => {
    const source = readFileSync(fileURLToPath(new URL('./catalog.ts', import.meta.url)), 'utf8');

    const aggregateColumns = source.match(
      /const CATALOG_WORKSPACE_AGGREGATE_COLUMNS = \[[\s\S]*?\]\.join/,
    )?.[0];

    expect(aggregateColumns).toBeTruthy();
    expect(aggregateColumns).not.toContain('prompt');
    expect(aggregateColumns).not.toContain('negative_prompt');
    expect(aggregateColumns).not.toContain('file_path');
    expect(source).toContain('LEFT JOIN catalog_images AS latest_image');
  });
});
