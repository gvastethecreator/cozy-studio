// Reads the installed style-pack extensions from disk for scripts that inspect the style UI
// (ADR 0011). Style authoring lives in cozy-styles-dev; Studio only sees installed packs.
import type { ExtensionManifest } from '../packages/shared/src/extensions';
import type {
  StylePackManifest,
  StylePresetManifest,
} from '../components/recipes/styles/manifestTypes';
import type { StyleRuntimePack } from '../components/recipes/styles/runtimeTypes';
import { compareStylePackSummariesForDisplay } from '../components/recipes/styles/packOrdering';
import {
  createExtensionStore,
  resolveExtensionSources,
} from '../apps/local-server/src/extensionStore';

export interface InstalledStylePackData {
  manifests: ExtensionManifest[];
  runtimePacks: StyleRuntimePack[];
  packManifests: StylePackManifest[];
  presetManifests: StylePresetManifest[];
}

export async function loadInstalledStylePackData(): Promise<InstalledStylePackData> {
  const store = createExtensionStore(resolveExtensionSources());
  const readJson = async <T>(id: string, file: string) => {
    const bytes = await store.readFile(id, file);
    if (!bytes) throw new Error(`Extension ${id} has no ${file}`);
    return JSON.parse(bytes.toString('utf8')) as T;
  };
  const extensions = (await store.list()).extensions
    .filter(({ manifest }) => manifest.kind === 'style-pack')
    .toSorted((a, b) =>
      compareStylePackSummariesForDisplay(a.manifest.stylePack, b.manifest.stylePack),
    );
  const data: InstalledStylePackData = {
    manifests: [],
    runtimePacks: [],
    packManifests: [],
    presetManifests: [],
  };
  for (const { manifest } of extensions) {
    const [runtime, pack] = await Promise.all([
      readJson<StyleRuntimePack>(manifest.id, manifest.files.runtime),
      readJson<{ packManifest: StylePackManifest; presetManifests: StylePresetManifest[] }>(
        manifest.id,
        manifest.files.pack,
      ),
    ]);
    data.manifests.push(manifest);
    data.runtimePacks.push(runtime);
    data.packManifests.push(pack.packManifest);
    data.presetManifests.push(...pack.presetManifests);
  }
  return data;
}
