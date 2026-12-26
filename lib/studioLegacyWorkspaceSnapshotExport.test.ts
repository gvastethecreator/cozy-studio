import { describe, expect, it } from 'vitest';
import type { CatalogImage } from '../packages/shared/src';
import { LOCAL_REFERENCE_HEADER } from '../packages/shared/src/promptTransport';
import { createCatalogView } from './studioCatalogView';
import { buildLegacyWorkspaceSnapshotFromCatalog } from './studioLegacyWorkspaceSnapshotExport';

function catalogImage(overrides: Partial<CatalogImage> = {}): CatalogImage {
  const id = overrides.id ?? 'image-1';

  return {
    id,
    libraryId: overrides.libraryId ?? 'library-1',
    filePath: overrides.filePath ?? `C:/library/outputs/${id}.png`,
    thumbnailPath: overrides.thumbnailPath ?? null,
    publicUrl: overrides.publicUrl ?? `/library/outputs/${id}.png`,
    thumbnailUrl: overrides.thumbnailUrl ?? null,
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
    batchId: overrides.batchId ?? 'batch-1',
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

describe('studioLegacyWorkspaceSnapshotExport', () => {
  it('builds legacy workspace snapshots from grouped Catalog Entries', () => {
    const view = createCatalogView([
      catalogImage({
        id: 'newer',
        batchId: 'batch-a',
        generationConfig: {
          prompt: `Summer\n\n${LOCAL_REFERENCE_HEADER}\n1. Reference image: C:/library/source.png`,
          recipeParams: { count: 2, mask: 'C:/library/mask.png' },
          attachments: [{ role: 'reference', dataUrl: 'data:image/png;base64,AAAA' }],
        },
        createdAt: '2026-05-24T00:00:02.000Z',
      }),
      catalogImage({ id: 'older', batchId: 'batch-a', createdAt: '2026-05-24T00:00:01.000Z' }),
    ]);

    const batches = buildLegacyWorkspaceSnapshotFromCatalog(view);

    expect(batches).toHaveLength(1);
    expect(batches[0].config).toMatchObject({
      prompt: 'Summer',
      recipeParams: { count: 2 },
      attachments: [],
    });
    expect(JSON.stringify(batches)).not.toContain('C:/library/');
    expect(batches[0]).toEqual(
      expect.objectContaining({
        id: 'batch-a',
        workspaceId: 'default',
      }),
    );
    expect(batches[0].images.map((image) => image.id)).toEqual(['newer', 'older']);
  });
});
