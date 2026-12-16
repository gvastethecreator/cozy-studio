import { Button } from '@/components/ui/button';
import { useT } from '../lib/i18n';
import type { GrokImagineGenerateBlock } from '../lib/grokImagineUiPolicy';
import { openStudioSettings } from '../lib/studioSettingsDomains';
import { ComfySetUpButton } from './ComfySetUpButton';
import { ComfyStartButton } from './ComfyStartButton';

const SETTINGS_ACTIONS = {
  signIn: 'settings.account.signIn',
  addKey: 'settings.customProviders.row.addKey',
  setUp: 'settings.providers.setUp',
} as const;

/** The one fix beside the reason Create cannot generate. */
export default function ComposerBlockAction({
  block,
  providerId,
  onComfySetUp,
  onComfyStarted,
}: {
  block: GrokImagineGenerateBlock;
  providerId: string;
  onComfySetUp: (providerId: string) => void;
  onComfyStarted: (url: string, handle: string | null) => void;
}) {
  const { t } = useT();
  if (block.code === 'comfy_models_missing')
    return <ComfySetUpButton providerId={providerId} onOpen={onComfySetUp} />;
  if (block.code === 'comfy_not_running') return <ComfyStartButton onStarted={onComfyStarted} />;
  const action = block.code === 'comfy_address_mismatch' ? 'setUp' : block.action;
  if (!action) return null;
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      data-composer-fix={action}
      data-tooltip={block.message}
      // A custom provider's address is in its own page; the rest is in the default provider's options.
      onClick={() =>
        openStudioSettings(
          'providers',
          block.code === 'comfy_address_mismatch' ? 'accounts' : 'modelSettings',
        )
      }
    >
      {t(SETTINGS_ACTIONS[action])}
    </Button>
  );
}
