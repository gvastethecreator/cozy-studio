import { getProviderFacts } from '../packages/shared/src/providerCapabilities';
import { getProviderManifest } from '../packages/shared/src/providers/registry';

export function providerBrandWellClass(providerId: string) {
  const manifest = getProviderManifest(providerId);
  const brand =
    manifest?.origin === 'built_in'
      ? providerId
      : manifest?.origin === 'custom'
        ? 'custom'
        : 'unknown';
  return `provider-brand-well provider-brand-${brand}`;
}

export function providerBrandChipLabel(providerId: string) {
  return getProviderFacts(providerId)?.shortLabel ?? providerId;
}

export function providerReadyPillClass({
  canExecute,
  status,
}: {
  canExecute: boolean;
  status: string;
}) {
  if (canExecute && status !== 'incomplete')
    return 'border-emerald-500/20 bg-emerald-500/12 text-[color:var(--wb-success)]';
  if (status === 'planned' || status === 'incomplete')
    return 'border-amber-500/20 bg-amber-500/12 text-[color:var(--wb-warning)]';
  // Plain text: a filled grey chip next to the Sign in button reads as a second button.
  return 'border-transparent text-[color:var(--wb-muted)]';
}

export function subscriptionAuthPillClass(status: string | null | undefined) {
  if (status === 'logged_in')
    return 'border-emerald-500/20 bg-emerald-500/12 text-[color:var(--wb-success)]';
  if (status === 'pending')
    return 'border-accent-400/20 bg-accent-500/14 text-[color:var(--wb-info)]';
  if (status === 'refresh_failed')
    return 'border-rose-500/20 bg-rose-500/12 text-[color:var(--wb-danger)]';
  return 'border-[color:var(--wb-border)] bg-[color-mix(in_srgb,var(--wb-ink)_5%,transparent)] text-[color:var(--wb-muted)]';
}

export function providerRuntimeStatusDotClass({
  canExecute,
  status,
}: {
  canExecute: boolean;
  status: string;
}) {
  // Amber, like Create's line: it runs only after the user adds what ComfyUI lacks.
  if (status === 'incomplete') return 'bg-[color:var(--wb-warning)]';
  if (canExecute) return 'bg-[color:var(--wb-success)]';
  if (status === 'unknown') return 'bg-[color:var(--wb-warning)]';
  // Grey, like its label: nothing is broken, the provider is not set up or not reachable yet.
  if (status === 'not_configured' || status === 'offline' || status === 'off')
    return 'bg-[color:var(--wb-muted)]';
  return 'bg-[color:var(--wb-danger)]';
}
