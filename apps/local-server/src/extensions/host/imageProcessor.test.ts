import { createHash } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { authoringSharp } from '../../sharpAuthoringAdapter';
import { createExtensionImageProcessor } from './imageProcessor';

it('processes registered pixels in order, keeping alpha, geometry and original files', async ({
  onTestFinished,
}) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'extension-images-'));
  onTestFinished(() => rm(dataDir, { recursive: true, force: true }));
  const run = createExtensionImageProcessor({ imageSource: () => null });
  const access = { dataDir, permissions: ['storage', 'images.process'], isEnabled: () => true };
  const rgba = new Uint8Array([255, 0, 0, 127, 0, 255, 0, 255, 0, 0, 255, 255]);
  const original = await run(access, {
    op: 'encode',
    format: 'png',
    source: { width: 3, height: 1, rgba },
  });
  if (!('file' in original)) throw new Error('Missing encoded PNG.');
  expect(original.file).toMatch(/^image-[\da-f-]+\.png$/);
  const source = { file: original.file };
  const bytes = await readFile(path.join(dataDir, source.file));
  const wide = await authoringSharp(bytes).resize(300, 100, { fit: 'fill' }).png().toBuffer();
  const copy = await run(access, {
    op: 'analysisCopy',
    source: { bytes: new Uint8Array(wide) },
    maxEdge: 120,
  });
  if (!('bytes' in copy) || typeof copy.bytes === 'number')
    throw new Error('Missing analysis bytes.');
  expect(await authoringSharp(copy.bytes).metadata()).toMatchObject({
    format: 'webp',
    width: 120,
    height: 40,
    hasAlpha: true,
  });
  expect(await run(access, { op: 'analysisCopy', source, maxEdge: 120 })).toMatchObject({
    width: 3,
    height: 1,
  });
  await expect(run(access, { op: 'analysisCopy', source, maxEdge: 2049 })).rejects.toMatchObject({
    code: 'invalid_arguments',
  });
  const keyed = await run(access, { op: 'chromaKey', source, color: '#00ff00', tolerance: 0 });
  if (!('file' in keyed)) throw new Error('Missing keyed image.');
  const quantized = await run(access, { op: 'quantize', source: { file: keyed.file }, colors: 2 });
  if (!('palette' in quantized)) throw new Error('Missing palette.');
  expect(quantized.palette.sort()).toEqual(['#0000FF', '#FF0000']);
  const composite = await run(access, {
    op: 'composite',
    width: 3,
    height: 1,
    layers: [
      { source: { file: quantized.file }, left: -1, top: 0 },
      { source: { file: quantized.file }, left: 2, top: 0 },
    ],
  });
  if (!('file' in composite)) throw new Error('Missing composite.');
  const trim = await run(access, { op: 'trim', source: { file: composite.file } });
  if (!('bounds' in trim)) throw new Error('Missing bounds.');
  expect(trim.bounds).toEqual({ left: 1, top: 0, width: 2, height: 1 });
  const frame = { file: trim.file };
  expect(await run(access, { op: 'readRgba', source: frame })).toMatchObject({
    rgba: new Uint8Array([0, 0, 255, 255, 255, 0, 0, 127]),
  });
  const gif = await run(access, {
    op: 'encode',
    format: 'gif',
    loop: true,
    frames: [
      { source: frame, delayCentiseconds: 8 },
      { source: frame, delayCentiseconds: 12 },
    ],
  });
  if (!('file' in gif)) throw new Error('Missing GIF.');
  expect(
    await authoringSharp(await readFile(path.join(dataDir, gif.file))).metadata(),
  ).toMatchObject({ format: 'gif', pages: 2 });
  expect(await readFile(path.join(dataDir, source.file))).toEqual(bytes);
});

it('refuses an unknown operation, unbounded pixels, foreign sources and links without exposing paths', async ({
  onTestFinished,
}) => {
  const root = await mkdtemp(path.join(tmpdir(), 'extension-bounds-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const dataDir = path.join(root, 'owned');
  const library = path.join(root, 'library');
  await mkdir(dataDir);
  await mkdir(library);
  const filePath = path.join(library, 'sample.png');
  await authoringSharp({ create: { width: 1, height: 1, channels: 4, background: '#ff0000' } })
    .png()
    .toFile(filePath);
  await symlink(library, path.join(dataDir, 'redirect'), 'junction');
  const access = {
    dataDir,
    permissions: ['storage', 'images.process', 'catalog.read'],
    isEnabled: () => true,
  };
  const run = createExtensionImageProcessor({
    imageSource: (id, workspace) =>
      id === 'one' && workspace === 'a' ? { root: library, filePath } : null,
  });
  const source = { imageId: 'one', workspaceId: 'a' };
  const copy = { op: 'copy', source };
  const original = await readFile(filePath);
  let registered = false;
  const copied = await run(
    {
      ...access,
      onOutput: () => {
        registered = true;
      },
    },
    copy,
  );
  if (!('sha256' in copied)) throw new Error('Missing original image.');
  expect(copied).toMatchObject({
    mimeType: 'image/png',
    bytes: original.length,
    sha256: createHash('sha256').update(original).digest('hex'),
  });
  expect(await readFile(path.join(dataDir, copied.file))).toEqual(original);
  expect(registered).toBe(false);
  await expect(
    run({ ...access, permissions: ['storage', 'images.process'] }, copy),
  ).rejects.toMatchObject({ code: 'permission_denied' });
  await expect(run(access, { op: 'copy', source: { file: copied.file } })).rejects.toMatchObject({
    code: 'invalid_arguments',
  });
  await expect(
    run(access, { op: 'copy', source: { ...source, workspaceId: 'other' } }),
  ).rejects.toMatchObject({ code: 'invalid_arguments' });
  const input = { op: 'readRgba', source };
  expect(await run(access, input)).toMatchObject({
    width: 1,
    height: 1,
    rgba: new Uint8Array([255, 0, 0, 255]),
  });
  await expect(
    run({ ...access, permissions: ['storage', 'images.process'] }, input),
  ).rejects.toMatchObject({ code: 'permission_denied' });
  await expect(run({ ...access, isEnabled: () => false }, input)).rejects.toMatchObject({
    code: 'extension_disabled',
  });
  await link(filePath, path.join(dataDir, 'copy.png'));
  await authoringSharp({ create: { width: 1, height: 1, channels: 4, background: '#f80' } })
    .png()
    .toFile(path.join(library, 'another.png'));
  for (const request of [
    { op: 'rotate', source },
    { op: 'resize', source, width: 8192, height: 8192, kernel: 'nearest' },
    { op: 'encode', format: 'png', source: { width: 3, height: 3, rgba: new Uint8Array(1) } },
    {
      op: 'composite',
      columns: 2,
      cellWidth: 8,
      cellHeight: 8,
      sources: Array.from({ length: 257 }, () => source),
    },
    { ...input, source: { ...source, workspaceId: 'b' } },
    ...['../library/sample.png', filePath, 'redirect/another.png', 'copy.png', 'absent.png'].map(
      (file) => ({ ...input, source: { file } }),
    ),
  ]) {
    await expect(run(access, request)).rejects.toMatchObject({
      code: 'invalid_arguments',
      message: expect.not.stringContaining(root),
    });
  }
});
