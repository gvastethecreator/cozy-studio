import type { WizardMessageKey as MessageKey } from '../i18n';
import {
  OLLAMA_MINIMUM_PRIVATE_VERSION,
  isCustomAcpId,
  providerReadyForAnalysis,
  type AnalysisProviderId,
  type VisualProviderCapability,
} from '../domain/analysis/providers';

export interface AnalysisBlockReason {
  key: MessageKey;
  params?: Record<string, string | number>;
}

/**
 * Why Analyze is off for the agent chosen in this session, in one line a person can act
 * on. `null` means the agent can analyze. `checking` is true while the first check runs. Manual
 * exchange never blocks.
 */
export function analysisBlockReason(
  providerId: AnalysisProviderId,
  capabilities: readonly VisualProviderCapability[],
  options: { checking: boolean; agentName: string; modelMissing?: boolean },
): AnalysisBlockReason | null {
  if (providerId === 'manual') return null;
  const capability = capabilities.find((item) => item.id === providerId);
  if (options.modelMissing) return { key: 'promptWizard.analysis.view.modelMissing' };
  if (providerReadyForAnalysis(providerId, capabilities)) return null;
  const agent = { agent: options.agentName };
  if (!capability || capability.availability === 'not-checked') {
    return {
      key: options.checking
        ? 'promptWizard.flow.reason.checking'
        : 'promptWizard.flow.reason.notChecked',
    };
  }
  if (capability.availability === 'not-detected') {
    return { key: 'promptWizard.flow.reason.notDetected', params: agent };
  }
  if (capability.availability === 'unsupported-client') {
    return { key: 'promptWizard.flow.reason.unsupported', params: agent };
  }
  if (capability.image === 'unsupported') {
    return { key: 'promptWizard.flow.reason.noImage', params: agent };
  }
  if (providerId === 'claude-code') {
    return {
      key:
        capability.authentication === 'required'
          ? 'promptWizard.flow.reason.signIn'
          : 'promptWizard.flow.reason.authUnverified',
      params: agent,
    };
  }
  if (providerId === 'ollama') {
    if (capability.protocol === 'error') return { key: 'promptWizard.settings.ollama.start' };
    if (capability.protocol === 'unsupported') {
      return {
        key: 'promptWizard.settings.status.ollamaUpdate',
        params: { version: OLLAMA_MINIMUM_PRIVATE_VERSION },
      };
    }
    return { key: 'promptWizard.settings.status.ollamaNoModel' };
  }
  if (capability.transport === 'acp' || isCustomAcpId(providerId) || providerId === 'opencode') {
    return {
      key:
        capability.protocol === 'error' || capability.protocol === 'unsupported'
          ? 'promptWizard.flow.reason.acpError'
          : 'promptWizard.flow.reason.notChecked',
      params: agent,
    };
  }
  return { key: 'promptWizard.flow.reason.generic', params: agent };
}
