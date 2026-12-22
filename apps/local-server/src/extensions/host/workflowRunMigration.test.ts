import type { Database } from 'bun:sqlite';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { link, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, onTestFinished as afterTest } from 'vitest';
import { sha256Hex } from './files';
import { migrateWorkflowRuns, type MigratedWorkflowId } from './workflowRunMigration';

function fixtureDb() {
  const db = new DatabaseSync(':memory:');
  afterTest(() => db.close());
  db.exec(`
    CREATE TABLE jobs(recipe_id, workspace_id, source_spec_json);
    CREATE TABLE workspaces(id);
    INSERT INTO workspaces VALUES ('default'), ('fixture-space'), ('moved');
    CREATE TABLE libraries(id, is_default, kind);
    INSERT INTO libraries VALUES ('home', 1, 'library'), ('other', 0, 'output');
    CREATE TABLE catalog_images(id, public_url, library_id, workspace_id, is_deleted, file_path);
    INSERT INTO catalog_images(id, public_url, library_id, workspace_id, is_deleted) VALUES ('fixture-image', '/library/other/image.png', 'other', 'moved', 0),
      ('local', '/library/home/local.png', 'home', 'fixture-space', 0),
      ('deleted', '/library/home/old.png', 'home', 'fixture-space', 1);
  `);
  return db;
}

function options(root: string, recipeId: MigratedWorkflowId) {
  const db = fixtureDb();
  return {
    db: { query: (sql: string) => db.prepare(sql) } as unknown as Database,
    sourceDir: path.join(root, '.studio', 'state', recipeId),
    recipeId,
    dataDir: path.join(root, 'ExtensionData', 'fixture.' + recipeId),
    backupDir: path.join(root, 'ExtensionBackups'),
    isAuthorized: () => true,
  };
}

// Frozen, pre-extension records. Only the old writer used absolute Library paths.
async function legacySequence(root: string, id = 'anim-first') {
  const runDir = path.join(root, '.studio', 'state', 'animation-sequence', id);
  const exportsDir = path.join(root, 'outputs');
  const paths = {
    runDir,
    requestPath: path.join(runDir, 'animation-request.json'),
    statusPath: path.join(runDir, 'animation-sequence-run.json'),
    framePlanPath: path.join(runDir, 'frame-plan.json'),
    promptsDir: path.join(runDir, 'prompts'),
    rawDir: path.join(runDir, 'raw'),
    framesDir: path.join(runDir, 'frames'),
    referencesDir: path.join(runDir, 'references'),
    qaReportPath: path.join(runDir, 'qa', 'report.json'),
    exportsDir,
    gifPath: path.join(exportsDir, 'reserved.gif'),
    outputContext: { libraryId: '', rootPath: root },
  };
  const contract = { prompt: 'A lantern pulses', frameCount: 2, fps: 12 };
  const framePlan = {
    frames: ['frame-0001', 'frame-0002'].map((frameId, index) => ({
      id: frameId,
      index,
      ordinal: index + 1,
      prompt: contract.prompt,
    })),
  };
  const frames = framePlan.frames.map(({ id, index, ordinal }) => ({
    id,
    index,
    ordinal,
    status: 'prompt_ready',
    promptPath: path.join(paths.promptsDir, id + '.txt'),
    rawPath: null as string | null,
    catalogImageId: null as string | null,
    framePath: null,
    dispatch: null,
    jobId: null,
  }));
  const run = {
    id,
    workspaceId: 'fixture-space',
    status: 'planned',
    paths,
    contract,
    framePlan,
    frames,
    exports: [],
    qa: null,
  };
  for (const dir of [
    paths.promptsDir,
    paths.rawDir,
    paths.framesDir,
    paths.referencesDir,
    path.dirname(paths.qaReportPath),
  ])
    await mkdir(dir, { recursive: true });
  await writeFile(
    paths.requestPath,
    JSON.stringify({ version: 1, prompt: contract.prompt, contract }),
  );
  await writeFile(paths.framePlanPath, JSON.stringify(framePlan));
  for (const frame of frames) await writeFile(frame.promptPath, contract.prompt);
  await writeFile(paths.statusPath, JSON.stringify(run));
  return run;
}

it('backs up legacy runs unchanged and publishes independently verified, portable copies only once', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(path.join(tmpdir(), 'migration-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const animation = await legacySequence(root);
  const pixels = Buffer.alloc(600000, 65);
  pixels[pixels.length - 1] = 255;
  await writeFile(path.join(animation.paths.rawDir, 'frame.png'), pixels);
  animation.frames[0].rawPath = path.join(animation.paths.rawDir, 'frame.png');
  animation.frames[0].catalogImageId = 'fixture-image';
  animation.frames[1].catalogImageId = 'deleted';
  // A moved Library can still contain paths from a different OS.
  const old = 'C:\\archive\\.studio\\state\\animation-sequence\\' + animation.id;
  await writeFile(
    animation.paths.statusPath,
    JSON.stringify(animation, (_key, value) =>
      typeof value === 'string' && value.startsWith(animation.paths.runDir)
        ? old + value.slice(animation.paths.runDir.length).replaceAll('/', '\\')
        : value,
    ),
  );
  const relocated = await legacySequence(root, 'anim-relocated');
  relocated.workspaceId = 'gone';
  relocated.frames[0].catalogImageId = 'fixture-image';
  await writeFile(relocated.paths.statusPath, JSON.stringify(relocated));
  const split = await legacySequence(root, 'anim-split');
  split.workspaceId = 'gone';
  split.frames[0].catalogImageId = 'fixture-image';
  await writeFile(split.paths.statusPath, JSON.stringify(split));
  await writeFile(
    split.paths.requestPath,
    JSON.stringify({ publicUrl: '/library/home/local.png' }),
  );
  const config = options(root, 'animation-sequence');
  const original = await readFile(animation.paths.statusPath);
  const correcting = JSON.parse(original.toString());
  correcting.frames[0].status = 'correcting';
  await writeFile(animation.paths.statusPath, JSON.stringify(correcting));
  expect(await migrateWorkflowRuns(config)).toEqual({ status: 'active', runId: animation.id });
  expect(existsSync(config.backupDir)).toBe(false);
  await writeFile(animation.paths.statusPath, original);
  const result = await migrateWorkflowRuns(config);
  expect(result).toMatchObject({
    status: 'copied',
    runs: 3,
    files: 16,
    missingRuns: [animation.id],
  });
  const [folder] = await readdir(config.backupDir);
  const backup = path.join(config.backupDir, folder, 'original', animation.id);
  const statusFile = path.basename(animation.paths.statusPath);
  expect(await readFile(path.join(backup, statusFile))).toEqual(original);
  expect(await readFile(animation.paths.statusPath)).toEqual(original);
  const copied = path.join(config.dataDir, 'runs', animation.id);
  const status = JSON.parse(await readFile(path.join(copied, statusFile), 'utf8'));
  expect(status.frames[0]).toMatchObject({
    catalogImageId: 'fixture-image',
    rawPath: 'runs/' + animation.id + '/raw/frame.png',
  });
  const workspaceOf = async (id: string) =>
    JSON.parse(await readFile(path.join(config.dataDir, 'runs', id, statusFile), 'utf8'))
      .workspaceId;
  expect(await workspaceOf(relocated.id)).toBe('moved');
  expect(await workspaceOf(split.id)).toBe('default');
  expect(status.workspaceId).toBe(animation.workspaceId);
  expect(status.frames[1]).toMatchObject({
    status: 'blocked',
    catalogImageId: null,
    blocked: { reasonKind: 'source_missing' },
  });
  expect(status.paths.framePlanPath).toBe('runs/' + animation.id + '/frame-plan.json');
  expect(await readFile(path.join(copied, 'prompts', 'frame-0001.txt'), 'utf8')).toBe(
    animation.contract.prompt,
  );
  expect(status.paths.outputContext).toBeUndefined();
  expect(status.paths.gifPath).toBeUndefined();
  expect((await readFile(path.join(copied, 'raw', 'frame.png'))).equals(pixels)).toBe(true);
  await writeFile(path.join(copied, 'new.txt'), 'new extension state');
  expect(await migrateWorkflowRuns(config)).toBeNull();
  expect(await readFile(path.join(copied, 'new.txt'), 'utf8')).toBe('new extension state');
  expect(await readdir(config.backupDir)).toEqual([folder]);
  // A matching receipt cannot stand in for a damaged backup.
  await writeFile(path.join(backup, statusFile), 'damaged');
  await expect(migrateWorkflowRuns(config)).rejects.toThrow('could not be verified');
  expect(await readFile(animation.paths.statusPath)).toEqual(original);
  expect(await readFile(path.join(copied, 'new.txt'), 'utf8')).toBe('new extension state');
  await writeFile(path.join(backup, statusFile), original);
  await legacySequence(root, 'anim-next');
  expect(await migrateWorkflowRuns(config)).toEqual({ status: 'conflict' });
  expect(await readFile(path.join(copied, 'new.txt'), 'utf8')).toBe('new extension state');
});

async function legacyAtlas(root: string) {
  const id = 'atlas-first';
  const runDir = path.join(root, '.studio', 'state', 'sprite-atlas', id);
  const paths = {
    runDir,
    requestPath: path.join(runDir, 'sprite-request.json'),
    statusPath: path.join(runDir, 'status.json'),
    promptsDir: path.join(runDir, 'prompts'),
    layoutGuidesDir: path.join(runDir, 'references', 'layout-guides'),
    rawDir: path.join(runDir, 'raw'),
    framesDir: path.join(runDir, 'frames'),
    qaReportPath: path.join(runDir, 'qa', 'report.json'),
    atlasPath: path.join(root, 'outputs', 'reserved.png'),
    manifestPath: path.join(root, 'outputs', 'reserved.json'),
  };
  const contract = {
    presetId: 'platformer-character',
    cell: { width: 16, height: 16 },
    columns: 8,
    rows: Object.entries({
      idle: 6,
      run: 8,
      jump: 4,
      fall: 4,
      land: 4,
      attack: 6,
      hurt: 4,
      death: 8,
    }).map(([id, frames]) => ({ id, frames })),
  };
  const rows = contract.rows.map(({ id, frames }) => ({
    id,
    frames,
    status: 'planned',
    promptPath: path.join(paths.promptsDir, id + '.txt'),
    layoutGuidePath: path.join(paths.layoutGuidesDir, id + '.png'),
    rawPath: null,
    sourceSha256: null,
    normalization: null,
    catalogImageId: null,
    dispatch: null,
    jobId: null,
  }));
  // These older records need the host to recover the workspace from job or Catalog evidence.
  const run = {
    id,
    status: 'prepared',
    paths,
    contract,
    rows,
    anchor: null,
    qa: null,
    visualReview: { status: 'pending', acceptedAt: null },
  };
  for (const dir of [
    paths.promptsDir,
    paths.layoutGuidesDir,
    paths.rawDir,
    paths.framesDir,
    path.dirname(paths.qaReportPath),
  ])
    await mkdir(dir, { recursive: true });
  await writeFile(paths.requestPath, JSON.stringify({ version: 1, prompt: '', contract }));
  for (const row of rows) {
    await writeFile(row.promptPath, 'Row: ' + row.id);
    // Migration copies the guide as opaque bytes, without decoding it.
    await writeFile(row.layoutGuidePath, Buffer.from([0x89, 0x50, 0x4e, 0x47, row.frames]));
  }
  await writeFile(paths.statusPath, JSON.stringify(run));
  return run;
}

it('copies sprite atlas runs with portable paths', async ({ onTestFinished }) => {
  const root = await mkdtemp(path.join(tmpdir(), 'migration-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const atlas = await legacyAtlas(root);
  const sprite = {
    ...options(root, 'sprite-atlas'),
    libraryId: 'fixture-library',
  };
  const original = await readFile(atlas.paths.statusPath);
  const running = JSON.parse(original.toString());
  running.rows[0].status = 'generating';
  await writeFile(atlas.paths.statusPath, JSON.stringify(running));
  expect(await migrateWorkflowRuns(sprite)).toEqual({ status: 'active', runId: atlas.id });
  expect(existsSync(sprite.dataDir)).toBe(false);
  await writeFile(atlas.paths.statusPath, original);
  expect(await migrateWorkflowRuns(sprite)).toMatchObject({ status: 'copied', runs: 1 });
  await expect(migrateWorkflowRuns({ ...sprite, libraryId: 'other' })).rejects.toThrow(
    'could not be verified',
  );
  const record = JSON.parse(
    await readFile(path.join(sprite.dataDir, 'runs', atlas.id, 'status.json'), 'utf8'),
  );
  expect(record.workspaceId).toBe('default');
  expect(record.status).toBe('draft');
  expect(record.rows[0].layoutGuidePath).toBe(
    'runs/' + atlas.id + '/references/layout-guides/' + atlas.rows[0].id + '.png',
  );
  expect(record.paths.atlasPath).toBeUndefined();
  expect(record.paths.manifestPath).toBeUndefined();
  expect(await readFile(path.join(sprite.dataDir, record.rows[0].layoutGuidePath))).toEqual(
    await readFile(atlas.rows[0].layoutGuidePath),
  );
  expect(await readFile(atlas.paths.statusPath)).toEqual(original);
});

it('copies only reserved finished outputs and keeps other runs usable without a missing or foreign export', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(path.join(tmpdir(), 'migration-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const images = path.join(root, 'Images');
  const reservations = path.join(root, '.studio', 'state', 'output-reservations');
  await mkdir(reservations, { recursive: true });
  const reserve = async (id: string, file: string) => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(
      path.join(reservations, sha256Hex(file.toLowerCase()) + '.json'),
      JSON.stringify({ jobId: id, path: file }),
    );
  };
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
  const config = { ...options(root, 'animation-sequence'), outputRoots: [images] };
  for (const id of ['good', 'missing', 'foreign']) {
    const run = await legacySequence(root, id);
    const dir = path.join(id === 'foreign' ? root : images, id);
    const file = path.join(dir, '2026-12-22_134505Z_000010.gif');
    await reserve(id, file);
    if (id !== 'missing') await writeFile(file, gif);
    const exported = {
      ...run,
      contract: { ...run.contract, dimensions: { width: 1, height: 1 } },
      status: 'exported',
      paths: { ...run.paths, gifPath: file, exportsDir: dir },
      exports: [
        {
          path: file,
          format: 'gif',
          fileSizeBytes: gif.length,
          publicUrl: '/library/other/result.gif',
        },
      ],
    };
    await writeFile(run.paths.statusPath, JSON.stringify(exported));
  }
  expect(await migrateWorkflowRuns(config)).toMatchObject({
    status: 'copied',
    runs: 3,
    files: 16,
    missingRuns: ['foreign', 'missing'],
  });
  for (const id of ['good', 'missing', 'foreign']) {
    const copy = path.join(config.dataDir, 'runs', id);
    const record = JSON.parse(
      await readFile(path.join(copy, 'animation-sequence-run.json'), 'utf8'),
    );
    if (id === 'good') {
      expect(record.exports[0]).toMatchObject({ path: record.paths.gifPath, publicUrl: null });
      expect(record.paths.gifPath).toBe('runs/good/exports/animation.gif');
      expect(await readFile(path.join(config.dataDir, record.paths.gifPath))).toEqual(gif);
    } else {
      expect(record).toMatchObject({ status: 'ready_for_review', exports: [], qa: null });
      expect(record.paths.gifPath).toBeUndefined();
      expect(existsSync(path.join(copy, 'exports'))).toBe(false);
    }
  }
  const atlas = await legacyAtlas(root);
  atlas.status = 'composed';
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  const manifest = JSON.stringify({
    version: 1,
    mode: 'generated_art',
    atlas: { file: 'reserved.png', width: 1, height: 1 },
    frame_layout: atlas.rows.map(({ id, frames }) => ({ id, frames: Array(frames).fill({}) })),
  });
  for (const file of [atlas.paths.atlasPath, atlas.paths.manifestPath])
    await reserve(atlas.id, file);
  await writeFile(atlas.paths.atlasPath, png);
  await writeFile(atlas.paths.manifestPath, manifest);
  await writeFile(atlas.paths.statusPath, JSON.stringify(atlas));
  const sprite = options(root, 'sprite-atlas');
  expect(await migrateWorkflowRuns(sprite)).toMatchObject({ status: 'copied', missingRuns: [] });
  const record = JSON.parse(
    await readFile(path.join(sprite.dataDir, 'runs', atlas.id, 'status.json'), 'utf8'),
  );
  expect(record.status).toBe('composed');
  expect(record.paths.atlasPath).toBe('runs/atlas-first/exports/atlas.png');
  expect(record.paths.manifestPath).toBe('runs/atlas-first/exports/manifest.json');
  expect(await readFile(path.join(sprite.dataDir, record.paths.atlasPath))).toEqual(png);
  expect(await readFile(path.join(sprite.dataDir, record.paths.manifestPath), 'utf8')).toBe(
    manifest,
  );
});

it('reports legacy runs, foreign assets and unverifiable Catalog references without opening an external target', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(path.join(tmpdir(), 'pending-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const config = options(root, 'animation-sequence');
  const legacy = path.join(root, 'outputs', config.recipeId, 'anim-old');
  const runDir = path.join(config.sourceDir, 'anim-new');
  const file = 'animation-sequence-run.json';
  await mkdir(legacy, { recursive: true });
  await mkdir(runDir, { recursive: true });
  await writeFile(path.join(legacy, file), 'legacy');
  await writeFile(
    path.join(runDir, file),
    JSON.stringify({
      id: 'anim-new',
      paths: {
        runDir,
        statusPath: path.join(runDir, file),
        gifPath: path.join(runDir, 'finished.gif'),
      },
      frames: [{ catalogImageId: 'no-entry' }],
      exports: [{ path: '/outside/never-open.gif', publicUrl: 'https://invalid.example/' }],
    }),
  );
  expect(await migrateWorkflowRuns(config)).toEqual({
    status: 'pending',
    legacyRuns: 1,
    externalAssets: 1,
    missingAssets: 1,
    unresolvedCatalogRefs: 1,
    blockedRuns: {
      older: ['anim-old'],
      external: ['anim-new'],
      missing: ['anim-new'],
      invalid: ['anim-new'],
    },
  });
  expect(existsSync(config.dataDir)).toBe(false);
  expect(existsSync(config.backupDir)).toBe(false);
  const atlas = await legacyAtlas(root);
  atlas.status = 'composed';
  atlas.paths.atlasPath = path.join(atlas.paths.runDir, 'atlas.png');
  atlas.paths.manifestPath = path.join(atlas.paths.runDir, 'manifest.json');
  await writeFile(atlas.paths.statusPath, JSON.stringify(atlas));
  expect(await migrateWorkflowRuns(options(root, 'sprite-atlas'))).toMatchObject({
    status: 'pending',
    missingAssets: 2,
  });
  expect(existsSync(config.backupDir)).toBe(false);
});

it('fails closed on revoked authorization, linked files and preexisting destinations', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(path.join(tmpdir(), 'refuse-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const config = options(root, 'animation-sequence');
  const run = await legacySequence(root);
  const target = path.join(config.dataDir, 'runs');
  await expect(
    migrateWorkflowRuns({ ...config, isAuthorized: () => !existsSync(config.backupDir) }),
  ).rejects.toThrow('could not be verified');
  expect(existsSync(target)).toBe(false);
  await link(run.paths.statusPath, path.join(root, 'linked.json'));
  await expect(migrateWorkflowRuns(config)).rejects.toThrow('could not be verified');
  expect(existsSync(target)).toBe(false);
  const other = options(root, 'sprite-atlas');
  await symlink(config.sourceDir, other.sourceDir, 'junction');
  await expect(migrateWorkflowRuns(other)).rejects.toThrow('could not be verified');
  await mkdir(target, { recursive: true });
  await writeFile(path.join(target, 'mine.txt'), 'preserve');
  await expect(migrateWorkflowRuns(config)).rejects.toThrow('could not be verified');
  expect(await readFile(path.join(target, 'mine.txt'), 'utf8')).toBe('preserve');
});
