import { describe, expect, it } from 'vitest';

import {
  getStyleThumbnail,
  loadStyleThumbnailPack,
  resolveStyleDefaultImageVariantThumbnails,
  subscribeStyleThumbnailCatalog,
} from './styleThumbnailCatalog';

describe('styleThumbnailCatalog', () => {
  it('loads default-image fallbacks into the owning pack projection', async () => {
    const pack05 = await loadStyleThumbnailPack('fixture_pack');
    const pack13 = await loadStyleThumbnailPack('fixture_pack');
    const pack16 = await loadStyleThumbnailPack('fixture_pack');
    const pack17 = await loadStyleThumbnailPack('fixture_pack');

    expect(pack05['SPXE-034']).toBeTruthy();
    expect(pack05['SPXE-001']).toBeUndefined();
    expect(pack13['SPXM-001']).toBeTruthy();
    expect(pack13['SPXE-013']).toBeTruthy();
    expect(pack13['SPXM-026']).toBeUndefined();
    expect(pack16['SPXE-001']).toBeTruthy();
    expect(pack16['SPXM-026']).toBeTruthy();
    expect(pack16['fixture_pack_a']).toBeTruthy();
    expect(pack17['SPXQ-078-01']).toBeTruthy();
    expect(getStyleThumbnail('SPXE-001')).toBe(pack16['SPXE-001']);
  });

  it('notifies subscribers after a pack load', async () => {
    let notified = 0;
    const unsubscribe = subscribeStyleThumbnailCatalog(() => {
      notified += 1;
    });

    await loadStyleThumbnailPack('fixture_pack');
    unsubscribe();

    expect(notified).toBeGreaterThan(0);
    expect(getStyleThumbnail('SPXE-001')).toBeTruthy();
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
