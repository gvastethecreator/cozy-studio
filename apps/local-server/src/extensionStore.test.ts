import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os, { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { removeInstalledExtension } from './extensionInstaller';
import { createExtensionStore } from './extensionStore';

vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});

const files = {
  pack: 'pack.json',
  runtime: 'runtime.json',
  search: 'search.json',
  thumbnails: 'thumbnails.json',
};
/** Past the largest process id of Linux, and one that Windows does not reach in practice. */
const ENDED = 4_194_305;

let installDir = '';
afterEach(() => {
  vi.restoreAllMocks();
  return rm(installDir, { recursive: true, force: true });
});

async function put(folder: string, id: string, without: string[] = []) {
  const root = path.join(installDir, folder);
  await mkdir(root, { recursive: true });
  const manifest = {
    schemaVersion: 1,
    id,
    kind: 'style-pack',
    version: '1.0.0',
    studio: '>=0.1.0',
    title: 'Fixture',
    files,
    stylePack: { id: 'fixture', name: 'Fixture', description: '', presetCount: 1 },
    assets: [],
  };
  const contents = { 'extension.json': JSON.stringify(manifest) } as Record<string, string>;
  for (const file of Object.values(files)) contents[file] = '{}';
  await Promise.all(
    Object.entries(contents)
      .filter(([file]) => !without.includes(file))
      .map(([file, content]) => writeFile(path.join(root, file), content)),
  );
}
const previous = (name: string, pid = ENDED) => `${name}.previous-${pid}-${randomUUID()}`;
const folders = async (parent = installDir) =>
  (await readdir(parent)).filter((name) => name !== '.locks').sort();

it('restores a proven copy after an interrupted install and never deletes another', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  installDir = await mkdtemp(path.join(tmpdir(), 'cozy-store-'));
  // Doubtful cases: every copy stays, whatever its age.
  const kept = [
    previous('example.running', process.ppid),
    previous('example.partial'),
    previous('example.twice'),
    previous('example.twice'),
    previous('example.present'),
    'example.present',
    'notes',
  ];
  const note = path.join(installDir, 'notes', previous('cards'));
  await mkdir(note, { recursive: true });
  await Promise.all([
    put(previous('example.stopped'), 'example.stopped'),
    put(`example.stopped.stage-${ENDED}`, 'example.stopped'),
    put(kept[0], 'example.running'),
    put(kept[1], 'example.partial', ['runtime.json']),
    put(kept[2], 'example.twice'),
    put(kept[3], 'example.twice', ['extension.json', 'runtime.json']),
    put(kept[4], 'example.present'),
    put(kept[5], 'example.present', ['runtime.json']),
    writeFile(path.join(note, 'note.webp'), 'fixture'),
  ]);

  const { extensions } = await createExtensionStore([installDir]).list();
  expect(extensions.map(({ manifest }) => manifest.id)).toEqual([
    'example.present',
    'example.stopped',
  ]);
  expect(await folders()).toEqual(
    [...kept, 'example.stopped', `example.stopped.stage-${ENDED}`].sort(),
  );
  expect(await folders(path.join(installDir, 'notes'))).toEqual([path.basename(note)]);

  // An uninstall waits while another process may be at work on a copy, then takes its own copies
  // with it, so that none comes back. It leaves every folder that is not provably one of them.
  // The folder can have another name, so the manifest names the extension.
  const renamed = path.join(installDir, 'renamed');
  await rename(path.join(installDir, 'example.present'), renamed);
  // While Studio cannot read it, it may be any extension. A copy waits for the next scan, unless the
  // stage of its swap proves that the swap was cut off.
  const waiting = previous('example.waiting');
  const cut = previous('example.cut');
  const cutStage = cut.replace('.previous-', '.stage-');
  await Promise.all([
    put(waiting, 'example.waiting'),
    put(cut, 'example.cut'),
    put(cutStage, 'example.cut'),
  ]);
  const read = vi.mocked(readFile).getMockImplementation()!;
  const lock = (folder: string) =>
    vi
      .mocked(readFile)
      .mockImplementation((file, ...rest) =>
        file === path.join(installDir, folder, 'extension.json')
          ? Promise.reject(Object.assign(new Error('fixture'), { code: 'EBUSY' }))
          : read(file, ...rest),
      );
  lock('renamed');
  const store = createExtensionStore([installDir]);
  const listed = async () =>
    (await store.list({ refresh: true })).extensions.map(({ manifest }) => manifest.id);
  expect(await listed()).toEqual(['example.cut', 'example.stopped']);
  expect(await folders()).toEqual(expect.arrayContaining([kept[4], waiting]));
  vi.mocked(readFile).mockImplementation(read);
  expect(await listed()).toEqual([
    'example.cut',
    'example.present',
    'example.stopped',
    'example.waiting',
  ]);
  expect(await folders()).not.toContain('example.present');
  await Promise.all(
    ['example.waiting', 'example.cut', cutStage].map((folder) =>
      rm(path.join(installDir, folder), { recursive: true }),
    ),
  );
  const present = path.join(installDir, 'EXAMPLE.PRESENT');
  await rename(renamed, present);
  const running = previous('example.present', process.ppid);
  const others = [
    previous('example.present'),
    `example.present.previous-${ENDED}-notes`,
    `example.present.previous-${ENDED}-00000000-0000-0000-0000-000000000000`,
    `example.present.stage-0${ENDED}`,
  ];
  await Promise.all([
    put(running, 'example.present'),
    put(others[0], 'example.other'),
    ...others.slice(1).map((folder) => put(folder, 'example.present')),
  ]);
  const all = await folders();
  await expect(removeInstalledExtension(present, 'example.present')).rejects.toMatchObject({
    text: { code: 'extension.busy' },
  });
  expect(await folders()).toEqual(all);

  // The same folders from before the last start of the computer: their process ids belong to others.
  vi.spyOn(os, 'uptime').mockReturnValue(-60);
  // A manifest that is locked for a moment is not the manifest of another extension.
  lock(kept[4]);
  await expect(removeInstalledExtension(present, 'example.present')).rejects.toMatchObject({
    text: { code: 'extension.unreadable' },
  });
  expect(await folders()).toEqual(all);
  vi.mocked(readFile).mockImplementation(read);

  await removeInstalledExtension(present, 'example.present');
  expect(await folders()).toEqual(
    all.filter((name) => ![running, kept[4], 'EXAMPLE.PRESENT'].includes(name)),
  );
  const after = await createExtensionStore([installDir]).list();
  expect(after.extensions.map(({ manifest }) => manifest.id)).toEqual([
    'example.running',
    'example.stopped',
  ]);
});
