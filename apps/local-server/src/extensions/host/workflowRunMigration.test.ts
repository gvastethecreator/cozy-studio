import { existsSync } from 'node:fs';
import { link, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { migrateWorkflowRuns, type MigratedWorkflowId } from './workflowRunMigration';

function options(root: string, recipeId: MigratedWorkflowId) {
  return {
    sourceDir: path.join(root, '.studio', 'state', recipeId),
    recipeId,
    dataDir: path.join(root, 'ExtensionData', 'fixture.' + recipeId),
    backupDir: path.join(root, 'ExtensionBackups'),
    isAuthorized: () => true,
  };
}

it('backs up actual runs unchanged and publishes independently verified, portable copies only once', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(path.join(tmpdir(), 'migration-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const service = { readLibraryDir: () => root, allocateOutputGeneration: () => 1 };
  const pixels = Buffer.alloc(600000, 65);
  pixels[pixels.length - 1] = 255;
  await writeFile(path.join(animation.paths.rawDir, 'frame.png'), pixels);
  animation.frames[0].rawPath = path.join(animation.paths.rawDir, 'frame.png');
  animation.frames[0].catalogImageId = 'fixture-image';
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
  const config = {
    ...options(root, 'animation-sequence'),
    hasCatalogReference: (ref: { id: string } | { publicUrl: string }, workspaceId: string) =>
      workspaceId === 'fixture-space' && 'id' in ref && ref.id === 'fixture-image',
  };
  const original = await readFile(animation.paths.statusPath);
  const correcting = JSON.parse(original.toString());
  correcting.frames[0].status = 'correcting';
  await writeFile(animation.paths.statusPath, JSON.stringify(correcting));
  expect(await migrateWorkflowRuns(config)).toEqual({ status: 'active' });
  expect(existsSync(config.backupDir)).toBe(false);
  await writeFile(animation.paths.statusPath, original);
  const result = await migrateWorkflowRuns(config);
  expect(result).toMatchObject({ status: 'copied', runs: 1, files: 6 });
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
  expect(await migrateWorkflowRuns(config)).toEqual({ status: 'conflict' });
  expect(await readFile(path.join(copied, 'new.txt'), 'utf8')).toBe('new extension state');
});

it('copies sprite atlas runs with portable paths', async ({ onTestFinished }) => {
  const root = await mkdtemp(path.join(tmpdir(), 'migration-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const sprite = {
    ...options(root, 'sprite-atlas'),
    libraryId: 'fixture-library',
    workspaceForRun: (id: string) => (id === atlas.id ? 'fixture-space' : null),
  };
  const original = await readFile(atlas.paths.statusPath);
  const running = JSON.parse(original.toString());
  running.rows[0].status = 'generating';
  await writeFile(atlas.paths.statusPath, JSON.stringify(running));
  expect(await migrateWorkflowRuns(sprite)).toEqual({ status: 'active' });
  expect(existsSync(sprite.dataDir)).toBe(false);
  await writeFile(atlas.paths.statusPath, original);
  expect(await migrateWorkflowRuns({ ...sprite, workspaceForRun: () => null })).toMatchObject({
    status: 'pending',
    unresolvedCatalogRefs: 1,
  });
  expect(await migrateWorkflowRuns(sprite)).toMatchObject({ status: 'copied', runs: 1 });
  await expect(migrateWorkflowRuns({ ...sprite, libraryId: 'other' })).rejects.toThrow(
    'could not be verified',
  );
  const record = JSON.parse(
    await readFile(path.join(sprite.dataDir, 'runs', atlas.id, 'status.json'), 'utf8'),
  );
  expect(record.workspaceId).toBe('fixture-space');
  expect(record.rows[0].layoutGuidePath).toBe(
    'runs/' + atlas.id + '/references/layout-guides/' + atlas.rows[0].id + '.png',
  );
  expect(record.paths.atlasPath).toBeUndefined();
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
    unresolvedCatalogRefs: 2,
  });
  expect(existsSync(config.dataDir)).toBe(false);
  expect(existsSync(config.backupDir)).toBe(false);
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
