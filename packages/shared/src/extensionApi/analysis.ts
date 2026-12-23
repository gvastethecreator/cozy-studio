import type { VisualAnalysisRequest, VisualProviderCapability } from '../../../analysis/clients';

/** API 1.29.0. The user authorizes one immutable request. Only Studio sets credit consent. */
export type AnalysisInput = Omit<VisualAnalysisRequest, 'providerId' | 'confirmCredits'> & {
  providerId: Exclude<VisualAnalysisRequest['providerId'], 'manual' | 'local-model'>;
  kind: 'chat' | 'analysis';
};
export type AnalysisClient = Pick<
  VisualProviderCapability,
  | 'id'
  | 'label'
  | 'availability'
  | 'authentication'
  | 'image'
  | 'text'
  | 'protocol'
  | 'models'
  | 'automaticAnalysis'
>;
export type AnalysisOutcome =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; code: string; confirmationId?: string };

export interface ExtensionAnalysis {
  list(): Promise<AnalysisClient[]>;
  /** API 1.42.0. Only within a write tool declaring textRequest. One text turn. */
  requestText(
    input: Omit<AnalysisInput, 'kind' | 'image' | 'referenceImage' | 'timeoutMs'>,
  ): Promise<AnalysisOutcome>;
  /** Consume a one-use id. Progress events carry the id and phase only. */
  run(id: string): Promise<AnalysisOutcome>;
  cancel(id: string): Promise<void>;
}

export interface ExtensionAnalysisUi {
  /** Pass the native click or key event for this request, or a fresh credit confirmation. */
  authorize(
    event: object,
    input: AnalysisInput | { confirmationId: string },
  ): Promise<{ id: string }>;
}
