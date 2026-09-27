import { beforeAll, describe, expect, it } from 'vitest';
import { STYLE_RUNTIME_PACK_SUMMARIES } from '../components/recipes/stylesData';
import { registerInstalledStylePacks } from '../lib/installedStylePacks';
import type { ExtensionManifest } from '../packages/shared/src/extensions';

function installed(packId: string): ExtensionManifest {
  return {
    schemaVersion: 1,
    id: `cozy.${packId.replace('_', '-')}`,
    kind: 'style-pack',
    version: '1.0.0',
    studio: '>=0.1.0',
    title: packId,
    files: {
      pack: 'pack.json',
      runtime: 'runtime.json',
      search: 'search.json',
      thumbnails: 'thumbnails.json',
    },
    stylePack: { id: packId, name: packId, description: packId, presetCount: 1 },
    assets: [],
  };
}

beforeAll(() => registerInstalledStylePacks([installed('fixture_pack'), installed('fixture_pack')]));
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
    expect(STYLE_RUNTIME_PACK_SUMMARIES.map((pack) => pack.id)).toEqual(['fixture_pack', 'fixture_pack']);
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
