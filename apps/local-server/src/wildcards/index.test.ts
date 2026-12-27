import { createGenerationTaskSpec } from '../../../../packages/shared/src/generationContracts';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import type { CreateJobRequest } from '../../../../packages/shared/src';
import type { WildcardSettings } from '../../../../packages/shared/src/studioSettings';
import { createExtensionStore } from '../extensionStore';
import { applyWildcards } from './applyWildcards';
import { createExtensionWildcardReader } from './extensionLists';
import { createWildcardIndex } from './index';
import { createWildcardRoutes } from './routes';

const fixtures = fileURLToPath(new URL('../../test-fixtures/extensions', import.meta.url));
const applied = {
  packIds: ['fixture_pack_a'],
  presetIds: ['fixture_pack_a/FPA-001'],
  categories: ['ink'],
};

let dataFolder = '';
afterEach(() => {
  if (dataFolder) rmSync(dataFolder, { recursive: true, force: true });
  dataFolder = '';
});

function setup() {
  dataFolder = mkdtempSync(path.join(os.tmpdir(), 'wildcards-'));
  const lists = path.join(dataFolder, 'Wildcards', 'My Lists', 'subjects');
  mkdirSync(lists, { recursive: true });
  writeFileSync(path.join(lists, 'animals.txt'), 'a cat\n');
  const settings: WildcardSettings = { enabled: true, disabledSources: [], batchMode: 'perImage' };
  const index = createWildcardIndex({
    readDataFolder: () => dataFolder,
    extensions: createExtensionWildcardReader({ store: createExtensionStore([fixtures]) }),
    readSettings: () => settings,
  });
  return { index, settings };
}

describe('wildcard index with pack lists', () => {
  it('keeps external edits, trashes the exact replaced text and refreshes only the user list', async () => {
    const { index } = setup();
    const routes = createWildcardRoutes({
      index,
      openFolder: async () => {},
      readImportRoots: () => [],
    });
    const id = 'user.my-lists:subjects/animals';
    const read = async () => (await routes.request('/text?id=' + encodeURIComponent(id))).json();
    const write = (body: unknown) =>
      routes.request('/save', { method: 'POST', body: JSON.stringify(body) });
    const change = { collection: 'user.my-lists', path: 'subjects/animals', text: '2::a fox' };
    const initial = await read();
    const moved = '# changed outside Studio\r\na cat\r\n';
    const file = path.join(index.folder(), 'My Lists', 'subjects', 'animals.txt');
    writeFileSync(file, moved);
    expect((await write({ ...change, revision: initial.revision })).status).toBe(409);
    expect((await write(change)).status).toBe(409);
    const fresh = await read();
    expect(fresh.text).toBe(moved);
    expect((await write({ ...change, revision: fresh.revision })).status).toBe(200);
    const trash = path.join(dataFolder, '.studio', '.trash', 'wildcards', change.collection);
    expect(
      readFileSync(path.join(trash, readdirSync(trash)[0]!, 'subjects', 'animals.txt'), 'utf8'),
    ).toBe(moved);
    expect(index.getList(id)?.entries).toEqual([{ text: 'a fox', weight: 2 }]);
    expect((await write({ ...change, path: '../outside' })).status).toBe(400);
    expect((await write({ ...change, collection: 'example.pack-a' })).status).toBe(400);
    expect((await write({ ...change, collection: 'My Copy' })).status).toBe(201);
    expect(index.getList('user.my-copy:subjects/animals')?.entryCount).toBe(1);

    // The page sends content. A name that leaves the collection, or too much text, writes nothing.
    const upload = (collection: string, files: Record<string, string>) => {
      const body = new FormData();
      for (const [name, text] of Object.entries(files)) body.append(name, new File([text], 'x'));
      return routes.request('/import/upload?collection=' + collection, { method: 'POST', body });
    };
    for (const name of ['../outside.txt', '/outside.txt', 'C:/outside.txt', 'a/../../b.txt'])
      expect((await upload('Picked', { 'ok.txt': 'a cat', [name]: 'a fox' })).status).toBe(400);
    expect((await upload('Picked', { 'big.txt': 'a cat\n'.repeat(200_000) })).status).toBe(413);
    const declared = await routes.request('/import/upload?collection=Picked', {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data', 'Content-Length': String(2 ** 30) },
      body: 'x',
    });
    expect(declared.status).toBe(413);
    expect(readdirSync(index.folder()).sort()).toEqual(['My Copy', 'My Lists']);
    const good = await upload('Picked', { 'sky/clouds.txt': 'grey\nwhite', 'notes.md': 'skip' });
    expect(good.status).toBe(201);
    expect(await good.json()).toMatchObject({ source: 'user.picked', listCount: 1, entryCount: 2 });
    expect(index.getList('user.picked:sky/clouds')?.entryCount).toBe(2);
  });

  it('ranks a pack’s lists first only while its styles apply, and lets the user’s list win', async () => {
    const { index } = setup();
    await index.refresh();
    expect(index.sources().map(({ id, kind, packId }) => ({ id, kind, packId }))).toEqual([
      { id: 'user.my-lists', kind: 'user', packId: null },
      { id: 'example.pack-a', kind: 'pack', packId: 'fixture_pack_a' },
    ]);

    const styled = index.search('', 10, applied);
    expect(styled.forStyles.map((list) => list.path).slice(0, 3)).toEqual([
      'subjects/harbor-scenes',
      'palettes/ink-tones',
      'subjects/diner-moments',
    ]);
    const plain = index.search('', 10);
    expect(plain.forStyles).toEqual([]);
    expect(plain.lists.map((list) => list.id)).toContain('example.pack-a:subjects/harbor-scenes');

    const animals = index.lookupFor(applied)({ source: null, path: 'subjects/animals' });
    expect(animals?.source).toBe('user.my-lists');
  });

  it('leaves out a source turned off and keeps one pick for a whole batch', async () => {
    const { index, settings } = setup();
    await index.refresh();
    const request: CreateJobRequest = {
      kind: 'dry_run',
      prompt: 'a print of @{subjects/harbor-scenes}',
      wildcards: { mode: 'perBatch' },
    };
    const picks = [0, 3].map((item) => {
      const result = applyWildcards(request, { reader: index, seed: 7, index: item });
      if (!result.ok) throw new Error('unexpected wildcard error');
      return result.wildcards;
    });
    expect(picks[0]).toMatchObject({ mode: 'perBatch', index: 0 });
    expect(picks[1]?.picks).toEqual(picks[0]?.picks);

    const token = '{one|two}';
    const items = [0, 1, 2, 3].map((position) => {
      const result = applyWildcards(
        {
          ...request,
          prompt: token,
          wildcards: { mode: 'everyCombination', confirmJobs: 4 },
          sourceSpec: createGenerationTaskSpec({
            id: 'wildcard-test',
            task: 'image_generate',
            prompt: token,
            recipeParams: { selected: 1, items: ['@{missing}', token] },
          }),
        },
        { reader: index, seed: 7, index: position, paths: ['items[selected]'], batchSize: 4 },
      );
      if (!result.ok) throw new Error('unexpected wildcard error');
      return [result.request.prompt, result.wildcards?.fields?.[0]?.resolved];
    });
    expect(items).toEqual([
      ['one', 'one'],
      ['one', 'two'],
      ['two', 'one'],
      ['two', 'two'],
    ]);
    settings.disabledSources = ['example.pack-a'];
    expect(index.getList('example.pack-a:subjects/harbor-scenes')).toBeNull();
    expect(index.sources().find((source) => source.id === 'example.pack-a')?.enabled).toBe(false);
    expect(applyWildcards(request, { reader: index, seed: 7, index: 0 }).ok).toBe(false);
  });
});
