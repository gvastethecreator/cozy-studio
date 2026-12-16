import { StrictMode, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { NuqsAdapter } from 'nuqs/adapters/react';
import { LibraryLocationGate } from './LibraryLocationGate';
import { useInstalledStylePacksSync } from '../../hooks/useInstalledStylePacksSync';
import { setLanguage, useT } from '../../lib/i18n';
import { loadInstalledStylePacks } from '../../lib/installedStylePacks';
import { registerDisabledWorkflowModules } from '../../lib/workflowModuleState';
import { getLibraryLocation } from '../../services/studio-api/libraryLocation';
import { reloadWhenLibraryWaits } from '../../services/studio-api/http';
import { getEditableStudioSettings } from '../../services/studio-api/settings';

function StudioFrontend({ Surface }: { Surface: ComponentType }) {
  useT();
  useInstalledStylePacksSync();
  return <Surface />;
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
  // Asked together with the settings, so the first paint waits no longer for it.
  const location = readWaitingLibraryLocation();
  const settings = getEditableStudioSettings(AbortSignal.timeout(4_000)).then((settings) => {
    registerDisabledWorkflowModules(settings.disabledWorkflowModules);
    setLanguage(settings.language);
  });
  // Both entries can open while the backend is unavailable. The catalog keeps its own retry policy.
  const [waiting] = await Promise.all([
    location,
    Promise.allSettled([loadInstalledStylePacks(), settings]),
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
