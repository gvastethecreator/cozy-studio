import { describe, expect, it } from 'vite-plus/test';
import {
  buildPackFallbackCatalog,
  packIdFromPresetId,
  resolveStyleCatalogResultImage,
  resolveStylePreviewImage,
} from './stylePresetVisuals';

describe('stylePresetVisuals', () => {
  it('derives pack ids from preset ids', () => {
    expect(packIdFromPresetId('SPXL-052')).toBe('fixture_pack');
    expect(packIdFromPresetId('broken')).toBeNull();
  });

  it('chooses the first existing default image as pack fallback', () => {
    expect(
      buildPackFallbackCatalog({
        'SPXL-053': '/defaults/SPXL-053.webp',
        'SPXL-001': '/defaults/SPXL-001.webp',
        'SPXF-119': '/defaults/SPXF-119.webp',
      }),
    ).toEqual({
      fixture_pack: '/defaults/SPXF-119.webp',
      fixture_pack: '/defaults/SPXL-001.webp',
    });
  });

  it('uses exact preset asset before pack fallback in catalog results', () => {
    expect(
      resolveStyleCatalogResultImage({
        presetId: 'SPXL-001',
        packId: 'fixture_pack',
        defaultImages: {
          'SPXL-001': '/defaults/SPXL-001.webp',
        },
        packFallbackImages: {
          fixture_pack: '/defaults/SPXL-010.webp',
        },
      }),
    ).toBe('/defaults/SPXL-001.webp');

    expect(
      resolveStyleCatalogResultImage({
        presetId: 'SPXL-999',
        packId: 'fixture_pack',
        defaultImages: {},
        packFallbackImages: {
          fixture_pack: '/defaults/SPXL-010.webp',
        },
      }),
    ).toBe('/defaults/SPXL-010.webp');
  });

  it('resolves preview image by category first, then preview, then pack fallback', () => {
    expect(
      resolveStylePreviewImage({
        categoryImage: '/category/exact.webp',
        categoryPreviewImage: '/preview/category.webp',
        packFallbackImage: '/defaults/SPXL-010.webp',
      }),
    ).toBe('/category/exact.webp');

    expect(
      resolveStylePreviewImage({
        categoryPreviewImage: '/preview/category.webp',
        packFallbackImage: '/defaults/SPXL-010.webp',
      }),
    ).toBe('/preview/category.webp');

    expect(
      resolveStylePreviewImage({
        packFallbackImage: '/defaults/SPXL-010.webp',
      }),
    ).toBe('/defaults/SPXL-010.webp');
  });
});
