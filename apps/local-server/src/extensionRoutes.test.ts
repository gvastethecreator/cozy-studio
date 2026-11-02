import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import { embedMetadata } from './metadataEmbedder';
import { afterEach, describe, expect, it } from 'vitest';
import { createExtensionRoutes } from './extensionRoutes';
import { createExtensionHubStore } from './extensionHubStore';
import { ExtensionSourceError, type ExtensionSourceClient } from './extensionSources';
import { createExtensionStore } from './extensionStore';

const manifest = {
  schemaVersion: 1,
  id: 'example.pack-xx',
  kind: 'style-pack',
  version: '1.0.0',
  studio: '>=0.1.0',
  title: 'Catalog Pack',
  files: {
    pack: 'pack.json',
    runtime: 'runtime.json',
    search: 'search.json',
    thumbnails: 'thumbnails.json',
  },
  stylePack: { id: 'fixture_pack', name: 'Catalog Pack', description: 'Myths.', presetCount: 197 },
  assets: [],
};

let source = '';

const previewJson = {
  schemaVersion: 1,
  title: 'Catalog Pack',
  description: 'Myths.',
  presetCount: 197,
  categories: [{ name: 'Sample Heroes', presetCount: 22 }],
  cover: 'thumbnails/SPXN-142.webp',
  samples: [{ presetId: 'SPXN-142', name: 'Hydra', image: 'thumbnails/SPXN-142.webp' }],
};
afterEach(() => rm(source, { recursive: true, force: true }));

async function createRoutes() {
  source = await mkdtemp(path.join(tmpdir(), 'cozy-extensions-'));
  await mkdir(path.join(source, 'example.pack-xx'));
  await writeFile(path.join(source, 'example.pack-xx', 'extension.json'), JSON.stringify(manifest));
  await writeFile(path.join(source, 'example.pack-xx', 'pack.json'), '{"packManifest":{}}');
  await writeFile(path.join(source, 'secret.json'), '{"token":"x"}');
  await mkdir(path.join(source, 'broken'));
  await writeFile(path.join(source, 'broken', 'extension.json'), '{"id":"Broken"}');
  return createExtensionRoutes({ store: createExtensionStore([source]) });
}

describe('extension routes', () => {
  it('lists valid extensions and reports invalid ones without failing', async () => {
    const routes = await createRoutes();
    for (const suffix of ['stage', 'previous']) {
      const folder = path.join(source, `cozy.backup.${suffix}-123`);
      await mkdir(folder);
      await writeFile(
        path.join(folder, 'extension.json'),
        JSON.stringify({ ...manifest, id: 'cozy.backup' }),
      );
    }
    const body = await (await routes.request('/')).json();
    expect(body.extensions.map((item: { id: string }) => item.id)).toEqual(['example.pack-xx']);
    expect(body.invalid).toEqual([
      expect.objectContaining({ folder: 'broken', issues: expect.any(Array) }),
    ]);
  });

  it('serves files inside an extension and refuses paths outside it', async () => {
    const routes = await createRoutes();
    const pack = await routes.request('/example.pack-xx/files/pack.json');
    expect(pack.status).toBe(200);
    expect(await pack.json()).toEqual({ packManifest: {} });
    expect((await routes.request('/example.pack-xx/files/..%2Fsecret.json')).status).toBe(404);
    expect((await routes.request('/example.pack-xx/files/extension.exe')).status).toBe(400);
    expect((await routes.request('/cozy.missing/files/pack.json')).status).toBe(404);
    const original = path.join(source, 'example.pack-xx', 'example.webp');
    await sharp({ create: { width: 4, height: 3, channels: 4, background: '#818cf8' } })
      .webp()
      .toFile(original);
    await embedMetadata(original, {
      prompt: 'Original example prompt',
      model: 'test',
      generatedAt: '2026-10-15',
      studioVersion: 'test',
    });
    const metadata = await routes.request('/example.pack-xx/files/example.webp?metadata=true');
    expect(await metadata.json()).toMatchObject({
      metadata: { prompt: 'Original example prompt', model: 'test' },
    });
    expect(
      (await routes.request('/example.pack-xx/files/..%2Fsecret.json?metadata=true')).status,
    ).toBe(404);
  });
});

describe('remote extension install', () => {
  async function createRemoteRoutes({
    localPack = true,
    defaultPackId = undefined as string | undefined,
  } = {}) {
    const builtin = await mkdtemp(path.join(tmpdir(), 'cozy-builtin-'));
    const installDir = await mkdtemp(path.join(tmpdir(), 'cozy-installed-'));
    source = builtin;
    if (localPack) {
      await mkdir(path.join(builtin, 'example.pack-xx'));
      await writeFile(
        path.join(builtin, 'example.pack-xx', 'extension.json'),
        JSON.stringify(manifest),
      );
    }

    const zip = new JSZip();
    zip.file('extension.json', JSON.stringify({ ...manifest, version: '1.1.0' }));
    zip.file('pack.json', '{"version":"1.1.0"}');
    zip.file('thumbnails/SPXN-142-01.webp', 'variant-thumb');
    const archive = await zip.generateAsync({ type: 'uint8array' });
    const cardsZip = new JSZip();
    cardsZip.file('SPXN-142.webp', 'full-card');
    const cardsArchive = await cardsZip.generateAsync({ type: 'uint8array' });
    const previewZip = new JSZip();
    previewZip.file('preview.json', JSON.stringify(previewJson));
    previewZip.file('thumbnails/SPXN-142.webp', 'thumb');
    const previewArchive = await previewZip.generateAsync({ type: 'uint8array' });
    const entry = {
      id: 'example.pack-xx',
      version: '1.1.0',
      title: 'Catalog Pack',
      tag: 'example.pack-xx-v1.1.0',
      archive: 'example.pack-xx-1.1.0.zip',
      sha256: createHash('sha256').update(archive).digest('hex'),
      bytes: archive.byteLength,
      layers: [
        {
          name: 'cards' as const,
          archive: 'example.pack-xx-1.1.0-cards.zip',
          sha256: createHash('sha256').update(cardsArchive).digest('hex'),
          bytes: cardsArchive.byteLength,
        },
      ],
      preview: {
        archive: 'example.pack-xx-1.1.0-preview.zip',
        sha256: createHash('sha256').update(previewArchive).digest('hex'),
        bytes: previewArchive.byteLength,
      },
    };
    const client: ExtensionSourceClient = {
      tokenConfigured: false,
      fetchIndex: async () => ({ schemaVersion: 1, extensions: [entry] }),
      downloadAsset: async (_source, tag, name) => {
        expect(tag).toBe(entry.tag);
        if (name === entry.preview.archive) return previewArchive;
        return name === entry.layers[0]!.archive ? cardsArchive : archive;
      },
    };
    const store = createExtensionStore([installDir, builtin]);
    const hub = createExtensionHubStore(
      path.join(installDir, '..', `${path.basename(installDir)}-hub.json`),
    );
    const routes = createExtensionRoutes({
      store,
      remote: {
        client,
        sources: [{ id: 'cozy-styles', repo: 'owner/cozy-styles' }],
        installDir,
        hub,
        // The hub answers like the GitHub source, but only for its password.
        createHubClient: ({ password }) => ({
          ...client,
          fetchIndex: async (hubSource) => {
            if (password !== 'right') throw new ExtensionSourceError('HTTP 401', 401);
            return client.fetchIndex(hubSource);
          },
        }),
      },
      defaultPackId,
    });
    return { routes, installDir, hub };
  }

  it('unlocks a private hub with its password, installs from it and forgets it', async () => {
    const { routes, installDir, hub } = await createRemoteRoutes({ localPack: false });
    const unlock = (url: string, password: string) =>
      routes.request('/hub', { method: 'PUT', body: JSON.stringify({ url, password }) });
    try {
      expect(await (await routes.request('/hub')).json()).toEqual({ configured: false, url: null });
      expect((await unlock('http://hub.example.com', 'right')).status).toBe(400);
      expect((await unlock('https://hub.example.com', 'wrong')).status).toBe(401);
      expect(hub.read()).toBeNull();

      const unlocked = await unlock('https://hub.example.com/some/path', 'right');
      expect(await unlocked.json()).toEqual({
        configured: true,
        url: 'https://hub.example.com',
        packs: 1,
      });
      expect(await (await routes.request('/hub')).json()).toEqual({
        configured: true,
        url: 'https://hub.example.com',
      });
      const available = await (await routes.request('/available')).json();
      expect(available.sources[1]).toMatchObject({
        id: 'cozy-hub',
        label: 'Private hub · hub.example.com',
        extensions: [{ id: 'example.pack-xx' }],
      });

      const install = await routes.request('/install', {
        method: 'POST',
        body: JSON.stringify({ sourceId: 'cozy-hub', id: 'example.pack-xx', layers: ['cards'] }),
      });
      expect(install.status).toBe(200);
      // The cards layer holds only main cards; a variant falls back to its thumbnail.
      const variant = await routes.request('/example.pack-xx/files/cards/SPXN-142-01.webp');
      expect(await variant.text()).toBe('variant-thumb');

      expect((await routes.request('/hub', { method: 'DELETE' })).status).toBe(204);
      expect((await (await routes.request('/available')).json()).sources).toHaveLength(1);
    } finally {
      hub.clear();
      await rm(installDir, { recursive: true, force: true });
    }
  });

  it('installs the default pack once when Studio has no style pack', async () => {
    const { routes, installDir } = await createRemoteRoutes({
      localPack: false,
      defaultPackId: 'example.pack-xx',
    });
    try {
      const started = await routes.request('/default-pack', { method: 'POST' });
      expect(await started.json()).toEqual({ state: 'installing' });
      let state = { state: 'installing' };
      for (let attempt = 0; attempt < 50 && state.state === 'installing'; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        state = await (await routes.request('/default-pack')).json();
      }
      expect(state).toEqual({ state: 'installed' });
      const listed = await (await routes.request('/')).json();
      expect(listed.origins['example.pack-xx'].from).toBe('download');

      // A removed default pack stays removed.
      await routes.request('/example.pack-xx', { method: 'DELETE' });
      const again = await routes.request('/default-pack', { method: 'POST' });
      expect(await again.json()).toEqual({ state: 'skipped' });
    } finally {
      await rm(installDir, { recursive: true, force: true });
    }
  });

  it('downloads, verifies and caches a remote preview, then serves its images', async () => {
    const { routes, installDir } = await createRemoteRoutes();
    try {
      const response = await routes.request('/remote-preview?source=cozy-styles&id=example.pack-xx');
      const body = await response.json();
      expect(body.preview.samples[0].presetId).toBe('SPXN-142');
      expect(body.imageBase).toBe('/api/extensions/remote-preview-files/example.pack-xx@1.1.0/');
      const image = await routes.request(
        '/remote-preview-files/example.pack-xx@1.1.0/thumbnails/SPXN-142.webp',
      );
      expect(await image.text()).toBe('thumb');
      expect(
        (await routes.request('/remote-preview-files/example.pack-xx@1.1.0/..%2F..%2Fsecret.json'))
          .status,
      ).toBe(400);
    } finally {
      await rm(installDir, { recursive: true, force: true });
      await rm(path.join(path.dirname(installDir), 'previews'), { recursive: true, force: true });
    }
  });

  it('does not install the default pack when a style pack is present', async () => {
    const { routes, installDir } = await createRemoteRoutes({ defaultPackId: 'example.pack-xx' });
    try {
      const response = await routes.request('/default-pack', { method: 'POST' });
      expect(await response.json()).toEqual({ state: 'skipped' });
    } finally {
      await rm(installDir, { recursive: true, force: true });
    }
  });

  it('offers an update over a local pack, installs it and removes it again', async () => {
    const { routes, installDir } = await createRemoteRoutes();
    try {
      const before = await (await routes.request('/available')).json();
      expect(before.sources[0].extensions[0]).toMatchObject({
        installedVersion: '1.0.0',
        installedFrom: 'local',
        updateAvailable: true,
      });

      const install = await routes.request('/install', {
        method: 'POST',
        body: JSON.stringify({ sourceId: 'cozy-styles', id: 'example.pack-xx', layers: ['cards'] }),
      });
      expect(install.status).toBe(200);
      expect((await install.json()).installedLayers).toEqual(['cards']);
      const card = await routes.request('/example.pack-xx/files/cards/SPXN-142.webp');
      expect(await card.text()).toBe('full-card');
      const pack = await routes.request('/example.pack-xx/files/pack.json');
      expect(await pack.json()).toEqual({ version: '1.1.0' });
      const after = await (await routes.request('/available')).json();
      expect(after.sources[0].extensions[0]).toMatchObject({
        installedVersion: '1.1.0',
        installedFrom: 'download',
        installedLayers: ['cards'],
        updateAvailable: false,
      });
      const listed = await (await routes.request('/')).json();
      expect(listed.origins['example.pack-xx'].from).toBe('download');

      expect((await routes.request('/example.pack-xx', { method: 'DELETE' })).status).toBe(204);
      const restored = await (await routes.request('/')).json();
      expect(restored.extensions[0].version).toBe('1.0.0');
      expect(restored.origins['example.pack-xx'].from).toBe('local');
      expect((await routes.request('/example.pack-xx', { method: 'DELETE' })).status).toBe(409);
    } finally {
      await rm(installDir, { recursive: true, force: true });
    }
  });
});
