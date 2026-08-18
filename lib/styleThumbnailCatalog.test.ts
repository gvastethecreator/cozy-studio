import { describe, expect, it } from 'vitest';

import {
  loadStyleThumbnailPack,
  resolveStyleDefaultImageVariantThumbnails,
  STYLE_CARD_THUMBNAILS,
} from './styleThumbnailCatalog';

describe('styleThumbnailCatalog', () => {
  it('loads default-image fallbacks into the owning pack projection', async () => {
    const pack05 = await loadStyleThumbnailPack('fixture_pack');
    const pack13 = await loadStyleThumbnailPack('fixture_pack');
    const pack16 = await loadStyleThumbnailPack('fixture_pack');

    expect(pack05['SPXE-034']).toBeTruthy();
    expect(pack05['SPXE-001']).toBeUndefined();
    expect(pack13['SPXM-001']).toBeTruthy();
    expect(pack13['SPXE-013']).toBeTruthy();
    expect(pack13['SPXM-026']).toBeUndefined();
    expect(pack16['SPXE-001']).toBeTruthy();
    expect(pack16['SPXM-026']).toBeTruthy();
    expect(pack16['fixture_pack_a']).toBeTruthy();
  });

  it('appends a labeled Grok provider variant without occupying a numeric slot', () => {
    STYLE_CARD_THUMBNAILS['SPZB-001-01'] = '/thumbs/SPZB-001-01.webp';
    STYLE_CARD_THUMBNAILS['SPZB-001-grok'] = '/thumbs/SPZB-001-grok.webp';

    expect(resolveStyleDefaultImageVariantThumbnails('SPZB-001')).toEqual([
      { src: '/thumbs/SPZB-001-01.webp', label: 'Variant 1' },
      { src: '/thumbs/SPZB-001-grok.webp', label: 'Grok' },
    ]);

    delete STYLE_CARD_THUMBNAILS['SPZB-001-01'];
    delete STYLE_CARD_THUMBNAILS['SPZB-001-grok'];
  });
});
