import { Checkbox } from '@/components/ui/checkbox';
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
  if (!supported) return null;
  const removing = resolveGenerationBackground(config) === 'transparent';
  return (
    <label className="create-tuning-checkbox flex min-h-11 min-w-0 cursor-pointer items-center gap-3 rounded-[var(--wb-radius)] px-1 text-[15px] text-[color:var(--wb-ink)]">
      <Checkbox
        checked={removing}
        aria-label="Remove background"
        className="h-[18px]! w-[18px]! min-h-[18px]! min-w-[18px]! shrink-0 p-0!"
        onCheckedChange={(checked) => onChange(checked ? 'transparent' : 'workflow')}
      />
      <span className="min-w-0 leading-snug">Remove background</span>
    </label>
  );
}
