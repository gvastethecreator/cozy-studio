import { afterEach, describe, expect, it } from 'vitest';
import { registerInstalledStylePacks } from '../../lib/installedStylePacks';
import type { ExtensionManifest } from '../../packages/shared/src/extensions';
import { resolveStyleCategoryIdentity } from './styleCategoryIdentity';

function fixturePack(
  id: string,
  extra: Partial<ExtensionManifest['stylePack']>,
): ExtensionManifest {
  return {
    schemaVersion: 1,
    id: `example.${id.replace(/_/g, '-')}`,
    kind: 'style-pack',
    version: '1.0.0',
    studio: '>=0.0.0',
    title: id,
    files: {
      pack: 'pack.json',
      runtime: 'runtime.json',
      search: 'search.json',
      thumbnails: 'thumbnails.json',
    },
    stylePack: {
      id,
      name: id,
      description: 'Fixture.',
      presetCount: 1,
      ...extra,
    },
    assets: [],
  };
}

afterEach(() => {
  registerInstalledStylePacks([]);
});

describe('resolveStyleCategoryIdentity', () => {
  it('uses declarative pack accent colors and category icon overrides', () => {
    registerInstalledStylePacks([
      fixturePack('fixture_pack_b', {
        accent: 'emerald',
        categoryIcons: { 'neon-urban-and-night-ops': 'tv' },
      }),
    ]);
    const neon = resolveStyleCategoryIdentity('fixture_pack_b', '1. Neon Urban And Night Ops');
    expect(neon.iconId).toBe('tv');
    expect(neon.accentClassName).toBe('bg-emerald-500');
    expect(neon.titleClassName).toBe('text-emerald-300');
  });

  it('maps other categories by keywords and declared accent theme', () => {
    registerInstalledStylePacks([fixturePack('fixture_pack_a', { accent: 'cyan' })]);
    const portrait = resolveStyleCategoryIdentity('fixture_pack_a', 'portrait-and-studio');
    expect(portrait.iconId).toBe('user');
    expect(portrait.accentClassName).toBe('bg-cyan-500');
    const lighting = resolveStyleCategoryIdentity('fixture_pack_a', 'Lighting Techniques');
    expect(lighting.iconId).toBe('sun');
  });
});
