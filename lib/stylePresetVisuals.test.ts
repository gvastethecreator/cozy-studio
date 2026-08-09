import { describe, expect, it } from 'vite-plus/test';
import {
  buildPackFallbackCatalog,
  packIdFromPresetId,
  resolveStylePresetCardImages,
  resolveStyleCatalogResultImage,
  resolveStylePreviewImage,
} from './stylePresetVisuals';
import { DEFAULT_GENERATION_CONFIG } from '../constants';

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

  it('builds card carousel images from generated results plus default card', () => {
    expect(
      resolveStylePresetCardImages({
        resultImages: [
          {
            id: 'generated-1',
            src: '/outputs/full.webp',
            thumbnail: '/outputs/thumb.webp',
            batchId: 'batch-1',
            createdAt: 1,
            config: DEFAULT_GENERATION_CONFIG,
          },
        ],
        defaultImage: '/defaults/SPXC-001.webp',
        defaultImageStale: false,
      }),
    ).toEqual([
      { kind: 'result', src: '/outputs/thumb.webp', label: 'Generated' },
      { kind: 'default', src: '/defaults/SPXC-001.webp', label: 'Card' },
    ]);
  });

  it('adds default-card variants after the primary default card', () => {
    expect(
      resolveStylePresetCardImages({
        resultImages: [],
        defaultImage: '/defaults/SPXC-001.webp',
        defaultImageVariants: [
          { src: '/defaults/variants/SPXC-001-01.webp', label: 'Variant 1' },
          { src: '/defaults/providers/grok/SPXC-001.webp', label: 'Grok' },
        ],
        defaultImageStale: false,
      }),
    ).toEqual([
      { kind: 'default', src: '/defaults/SPXC-001.webp', label: 'Card' },
      { kind: 'variant', src: '/defaults/variants/SPXC-001-01.webp', label: 'Variant 1' },
      { kind: 'variant', src: '/defaults/providers/grok/SPXC-001.webp', label: 'Grok' },
    ]);
  });

  it('shows variants before a stale primary default card', () => {
    expect(
      resolveStylePresetCardImages({
        resultImages: [],
        defaultImage: '/defaults/SPXC-003.webp',
        defaultImageVariants: [{ src: '/defaults/variants/SPXC-003-01.webp', label: 'Variant 1' }],
        defaultImageStale: true,
      }),
    ).toEqual([
      { kind: 'variant', src: '/defaults/variants/SPXC-003-01.webp', label: 'Variant 1' },
      { kind: 'stale-default', src: '/defaults/SPXC-003.webp', label: 'Stale' },
    ]);
  });

  it('uses preview only when no generated or default image exists', () => {
    expect(
      resolveStylePresetCardImages({
        resultImages: [],
        defaultImageStale: false,
        previewImage: '/preview/category.webp',
      }),
    ).toEqual([{ kind: 'preview', src: '/preview/category.webp', label: 'Preview' }]);
  });
});
