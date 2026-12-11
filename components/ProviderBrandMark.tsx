import { IconPlug as PlugTypeA, IconFlaskFilled as Flask } from '@tabler/icons-react';
import codexMark from '../assets/providers/codex.svg';
import grokMark from '../assets/providers/grok.svg';
import googleMark from '../assets/providers/google.svg';
import antigravityMark from '../assets/providers/antigravity.svg';
import falMark from '../assets/providers/fal.svg';
import comfyMark from '../assets/providers/comfy.svg';
import { providerBrandWellClass, providerRuntimeStatusDotClass } from '../lib/providerBrand';
import { isUntestedGenerationProvider } from '../packages/shared/src/generationContracts';
import { getProviderManifest } from '../packages/shared/src/providers/registry';
import { useT } from '../lib/i18n';
import { Badge } from './ui/badge';

const SIZE = {
  xs: { well: 'size-6', icon: 18 },
  sm: { well: 'size-8', icon: 22 },
  md: { well: 'size-9', icon: 24 },
} as const;

const PROVIDER_MARKS: Record<string, string> = {
  codex: codexMark,
  chatgpt: codexMark,
  grok: grokMark,
  google: googleMark,
  antigravity: antigravityMark,
  fal: falMark,
  comfy: comfyMark,
};

function ProviderGlyph({ providerId, size }: { providerId: string; size: number }) {
  const manifest = getProviderManifest(providerId);
  // A custom provider gets a generic mark: its first letter on the colour of its kind (ADR 0017).
  if (manifest?.origin === 'custom')
    return (
      <span
        className={`grid place-items-center rounded-md font-semibold text-white bg-teal-600`}
        style={{ width: size, height: size, fontSize: Math.round(size * 0.55) }}
      >
        {manifest.label.trim().charAt(0).toUpperCase() || '?'}
      </span>
    );
  const src = PROVIDER_MARKS[providerId];
  if (src && ['codex', 'chatgpt', 'grok', 'fal'].includes(providerId))
    return (
      <span
        className={`provider-mark provider-mark-${providerId} provider-mark-monochrome`}
        style={{
          width: size,
          height: size,
          maskImage: `url("${src}")`,
        }}
      />
    );
  if (src)
    return (
      <img
        src={src}
        width={size}
        height={size}
        alt=""
        className={`provider-mark provider-mark-${providerId}`}
      />
    );
  return providerId === 'dry_run' ? (
    <Flask width={size} height={size} />
  ) : (
    <PlugTypeA width={size} height={size} />
  );
}

export function ProviderBrandMark({
  providerId,
  size = 'md',
  status,
  canExecute,
  className = '',
}: {
  providerId: string;
  size?: keyof typeof SIZE;
  status?: string;
  canExecute?: boolean;
  className?: string;
}) {
  const metric = SIZE[size];
  const showStatus = typeof canExecute === 'boolean';

  return (
    <span className={`relative shrink-0 ${className}`}>
      <span
        aria-hidden="true"
        className={`grid place-items-center ${metric.well} ${providerBrandWellClass(providerId)}`}
      >
        <ProviderGlyph providerId={providerId} size={metric.icon} />
      </span>
      {showStatus ? (
        <span
          aria-hidden="true"
          className={`absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full ring-2 ring-zinc-950 ${providerRuntimeStatusDotClass(
            {
              canExecute: Boolean(canExecute),
              status: status ?? 'unknown',
            },
          )}`}
        />
      ) : null}
    </span>
  );
}

/**
 * Marks adapters that have not been verified against the live service. A provider that is not set
 * up says so instead: that is the state the user can act on.
 */
export function ProviderUntestedBadge({
  providerId,
  status,
}: {
  providerId: string;
  status?: string;
}) {
  const { t } = useT();
  if (status === 'not_configured') return <Badge>{t('settings.providers.notConfigured')}</Badge>;
  if (!isUntestedGenerationProvider(providerId)) return null;
  return (
    <Badge
      title="This adapter has not been tested against the live service."
      className="border-amber-500/20 bg-amber-500/12 text-[color:var(--wb-warning)]"
    >
      Untested
    </Badge>
  );
}
