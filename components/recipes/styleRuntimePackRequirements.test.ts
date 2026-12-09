import { describe, expect, test } from 'vitest';
import { resolveStyleRuntimePackLoadRequest } from './styleRuntimePackRequirements';

const runtimePackIds = ['fixture_a', 'fixture_b', 'fixture_c'] as const;

function createOptions(
  overrides: Partial<Parameters<typeof resolveStyleRuntimePackLoadRequest>[0]> = {},
) {
  return {
    isPackLandingOpen: false,
    currentPackId: 'fixture_a',
    activeStyleCollectionId: null,
    activeCollectionSourcePackIds: [],
    isGlobalStyleBrowseTab: false,
    favoritesCount: 0,
    isGlobalStyleSearchActive: false,
    runtimePackIds,
    favoritesPackId: 'favorites',
    ...overrides,
  };
}

describe('resolveStyleRuntimePackLoadRequest', () => {
  test('does not request runtime packs while the landing surface is open', () => {
    expect(
      resolveStyleRuntimePackLoadRequest(
        createOptions({
          isPackLandingOpen: true,
          currentPackId: 'fixture_a',
        }),
      ),
    ).toEqual({
      requiredPackIds: [],
      loadAll: false,
      requiredThumbnailPackIds: [],
    });
  });

  test('requests landing thumbs from visible family source packs only', () => {
    expect(
      resolveStyleRuntimePackLoadRequest(
        createOptions({
          isPackLandingOpen: true,
          visibleCollectionSourcePackIds: ['fixture_e', 'favorites', 'fixture_p'],
        }),
      ),
    ).toEqual({
      requiredPackIds: [],
      loadAll: false,
      requiredThumbnailPackIds: ['fixture_e', 'fixture_p'],
    });
  });

  test('requests only the explicitly selected runtime pack', () => {
    expect(
      resolveStyleRuntimePackLoadRequest(
        createOptions({
          currentPackId: 'fixture_b',
        }),
      ),
    ).toEqual({
      requiredPackIds: ['fixture_b'],
      loadAll: false,
      requiredThumbnailPackIds: ['fixture_b'],
    });
  });

  test('keeps collection source packs available for an active collection', () => {
    expect(
      resolveStyleRuntimePackLoadRequest(
        createOptions({
          currentPackId: 'collection_capture_reality',
          activeStyleCollectionId: 'capture_reality',
          activeCollectionSourcePackIds: ['fixture_a', 'fixture_b'],
        }),
      ),
    ).toEqual({
      requiredPackIds: ['fixture_a', 'fixture_b'],
      loadAll: false,
      requiredThumbnailPackIds: ['fixture_a', 'fixture_b'],
    });
  });

  test('loads every runtime pack for global browse tabs', () => {
    expect(
      resolveStyleRuntimePackLoadRequest(
        createOptions({
          currentPackId: 'all-style-cards',
          isGlobalStyleBrowseTab: true,
        }),
      ),
    ).toEqual({
      requiredPackIds: [],
      loadAll: true,
      requiredThumbnailPackIds: ['fixture_a', 'fixture_b', 'fixture_c'],
    });
  });

  test('loads every runtime pack when favorites are selected and populated', () => {
    expect(
      resolveStyleRuntimePackLoadRequest(
        createOptions({
          currentPackId: 'favorites',
          favoritesCount: 2,
        }),
      ),
    ).toEqual({
      requiredPackIds: [],
      loadAll: true,
      requiredThumbnailPackIds: ['fixture_a', 'fixture_b', 'fixture_c'],
    });
  });

  test('does not load all runtime packs for an empty favorites tab', () => {
    expect(
      resolveStyleRuntimePackLoadRequest(
        createOptions({
          currentPackId: 'favorites',
        }),
      ),
    ).toEqual({
      requiredPackIds: [],
      loadAll: false,
      requiredThumbnailPackIds: [],
    });
  });

  test('loads every runtime pack for global search without an active collection', () => {
    expect(
      resolveStyleRuntimePackLoadRequest(
        createOptions({
          currentPackId: 'fixture_a',
          isGlobalStyleSearchActive: true,
        }),
      ),
    ).toEqual({
      requiredPackIds: ['fixture_a'],
      loadAll: true,
      requiredThumbnailPackIds: ['fixture_a', 'fixture_b', 'fixture_c'],
    });
  });

  test('keeps collection source packs scoped during collection search', () => {
    expect(
      resolveStyleRuntimePackLoadRequest(
        createOptions({
          currentPackId: 'collection_capture_reality',
          activeStyleCollectionId: 'capture_reality',
          activeCollectionSourcePackIds: ['fixture_a', 'fixture_b'],
          isGlobalStyleSearchActive: true,
        }),
      ),
    ).toEqual({
      requiredPackIds: ['fixture_a', 'fixture_b'],
      loadAll: false,
      requiredThumbnailPackIds: ['fixture_a', 'fixture_b'],
    });
  });

  test('does not load runtime packs for the user styles surface', () => {
    expect(
      resolveStyleRuntimePackLoadRequest(
        createOptions({
          currentPackId: 'user-styles',
        }),
      ),
    ).toEqual({
      requiredPackIds: [],
      loadAll: false,
      requiredThumbnailPackIds: [],
    });
  });

  test('landing mode takes precedence over global browse and search', () => {
    expect(
      resolveStyleRuntimePackLoadRequest(
        createOptions({
          isPackLandingOpen: true,
          currentPackId: 'favorites',
          favoritesCount: 3,
          isGlobalStyleBrowseTab: true,
          isGlobalStyleSearchActive: true,
        }),
      ),
    ).toEqual({
      requiredPackIds: [],
      loadAll: false,
      requiredThumbnailPackIds: [],
    });
  });
});
