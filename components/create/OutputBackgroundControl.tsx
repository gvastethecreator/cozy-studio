import { useId } from 'react';
import { Switch } from '@/components/ui/switch';
import { useT } from '../../lib/i18n';
import { resolveProviderSupportsTransparentBackground } from '../../lib/composerProviderProjection';
import { resolveGenerationBackground } from '../../lib/generationBackground';
import type { ImageGenerationConfig } from '../../types';

/** "Remove background" as one row: the label on the left, the switch on the right. */
export function OutputBackgroundControl({
  config,
  providerId,
  googleImageModel,
  onChange,
}: {
  config: ImageGenerationConfig;
  providerId?: string;
  googleImageModel?: string;
  transport?: string;
  onChange: (value: 'workflow' | 'transparent') => void;
}) {
  const { t } = useT();
  const id = useId();
  const supported =
    resolveProviderSupportsTransparentBackground(
      providerId,
      googleImageModel ?? config.googleImageModel,
    ) && !(providerId === 'google' && config.googleImageOptions?.operation === 'upscale');
  if (!supported) return null;
  const removing = resolveGenerationBackground(config) === 'transparent';
  return (
    <div className="create-option-row create-option-row-inline">
      <label htmlFor={id} className="create-option-label cursor-pointer">
        {t('composer.options.removeBackground')}
      </label>
      <Switch
        id={id}
        size="sm"
        checked={removing}
        className="justify-self-end"
        onCheckedChange={(checked) => onChange(checked ? 'transparent' : 'workflow')}
      />
    </div>
  );
}
