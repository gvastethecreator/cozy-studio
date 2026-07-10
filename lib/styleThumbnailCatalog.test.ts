import { describe, expect, it } from 'vitest';

import { loadStyleThumbnailPack } from './styleThumbnailCatalog';

describe('styleThumbnailCatalog', () => {
  it('loads default-image fallbacks into the owning pack projection', async () => {
    const pack05 = await loadStyleThumbnailPack('fixture_pack');
    const pack13 = await loadStyleThumbnailPack('fixture_pack');

    expect(pack05['SPXE-001']).toBeTruthy();
    expect(pack05['SPXE-013']).toBeTruthy();
    expect(pack13['SPXM-026']).toBeTruthy();
  });
});
