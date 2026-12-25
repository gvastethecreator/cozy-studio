import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import { embedMetadata } from './metadataEmbedder';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createExtensionRoutes } from './extensionRoutes';
import type { ExtensionCompatibilityIssue } from './extensionInstaller';
import { createExtensionHubStore } from './extensionHubStore';
import {
  ExtensionSourceError,
  OFFICIAL_CODE_EXTENSIONS,
  type ExtensionSourceClient,
} from './extensionSources';
import { createExtensionStore } from './extensionStore';
import { markNewWorkflowInstallation } from './workflowOffers';
import { REMOVED_WORKFLOWS_KEY } from './removedWorkflows';
import { serverText } from '../../../packages/shared/src/serverMessages';
import workflowFixture from '../test-fixtures/extensions/example.fixture-workflow/extension.json';
import type { ExtensionReleaseEntry } from '../../../packages/shared/src/extensions';

const manifest = {
  schemaVersion: 1,
  id: 'example.pack-n',
  kind: 'style-pack',
  version: '1.0.0',
  studio: '>=0.1.0',
  title: 'Fixture Pack Alpha',
  files: {
    pack: 'pack.json',
    runtime: 'runtime.json',
    search: 'search.json',
    thumbnails: 'thumbnails.json',
  },
  stylePack: {
    id: 'fixture_n',
    name: 'Fixture Pack Alpha',
    description: 'Myths.',
    presetCount: 197,
  },
  assets: [],
};

let source = '';

const previewJson = {
  schemaVersion: 1,
  title: 'Fixture Pack Alpha',
  description: 'Myths.',
  presetCount: 197,
  categories: [{ name: 'Sample Heroes', presetCount: 22 }],
  cover: 'thumbnails/SPXN-142.webp',
  samples: [{ presetId: 'SPXN-142', name: 'Hydra', image: 'thumbnails/SPXN-142.webp' }],
};
afterEach(() => rm(source, { recursive: true, force: true }));

async function createRoutes() {
  source = await mkdtemp(path.join(tmpdir(), 'cozy-extensions-'));
  await mkdir(path.join(source, 'example.pack-n'));
  await writeFile(path.join(source, 'example.pack-n', 'extension.json'), JSON.stringify(manifest));
  await writeFile(path.join(source, 'example.pack-n', 'pack.json'), '{"packManifest":{}}');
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
    expect(body.extensions.map((item: { id: string }) => item.id)).toEqual(['example.pack-n']);
    expect(body.invalid).toEqual([
      expect.objectContaining({ folder: 'broken', issues: expect.any(Array) }),
    ]);
  });

  it('serves files inside an extension and refuses paths outside it', async () => {
    const routes = await createRoutes();
    const pack = await routes.request('/example.pack-n/files/pack.json');
    expect(pack.status).toBe(200);
    expect(await pack.json()).toEqual({ packManifest: {} });
    expect((await routes.request('/example.pack-n/files/..%2Fsecret.json')).status).toBe(404);
    expect((await routes.request('/example.pack-n/files/extension.exe')).status).toBe(400);
    expect((await routes.request('/cozy.missing/files/pack.json')).status).toBe(404);
    const original = path.join(source, 'example.pack-n', 'example.webp');
    await sharp({ create: { width: 4, height: 3, channels: 4, background: '#818cf8' } })
      .webp()
      .toFile(original);
    await embedMetadata(original, {
      prompt: 'Original example prompt',
      model: 'test',
      generatedAt: '2026-10-15',
      studioVersion: 'test',
    });
    const metadata = await routes.request('/example.pack-n/files/example.webp?metadata=true');
    expect(await metadata.json()).toMatchObject({
      metadata: { prompt: 'Original example prompt', model: 'test' },
    });
    expect(
      (await routes.request('/example.pack-n/files/..%2Fsecret.json?metadata=true')).status,
    ).toBe(404);
  });
});

describe('remote extension install', () => {
  it('offers verified workflows off once, never from a local ZIP or the default style pack route', async () => {
    source = await mkdtemp(path.join(tmpdir(), 'workflow-offer-'));
    const store = createExtensionStore([source]);
    const id = `${OFFICIAL_CODE_EXTENSIONS.publisher}.fixture-workflow`;
    const repo = OFFICIAL_CODE_EXTENSIONS.sources[0];
    const workflow = { ...workflowFixture.code.contributes.workflows[0], recipeId: 'poster' };
    const fixture = {
      ...workflowFixture,
      id,
      code: { ...workflowFixture.code, contributes: { workflows: [workflow] } },
    };
    const digest = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
    const zip = new JSZip();
    const files = {
      'extension.json': JSON.stringify(fixture),
      'server/index.js': 'export default () => ({})',
      'schemas/poster.params.json': '{"type":"object"}',
    };
    for (const [name, text] of Object.entries(files)) zip.file(name, text);
    zip.file(
      'sha256sums.json',
      JSON.stringify({
        schemaVersion: 1,
        files: Object.fromEntries(
          Object.entries(files).map(([name, text]) => [name, digest(text)]),
        ),
      }),
    );
    const archive = await zip.generateAsync({ type: 'uint8array' });
    const entry: ExtensionReleaseEntry = {
      id,
      version: fixture.version,
      title: fixture.title,
      tag: 'fixture',
      archive: 'fixture.zip',
      sha256: digest(archive),
      bytes: archive.length,
      kind: 'code',
      default: true,
      workflowOffer: { recipeIds: ['poster'], permissions: ['workflows.contribute'] },
    };
    const afterInstall = vi.fn(async () => undefined);
    const settings = new Map([
      [
        REMOVED_WORKFLOWS_KEY,
        JSON.stringify({ pendingRecipeIds: ['poster', 'sketch'], reviewed: false }),
      ],
    ]);
    const isCompatible = vi.fn<() => ExtensionCompatibilityIssue | null>(() => null);
    const downloadAsset = vi.fn(async () => archive);
    const manual = {
      ...entry,
      id: `${OFFICIAL_CODE_EXTENSIONS.publisher}.optional`,
      default: false,
    };
    const retired = {
      ...manual,
      id: `${OFFICIAL_CODE_EXTENSIONS.publisher}.retired`,
      unlisted: true,
    };
    const fetchIndex = vi.fn(async () => ({
      schemaVersion: 1 as const,
      extensions: [entry, manual, retired],
    }));
    const routes = (officialGitHub = true) =>
      createExtensionRoutes({
        store,
        offerDefaultWorkflows: true,
        settingsStorage: {
          getSetting: (key) => settings.get(key) ?? null,
          setSetting: (key, value) => settings.set(key, value),
        },
        defaultPackId: id,
        remote: {
          installDir: source,
          sources: [{ id: repo, repo }],
          client: { tokenConfigured: false, officialGitHub, fetchIndex, downloadAsset },
        },
        code: { isCompatible, afterInstall },
      });
    const state = async (app: ReturnType<typeof routes>) =>
      (await (await app.request('/default-workflows')).json()).state;
    const existing = routes();
    const post = (action: string, body: unknown) =>
      existing.request(`/default-workflows/${action}`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    expect(await state(existing)).toBe('idle');
    expect(fetchIndex).not.toHaveBeenCalled();
    expect(await (await existing.request('/default-workflows?available=1')).json()).toMatchObject({
      available: [
        { id, default: true },
        { id: manual.id, default: false },
      ],
      pendingRecipeIds: ['poster', 'sketch'],
    });
    const reviewed = { id, version: entry.version, sha256: entry.sha256 };
    expect((await post('install', { ...reviewed, version: '0.1.0' })).status).toBe(409);
    expect((await post('install', { ...reviewed, sha256: digest('older') })).status).toBe(409);
    fetchIndex.mockRejectedValueOnce(new Error('Offline'));
    expect((await post('install', reviewed)).status).toBe(422);
    fetchIndex.mockRejectedValueOnce(new Error('Offline'));
    expect(await (await existing.request('/default-workflows?available=1')).json()).toMatchObject({
      state: 'offline',
      available: [],
      pendingRecipeIds: ['poster', 'sketch'],
    });
    expect((await post('review', { action: 'complete', recipeIds: [] })).status).toBe(400);
    expect((await post('review', { action: 'complete', recipeIds: ['poster'] })).status).toBe(204);
    expect(await (await routes().request('/default-workflows')).json()).toMatchObject({
      pendingRecipeIds: ['sketch'],
    });
    expect((await post('review', { action: 'dismiss' })).status).toBe(204);
    expect(JSON.parse(settings.get(REMOVED_WORKFLOWS_KEY)!)).toEqual({
      pendingRecipeIds: [],
      reviewed: true,
    });
    expect(
      (
        await existing.request('/default-workflows/zip', {
          method: 'POST',
          body: Buffer.from(archive),
        })
      ).status,
    ).toBe(422);
    await existing.request('/default-pack', { method: 'POST' });
    await vi.waitFor(async () =>
      expect(await (await existing.request('/default-pack')).json()).toMatchObject({
        state: 'unavailable',
      }),
    );
    markNewWorkflowInstallation(source);
    expect(await state(routes(false))).toBe('idle');
    expect(downloadAsset).not.toHaveBeenCalled();
    fetchIndex.mockRejectedValueOnce(new Error('Offline'));
    const offline = routes();
    await vi.waitFor(async () => expect(await state(offline)).toBe('offline'));
    fetchIndex.mockResolvedValueOnce({ schemaVersion: 1, extensions: [manual] });
    const empty = routes();
    await vi.waitFor(async () => expect(await state(empty)).toBe('failed'));
    expect(downloadAsset).not.toHaveBeenCalled();
    isCompatible.mockReturnValueOnce({
      reason: 'incompatible',
      reasonText: serverText('extension.versionRange'),
    });
    const incompatible = routes();
    await vi.waitFor(async () => expect(await state(incompatible)).toBe('failed'));
    fetchIndex.mockResolvedValueOnce({
      schemaVersion: 1,
      extensions: [entry, { ...manual, default: true }],
    });
    const mismatched = routes();
    await vi.waitFor(async () => expect(await state(mismatched)).toBe('failed'));
    expect((await store.list({ refresh: true })).codeExtensions).toEqual([]);
    expect(afterInstall).not.toHaveBeenCalled();
    const first = routes(),
      second = routes();
    await vi.waitFor(async () =>
      expect([await state(first), await state(second)]).toEqual(
        expect.arrayContaining(['idle', 'ready']),
      ),
    );
    expect(afterInstall).toHaveBeenCalledExactlyOnceWith(
      id,
      { source: repo, archiveSha256: entry.sha256, verifiedWorkflowOffer: true },
      true,
    );
    await rm(path.join(source, id), { recursive: true });
    expect(await state(routes())).toBe('idle');
    expect(afterInstall).toHaveBeenCalledTimes(1);
  });

  async function createRemoteRoutes({
    localPack = true,
    defaultPackId = undefined as string | undefined,
    unlisted = false,
  } = {}) {
    const builtin = await mkdtemp(path.join(tmpdir(), 'cozy-builtin-'));
    const installDir = await mkdtemp(path.join(tmpdir(), 'cozy-installed-'));
    source = builtin;
    if (localPack) {
      await mkdir(path.join(builtin, 'example.pack-n'));
      await writeFile(
        path.join(builtin, 'example.pack-n', 'extension.json'),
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
      id: 'example.pack-n',
      version: '1.1.0',
      title: 'Fixture Pack Alpha',
      tag: 'example.pack-n-v1.1.0',
      archive: 'example.pack-n-1.1.0.zip',
      default: true,
      sha256: createHash('sha256').update(archive).digest('hex'),
      bytes: archive.byteLength,
      layers: [
        {
          name: 'cards' as const,
          archive: 'example.pack-n-1.1.0-cards.zip',
          sha256: createHash('sha256').update(cardsArchive).digest('hex'),
          bytes: cardsArchive.byteLength,
        },
      ],
      preview: {
        archive: 'example.pack-n-1.1.0-preview.zip',
        sha256: createHash('sha256').update(previewArchive).digest('hex'),
        bytes: previewArchive.byteLength,
      },
    };
    const downloadAsset = vi.fn(async (_source: unknown, tag: string, name?: string) => {
      expect(tag).toBe(entry.tag);
      if (name === entry.preview.archive) return previewArchive;
      return name === entry.layers[0]!.archive ? cardsArchive : archive;
    });
    const client: ExtensionSourceClient = {
      tokenConfigured: false,
      fetchIndex: async () => ({
        schemaVersion: 1,
        extensions: unlisted
          ? [
              { ...entry, unlisted },
              { ...entry, id: 'example.pack-retired', unlisted },
            ]
          : [entry],
      }),
      downloadAsset: downloadAsset as ExtensionSourceClient['downloadAsset'],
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
    return { routes, installDir, hub, downloadAsset };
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
        extensions: [{ id: 'example.pack-n' }],
      });

      const install = await routes.request('/install', {
        method: 'POST',
        body: JSON.stringify({ sourceId: 'cozy-hub', id: 'example.pack-n', layers: ['cards'] }),
      });
      expect(install.status).toBe(200);
      // The cards layer holds only main cards; a variant falls back to its thumbnail.
      const variant = await routes.request('/example.pack-n/files/cards/SPXN-142-01.webp');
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
      expect(listed.origins['example.pack-n'].from).toBe('download');

      // A removed default pack stays removed, and no longer reads as just installed.
      await routes.request('/example.pack-n', { method: 'DELETE' });
      expect(await (await routes.request('/default-pack')).json()).toEqual({ state: 'skipped' });
      const again = await routes.request('/default-pack', { method: 'POST' });
      expect(await again.json()).toEqual({ state: 'skipped' });
    } finally {
      await rm(installDir, { recursive: true, force: true });
    }
  });

  it('downloads, verifies and caches a remote preview, then serves its images', async () => {
    const { routes, installDir } = await createRemoteRoutes();
    try {
      const response = await routes.request('/remote-preview?source=cozy-styles&id=example.pack-n');
      const body = await response.json();
      expect(body.preview.samples[0].presetId).toBe('SPXN-142');
      expect(body.imageBase).toBe('/api/extensions/remote-preview-files/example.pack-n@1.1.0/');
      const image = await routes.request(
        '/remote-preview-files/example.pack-n@1.1.0/thumbnails/SPXN-142.webp',
      );
      expect(await image.text()).toBe('thumb');
      expect(
        (await routes.request('/remote-preview-files/example.pack-n@1.1.0/..%2F..%2Fsecret.json'))
          .status,
      ).toBe(400);
    } finally {
      await rm(installDir, { recursive: true, force: true });
      await rm(path.join(path.dirname(installDir), 'previews'), { recursive: true, force: true });
    }
  });

  it('starts one install when two default pack requests race', async () => {
    const { routes, installDir, downloadAsset } = await createRemoteRoutes({ localPack: false });
    try {
      const [first, second] = await Promise.all([
        routes.request('/default-pack', { method: 'POST' }),
        routes.request('/default-pack', { method: 'POST' }),
      ]);
      expect(await first.json()).toEqual({ state: 'installing' });
      expect(await second.json()).toEqual({ state: 'installing' });
      let state = { state: 'installing' };
      for (let attempt = 0; attempt < 50 && state.state === 'installing'; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        state = await (await routes.request('/default-pack')).json();
      }
      expect(state).toEqual({ state: 'installed' });
      const mainArchiveDownloads = downloadAsset.mock.calls.filter(
        (call) => call[2] === 'example.pack-n-1.1.0.zip',
      );
      expect(mainArchiveDownloads).toHaveLength(1);
    } finally {
      await rm(installDir, { recursive: true, force: true });
    }
  });

  it('does not install the default pack when a style pack is present', async () => {
    const { routes, installDir } = await createRemoteRoutes({ defaultPackId: 'example.pack-n' });
    try {
      const response = await routes.request('/default-pack', { method: 'POST' });
      expect(await response.json()).toEqual({ state: 'skipped' });
    } finally {
      await rm(installDir, { recursive: true, force: true });
    }
  });

  it('offers an update over a local pack, installs it and removes it again', async () => {
    const { routes, installDir } = await createRemoteRoutes({ unlisted: true });
    try {
      const before = await (await routes.request('/available')).json();
      // An unlisted release is offered only to someone who has it.
      expect(before.sources[0].extensions.map((item: { id: string }) => item.id)).toEqual([
        'example.pack-n',
      ]);
      expect(before.sources[0].extensions[0]).toMatchObject({
        installedVersion: '1.0.0',
        installedFrom: 'local',
        updateAvailable: true,
      });

      const install = await routes.request('/install', {
        method: 'POST',
        body: JSON.stringify({ sourceId: 'cozy-styles', id: 'example.pack-n', layers: ['cards'] }),
      });
      expect(install.status).toBe(200);
      expect((await install.json()).installedLayers).toEqual(['cards']);
      const card = await routes.request('/example.pack-n/files/cards/SPXN-142.webp');
      expect(await card.text()).toBe('full-card');
      const pack = await routes.request('/example.pack-n/files/pack.json');
      expect(await pack.json()).toEqual({ version: '1.1.0' });
      const after = await (await routes.request('/available')).json();
      expect(after.sources[0].extensions[0]).toMatchObject({
        installedVersion: '1.1.0',
        installedFrom: 'download',
        installedLayers: ['cards'],
        updateAvailable: false,
      });
      const listed = await (await routes.request('/')).json();
      expect(listed.origins['example.pack-n'].from).toBe('download');

      expect((await routes.request('/example.pack-n', { method: 'DELETE' })).status).toBe(204);
      const restored = await (await routes.request('/')).json();
      expect(restored.extensions[0].version).toBe('1.0.0');
      expect(restored.origins['example.pack-n'].from).toBe('local');
      expect((await routes.request('/example.pack-n', { method: 'DELETE' })).status).toBe(409);
    } finally {
      await rm(installDir, { recursive: true, force: true });
    }
  });
});
