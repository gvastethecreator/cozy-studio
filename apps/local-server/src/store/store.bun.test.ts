import { afterEach, describe, expect, it } from 'bun:test';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import {
  CODE_EXTENSION_CHECKSUMS_FILE,
  installCodeExtensionArchive,
  replaceFolder,
  PACK_SOURCE_FILE,
} from '../extensionInstaller';
import { createExtensionStore } from '../extensionStore';
import { createFileSecretBackend, createProviderSecretStore } from '../providers/secretStore';
import { createStoreRoutes } from '../storeRoutes';
import { createStoreAgentDoor } from './agent';
import { createStoreClient } from './client';
import { resolveStoreConfig } from './config';
import { createStoreConnector } from './connect';
import { downloadSigned, partPath } from './download';
import { createGiftService } from './gift';
import { StoreError } from './errors';
import { installSignedPack, type InstallGuard, type PackSource } from './install';
import { createStoreService } from './service';
import { createStoreSession, parseTokens } from './session';
import { verifyGift, verifyRelease } from './signatures';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), 'cozy-store-'));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function serve(fetchHandler: (request: Request) => Response | Promise<Response>) {
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: fetchHandler });
  cleanups.push(() => server.stop(true));
  return `http://127.0.0.1:${server.port}`;
}

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: { code?: string }) => error.code,
  );
const thrown = (run: () => unknown) => code(Promise.resolve().then(run));
const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');

const CODE_FIXTURE = path.join(
  import.meta.dir,
  '../../test-fixtures/extensions/example.fixture-workflow/extension.json',
);
const SOURCE: PackSource = { kind: 'store', origin: 'https://store.example' };
const pair = generateKeyPairSync('ed25519');
const publicKeys = { fixture: pair.publicKey.export({ format: 'jwk' }).x! };
const signed = <T extends object>(manifest: T) => ({
  manifest,
  signature: sign(null, Buffer.from(JSON.stringify(manifest)), pair.privateKey).toString(
    'base64url',
  ),
});

async function picture() {
  const { authoringSharp } = await import('../sharpAuthoringAdapter');
  return authoringSharp({ create: { width: 2, height: 2, channels: 3, background: 'white' } })
    .webp()
    .toBuffer();
}

async function pack(
  version = '1.0.0',
  extra: Record<string, string | Buffer> = {},
  studio = '>=0.1.0',
) {
  const zip = new JSZip();
  const files = {
    pack: 'pack.json',
    runtime: 'runtime.json',
    search: 'search.json',
    thumbnails: 'thumbnails.json',
  };
  zip.file(
    'extension.json',
    JSON.stringify({
      schemaVersion: 1,
      id: 'example.pack-a',
      kind: 'style-pack',
      version,
      studio,
      title: 'Fixture Pack',
      files,
      stylePack: { id: 'fixture_a', name: 'Fixture Pack', description: '', presetCount: 1 },
      assets: [],
    }),
  );
  zip.file('runtime.json', JSON.stringify({ id: 'fixture_a', presets: [{ id: 'A-1' }] }));
  for (const name of ['pack.json', 'search.json', 'thumbnails.json']) zip.file(name, '{}');
  for (const [name, value] of Object.entries(extra)) zip.file(name, value);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

describe('store configuration', () => {
  it('stays off without an address and a key, and refuses plain http on another host', () => {
    const off = { store: null, gift: null };
    expect(resolveStoreConfig({})).toMatchObject(off);
    const keys = { STUDIO_STORE_PUBLIC_KEYS: `fixture=${publicKeys.fixture}` };
    expect(resolveStoreConfig(keys)).toMatchObject(off);
    expect(
      resolveStoreConfig({
        STUDIO_STORE_URL: 'https://store.example/',
        STUDIO_GIFT_URL: 'https://store.example/gift.json',
      }),
    ).toMatchObject(off);
    expect(resolveStoreConfig({ ...keys, STUDIO_STORE_URL: 'http://store.example' })).toMatchObject(
      off,
    );
    expect(
      resolveStoreConfig({ ...keys, STUDIO_STORE_URL: 'https://store.example/shop?from=studio' }),
    ).toMatchObject({ store: 'https://store.example', gift: null });
  });
});

describe('signatures', () => {
  const release = {
    schema: 1,
    keyId: 'fixture',
    release: 'r1',
    pack: 'AAA',
    id: 'example.pack-a',
    version: '1.0.0',
    kind: 'data',
    layers: [{ name: 'pack', archive: 'a.zip', bytes: 3, sha256: '0'.repeat(64) }],
  };
  const expected = { extension: release.id, version: '1.0.0', release: 'r1', code: 'AAA' };

  it('accepts only the signed release of the requested pack', async () => {
    expect(verifyRelease(signed(release), publicKeys, expected)).toEqual(release as never);
    const envelope = signed(release);
    for (const value of [
      { ...envelope, manifest: { ...release, version: '1.0.1' } },
      { ...envelope, manifest: { ...release, note: 'unsigned' } },
      signed({ ...release, keyId: 'other' }),
      signed({ ...release, layers: [{ ...release.layers[0], archive: '../a.zip' }] }),
      { manifest: release },
    ])
      expect(await thrown(() => verifyRelease(value, publicKeys, expected))).toBe('untrusted');
    expect(
      await thrown(() => verifyRelease(envelope, publicKeys, { ...expected, code: 'BBB' })),
    ).toBe('untrusted');
  });

  it('accepts a gift with a window and a short reason, and nothing that sells', async () => {
    const day = 86_400_000;
    const gift = {
      schema: 1,
      keyId: 'fixture',
      id: 'example.gift',
      version: '1.0.0',
      archive: 'gift.zip',
      bytes: 3,
      sha256: '0'.repeat(64),
      from: day,
      until: 15 * day,
      reason: { en: 'A new season', es: 'Una nueva temporada' },
    };
    expect(verifyGift(signed(gift), publicKeys)).toEqual(gift as never);
    for (const value of [
      signed({ ...gift, price: 399 }),
      signed({ ...gift, until: 2 * day }),
      signed({ ...gift, reason: { en: 'See https://store.example', es: 'x' } }),
      { ...signed(gift), manifest: { ...gift, until: 16 * day } },
    ])
      expect(await thrown(() => verifyGift(value, publicKeys))).toBe('untrusted');
  });
});

describe('signed download', () => {
  it('continues a broken download from its last byte and rejects other bytes', async () => {
    const data = Buffer.from(Array.from({ length: 200_000 }, (_, i) => i % 251));
    const dir = await tempDir();
    const file = { archive: 'a.zip', bytes: data.length, sha256: sha256(data) };
    const part = partPath(dir, 'example.pack-a', file);
    const starts: number[] = [];
    let cut = true;
    const open = async (start: number) => {
      starts.push(start);
      const end = cut ? start + 50_000 : data.length;
      cut = false;
      return new Response(new Uint8Array(data.subarray(start, end)), {
        status: start ? 206 : 200,
        headers: { 'Content-Range': `bytes ${start}-${data.length - 1}/${data.length}` },
      });
    };
    const signal = new AbortController().signal;
    expect(await code(downloadSigned({ file, part, open, signal, waits: [] }))).toBe('offline');
    expect(existsSync(part)).toBe(true);
    expect(await downloadSigned({ file, part, open, signal, waits: [] })).toEqual(data);
    expect(starts).toEqual([0, 50_000]);

    const wrong = { ...file, sha256: 'f'.repeat(64) };
    expect(await code(downloadSigned({ file: wrong, part, open, signal }))).toBe('damaged');
    expect(existsSync(part)).toBe(false);
  });
});

describe('signed install', () => {
  it('swaps in the pack and its cards together, and keeps the old version on any failure', async () => {
    const installDir = await tempDir();
    const store = createExtensionStore([installDir]);
    const original = await picture();
    const cards = await new JSZip()
      .file('A-1.webp', original)
      .generateAsync({ type: 'nodebuffer' });
    const install = async (version: string, archive: Buffer | Promise<Buffer>, layer = cards) =>
      installSignedPack({
        id: 'example.pack-a',
        version,
        layers: new Map([
          ['pack', await archive],
          ['cards', layer],
        ]),
        installDir,
        store,
        source: SOURCE,
      });
    await install('1.0.0', pack('1.0.0'));
    const root = path.join(installDir, 'example.pack-a');
    expect(await readFile(path.join(root, 'cards', 'A-1.webp'))).toEqual(original);

    const code_ = (version: string, archive: Promise<Buffer>, layer?: Buffer) =>
      code(install(version, archive, layer));
    expect(await code_('1.1.0', pack('1.1.0', { 'thumbnails/missing.webp': 'broken' }))).toBe(
      'damaged',
    );
    expect(await code_('1.1.0', pack('1.1.0', { '../out.json': '{}' }))).toBe('damaged');
    expect(await code_('1.1.0', pack('1.1.0', { 'run.js': 'x' }))).toBe('damaged');
    expect(await code_('1.1.0', pack('1.1.0', { 'thumbnails/con.webp': 'x' }))).toBe('damaged');
    expect(await code_('1.1.0', pack('1.2.0'))).toBe('damaged');
    expect(await code_('1.1.0', pack('1.1.0'), Buffer.from('not a zip'))).toBe('damaged');
    expect(await code_('1.1.0', pack('1.1.0', {}, '>=99.0.0'))).toBe('incompatible');
    expect((await store.list({ refresh: true })).extensions[0].manifest.version).toBe('1.0.0');
    expect((await readdir(installDir)).filter((name) => name !== '.locks')).toEqual([
      'example.pack-a',
    ]);
  });

  it('replaces only an older version of the same pack from the same source', async () => {
    const dir = await tempDir();
    const [installDir, builtIn] = [path.join(dir, 'extensions'), path.join(dir, 'built-in')];
    const store = createExtensionStore([installDir, builtIn]);
    const root = path.join(installDir, 'example.pack-a');
    const install = async (version: string, source = SOURCE, confirm?: () => void) =>
      installSignedPack({
        id: 'example.pack-a',
        version,
        layers: new Map([['pack', await pack(version)]]),
        installDir,
        store,
        source,
        confirm,
      });
    const manifest = JSON.parse(
      await new JSZip()
        .loadAsync(await pack())
        .then((zip) => zip.file('extension.json')!.async('string')),
    ) as Record<string, unknown>;
    const codeManifest = JSON.parse(await readFile(CODE_FIXTURE, 'utf8')) as object;
    const other = { ...(manifest.stylePack as object), id: 'fixture_b' };
    for (const [folder, value] of [
      [installDir, { ...codeManifest, id: 'example.pack-a' }],
      [builtIn, manifest],
      [installDir, manifest],
      [installDir, { ...manifest, stylePack: other }],
    ] as const) {
      const file = path.join(folder, 'example.pack-a', 'extension.json');
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(value));
      expect(await thrown(() => install('2.0.0'))).toBe('occupied');
      expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(value);
      await rm(path.dirname(file), { recursive: true });
    }

    await install('1.0.0');
    for (const source of [
      { kind: 'gift', origin: SOURCE.origin },
      { kind: 'store', origin: 'https://other.example' },
    ] as const)
      expect(await thrown(() => install('2.0.0', source))).toBe('occupied');
    // Both wait in the queue; the older one arrives last and finds the newer one in place.
    const [newer, older] = await Promise.all([install('3.0.0'), install('2.0.0')]);
    expect([newer.version, older.version]).toEqual(['3.0.0', '3.0.0']);
    expect(JSON.parse(await readFile(path.join(root, 'extension.json'), 'utf8')).version).toBe(
      '3.0.0',
    );
    // The reason for an install can end while it waits for its turn.
    const before = install('4.0.0');
    const cancelled = install('5.0.0', SOURCE, () => {
      throw new StoreError('cancelled', 'fixture');
    });
    expect([await code(before), await code(cancelled)]).toEqual(['ok', 'cancelled']);

    // The receipt alone proves nothing: the active pack beside it has to be the one it names.
    const file = path.join(root, 'extension.json');
    for (const text of ['{', JSON.stringify({ ...manifest, stylePack: other })]) {
      await writeFile(file, text);
      expect(await thrown(() => install('9.0.0'))).toBe('occupied');
      expect(await readFile(file, 'utf8')).toBe(text);
    }
  });

  it('never takes a receipt from a code extension', async () => {
    const installDir = await tempDir();
    const manifest = await readFile(CODE_FIXTURE, 'utf8');
    const { id, version } = JSON.parse(manifest) as { id: string; version: string };
    const zip = new JSZip().file('extension.json', manifest).file(PACK_SOURCE_FILE, '{}');
    const sums = { files: { 'extension.json': sha256(Buffer.from(manifest)) } };
    zip.file(CODE_EXTENSION_CHECKSUMS_FILE, JSON.stringify(sums));
    const archive = await zip.generateAsync({ type: 'nodebuffer' });
    const entry = { id, version, bytes: archive.length, sha256: sha256(archive) };
    await installCodeExtensionArchive({
      archive,
      entry: { ...entry, title: '', tag: '', archive: '', kind: 'code' },
      installDir,
      isCompatible: () => null,
    });
    expect(await readdir(path.join(installDir, id))).not.toContain(PACK_SOURCE_FILE);
  });
});

describe('packs of the store', () => {
  /** A store with one pack for whoever is connected, and a Studio that is signed in. */
  async function ownedPack(guard?: InstallGuard) {
    const dir = await tempDir();
    const archive = await pack();
    const layer = {
      name: 'pack',
      archive: 'a.zip',
      bytes: archive.length,
      sha256: sha256(archive),
    };
    const release = signed({
      schema: 1,
      keyId: 'fixture',
      release: 'r1',
      pack: 'AAA',
      id: 'example.pack-a',
      version: '1.0.0',
      kind: 'data',
      layers: [layer],
    });
    const row = { grant_id: 'g1', extension: 'example.pack-a', code: 'AAA', slug: 'fixture' };
    const index = { hold: null as Promise<void> | null, asked: 0 };
    const album = { ...index };
    const download = { sealed: false };
    const token = (kind: string) => kind.padEnd(43, 'x');
    const secrets = createProviderSecretStore({
      os: null,
      file: createFileSecretBackend(path.join(dir, 's.json')),
    });
    const saved = { origin: SOURCE.origin, device: 'd1', refresh: token('refresh') };
    await secrets.save('cozy-store', 'session', JSON.stringify(saved), 'file');
    const installDir = path.join(dir, 'extensions');
    const extensionStore = createExtensionStore([installDir]);
    const service = createStoreService({
      config: { store: SOURCE.origin, gift: null, publicKeys },
      extensionStore,
      installDir,
      secrets,
      guard,
      fetchImpl: (async (url: URL) => {
        switch (url.pathname.slice(3)) {
          case '/devices/refresh':
            return Response.json({
              device: 'd1',
              access: token('access'),
              refresh: token('next'),
              expires_in: 600,
            });
          case '/index':
            index.asked += 1;
            await index.hold;
            return Response.json([{ ...row, version: '1.0.0', release: 'r1', granted: 1 }]);
          case '/gifts':
            return Response.json([{ id: 'o1', pack: 'AAA', sender: 'Fixture', until: 1 }]);
          case '/album':
            album.asked += 1;
            await album.hold;
            return Response.json([]);
          case '/releases/g1':
            return Response.json(release);
          case '/downloads':
            if (download.sealed) return Response.json({ reason: 'sealed' }, { status: 409 });
            return Response.json({ ...layer, ticket: 'once' });
          case '/downloads/file':
            return new Response(new Uint8Array(archive));
          default:
            return Response.json({});
        }
      }) as typeof fetch,
    })!;
    const installed = async () =>
      (await extensionStore.list({ refresh: true })).extensions.map(({ manifest }) => manifest.id);
    return { dir, installDir, index, album, service, installed, download };
  }

  it('forgets the lists with the connection, also when their answer arrives later', async () => {
    const slow = await ownedPack();
    const pictures = Promise.withResolvers<void>();
    slow.album.hold = pictures.promise;
    const gifts = code(slow.service.gifts());
    while (slow.album.asked === 0) await Bun.sleep(1);
    await slow.service.signOut();
    pictures.resolve();
    expect(await gifts).toBe('signed_out');

    const { dir, index, service } = await ownedPack();
    const file = path.join(dir, 'store', 'packs.json');
    expect((await service.packs()).packs).toMatchObject([{ grant: 'g1' }]);
    expect((await service.progress()).packs).toMatchObject([{ grant: 'g1' }]);
    expect(existsSync(file)).toBe(true);

    const hold = Promise.withResolvers<void>();
    index.hold = hold.promise;
    const late = code(service.packs());
    while (index.asked < 2) await Bun.sleep(1);
    await service.signOut();
    hold.resolve();
    expect(await late).toBe('signed_out');
    expect(await code(service.progress())).toBe('signed_out');
    expect(existsSync(file)).toBe(false);
  });

  it('activates a finished download only while Studio accepts writes', async () => {
    let open = true;
    const { service, installed, download } = await ownedPack((run) => {
      if (!open) throw new StoreError('busy', 'Maintenance.');
      return run();
    });
    download.sealed = true;
    expect(await code((await service.install('g1')).done)).toBe('sealed');
    expect(await installed()).toEqual([]);
    download.sealed = false;
    const { done } = await service.install('g1');
    // The download goes on without its request, so the answer at the start is not enough.
    open = false;
    expect(await code(done)).toBe('busy');
    expect(await installed()).toEqual([]);
    expect(await code(service.install('g1'))).toBe('busy');
    open = true;
    expect(await (await service.install('g1')).done).toEqual({ version: '1.0.0' });
    expect(await installed()).toEqual(['example.pack-a']);
  });

  it('drops an install that was waiting for its turn when the person signed out', async () => {
    const { dir, service, installed } = await ownedPack();
    const [turn, free] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const other = replaceFolder(path.join(dir, 'other'), async () => {
      turn.resolve();
      await free.promise;
    });
    await turn.promise;
    const { done } = await service.install('g1');
    while ((await service.progress()).packs[0].install?.phase !== 'installing') await Bun.sleep(1);
    const signedOut = service.signOut();
    while ((await service.state()).account !== 'signed_out') await Bun.sleep(1);
    free.resolve();
    await Promise.all([other, signedOut]);
    expect(await code(done)).toBe('cancelled');
    expect(await installed()).toEqual([]);
  });

  it('never takes the pack of another source for the one in the list', async () => {
    const { installDir, service } = await ownedPack();
    const root = path.join(installDir, 'example.pack-a');
    const zip = await new JSZip().loadAsync(await pack('3.0.0'));
    await mkdir(root, { recursive: true });
    await writeFile(
      path.join(root, 'extension.json'),
      await zip.file('extension.json')!.async('nodebuffer'),
    );
    expect(await code(service.install('g1'))).toBe('occupied');
    expect((await service.progress()).packs).toMatchObject([
      { installedVersion: null, error: 'occupied' },
    ]);
  });
});

describe('open gift', () => {
  const day = 86_400_000;

  it('waits once, opens into an installed pack, and keeps its distance to the next one', async () => {
    const dir = await tempDir();
    const archive = await pack();
    const gift = (id: string, from: number) =>
      signed({
        schema: 1,
        keyId: 'fixture',
        id,
        version: '1.0.0',
        archive: 'gift.zip',
        bytes: archive.byteLength,
        sha256: sha256(archive),
        from: from * day,
        until: (from + 14) * day,
        reason: { en: 'A new season', es: 'Una nueva temporada' },
      });
    let file: unknown = gift('example.pack-b', 1);
    const asked: string[] = [];
    const address = serve((request) => {
      const { pathname } = new URL(request.url);
      asked.push(pathname);
      return pathname === '/gift.json'
        ? Response.json(file)
        : new Response(new Uint8Array(archive));
    });
    let time = 0.5 * day;
    let giftPacks = true;
    let notifyOnUpdates = false;
    const installDir = path.join(dir, 'extensions');
    const extensionStore = createExtensionStore([installDir]);
    const start = () =>
      createGiftService({
        config: { store: null, gift: `${address}/gift.json`, publicKeys },
        extensionStore,
        installDir,
        settings: () => ({ giftPacks, notifyOnUpdates }),
        now: () => time,
      })!;

    // Nobody asked for notices, so Studio asks nobody. The list of packs only prepares the next start.
    expect(await start().current()).toBeNull();
    expect(asked).toEqual([]);
    expect(await start().current(true)).toBeNull();
    expect(asked).toEqual(['/gift.json']);
    expect(await start().current()).toBeNull();
    time = 2 * day;
    expect(await start().current()).toMatchObject({ id: 'example.pack-b', phase: 'waiting' });
    expect(asked).toEqual(['/gift.json']);
    giftPacks = false;
    expect(await start().current()).toBeNull();
    giftPacks = true;
    await start().dismiss();
    expect(await start().current()).toBeNull();

    notifyOnUpdates = true;
    file = gift('example.pack-a', 30);
    time = 40 * day;
    expect(await start().current()).toBeNull();
    file = gift('example.pack-a', 60);
    time = 70 * day;
    const service = start();
    expect(await service.current()).toMatchObject({ id: 'example.pack-a', pack: null });
    expect(await service.open()).toMatchObject({
      phase: 'opened',
      pack: { title: 'Fixture Pack', styles: 1, styleId: 'fixture_a' },
    });
    expect((await extensionStore.list()).extensions.map(({ manifest }) => manifest.id)).toEqual([
      'example.pack-a',
    ]);
    expect(await service.current()).toBeNull();
    expect(await start().current()).toBeNull();
  });

  it('opens the publication that is current, not one that was downloaded before', async () => {
    const dir = await tempDir();
    const second = await picture();
    const archives = [await pack(), await pack('1.0.0', { 'cards/A-1.webp': second })];
    const gifts = archives.map((archive) =>
      signed({
        schema: 1,
        keyId: 'fixture',
        id: 'example.pack-a',
        version: '1.0.0',
        archive: 'gift.zip',
        bytes: archive.byteLength,
        sha256: sha256(archive),
        from: day,
        until: 15 * day,
        reason: { en: 'A new season', es: 'Una nueva temporada' },
      }),
    );
    let now = 0;
    let time = 2 * day;
    const installDir = path.join(dir, 'extensions');
    const service = createGiftService({
      config: { store: null, gift: 'https://store.example/gift.json', publicKeys },
      extensionStore: createExtensionStore([installDir]),
      installDir,
      settings: () => ({ notifyOnUpdates: true }),
      now: () => time,
      fetchImpl: (async (url: URL) =>
        url.pathname === '/gift.json'
          ? Response.json(gifts[now])
          : new Response(new Uint8Array(archives[now]))) as typeof fetch,
    })!;
    await service.current();
    await service.prepare();
    while ((await service.state())?.phase !== 'ready') await Bun.sleep(1);
    now = 1;
    time += 2 * 3_600_000;
    expect((await service.open()).phase).toBe('opened');
    const card = path.join(installDir, 'example.pack-a', 'cards', 'A-1.webp');
    expect(await readFile(card)).toEqual(second);
  });

  it('needs an answer for a gift nobody saw, and a gift that is still offered at the swap', async () => {
    const dir = await tempDir();
    const archive = await pack();
    const file = signed({
      schema: 1,
      keyId: 'fixture',
      id: 'example.pack-a',
      version: '1.0.0',
      archive: 'gift.zip',
      bytes: archive.byteLength,
      sha256: sha256(archive),
      from: day,
      until: 15 * day,
      reason: { en: 'A new season', es: 'Una nueva temporada' },
    });
    let time = 2 * day;
    let answer: () => Response = () => Response.json(file);
    let asked = 0;
    const installDir = path.join(dir, 'extensions');
    const extensionStore = createExtensionStore([installDir]);
    const start = () =>
      createGiftService({
        config: { store: null, gift: 'https://store.example/gift.json', publicKeys },
        extensionStore,
        installDir,
        settings: () => ({ notifyOnUpdates: true }),
        now: () => time,
        fetchImpl: (async (url: URL) => {
          if (url.pathname !== '/gift.json') return new Response(new Uint8Array(archive));
          asked += 1;
          return answer();
        }) as typeof fetch,
      })!;
    let service = start();
    await service.current(true);
    time += 2 * 3_600_000;
    answer = () => {
      throw new Error('offline');
    };
    // The failure counts for the whole hour, also after a restart.
    expect(await code(service.open())).toBe('offline');
    expect(await code(service.open())).toBe('offline');
    service = start();
    expect(await code(service.open())).toBe('offline');
    expect([await service.current(), asked]).toEqual([null, 2]);

    time += 2 * 3_600_000;
    answer = () => Response.json(file);
    expect(await service.current()).toMatchObject({ id: 'example.pack-a' });
    const [turn, free] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const other = replaceFolder(path.join(dir, 'other'), async () => {
      turn.resolve();
      await free.promise;
    });
    await turn.promise;
    const opening = code(service.open());
    while ((await service.state())?.phase !== 'opening') await Bun.sleep(1);
    time += 2 * 3_600_000;
    answer = () => new Response(null, { status: 404 });
    expect(await service.current()).toBeNull();
    free.resolve();
    await other;
    expect(await opening).toBe('missing');
    expect((await extensionStore.list({ refresh: true })).extensions).toEqual([]);
  });
});

describe('store session', () => {
  const secretsIn = (dir: string) =>
    createProviderSecretStore({
      os: null,
      file: createFileSecretBackend(path.join(dir, 's.json')),
    });

  it('renews once for parallel requests, survives a restart and ends when the store says so', async () => {
    const dir = await tempDir();
    let refreshes = 0;
    let open = true;
    const token = (kind: string, n: number) => `${kind}-${n}`.padEnd(43, 'x');
    const origin = serve(async (request) => {
      const { pathname } = new URL(request.url);
      if (pathname === '/v1/devices/refresh') {
        const { refresh } = (await request.json()) as { refresh: string };
        if (!open || refresh !== token('refresh', refreshes))
          return new Response(null, { status: 401 });
        refreshes += 1;
        return Response.json({
          device: 'd1',
          access: token('access', refreshes),
          refresh: token('refresh', refreshes),
          expires_in: 600,
        });
      }
      return request.headers.get('authorization') === `Bearer ${token('access', refreshes)}` && open
        ? Response.json({ connected: true })
        : new Response(null, { status: 401 });
    });
    const client = createStoreClient(origin);
    const first = createStoreSession(client, { secrets: secretsIn(dir) });
    expect(await first.state()).toBe('signed_out');
    await first.connect(
      parseTokens({
        device: 'd1',
        access: 'old'.padEnd(43, 'x'),
        refresh: token('refresh', 0),
        expires_in: 1,
      }),
    );
    expect(await Promise.all([first.json('/me'), first.json('/me'), first.json('/me')])).toEqual([
      { connected: true },
      { connected: true },
      { connected: true },
    ]);
    expect(refreshes).toBe(1);

    const restarted = createStoreSession(client, { secrets: secretsIn(dir) });
    expect(await restarted.state()).toBe('connected');
    expect(await restarted.json('/me')).toEqual({ connected: true });

    const elsewhere = createStoreSession(createStoreClient('http://127.0.0.1:9'), {
      secrets: secretsIn(dir),
    });
    expect(await elsewhere.state()).toBe('signed_out');

    open = false;
    expect(await code(restarted.json('/me'))).toBe('expired');
    expect(await restarted.state()).toBe('expired');
    expect(await createStoreSession(client, { secrets: secretsIn(dir) }).state()).toBe('expired');
    expect(await readFile(path.join(dir, 's.json'), 'utf8')).not.toContain('refresh-');
  });

  it('never carries a request into another connection, nor sends a code twice', async () => {
    const seen: string[] = [];
    let answer = Promise.withResolvers<void>();
    const client = createStoreClient('https://store.example', (async (url: URL, init) => {
      const { pathname } = url;
      if (pathname === '/v1/session') return Response.json({});
      seen.push(`${pathname} ${new Headers(init?.headers).get('authorization')?.slice(7, 10)}`);
      await answer.promise;
      return new Response(null, { status: 401 });
    }) as typeof fetch);
    const session = createStoreSession(client, { secrets: secretsIn(await tempDir()) });
    const tokens = (name: string) =>
      parseTokens({
        device: name,
        access: name.padEnd(43, 'a'),
        refresh: name.padEnd(43, 'r'),
        expires_in: 600,
      });
    await session.connect(tokens('one'));
    const pending = code(session.json('/codes/redeem', { method: 'POST', body: { code: 'Ab' } }));
    while (seen.length === 0) await Bun.sleep(1);
    await session.disconnect();
    await session.connect(tokens('two'));
    answer.resolve();
    expect(await pending).toBe('signed_out');
    expect(await session.state()).toBe('connected');
    answer = Promise.withResolvers<void>();
    answer.resolve();
    expect(
      await code(
        session.json('/codes/redeem', { method: 'POST', body: { code: 'Ab' }, once: true }),
      ),
    ).toBe('changed');
    expect(seen).toEqual(['/v1/codes/redeem one', '/v1/codes/redeem two']);
  });

  it('keeps the earlier account out while another one signs in', async () => {
    const token = (name: string) => ({
      device: name,
      access: name.padEnd(43, 'a'),
      refresh: name.padEnd(43, 'r'),
      expires_in: 600,
    });
    const renewal = Promise.withResolvers<void>();
    const returned: string[] = [];
    let renewals = 0;
    const client = createStoreClient('https://store.example', (async (url: URL, init) => {
      const access = new Headers(init?.headers).get('authorization')?.slice(7, 10);
      if (url.pathname === '/v1/session') returned.push(access!);
      if (url.pathname !== '/v1/devices/refresh') return Response.json({ access });
      renewals += 1;
      await renewal.promise;
      return Response.json({ ...token('one'), access: 'new'.padEnd(43, 'a') });
    }) as typeof fetch);
    const dir = await tempDir();
    const backend = createFileSecretBackend(path.join(dir, 's.json'));
    let markFails = false;
    const file = {
      ...backend,
      pending: (name: string) => {
        const mark = backend.pending!(name);
        const set = () => {
          if (markFails) throw new Error('fixture');
          mark.set();
        };
        return { ...mark, set };
      },
    };
    const secretsNow = () => createProviderSecretStore({ os: null, file });
    const secrets = secretsNow();
    const session = createStoreSession(client, { secrets });
    await session.connect(parseTokens({ ...token('one'), expires_in: 1 }));
    const renewing = code(session.json('/me'));
    while (renewals === 0) await Bun.sleep(1);

    const [writing, written] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const save = secrets.save.bind(secrets);
    secrets.save = async (...args) => {
      writing.resolve();
      await written.promise;
      return save(...args);
    };
    const connecting = session.connect(parseTokens(token('two')));
    await writing.promise;
    const reading = session.json('/me');
    renewal.resolve();
    expect(await renewing).toBe('signed_out');
    written.resolve();
    await connecting;
    expect(await reading).toEqual({ access: 'two' });
    expect([renewals, session.device(), returned]).toEqual([1, 'two', ['new']]);
    expect(secrets.read('cozy-store', 'session')?.value).toContain('"two"');

    // The system may keep a sign-in whose check fails. The earlier one comes back only after its own
    // check, also for the next start; without it, both are signed out, even when the system refuses
    // to clear the entry. Without the mark for that, Studio does not touch the entry at all.
    const working = { ...file };
    const fail = () => Promise.reject(new Error('fixture'));
    for (const [reason, state, device, faults] of [
      ['failed', 'connected', 'two', {}],
      ['credentials', 'connected', 'two', {}],
      ['credentials', 'signed_out', null, { set: fail }],
      ['credentials', 'signed_out', null, { set: fail, delete: fail }],
    ] as const) {
      // Also after a mark that stayed, a new sign-in works and lasts.
      await session.connect(parseTokens(token('two')));
      expect(await createStoreSession(client, { secrets: secretsNow() }).state()).toBe('connected');
      markFails = reason === 'failed';
      file.get = () => {
        Object.assign(file, working, faults);
        return fail();
      };
      expect(await code(session.connect(parseTokens(token('six'))))).toBe(reason);
      Object.assign(file, working);
      markFails = false;
      for (const each of [session, createStoreSession(client, { secrets: secretsNow() })])
        expect([await each.state(), each.device()]).toEqual([state, device]);
    }
    expect(returned).toEqual(['new', 'six', 'six', 'six', 'six']);

    // The next start says that the sign-in did not finish, until a new one works.
    const page = () => {
      const installDir = path.join(dir, 'extensions');
      const extensionStore = createExtensionStore([installDir]);
      const config = { store: client.origin, gift: null, publicKeys };
      return createStoreService({ config, extensionStore, installDir, secrets: secretsNow() })!;
    };
    const signIn = { account: 'signed_out', connecting: null, connectError: 'expired' };
    expect(await page().state()).toMatchObject(signIn);
    await session.connect(parseTokens(token('two')));
    expect(await page().state()).toMatchObject({ account: 'connected', connectError: null });
  });

  it('never leaves the store address', async () => {
    const seen: string[] = [];
    const other = serve((request) => {
      seen.push(request.url);
      return Response.json({});
    });
    const client = createStoreClient(serve(() => Response.redirect(`${other}/v1/me`)));
    expect(await code(client.json('/me', { access: 'secret' }))).toBe('offline');
    expect(await code(client.json('/../../me'))).toBe('invalid');
    expect(seen).toEqual([]);

    let online = true;
    const shop = serve((req) =>
      req.method === 'HEAD'
        ? new Response(null, { status: online ? 200 : 503 })
        : Response.json({
            device: 'fixture',
            access: 'a'.repeat(43),
            refresh: 'b'.repeat(43),
            expires_in: 600,
          }),
    );
    let allow = true;
    const connector = createStoreConnector(createStoreClient(shop), async () => {
      if (!allow) throw new StoreError('denied', 'Refused.');
    });
    cleanups.push(() => connector.cancel());
    for (const result of ['done', 'failed', 'offline']) {
      allow = result === 'done';
      online = result !== 'offline';
      const link = new URL((await connector.start('en')).url);
      expect(link.search).toBe('');
      const fields = new URLSearchParams(link.hash.slice(1));
      const callback = new URL(fields.get('redirect')!);
      callback.search = new URLSearchParams({
        state: fields.get('state')!,
        code: 'c'.repeat(43),
        next: other,
      }).toString();
      const reply = await fetch(callback, { redirect: 'manual' });
      if (online) {
        expect(reply.status).toBe(303);
        expect(reply.headers.get('location')).toBe(shop + '/connect#' + result);
      } else {
        expect(reply.headers.has('location')).toBe(false);
        expect(await reply.text()).toContain('Cozy Studio did not connect');
      }
    }
    expect(seen).toEqual([]);
  });

  it('has no routes without a store, and lets only the Studio page act on the account', async () => {
    const none = createStoreRoutes(null);
    expect(await (await none.request('/')).json()).toEqual({ store: null });
    expect((await none.request('/packs')).status).toBe(404);
    expect(createStoreAgentDoor({ store: null, gift: null })).toBeNull();

    const dir = await tempDir();
    const calls: string[] = [];
    const store = serve((request) => {
      calls.push(new URL(request.url).pathname);
      return Response.json({}, { status: 500 });
    });
    const installDir = path.join(dir, 'extensions');
    const service = createStoreService({
      config: { store, gift: null, publicKeys },
      extensionStore: createExtensionStore([installDir]),
      installDir,
    });
    const routes = createStoreRoutes(service);
    for (const [method, route] of [
      ['POST', '/connect'],
      ['POST', '/packs/g1/install'],
      ['POST', '/codes/redeem'],
      ['POST', '/gifts/o1/accept'],
      ['DELETE', '/devices/d1'],
      ['DELETE', '/session'],
    ])
      expect((await routes.request(`http://127.0.0.1${route}`, { method })).status).toBe(403);
    const signedOut = await routes.request('/packs');
    expect([signedOut.status, await signedOut.json()]).toMatchObject([401, { code: 'signed_out' }]);
    const agents = createStoreAgentDoor({ store: service, gift: null })!;
    expect(await agents.sources()).toMatchObject([
      {
        id: 'store',
        extensions: [],
        error: expect.stringContaining('Only the person can sign in'),
      },
    ]);
    expect(await code(agents.install('store', 'example.pack-a'))).toBe('signed_out');
    expect(calls).toEqual([]);

    // Reading and acting take one decision about the origin.
    const page = 'http://127.0.0.1:17223';
    const [ui, proxy] = ['http://127.0.0.1:40611', 'https://proxy.example'];
    cleanups.push(() => {
      delete process.env.STUDIO_UI_ORIGIN;
      delete process.env.STUDIO_ALLOWED_ORIGINS;
    });
    const statuses = async (origin: string) => {
      const headers = { Origin: origin, 'X-Requested-With': 'CozyStudio' };
      const act = { method: 'DELETE', headers };
      return [
        (await routes.request(page, { headers })).status,
        (await routes.request(`${page}/connect`, act)).status,
      ];
    };
    expect(await statuses(page)).toEqual([200, 204]);
    expect(await statuses(ui)).toEqual([403, 403]);
    process.env.STUDIO_ALLOWED_ORIGINS = proxy;
    expect(await statuses(proxy)).toEqual([403, 403]);
    delete process.env.STUDIO_ALLOWED_ORIGINS;
    for (const origin of [ui, proxy]) {
      process.env.STUDIO_UI_ORIGIN = origin;
      expect(await statuses(origin)).toEqual([200, 204]);
    }
  });
});
