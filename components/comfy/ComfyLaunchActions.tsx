import { IconPlayerPlay, IconPlayerStop } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import type { useComfyStart } from '../../hooks/useComfyStart';
import { useCodeExtensions } from '../../lib/codeExtensionState';
import { useT } from '../../lib/i18n';
import { openStudioSettingsExtension } from '../../lib/studioSettingsDomains';
import type { ComfyServerState } from '../../packages/shared/src/comfyServer';

const COMFY_EXTENSION_ID = 'cozy.comfyui';

export function ComfyLaunchActions({
  state,
  start,
  onOpenSettings,
}: {
  state: ComfyServerState;
  start: ReturnType<typeof useComfyStart>;
  onOpenSettings?: () => void;
}) {
  const { t } = useT();
  const { launcher, server } = state;
  const installed = useCodeExtensions().some((item) => item.id === COMFY_EXTENSION_ID);
  const starting = launcher?.starting || start.busy;
  const canAdd = !launcher && !(state.desktop && !server);
  return (
    <>
      {starting ? (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="flex-1"
          onClick={start.stopStart}
        >
          <IconPlayerStop aria-hidden="true" />
          {t('comfyLaunch.stopStart')}
        </Button>
      ) : null}
      {launcher && !server && !starting ? (
        <Button
          type="button"
          size="sm"
          className="flex-1"
          data-tooltip={t('create.comfyStartNote', { extension: launcher.title })}
          onClick={() => void start.start()}
        >
          <IconPlayerPlay aria-hidden="true" />
          {t(launcher.failure ? 'comfyWidget.startAgain' : 'create.comfyStart')}
        </Button>
      ) : null}
      {canAdd ? (
        <Button
          type="button"
          size="sm"
          variant={server ? 'secondary' : 'default'}
          className="flex-1"
          data-tooltip={t('comfyWidget.addExtensionNote')}
          onClick={() => {
            onOpenSettings?.();
            openStudioSettingsExtension(COMFY_EXTENSION_ID);
          }}
        >
          {t(installed ? 'comfyWidget.enableExtension' : 'comfyWidget.addExtension')}
        </Button>
      ) : null}
    </>
  );
}
