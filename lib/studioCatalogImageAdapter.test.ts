import { describe, expect, it } from 'vitest';
import type { CatalogImage } from '../packages/shared/src';
import {
  materializeCatalogEntryImage,
  materializeCatalogEntryImageWithConfig,
  resolveCatalogEntryPreviewUrl,
  resolveCatalogThumbnailSrcSet,
} from './studioCatalogImageAdapter';
import { resolveCatalogEntryBatchId } from './studioCatalogView';

function catalogImage(overrides: Partial<CatalogImage> = {}): CatalogImage {
  const id = overrides.id ?? 'image-1';

  return {
    id,
    libraryId: overrides.libraryId ?? 'library-1',
    filePath: overrides.filePath ?? `C:/library/outputs/${id}.png`,
    thumbnailPath: overrides.thumbnailPath ?? null,
    publicUrl: overrides.publicUrl ?? `/library/outputs/${id}.png`,
    thumbnailUrl: overrides.thumbnailUrl ?? null,
    sourceExists: overrides.sourceExists,
    thumbnailExists: overrides.thumbnailExists,
    prompt: overrides.prompt ?? 'Generate an image',
    negativePrompt: overrides.negativePrompt ?? null,
    aspectRatio: overrides.aspectRatio ?? '2:3',
    imageSize: overrides.imageSize ?? '1024x1536',
    width: overrides.width ?? null,
    height: overrides.height ?? null,
    mimeType: overrides.mimeType ?? 'image/png',
    fileSizeBytes: overrides.fileSizeBytes ?? null,
    jobId: overrides.jobId ?? 'job-1',
    workspaceId: overrides.workspaceId ?? 'default',
    batchId: 'batchId' in overrides ? (overrides.batchId ?? null) : 'batch-1',
    recipeId: overrides.recipeId ?? null,
    isFavorite: overrides.isFavorite ?? false,
    isDeleted: overrides.isDeleted ?? false,
    deletedAt: overrides.deletedAt ?? null,
    origin: overrides.origin ?? 'generated',
    tags: overrides.tags ?? [],
    generationConfig: overrides.generationConfig ?? null,
    createdAt: overrides.createdAt ?? '2026-05-24T00:00:00.000Z',
  };
}

describe('studioCatalogImageAdapter', () => {
  it('materializes one Catalog Entry image without a browser batch lookup', () => {
    const measured = { tokens: 1120, usdPerToken: 0.00003, usd: 0.0336 };
    expect(
      materializeCatalogEntryImage(
        catalogImage({
          generationConfig: { imageOutputCost: { ...measured, detail: 'not public' } },
        }),
      ).imageOutputCost,
    ).toEqual(measured);
    expect(
      materializeCatalogEntryImage(
        catalogImage({ generationConfig: { imageOutputCost: { usd: 0 } } }),
      ).imageOutputCost,
    ).toEqual({ usd: 0 });
    const image = materializeCatalogEntryImage({
      ...catalogImage({ isFavorite: true, fileSizeBytes: 123456, tags: ['jefe', 'bosque'] }),
      providerId: 'grok',
    });

    expect(image).toEqual(
      expect.objectContaining({
        id: 'image-1',
        src: 'http://127.0.0.1:17223/library/outputs/image-1.png',
        batchId: 'batch-1',
        isFavorite: true,
        tags: ['jefe', 'bosque'],
        providerId: 'grok',
        mimeType: 'image/png',
        fileSizeBytes: 123456,
      }),
    );
  });

  it('falls back to an on-demand thumbnail variant when the catalog entry has no stored thumbnail', () => {
    const image = materializeCatalogEntryImage(catalogImage({ thumbnailUrl: null }));

    expect(image.thumbnail).toBe(
      'http://127.0.0.1:17223/library/outputs/image-1.png?variant=thumb&max=512',
    );
  });

  it('materializes a bounded modal preview separate from the original file', () => {
    const entry = catalogImage({
      publicUrl: '/library/outputs/large-original.png',
      thumbnailUrl: '/library/outputs/thumbnails/large-original.webp',
    });
    const image = materializeCatalogEntryImage(entry);

    expect(image.src).toBe('http://127.0.0.1:17223/library/outputs/large-original.png');
    expect(image.thumbnail).toBe(
      'http://127.0.0.1:17223/library/outputs/thumbnails/large-original.webp',
    );
    expect(image.preview).toBe(
      'http://127.0.0.1:17223/library/outputs/large-original.png?variant=thumb&max=1024',
    );
    expect(resolveCatalogEntryPreviewUrl(entry)).toBe(image.preview);
  });

  it('uses the stored thumbnail as the visual asset when the original source is missing', () => {
    const entry = catalogImage({
      publicUrl: '/library/outputs/missing-original.png',
      thumbnailUrl: '/library/outputs/thumbnails/missing-original.webp',
      sourceExists: false,
      thumbnailExists: true,
    });
    const image = materializeCatalogEntryImage(entry);

    expect(image.src).toBe(
      'http://127.0.0.1:17223/library/outputs/thumbnails/missing-original.webp',
    );
    expect(image.preview).toBe(image.thumbnail);
    expect(image.sourceExists).toBe(false);
    expect(resolveCatalogEntryPreviewUrl(entry)).toBe(image.thumbnail);
  });

  it('falls back to a stable compatibility batch id when the catalog entry has no batch id', () => {
    expect(
      resolveCatalogEntryBatchId(
        catalogImage({
          id: 'image-2',
          batchId: null,
          jobId: 'job-77',
        }),
      ),
    ).toBe('studio-job-77');
  });

  it('materializes a Catalog Entry image with config without a browser batch lookup', () => {
    const image = materializeCatalogEntryImageWithConfig(
      catalogImage({
        id: 'catalog-image',
        prompt: 'Catalog prompt',
        generationConfig: {
          prompt: 'Stored prompt',
          model: 'gpt-image-1',
          aspectRatio: '1:1',
        },
      }),
    );

    expect(image).toEqual(
      expect.objectContaining({
        id: 'catalog-image',
        src: 'http://127.0.0.1:17223/library/outputs/catalog-image.png',
        config: expect.objectContaining({
          prompt: 'Stored prompt',
          model: 'codex-imagegen',
          aspectRatio: '1:1',
        }),
      }),
    );
    expect(resolveCatalogThumbnailSrcSet(image.sourceUrl)).toBe(
      'http://127.0.0.1:17223/library/outputs/catalog-image.png?variant=thumb&max=320 320w, http://127.0.0.1:17223/library/outputs/catalog-image.png?variant=thumb&max=640 640w',
    );
    expect(
      resolveCatalogThumbnailSrcSet(
        'http://127.0.0.1:17223/library/outputs/thumbnails/already-thumb.webp',
      ),
    ).toBeUndefined();
  });
});
