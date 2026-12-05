import { t } from '../../../../lib/i18n';
import {
  AnalysisContractError,
  type AnalysisExecutionOptions,
  type ScopedAnalysisResult,
} from '../../domain/analysis/contracts';
import {
  getProviderCapabilities,
  ollamaModelFor,
  providerReadyForAnalysis,
  selectedAnalysisProviderId,
} from '../../domain/analysis/providers';
import type { BoundedAnalysisScope } from '../../domain/analysis/schema';
import { useSettingsStore } from '../../store/settingsStore';
import { useUIStore } from '../../store/uiStore';
import type { Session, UploadedMedia } from '../../types';
import { analyzeScope } from './analysis';
import type { AnalysisInstructionOptions } from './analysisRequest';
import { executeVisualAnalysis } from '../visualAnalysisClient';

export type ScopedAnalysisInput = Pick<
  AnalysisInstructionOptions,
  'element' | 'styleFields' | 'comparison' | 'enableHighFidelity'
> & {
  /** Scope `comparison`: the reference, sent after the result in `media`. */
  referenceMedia?: UploadedMedia;
};

export interface ScopedAnalysisRun {
  session: Session;
  scope: BoundedAnalysisScope;
  input: ScopedAnalysisInput;
  /** The image the agent sees. Default: the session's analyzed image. */
  media?: UploadedMedia;
  signal?: AbortSignal;
}

/**
 * One bounded analysis with the session's own agent. A failed agent is never
 * replaced by another. With Manual exchange the person gets a package and pastes the answer in a
 * dialog (`askManualScopedAnswer`) that does not depend on the page that asked.
 */
export async function runScopedAnalysis(run: ScopedAnalysisRun): Promise<ScopedAnalysisResult> {
  const media = run.media ?? run.session.media;
  if (!media) throw new AnalysisContractError('invalid_image');
  const settings = useSettingsStore.getState().globalSettings;
  const providerId =
    useUIStore.getState().sessionProviders[run.session.id] ??
    selectedAnalysisProviderId(run.session.analysisProviderId ?? settings.analysisProviderId);
  if (providerId === 'manual') {
    const { askManualScopedAnswer } = await import('../../components/ScopedAnalysisDialog');
    return askManualScopedAnswer({ ...run, media, providerId });
  }
  const capabilities = getProviderCapabilities();
  if (!providerReadyForAnalysis(providerId, capabilities))
    throw new Error(t('promptWizard.analysis.toast.agentNotReady'));
  const model =
    providerId === 'ollama'
      ? ollamaModelFor(
          settings.ollamaModel,
          capabilities.find((item) => item.id === 'ollama'),
        )
      : undefined;
  if (providerId === 'ollama' && !model)
    throw new Error(t('promptWizard.analysis.toast.modelMissing'));
  const execution: AnalysisExecutionOptions = {
    providerId,
    execute: executeVisualAnalysis,
    sessionId: run.session.id,
    ...(model ? { model } : {}),
    ...(providerId === 'claude-code' && settings.claudeModel
      ? { model: settings.claudeModel }
      : {}),
    ...(providerId === 'claude-code' && settings.claudeEffort
      ? { effort: settings.claudeEffort }
      : {}),
  };
  return analyzeScope(media, run.scope, run.input, execution, run.signal);
}
