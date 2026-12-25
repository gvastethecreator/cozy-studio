import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  getStyleCategoryImage,
  getStyleThumbnail,
  loadStyleThumbnailPack,
  resolveStyleDefaultImageVariantThumbnails,
  resolveStyleFullCardUrl,
  subscribeStyleThumbnailCatalog,
} from './styleThumbnailCatalog';
import { registerInstalledStylePacks } from './installedStylePacks';
import type { ExtensionManifest } from '../packages/shared/src/extensions';

const fixturePackA: ExtensionManifest = {
  schemaVersion: 1,
  id: 'example.pack-p',
  kind: 'style-pack',
  version: '1.0.0',
  studio: '>=0.1.0',
  title: 'Fixture Pack P',
  files: {
    pack: 'pack.json',
    runtime: 'runtime.json',
    search: 'search.json',
    thumbnails: 'thumbnails.json',
  },
  stylePack: { id: 'fixture_p', name: 'Fixture Pack P', description: 'Fixture.', presetCount: 2 },
  assets: [],
};

afterEach(() => vi.unstubAllGlobals());

describe('styleThumbnailCatalog', () => {
  it('loads an installed pack once and serves its thumbnails from the extension', async () => {
    registerInstalledStylePacks([fixturePackA]);
    const fetchMock = vi.fn(async (_input: string, _init?: RequestInit) =>
      Response.json({
        'FIX-001': 'thumbnails/FIX-001.webp',
        fixture_p__retro_category: 'thumbnails/fixture_p__retro_category.webp',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    let notified = 0;
    const unsubscribe = subscribeStyleThumbnailCatalog(() => {
      notified += 1;
    });

    const [first, second] = await Promise.all([
      loadStyleThumbnailPack('fixture_p'),
      loadStyleThumbnailPack('fixture_p'),
    ]);
    unsubscribe();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toContain(
      '/api/extensions/example.pack-p/files/thumbnails.json?v=1.0.0',
    );
    expect(first).toBe(second);
    expect(getStyleThumbnail('FIX-001')).toMatch(
      /\/api\/extensions\/example\.pack-p\/files\/thumbnails\/FIX-001\.webp\?v=1\.0\.0$/,
    );
    expect(getStyleCategoryImage('fixture_p__retro_category')).toBeTruthy();
    expect(notified).toBe(1);

    // An update changes every address, so the browser never shows the files it kept of the old one.
    registerInstalledStylePacks([{ ...fixturePackA, version: '1.1.0' }]);
    await loadStyleThumbnailPack('fixture_p');
    expect(fetchMock.mock.lastCall?.[0]).toContain('/files/thumbnails.json?v=1.1.0');
    expect(getStyleThumbnail('FIX-001')).toMatch(/FIX-001\.webp\?v=1\.1\.0$/);
  });

  it('maps card thumbnails to full cards only when the cards layer is installed', async () => {
    const fixturePackB = {
      ...fixturePackA,
      id: 'example.pack-q',
      stylePack: { ...fixturePackA.stylePack, id: 'fixture_q' },
    };
    registerInstalledStylePacks([fixturePackB], { 'example.pack-q': ['cards'] });
    vi.stubGlobal('fetch', async () =>
      Response.json({
        'FIX-002': 'thumbnails/FIX-002.webp',
        fixture_q__dark: 'thumbnails/fixture_q__dark.webp',
      }),
    );

    await loadStyleThumbnailPack('fixture_q');

    expect(resolveStyleFullCardUrl(getStyleThumbnail('FIX-002')!)).toMatch(
      /\/api\/extensions\/example\.pack-q\/files\/cards\/FIX-002\.webp\?v=1\.0\.0$/,
    );
    expect(resolveStyleFullCardUrl(getStyleCategoryImage('fixture_q__dark')!)).toBeNull();
    expect(resolveStyleFullCardUrl(getStyleThumbnail('FIX-001') ?? '')).toBeNull();
  });

  it('returns nothing for a pack that is not installed', async () => {
    registerInstalledStylePacks([]);
    await expect(loadStyleThumbnailPack('fixture_az')).resolves.toEqual({});
  });

  it('places the previous default after the other image variants', () => {
    const catalog: Record<string, string> = {
      'SPZB-001-01': '/thumbs/SPZB-001-01.webp',
      'SPZB-001-03': '/thumbs/SPZB-001-03.webp',
      'SPZB-001-grok': '/thumbs/SPZB-001-grok.webp',
      'SPZB-001-previous': '/thumbs/SPZB-001-previous.webp',
    };

    expect(resolveStyleDefaultImageVariantThumbnails('SPZB-001', (key) => catalog[key])).toEqual([
      { src: '/thumbs/SPZB-001-01.webp', label: 'Variant 1' },
      { src: '/thumbs/SPZB-001-03.webp', label: 'Variant 3' },
      { src: '/thumbs/SPZB-001-grok.webp', label: 'Grok' },
      { src: '/thumbs/SPZB-001-previous.webp', label: 'Previous GPT Image' },
    ]);
  });
});
