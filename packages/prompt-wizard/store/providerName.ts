import { t } from '../../../lib/i18n';
import {
  ANALYSIS_PROVIDER_REGISTRY,
  type AnalysisProviderId,
  type VisualProviderCapability,
} from '../domain/analysis/providers';

/**
 * The name people read for an analysis agent. Never the raw id (`manual`, `acp:foo`): before the
 * agents are checked, a built-in agent still shows its registry name.
 */
export function analysisProviderName(
  id: AnalysisProviderId,
  capabilities: readonly VisualProviderCapability[],
): string {
  if (id === 'manual') return t('promptWizard.analysis.manual.option');
  return (
    capabilities.find((capability) => capability.id === id)?.label ??
    ANALYSIS_PROVIDER_REGISTRY.find((definition) => definition.id === id)?.label ??
    id
  );
}
