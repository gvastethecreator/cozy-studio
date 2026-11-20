import { describe, expect, it } from 'vitest';
import { resolveStylePresetCardImages, resolveStylePreviewImage } from './stylePresetVisuals';
import { DEFAULT_GENERATION_CONFIG } from '../constants';

describe('stylePresetVisuals', () => {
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
      }),
    ).toEqual([
      { kind: 'default', src: '/defaults/SPXC-001.webp', label: 'Card' },
      { kind: 'variant', src: '/defaults/variants/SPXC-001-01.webp', label: 'Variant 1' },
      { kind: 'variant', src: '/defaults/providers/grok/SPXC-001.webp', label: 'Grok' },
    ]);
  });

  it('uses preview only when no generated or default image exists', () => {
    expect(
      resolveStylePresetCardImages({
        resultImages: [],
        previewImage: '/preview/category.webp',
      }),
    ).toEqual([{ kind: 'preview', src: '/preview/category.webp', label: 'Preview' }]);
  });
});
