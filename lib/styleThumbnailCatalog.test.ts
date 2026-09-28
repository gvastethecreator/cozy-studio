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

const pack16: ExtensionManifest = {
  schemaVersion: 1,
  id: 'example.pack-xx',
  kind: 'style-pack',
  version: '1.0.0',
  studio: '>=0.1.0',
  title: 'Anime Eras',
  files: {
    pack: 'pack.json',
    runtime: 'runtime.json',
    search: 'search.json',
    thumbnails: 'thumbnails.json',
  },
  stylePack: { id: 'fixture_pack', name: 'Anime Eras', description: 'Anime.', presetCount: 2 },
  assets: [],
};

afterEach(() => vi.unstubAllGlobals());

describe('styleThumbnailCatalog', () => {
  it('loads an installed pack once and serves its thumbnails from the extension', async () => {
    registerInstalledStylePacks([pack16]);
    const fetchMock = vi.fn(async (_input: string, _init?: RequestInit) =>
      Response.json({
        'SPXE-001': 'thumbnails/SPXE-001.webp',
        fixture_pack_a: 'thumbnails/fixture_pack_a.webp',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    let notified = 0;
    const unsubscribe = subscribeStyleThumbnailCatalog(() => {
      notified += 1;
    });

    const [first, second] = await Promise.all([
      loadStyleThumbnailPack('fixture_pack'),
      loadStyleThumbnailPack('fixture_pack'),
    ]);
    unsubscribe();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toContain(
      '/api/extensions/example.pack-xx/files/thumbnails.json',
    );
    expect(first).toBe(second);
    expect(getStyleThumbnail('SPXE-001')).toMatch(
      /\/api\/extensions\/example\.pack-a\/files\/thumbnails\/SPXE-001\.webp$/,
    );
    expect(getStyleCategoryImage('fixture_pack_a')).toBeTruthy();
    expect(notified).toBe(1);
  });

  it('maps card thumbnails to full cards only when the cards layer is installed', async () => {
    const pack17 = {
      ...pack16,
      id: 'example.pack-xx',
      stylePack: { ...pack16.stylePack, id: 'fixture_pack' },
    };
    registerInstalledStylePacks([pack17], { 'example.pack-xx': ['cards'] });
    vi.stubGlobal('fetch', async () =>
      Response.json({
        'SPXQ-001': 'thumbnails/SPXQ-001.webp',
        fixture_pack_a: 'thumbnails/fixture_pack_a.webp',
      }),
    );

    await loadStyleThumbnailPack('fixture_pack');

    expect(resolveStyleFullCardUrl(getStyleThumbnail('SPXQ-001')!)).toMatch(
      /\/api\/extensions\/example\.pack-a\/files\/cards\/SPXQ-001\.webp$/,
    );
    expect(resolveStyleFullCardUrl(getStyleCategoryImage('fixture_pack_a')!)).toBeNull();
    expect(resolveStyleFullCardUrl(getStyleThumbnail('SPXE-001') ?? '')).toBeNull();
  });

  it('returns nothing for a pack that is not installed', async () => {
    registerInstalledStylePacks([]);
    await expect(loadStyleThumbnailPack('fixture_pack')).resolves.toEqual({});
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
