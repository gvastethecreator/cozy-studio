import { describe, expect, it } from 'vitest';
import type { ExtensionManifest } from '../packages/shared/src/extensions';
import {
  INSTALLED_STYLE_PACK_SUMMARIES,
  isHiddenStylePreset,
  registerInstalledStylePacks,
} from './installedStylePacks';

function stylePack(
  packId: string,
  presetCount: number,
  copiedFrom?: ExtensionManifest['stylePack']['copiedFrom'],
): ExtensionManifest {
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
    stylePack: { id: packId, name: packId, description: '', presetCount, copiedFrom },
    assets: [],
  };
}

const essentials = stylePack('fixture_pack', 2, {
  'SP00-001': { packId: 'fixture_pack', presetId: 'SPXA-001' },
  'SP00-002': { packId: 'fixture_pack', presetId: 'SPXB-012' },
});

describe('installed style packs', () => {
  it('hides a copied preset only while its source pack is installed', () => {
    registerInstalledStylePacks([essentials, stylePack('fixture_pack', 140)]);
    expect(isHiddenStylePreset('fixture_pack', 'SP00-001')).toBe(true);
    expect(isHiddenStylePreset('fixture_pack', 'SP00-002')).toBe(false);
    expect(INSTALLED_STYLE_PACK_SUMMARIES.find((pack) => pack.id === 'fixture_pack')?.presetCount).toBe(
      1,
    );

    registerInstalledStylePacks([essentials]);
    expect(isHiddenStylePreset('fixture_pack', 'SP00-001')).toBe(false);

    registerInstalledStylePacks([essentials, stylePack('fixture_pack', 140), stylePack('fixture_pack', 176)]);
    expect(INSTALLED_STYLE_PACK_SUMMARIES.map((pack) => pack.id)).toEqual(['fixture_pack', 'fixture_pack']);
  });
});
