import { StrictMode, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { NuqsAdapter } from 'nuqs/adapters/react';
import { LibraryLocationGate } from './LibraryLocationGate';
import { preloadComfyServer } from '../../hooks/useComfyServer';
import { useInstalledStylePacksSync } from '../../hooks/useInstalledStylePacksSync';
import { preloadMcpStatus } from '../../hooks/useMcpStatus';
import { refreshCodeExtensions } from '../../lib/codeExtensionState';
import { browserLanguage, restoreLanguage, setLanguage, useT } from '../../lib/i18n';
import { loadInstalledStylePacks } from '../../lib/installedStylePacks';
import {
  setBootstrapCapabilities,
  setBootstrapRuntimePreflight,
  setBootstrapRuntimeSnapshot,
  setBootstrapSettings,
} from '../../lib/startupBootstrapCache';
import { getLibraryLocation } from '../../services/studio-api/libraryLocation';
import { reloadWhenLibraryWaits } from '../../services/studio-api/http';
import {
  getGenerationProviderCapabilities,
  getGenerationProviderRuntimePreflight,
} from '../../services/studio-api/providers';
import { getStudioRuntimeSnapshot } from '../../services/studio-api/runtime';
import { getInitialStudioSettings } from '../../services/studio-api/settings';

function StudioFrontend({ Surface }: { Surface: ComponentType }) {
  useT();
  useInstalledStylePacksSync();
  return <Surface />;
}

/** Caps non-blocking startup warmups so offline or slow endpoints never delay first paint. */
function settleWithin<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: number | undefined;
  const deadline = new Promise<undefined>((resolve) => {
    timer = window.setTimeout(() => resolve(undefined), ms);
  });
  return Promise.race([promise.catch(() => undefined), deadline]).finally(() =>
    window.clearTimeout(timer),
  );
}

/** The server can be working on the data folder, or waiting for the user, before Studio runs. */
async function readWaitingLibraryLocation() {
  try {
    const location = await getLibraryLocation(AbortSignal.timeout(4_000));
    return location.state === 'ready' ? null : location;
  } catch {
    return null;
  }
}

export async function mountStudioFrontend(root: HTMLElement, Surface: ComponentType) {
  restoreLanguage();
  // Asked together with the settings, so the first paint waits no longer for it and the rail and
  // status bar mount with their settled extensions, provider state and pills on the first frame.
  const location = readWaitingLibraryLocation();
  const settings = getInitialStudioSettings(
    browserLanguage(navigator.languages),
    AbortSignal.timeout(4_000),
  ).then((next) => {
    setBootstrapSettings(next);
    setLanguage(next.language);
  });
  const warmShell = [
    settleWithin(refreshCodeExtensions(), 2_500),
    settleWithin(preloadComfyServer(), 2_500),
    settleWithin(preloadMcpStatus(), 2_500),
    settleWithin(getStudioRuntimeSnapshot().then(setBootstrapRuntimeSnapshot), 2_500),
    settleWithin(getGenerationProviderCapabilities().then(setBootstrapCapabilities), 2_500),
    settleWithin(getGenerationProviderRuntimePreflight().then(setBootstrapRuntimePreflight), 2_500),
  ];
  // Both entries can open while the backend is unavailable. The catalog keeps its own retry policy.
  // Start the small JSON warmups before the large style-pack scan so they finish within its window.
  const [waiting] = await Promise.all([
    location,
    Promise.allSettled([...warmShell, settings, loadInstalledStylePacks()]),
  ]);
  if (waiting) {
    setLanguage(waiting.language);
    document.documentElement.lang = waiting.language;
    createRoot(root).render(
      <StrictMode>
        <LibraryLocationGate initial={waiting} onReady={() => window.location.reload()} />
      </StrictMode>,
    );
    return;
  }

  reloadWhenLibraryWaits();
  createRoot(root).render(
    <StrictMode>
      <NuqsAdapter>
        <StudioFrontend Surface={Surface} />
      </NuqsAdapter>
    </StrictMode>,
  );
}
