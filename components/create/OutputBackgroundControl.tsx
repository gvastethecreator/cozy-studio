import { Toggle, ToggleGroup } from '@/components/ui/toggle';
import { resolveProviderSupportsTransparentBackground } from '../../lib/composerProviderProjection';
import { resolveGenerationBackground } from '../../lib/generationBackground';
import type { ImageGenerationConfig } from '../../types';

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
  const supported =
    resolveProviderSupportsTransparentBackground(
      providerId,
      googleImageModel ?? config.googleImageModel,
    ) && !(providerId === 'google' && config.googleImageOptions?.operation === 'upscale');
  const removing = supported && resolveGenerationBackground(config) === 'transparent';
  return (
    <div className="create-field output-background-control">
      <span className="create-field-label">Background</span>
      <ToggleGroup
        aria-label="Output background"
        required
        value={removing ? ['transparent'] : ['workflow']}
        onValueChange={(values) => {
          const next = values[0];
          if (next === 'workflow' || (next === 'transparent' && supported)) onChange(next);
        }}
        className="w-full"
      >
        <Toggle value="workflow" aria-label="Maintain background" className="flex-1">
          Keep
        </Toggle>
        <Toggle
          value="transparent"
          aria-label="Remove background"
          disabled={!supported}
          className="flex-1"
        >
          Transparent
        </Toggle>
      </ToggleGroup>
    </div>
  );
}
