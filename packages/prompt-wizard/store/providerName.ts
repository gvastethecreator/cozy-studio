import { t } from '../../../lib/i18n';
import type { AnalysisProviderId, VisualProviderCapability } from '../domain/analysis/providers';

/** The name people read for an analysis agent. Never the raw id (`manual`, `acp:foo`). */
export function analysisProviderName(
  id: AnalysisProviderId,
  capabilities: readonly VisualProviderCapability[],
): string {
  if (id === 'manual') return t('promptWizard.analysis.manual.option');
  return capabilities.find((capability) => capability.id === id)?.label ?? id;
}
