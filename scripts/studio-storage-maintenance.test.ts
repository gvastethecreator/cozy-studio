import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  backfillMissingThumbnails,
  compactInlineImagePayloads,
  computeImageDHash,
  findCatalogDuplicates,
  readReferenceDedupeStats,
} from './studio-storage-maintenance';
import { resolveLibraryPathFromRoot } from '../apps/local-server/src/library';
import { openTestDatabase } from '../apps/local-server/src/db/testDatabase';
import { registerDraftInputs } from '../apps/local-server/src/draftInputs';
import {
  readCatalogMaintenanceStats,
  readInputStoreReview,
} from '../apps/local-server/src/storageAudit';
import { resolveStorageAuditPaths } from '../apps/local-server/src/storageMaintenance';
import { authoringSharp } from '../apps/local-server/src/sharpAuthoringAdapter';

describe('catalog duplicate review', () => {
  it('caches bounded scans, scopes live images and groups by keeper without similarity chains', async () => {
    const db = openTestDatabase();
    db.query(
      "INSERT INTO libraries (id, name, path, created_at) VALUES ('test', 'Test', '/test', '2026-01-01')",
    ).run();
    const hashes: Record<string, string> = {
      favorite: '0'.repeat(64),
      near: 'ffff' + '0'.repeat(60),
      chain: 'ffff8' + '0'.repeat(59),
      organized: '0'.repeat(64),
      otherOrganized: 'f'.repeat(64),
      newerOrganized: 'f'.repeat(64),
      older: 'f'.repeat(62) + '00',
    };
    const createdAt: Record<string, string> = {
      otherOrganized: '2026-11-01T00:00:00Z',
      newerOrganized: '2026-11-01T00:00:00.001Z',
      older: '2026-01-01',
    };
    for (const id of [
      ...Object.keys(hashes),
      'missing',
      'unreadable',
      'otherWorkspace',
      'archived',
    ]) {
      db.query(`INSERT INTO catalog_images
        (id, library_id, file_path, public_url, mime_type, created_at, workspace_id, is_deleted, is_favorite, tags)
        VALUES (?, 'test', ?, ?, 'image/png', ?, ?, ?, ?, ?)`).run(
        id,
        id,
        `/library/${id}.png`,
        createdAt[id] ?? '2026-02-01',
        id === 'otherWorkspace' ? 'other' : 'default',
        Number(id === 'archived'),
        Number(id === 'favorite'),
        ['organized', 'otherOrganized', 'newerOrganized'].includes(id) ? '["tag"]' : '[]',
      );
    }
    let computeCalls = 0;
    let missingRecovered = false;
    const dependencies = {
      fileExists: (filePath: string) => filePath !== 'missing' || missingRecovered,
      computeDHash: async (filePath: string) => {
        computeCalls += 1;
        if (filePath === 'unreadable') throw new Error('Unreadable');
        return hashes[filePath]!;
      },
    };
    const first = await findCatalogDuplicates(
      db,
      { workspaceId: 'default', hashLimit: 2 },
      dependencies,
    );
    expect(first).toMatchObject({ hashedNow: 2, total: 9, checked: 2, pending: 7, groups: [] });
    const complete = await findCatalogDuplicates(db, { workspaceId: 'default' }, dependencies);
    expect(complete).toMatchObject({ hashedNow: 7, total: 9, checked: 9, pending: 0, skipped: 2 });
    expect(
      complete.groups.map((group) => ({
        keeper: group.keeperId,
        ids: group.images.map((image) => image.id),
      })),
    ).toEqual([
      { keeper: 'favorite', ids: ['favorite', 'organized', 'near'] },
      { keeper: 'otherOrganized', ids: ['otherOrganized', 'newerOrganized', 'older'] },
    ]);
    expect(complete.groups[0]!.images[0]!.isFavorite).toBe(true);
    expect(
      db
        .query(
          "SELECT id, dhash FROM catalog_images WHERE id IN ('missing', 'unreadable') ORDER BY id",
        )
        .all(),
    ).toEqual([
      { id: 'missing', dhash: '' },
      { id: 'unreadable', dhash: '' },
    ]);
    expect(
      db.query("SELECT dhash FROM catalog_images WHERE id IN ('otherWorkspace', 'archived')").all(),
    ).toEqual([{ dhash: null }, { dhash: null }]);
    const cached = await findCatalogDuplicates(db, { workspaceId: 'default' }, dependencies);
    expect(cached).toEqual({ ...complete, hashedNow: 0 });
    expect(computeCalls).toBe(8);

    missingRecovered = true;
    hashes.missing = hashes.favorite!;
    db.query(
      "UPDATE catalog_images SET dhash = '' WHERE id IN ('otherWorkspace', 'archived')",
    ).run();
    const retry = await findCatalogDuplicates(
      db,
      { workspaceId: 'default', hashLimit: 1, retrySkipped: true },
      dependencies,
    );
    expect(retry).toMatchObject({ hashedNow: 1, pending: 1, skipped: 0 });
    const recovered = await findCatalogDuplicates(db, { workspaceId: 'default' }, dependencies);
    expect(recovered).toMatchObject({ hashedNow: 1, checked: 9, pending: 0, skipped: 1 });
    expect(recovered.groups[0]!.images.map((image) => image.id)).toContain('missing');
    expect(
      db.query("SELECT dhash FROM catalog_images WHERE id IN ('otherWorkspace', 'archived')").all(),
    ).toEqual([{ dhash: '' }, { dhash: '' }]);
    expect(await findCatalogDuplicates(db, { workspaceId: 'default' }, dependencies)).toEqual({
      ...recovered,
      hashedNow: 0,
    });
    expect(computeCalls).toBe(10);

    // Same bytes make an exact group (live rows of the workspace only, the same keeper rule); its
    // copies leave the look-alike groups, and rows without Content Identity hold those back.
    db.query(
      "UPDATE catalog_images SET content_sha256 = ? WHERE id IN ('organized', 'near', 'archived', 'otherWorkspace')",
    ).run('a'.repeat(64));
    expect(readCatalogMaintenanceStats(db).knownExactDuplicates).toBe(1);
    const exact = await findCatalogDuplicates(db, { workspaceId: 'default' }, dependencies);
    expect(
      exact.exactGroups.map((group) => ({
        keeper: group.keeperId,
        ids: group.images.map((image) => image.id),
      })),
    ).toEqual([{ keeper: 'organized', ids: ['organized', 'near'] }]);
    expect(exact.groups.flatMap((group) => group.images.map((image) => image.id))).not.toContain(
      'near',
    );
    expect(exact.groups[0]!.images.map((image) => image.id)).toContain('organized');
    expect(exact.exactGroups[0]!.metadataDiffers).toBe(true);
    // When and in which batch a copy was made is not a variant worth keeping.
    db.query(
      "UPDATE catalog_images SET tags = '[\"tag\"]', created_at = '2026-03-03', batch_id = 'other' WHERE id = 'near'",
    ).run();
    expect(
      (await findCatalogDuplicates(db, { workspaceId: 'default', mode: 'exact' }, dependencies))
        .exactGroups[0]!.metadataDiffers,
    ).toBeUndefined();
    db.query(
      "UPDATE catalog_images SET tags = '[]', created_at = '2026-02-01', batch_id = NULL WHERE id = 'near'",
    ).run();
    expect(
      await findCatalogDuplicates(db, { workspaceId: 'default', mode: 'similar' }, dependencies),
    ).toMatchObject({ exactGroups: [], groups: exact.groups, contentPending: 0 });
    expect(
      await findCatalogDuplicates(db, { workspaceId: 'default', mode: 'exact' }, dependencies),
    ).toMatchObject({ pending: 0, groups: [], exactGroups: exact.exactGroups });
    db.query(
      "UPDATE catalog_images SET content_sha256 = NULL WHERE id IN ('favorite', 'chain')",
    ).run();
    expect(
      await findCatalogDuplicates(db, { workspaceId: 'default', hashLimit: 1 }, dependencies),
    ).toMatchObject({ contentPending: 1, groups: [], exactGroups: exact.exactGroups });
  });

  it('matches a JPEG resave of a gradient and separates its mirror with 256-bit dHash', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'cozy-dhash-'));
    try {
      const width = 256;
      const pixels = Buffer.alloc(width * width * 3);
      for (let y = 0; y < width; y += 1) {
        for (let x = 0; x < width; x += 1) {
          for (let channel = 0; channel < 3; channel += 1)
            pixels[(y * width + x) * 3 + channel] = x;
        }
      }
      const original = path.join(directory, 'gradient.png');
      const jpeg = path.join(directory, 'gradient.jpg');
      const mirror = path.join(directory, 'mirror.png');
      await authoringSharp(pixels, { raw: { width, height: width, channels: 3 } })
        .png()
        .toFile(original);
      await authoringSharp(original).jpeg({ quality: 70 }).toFile(jpeg);
      await authoringSharp(original).flop().png().toFile(mirror);
      const [pngHash, jpegHash, mirrorHash] = await Promise.all(
        [original, jpeg, mirror].map(computeImageDHash),
      );
      const distance = (left: string, right: string) =>
        left
          .split('')
          .reduce(
            (total, digit, index) =>
              total +
              (Number.parseInt(digit, 16) ^ Number.parseInt(right[index]!, 16))
                .toString(2)
                .replaceAll('0', '').length,
            0,
          );
      expect(pngHash).toMatch(/^[a-f0-9]{64}$/);
      expect(distance(pngHash!, jpegHash!)).toBeLessThanOrEqual(16);
      expect(distance(pngHash!, mirrorHash!)).toBeGreaterThan(16);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('compactInlineImagePayloads', () => {
  it('omits inline image bytes while preserving non-inline task data', () => {
    const result = compactInlineImagePayloads({
      prompt: 'keep the prompt',
      assets: [
        {
          role: 'reference',
          name: 'reference.png',
          dataUrl: 'data:image/png;base64,aGVsbG8=',
        },
      ],
    });

    expect(result.changed).toBe(true);
    expect(result.replacements).toBe(1);
    expect(result.omittedBytes).toBe(5);
    expect(result.nonRecoverablePayloads).toBe(1);
    expect(result.value).toMatchObject({
      prompt: 'keep the prompt',
      assets: [
        {
          role: 'reference',
          name: 'reference.png',
          omittedInlinePayload: true,
          inlinePayloadSummary: {
            omittedInlinePayload: true,
            kind: 'image_data_url',
            mimeType: 'image/png',
            byteCount: 5,
            recoverable: false,
          },
        },
      ],
    });
  });

  it('marks compacted payloads recoverable when a local path still exists', () => {
    const result = compactInlineImagePayloads({
      assets: [
        {
          localPath: path.resolve('package.json'),
          dataUrl: 'data:image/png;base64,aGVsbG8=',
        },
      ],
    });

    expect(result.recoverablePayloads).toBe(1);
    expect(result.nonRecoverablePayloads).toBe(0);
    expect(result.value).toMatchObject({
      assets: [
        {
          localPath: path.resolve('package.json'),
          inlinePayloadSummary: {
            recoverable: true,
            localPath: path.resolve('package.json'),
          },
        },
      ],
    });
  });
});

describe('readReferenceDedupeStats', () => {
  it('counts duplicate references and old inputs without exposing content or treating them as safe to delete', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'codex-reference-dedupe-'));
    try {
      writeFileSync(path.join(dir, 'a.bin'), 'same');
      writeFileSync(path.join(dir, 'b.bin'), 'same');
      writeFileSync(path.join(dir, 'c.bin'), 'different');
      writeFileSync(path.join(dir, 'd.bin'), 'size');
      linkSync(path.join(dir, 'c.bin'), path.join(dir, 'e.bin'));

      expect(readReferenceDedupeStats(dir)).toMatchObject({
        files: 5,
        bytes: 21,
        uniqueHashes: 3,
        duplicateFiles: 1,
        duplicateBytes: 4,
      });

      const db = openTestDatabase();
      const store = resolveLibraryPathFromRoot(dir, 'inputs');
      mkdirSync(store, { recursive: true });
      const old = '2026-01-01T00:00:00Z';
      const cutoff = '2026-01-02T00:00:00Z';
      const now = Date.parse('2026-02-01T00:00:00Z');
      const input = (data: string, lastUsed = old) => {
        const hash = createHash('sha256').update(data).digest('hex');
        const file = path.join(store, `${hash}.png`);
        writeFileSync(file, data);
        utimesSync(file, new Date(old), new Date(old));
        db.query(`INSERT INTO input_blobs (sha256, mime_type, byte_length, created_at, last_used_at)
          VALUES (?, 'image/png', ?, ?, ?)`).run(hash, data.length, old, lastUsed);
        return hash;
      };
      const alone = input('alone');
      const shared = input('shared');
      const encoded = input('encoded');
      const source = 'a'.repeat(64);
      db.query('INSERT INTO input_blob_aliases VALUES (?, ?, ?, ?)').run(
        source,
        'reference-webp-v1',
        encoded,
        old,
      );
      const tab = { profile: '00000000-0000-4000-8000-000000000001', slot: '1', revision: 1 };
      const other = { ...tab, profile: '00000000-0000-4000-8000-000000000002' };
      const reserve = { ...tab, references: [alone, shared] };
      expect(registerDraftInputs(db, reserve)).toBe(true);
      expect(registerDraftInputs(db, { ...tab, references: null })).toBe(true);
      expect(registerDraftInputs(db, { ...other, references: [shared] })).toBe(true);
      expect(
        registerDraftInputs(db, { ...tab, slot: '2', references: [input('second tab')] }),
      ).toBe(true);
      const update = { ...tab, revision: 2, references: [`content/${source}.png`] };
      expect(registerDraftInputs(db, update)).toBe(true);
      expect(registerDraftInputs(db, { ...update, references: [] })).toBe(false);
      expect(registerDraftInputs(db, { ...tab, references: null })).toBe(false);
      expect(readInputStoreReview(db, store, now)?.withoutKnownServerReference.files).toBe(0);
      expect(registerDraftInputs(db, { ...update, references: null })).toBe(true);
      expect(registerDraftInputs(db, update)).toBe(true);
      expect(registerDraftInputs(db, reserve)).toBe(false);
      input('at cutoff', cutoff);
      linkSync(path.join(store, `${input('linked')}.png`), path.join(dir, 'link.png'));
      db.query("INSERT INTO job_inputs VALUES ('queued', 0, 'reference', ?)").run(input('in use'));
      db.query("INSERT INTO input_store_moves VALUES ('legacy', ?, 'image/png', ?)").run(
        input('moved'),
        old,
      );
      db.query("INSERT INTO libraries (id, name, path, created_at) VALUES ('a', 'A', ?, ?)").run(
        dir,
        old,
      );
      db.query(`INSERT INTO catalog_images
        (id, library_id, file_path, public_url, mime_type, created_at, is_deleted, generation_config)
        VALUES ('archived', 'a', ?, '', 'image/png', ?, 1, ?)`).run(
        `${input('trash')}.png`,
        old,
        JSON.stringify({ assets: [{ localPath: path.join(store, `${input('recipe')}.png`) }] }),
      );
      db.query(`INSERT INTO jobs (id, kind, status, original_prompt, final_prompt_used, created_at, updated_at, source_spec_json)
        VALUES ('failed', 'image_generate', 'failed', '', '', ?, ?, ?)`).run(
        old,
        old,
        JSON.stringify({ localPath: `${input('retry')}.png` }),
      );
      db.query("INSERT INTO job_attempts VALUES ('failed', 1, NULL, ?, 0, ?)").run(
        old,
        JSON.stringify({ localPath: `${input('attempt')}.png` }),
      );
      expect(readInputStoreReview(db, store, now)).toEqual({
        olderThanDays: 30,
        withoutKnownServerReference: { files: 1, bytes: 5 },
        cleanupBlockedBy: 'untracked_browser_drafts',
      });
    } finally {
      rmSync(dir, { force: true, recursive: true });
    }
  });
});

function createStorageMaintenanceDb() {
  const catalogRows = new Map<
    string,
    { filePath: string; thumbnailPath: string | null; thumbnailUrl: string | null }
  >();
  const assetRows = new Map<string, { thumbnailPath: string | null }>();
  const db = {
    transaction: (work: () => void) => ({ immediate: work }),
    query(sql: string) {
      if (sql.includes('SELECT id, file_path as filePath')) {
        return {
          all(limit: number) {
            return Array.from(catalogRows, ([id, row]) => ({ id, filePath: row.filePath }))
              .filter((row) => {
                const source = catalogRows.get(row.id)!;
                return !source.thumbnailPath || !source.thumbnailUrl;
              })
              .slice(0, limit);
          },
        };
      }
      if (sql.startsWith('UPDATE catalog_images')) {
        return {
          get(thumbnailPath: string, thumbnailUrl: string, id: string, filePath: string) {
            const row = catalogRows.get(id);
            if (row?.filePath === filePath) {
              row.thumbnailPath = thumbnailPath;
              row.thumbnailUrl = thumbnailUrl;
              return { id };
            }
          },
        };
      }
      if (sql.startsWith('UPDATE assets')) {
        return {
          run(thumbnailPath: string, filePath: string) {
            const row = assetRows.get(filePath);
            if (row && !row.thumbnailPath) {
              row.thumbnailPath = thumbnailPath;
            }
          },
        };
      }
      throw new Error(`Unexpected SQL in test: ${sql}`);
    },
  };

  return { assetRows, catalogRows, db };
}

describe('backfillMissingThumbnails', () => {
  it('plans missing thumbnail rows without creating thumbnails in dry-run mode', async () => {
    const libraryDir = mkdtempSync(path.join(tmpdir(), 'codex-thumbnail-backfill-'));
    const { catalogRows, db } = createStorageMaintenanceDb();
    try {
      const sourcePath = resolveLibraryPathFromRoot(libraryDir, 'outputs', 'sample.png');
      mkdirSync(path.dirname(sourcePath), { recursive: true });
      writeFileSync(sourcePath, 'not-real-image');
      catalogRows.set('catalog-1', {
        filePath: sourcePath,
        thumbnailPath: null,
        thumbnailUrl: null,
      });

      const result = await backfillMissingThumbnails(
        db as never,
        { libraryDir, limit: 10, write: false },
        {
          ensureThumbnailVariant: async () => {
            throw new Error('dry-run should not write thumbnails');
          },
          fileExists: () => true,
        },
      );

      expect(result).toMatchObject({
        mode: 'dry-run',
        scannedRows: 1,
        plannedRows: 1,
        wroteRows: 0,
      });
    } finally {
      rmSync(libraryDir, { force: true, recursive: true });
    }
  });

  it('writes thumbnail path and public URL for bounded backfill rows, where the audit counts them', async () => {
    const libraryDir = mkdtempSync(path.join(tmpdir(), 'codex-thumbnail-backfill-'));
    const { assetRows, catalogRows, db } = createStorageMaintenanceDb();
    try {
      const sourcePath = resolveLibraryPathFromRoot(libraryDir, 'outputs', 'sample.png');
      const thumbnailPath = resolveLibraryPathFromRoot(libraryDir, 'thumbnails', 'sample.webp');
      mkdirSync(path.dirname(sourcePath), { recursive: true });
      writeFileSync(sourcePath, 'not-real-image');
      catalogRows.set('catalog-1', {
        filePath: sourcePath,
        thumbnailPath: null,
        thumbnailUrl: null,
      });
      assetRows.set(sourcePath, { thumbnailPath: null });

      const result = await backfillMissingThumbnails(
        db as never,
        { libraryDir, limit: 10, write: true },
        {
          ensureThumbnailVariant: async () => thumbnailPath,
          fileExists: () => true,
        },
      );
      const row = catalogRows.get('catalog-1');

      expect(result.wroteRows).toBe(1);
      expect(row).toEqual({
        filePath: sourcePath,
        thumbnailPath,
        thumbnailUrl: '/library/.studio/thumbnails/sample.webp',
      });
      expect(
        resolveStorageAuditPaths({ libraryDir, dbPath: sourcePath }).directories.thumbnails,
      ).toBe(path.dirname(thumbnailPath));
    } finally {
      rmSync(libraryDir, { force: true, recursive: true });
    }
  });
});
