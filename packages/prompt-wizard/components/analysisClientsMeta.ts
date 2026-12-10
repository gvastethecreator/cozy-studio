import {
  providerReadyForAnalysis,
  type VisualProviderCapability,
} from '../domain/analysis/providers';
import { t } from '../../../lib/i18n';

/** Manual exchange is no installed client, so its name and line come from Cozy's i18n. */
export const clientLabel = (id: string, fallback: string) => {
  if (id === 'manual') return t('promptWizard.analysis.manual.option');
  if (id === 'codex') return 'Codex CLI';
  if (id === 'local-model') return 'Built-in Local Vision';
  return fallback;
};

export type ClientReadinessTone = 'ready' | 'action' | 'unavailable';

export function clientReadinessTone(capability: VisualProviderCapability): ClientReadinessTone {
  if (capability.id === 'manual') return 'ready';
  if (providerReadyForAnalysis(capability.id, [capability])) return 'ready';
  if (
    capability.availability === 'not-detected' ||
    capability.availability === 'unsupported-client' ||
    capability.protocol === 'error' ||
    capability.protocol === 'unsupported' ||
    capability.localState === 'failed' ||
    capability.localState === 'unsupported'
  ) {
    return 'unavailable';
  }
  return 'action';
}

export function clientDotClass(tone: ClientReadinessTone): string {
  if (tone === 'ready') return 'bg-emerald-400';
  if (tone === 'unavailable') return 'bg-rose-400';
  return 'bg-amber-400';
}
