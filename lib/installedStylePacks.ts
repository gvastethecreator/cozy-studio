// Style packs come from installed Cozy Extensions (ADR 0011). The app loads the list at startup,
// before React mounts, so style surfaces can read pack summaries synchronously. It loads the list
// again when the server comes back, the window regains focus or the user checks again, so a tab
// never keeps a stale list.
import type { ExtensionManifest } from '../packages/shared/src/extensions';
import {
  extensionFileUrl,
  fetchExtensionJson,
  listInstalledExtensions,
  requestDefaultStylePack,
} from '../services/studio-api/extensions';
import {
  getInstalledStylePackExtension,
  hasRegisteredInstalledStylePacks,
  registerInstalledStylePacks,
} from './installedStylePackRegistry';

export {
  getInstalledStylePackSummary,
  getInstalledStylePacksVersion,
  getStyleLandingFolder,
  INSTALLED_STYLE_COLLECTION_FAMILIES,
  INSTALLED_STYLE_COLLECTIONS,
  INSTALLED_STYLE_COLLECTIONS_BY_ID,
  INSTALLED_STYLE_PACK_SUMMARIES,
  isHiddenStylePreset,
  isInstalledStylePack,
  PERSONAL_STYLE_COLLECTION_FAMILY,
  PERSONAL_STYLE_COLLECTIONS,
  registerInstalledStylePacks,
  stylePackHasComponents,
  stylePackHasFullCards,
  stylePackIdsCopyingFrom,
  stylePackIdsWithArchivedPresets,
  stylePresetCopySources,
  subscribeInstalledStylePacks,
} from './installedStylePackRegistry';

let loading: Promise<void> | null = null;

const LIST_ATTEMPTS = 4;
const LIST_RETRY_MS = 600;
const LIST_TIMEOUT_MS = 4000;

// The dev UI can load before the backend listens, so retry briefly before giving up.
async function listWithRetry() {
  for (let attempt = 1; ; attempt += 1) {
    try {
      // Rescan, so a page load sees the source folders as they are now.
      return await listInstalledExtensions({
        refresh: true,
        signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
      });
    } catch (error) {
      if (attempt >= LIST_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, LIST_RETRY_MS));
    }
  }
}

/** Fetches the installed extensions once. A failed request leaves the catalogue empty. */
export function loadInstalledStylePacks() {
  loading ??= listWithRetry()
    .then(({ extensions, installedLayers }) => {
      registerInstalledStylePacks(extensions, installedLayers);
      // A new Studio has no style pack yet: ask the backend to install the source's starter pack once.
      if (!extensions.some((extension) => extension.kind === 'style-pack'))
        void requestDefaultStylePack().catch(() => undefined);
    })
    .catch(() => {
      loading = null;
    });
  return loading;
}

/** Loads the installed extensions again, past the server's scan cache, and applies a changed list. */
export async function reloadInstalledStylePacks() {
  const response = await listInstalledExtensions({ refresh: true });
  registerInstalledStylePacks(response.extensions, response.installedLayers);
  return response;
}

/**
 * Reloads the list when the event stream reconnects after a drop, such as a server restart, or
 * when the first load failed. Returns the unsubscribe.
 */
export function reloadInstalledStylePacksOnReconnect(
  onConnectionChange: (listener: (connected: boolean) => void) => () => void,
) {
  let stale = !hasRegisteredInstalledStylePacks();
  return onConnectionChange((connected) => {
    if (!connected) {
      stale = true;
      return;
    }
    if (!stale) return;
    stale = false;
    reloadInstalledStylePacks().catch(() => {
      stale = true;
    });
  });
}

function extensionForPack(packId: string) {
  const extension = getInstalledStylePackExtension(packId);
  if (!extension) throw new Error(`Style pack ${packId} is not installed.`);
  return extension;
}

export function fetchStylePackFile<T>(
  packId: string,
  file: keyof ExtensionManifest['files'],
): Promise<T> {
  const extension = extensionForPack(packId);
  const relativePath = extension.files[file];
  if (!relativePath) return Promise.reject(new Error(`Style pack ${packId} has no ${file} file.`));
  return fetchExtensionJson<T>(extension.id, relativePath);
}

export function stylePackFileUrl(packId: string, relativePath: string) {
  return extensionFileUrl(extensionForPack(packId).id, relativePath);
}
