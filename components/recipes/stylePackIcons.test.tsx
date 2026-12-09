import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it } from 'vitest';
import { registerInstalledStylePacks } from '../../lib/installedStylePacks';
import type { ExtensionManifest } from '../../packages/shared/src/extensions';
import { getPackIcon } from './stylePackIcons';

const fixtureExtension: ExtensionManifest = {
  schemaVersion: 1,
  id: 'example.pack-a',
  kind: 'style-pack',
  version: '1.0.0',
  studio: '>=0.0.0',
  title: 'Fixture Pack A',
  files: {
    pack: 'pack.json',
    runtime: 'runtime.json',
    search: 'search.json',
    thumbnails: 'thumbnails.json',
  },
  stylePack: {
    id: 'fixture_pack_a',
    name: 'Fixture Pack A',
    description: 'Fixture.',
    icon: 'wolf',
    presetCount: 1,
  },
  assets: [],
};

afterEach(() => {
  registerInstalledStylePacks([]);
});

it('resolves icons declaratively from installed manifests or explicit icon keys', () => {
  registerInstalledStylePacks([fixtureExtension]);
  const declared = renderToStaticMarkup(getPackIcon('fixture_pack_a', 14));
  const byExtensionId = renderToStaticMarkup(getPackIcon('example.pack-a', 14));
  const explicit = renderToStaticMarkup(getPackIcon('example.remote-pack', 14, 'wolf'));
  const generic = renderToStaticMarkup(getPackIcon('example.unknown', 14));

  expect(byExtensionId).toBe(declared);
  expect(explicit).toBe(declared);
  expect(declared).not.toBe(generic);
  expect(declared).toContain('aria-hidden="true"');
  expect(declared).toContain('width="14"');
  expect(declared).toContain('tabler-icon');
});
