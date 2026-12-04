import { StrictMode, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { NuqsAdapter } from 'nuqs/adapters/react';
import { useInstalledStylePacksSync } from '../../hooks/useInstalledStylePacksSync';
import { setLanguage, useT } from '../../lib/i18n';
import { loadInstalledStylePacks } from '../../lib/installedStylePacks';
import { registerDisabledWorkflowModules } from '../../lib/workflowModuleState';
import { getEditableStudioSettings } from '../../services/studio-api/settings';

function StudioFrontend({ Surface }: { Surface: ComponentType }) {
  useT();
  useInstalledStylePacksSync();
  return <Surface />;
}

export async function mountStudioFrontend(root: HTMLElement, Surface: ComponentType) {
  const settings = getEditableStudioSettings(AbortSignal.timeout(4_000)).then((settings) => {
    registerDisabledWorkflowModules(settings.disabledWorkflowModules);
    setLanguage(settings.language);
  });

  // Both entries can open while the backend is unavailable. The catalog keeps its own retry policy.
  await Promise.allSettled([loadInstalledStylePacks(), settings]);
  createRoot(root).render(
    <StrictMode>
      <NuqsAdapter>
        <StudioFrontend Surface={Surface} />
      </NuqsAdapter>
    </StrictMode>,
  );
}
