import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { migrateDatabase } from '../../db/migrations';
import { createWorkspaceInDb, ensureDefaultWorkspaceRow } from '../../db/workspaces';
import { getCatalogImage, registerCatalogImage } from '../../catalog';
import { createExtensionHostRoutes } from './routes';
import type { ExtensionHost } from './extensionHost';
import { createLibrarySave } from './librarySave';

/** The HTTP status an ExtensionHostError carries; 0 when the call succeeds. */
async function refusedWith(call: Promise<unknown>) {
  try {
    await call;
    return 0;
  } catch (error) {
    return (error as { status?: number }).status ?? -1;
  }
}

let root: string;
let db: Database;
let events: string[];
let save: ReturnType<typeof createLibrarySave>;
let sourceId: string;
let sourcePath: string;
let otherWorkspace: string;

const png = (width = 8, height = 6) =>
  sharp({
    create: { width, height, channels: 4, background: { r: 10, g: 200, b: 90, alpha: 0.5 } },
  })
    .png()
    .toBuffer();
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const input = (bytes: Buffer, over: Record<string, unknown> = {}) => ({
  bytes,
  workspaceId: 'default',
  sourceImageId: sourceId,
  title: 'Cutout of source',
  relation: 'Cutout',
  ...over,
});

beforeEach(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'cozy-library-save-'));
  db = new Database(':memory:');
  migrateDatabase(db);
  ensureDefaultWorkspaceRow(db);
  otherWorkspace = createWorkspaceInDb(db, { name: 'Other' }).id;
  db.run(
    "INSERT INTO libraries(id,name,path,is_default,created_at,kind) VALUES ('fixture','Fixture',?,1,'now','library')",
    [root],
  );
  sourcePath = path.join(root, 'source.png');
  writeFileSync(sourcePath, await png(20, 20));
  sourceId = registerCatalogImage(
    {
      jobId: 'job-1',
      workspaceId: 'default',
      libraryId: 'fixture',
      filePath: sourcePath,
      mimeType: 'image/png',
      origin: 'generated',
      createdAt: new Date().toISOString(),
    },
    db,
  ).id;
  events = [];
  save = createLibrarySave({
    getDb: () => db,
    readLibraryContext: () => ({ libraryId: 'fixture', rootPath: root }),
    publishEvent: (type) => events.push(type),
  });
});
afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('library save', () => {
  test('a confirmed PNG becomes a normal entry that points at its source and leaves it alone', async () => {
    const bytes = await png();
    const before = readFileSync(sourcePath);
    const review = await save.review('ext.a', input(bytes));
    expect(review).toMatchObject({ workspaceName: expect.any(String), source: { id: sourceId } });
    expect(JSON.stringify(review)).not.toContain(root);
    const saved = await save.answer('ext.a', review.reviewId, true);
    const entry = getCatalogImage(saved!.catalogId, db)!;
    expect(entry).toMatchObject({
      workspaceId: 'default',
      mimeType: 'image/png',
      title: 'Cutout of source',
      isDeleted: false,
    });
    // Same bytes, with the alpha channel: Studio does not recompress.
    expect(sha(readFileSync(entry.filePath))).toBe(sha(bytes));
    expect(entry.generationConfig).toMatchObject({
      libraryResult: { extensionId: 'ext.a' },
      derivedFrom: { catalogId: sourceId, relation: 'Cutout' },
    });
    expect(events).toEqual(['catalog.created']);
    expect(readFileSync(sourcePath).equals(before)).toBe(true);
    expect(getCatalogImage(sourceId, db)!.isDeleted).toBe(false);
  });

  test('a local file has no source link', async () => {
    const review = await save.review('ext.a', input(await png(), { sourceImageId: null }));
    const saved = await save.answer('ext.a', review.reviewId, true);
    expect(getCatalogImage(saved!.catalogId, db)!.generationConfig).not.toHaveProperty(
      'derivedFrom',
    );
  });

  test('a confirmation is single use, for its own extension, and expires', async () => {
    const bytes = await png();
    const a = await save.review('ext.a', input(bytes));
    expect(await refusedWith(save.answer('ext.b', a.reviewId, true))).toBe(403);
    // Another extension's attempt does not burn the review; the owner still can use it, once.
    expect(await save.answer('ext.a', a.reviewId, true)).not.toBeNull();
    const b = await save.review('ext.a', input(bytes));
    expect(await save.answer('ext.a', b.reviewId, true)).not.toBeNull();
    expect(await refusedWith(save.answer('ext.a', b.reviewId, true))).toBe(403);
    expect(await refusedWith(save.answer('ext.a', 'never-issued', true))).toBe(403);
    const c = await save.review('ext.a', input(bytes));
    const now = Date.now();
    const clock = spyOn(Date, 'now').mockReturnValue(now + 121_000);
    try {
      expect(await refusedWith(save.answer('ext.a', c.reviewId, true))).toBe(403);
    } finally {
      clock.mockRestore();
    }
    expect(events).toEqual(['catalog.created', 'catalog.created']);
  });

  test('declining saves nothing', async () => {
    const review = await save.review('ext.a', input(await png()));
    expect(await save.answer('ext.a', review.reviewId, false)).toBeNull();
    expect(await refusedWith(save.answer('ext.a', review.reviewId, true))).toBe(403);
    expect(events).toEqual([]);
    expect(existsSync(path.join(root, 'outputs'))).toBe(false);
  });

  test('what the dialog showed is what is saved', async () => {
    const bytes = await png();
    // The caller changes its own buffer after the review: the saved file is the reviewed one.
    const mutable = Buffer.from(bytes);
    const review = await save.review('ext.a', input(mutable));
    mutable.fill(0);
    const saved = await save.answer('ext.a', review.reviewId, true);
    expect(sha(readFileSync(getCatalogImage(saved!.catalogId, db)!.filePath))).toBe(sha(bytes));
    // The source is deleted, or moved to another workspace, after the dialog opened.
    const trashed = await save.review('ext.a', input(bytes));
    db.run('UPDATE catalog_images SET is_deleted = 1 WHERE id = ?', [sourceId]);
    expect(await refusedWith(save.answer('ext.a', trashed.reviewId, true))).toBe(403);
    db.run('UPDATE catalog_images SET is_deleted = 0 WHERE id = ?', [sourceId]);
    const moved = await save.review('ext.a', input(bytes));
    db.run('UPDATE catalog_images SET workspace_id = ? WHERE id = ?', [otherWorkspace, sourceId]);
    expect(await refusedWith(save.answer('ext.a', moved.reviewId, true))).toBe(403);
    expect(events).toEqual(['catalog.created']);
  });

  test('a review names a workspace and a source that exist', async () => {
    const bytes = await png();
    expect(await refusedWith(save.review('ext.a', input(bytes, { workspaceId: 'nope' })))).toBe(
      403,
    );
    expect(await refusedWith(save.review('ext.a', input(bytes, { sourceImageId: 'nope' })))).toBe(
      403,
    );
  });

  test('only one static PNG inside the size limits is reviewed', async () => {
    const jpeg = await sharp({
      create: { width: 4, height: 4, channels: 3, background: '#fff' },
    })
      .jpeg()
      .toBuffer();
    for (const bytes of [Buffer.alloc(0), Buffer.from('not an image'), jpeg])
      expect(await refusedWith(save.review('ext.a', input(bytes)))).toBe(400);
    expect(await refusedWith(save.review('ext.a', input(await png(8193, 2))))).toBe(400);
    expect(await refusedWith(save.review('ext.a', input(await png(4097, 4097))))).toBe(400);
    expect(
      await refusedWith(
        save.review('ext.a', input(Buffer.concat([await png(), Buffer.alloc(33 * 1024 * 1024)]))),
      ),
    ).toBe(400);
  });
});

describe('library save routes', () => {
  const calls: string[] = [];
  const host = {
    reviewLibrarySave: async () => (calls.push('review'), { reviewId: 'r' }),
    answerLibrarySave: async () => (calls.push('answer'), null),
  } as unknown as ExtensionHost;
  const app = createExtensionHostRoutes(host);
  const review = (headers: Record<string, string>) =>
    app.request('/extensions/ext.a/library-save/review?workspaceId=default', {
      method: 'POST',
      headers: { 'content-type': 'image/png', ...headers },
      body: new Uint8Array([1]),
    });
  const answer = (body: unknown, headers: Record<string, string> = {}) =>
    app.request('/extensions/ext.a/library-save/answer', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
      body: JSON.stringify(body),
    });

  test("only Studio's own page can call them, with exactly the answer the dialog gives", async () => {
    calls.length = 0;
    // A script, a server process or another site does not send a same-origin fetch site.
    expect((await review({})).status).toBe(403);
    expect((await review({ 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect(
      (await answer({ reviewId: 'r', accept: true }, { 'sec-fetch-site': 'none' })).status,
    ).toBe(403);
    expect((await answer({ reviewId: 'r', accept: true }, { 'sec-fetch-site': '' })).status).toBe(
      403,
    );
    // Nothing besides the review id and the answer: no other workspace or source can ride along.
    for (const body of [
      { reviewId: 'r', accept: true, workspaceId: 'other' },
      { reviewId: 'r', accept: true, sourceImageId: 'other' },
      { reviewId: 'r' },
      { reviewId: 1, accept: true },
      { reviewId: 'r', accept: 'yes' },
    ])
      expect((await answer(body)).status).toBe(400);
    expect(calls).toEqual([]);
    expect((await review({ 'sec-fetch-site': 'same-origin' })).status).toBe(200);
    expect((await answer({ reviewId: 'r', accept: true })).status).toBe(200);
    expect(calls).toEqual(['review', 'answer']);
  });
});
