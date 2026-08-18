import { describe, expect, it } from 'vite-plus/test';
import { STYLE_RUNTIME_PACK_SUMMARIES } from '../components/recipes/stylesData';
import {
  chunkStyleRuntimePackIds,
  resolveRequiredStyleRuntimePackIds,
} from './useStyleRuntimePacks';

describe('resolveRequiredStyleRuntimePackIds', () => {
  it('deduplicates focused packs and rejects non-runtime tabs', () => {
    expect(
      resolveRequiredStyleRuntimePackIds({
        requiredPackIds: ['fixture_pack', 'favorites', 'fixture_pack', 'fixture_pack'],
        loadAll: false,
      }),
    ).toEqual(['fixture_pack', 'fixture_pack']);
  });

  it('returns the canonical summary order for all-pack views', () => {
    expect(resolveRequiredStyleRuntimePackIds({ requiredPackIds: [], loadAll: true })).toEqual(
      STYLE_RUNTIME_PACK_SUMMARIES.map((pack) => pack.id),
    );
  });

  it('loads global browse packs in small batches', () => {
    expect(chunkStyleRuntimePackIds(['fixture_pack', 'fixture_pack', 'fixture_pack', 'fixture_pack'], 2)).toEqual([
      ['fixture_pack', 'fixture_pack'],
      ['fixture_pack', 'fixture_pack'],
    ]);
  });
});
