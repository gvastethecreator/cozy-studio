import { providerBadgeInfo } from '../lib/providerBrand';
import { ProviderGlyph } from './ProviderBrandMark';

interface ProviderBadgeProps {
  providerId?: string | null;
  model?: string | null;
  storedLabel?: string;
  iconOnly?: boolean;
  /** Several models can share a provider and maker in a selection. */
  group?: boolean;
}

export function ProviderBadge({
  providerId,
  model,
  storedLabel,
  iconOnly,
  group,
}: ProviderBadgeProps) {
  if (!providerId) return null;
  const { brand, makerId, label } = providerBadgeInfo(providerId, model, storedLabel);
  const detail = group ? null : model;
  return (
    <span
      className="provider-badge"
      data-brand={brand}
      role="img"
      aria-label={detail ? `${label} · ${detail}` : label}
      data-tooltip-title={detail ? label : ''}
      data-tooltip={detail || label}
    >
      <ProviderGlyph providerId={providerId} size={14} />
      {makerId && <ProviderGlyph providerId={makerId} size={14} />}
      {!iconOnly && <span className="provider-badge-label">{label}</span>}
    </span>
  );
}
