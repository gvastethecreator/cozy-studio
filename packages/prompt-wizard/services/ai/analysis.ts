import {
  type UploadedMedia,
  type AnalysisPreset,
  type PromptFormat,
  type PromptStyle,
  type PromptDetailLevel,
  type PromptResult,
  type VisualAnalysis,
  type VideoTargetSettings,
} from '../../types';
import { ensureBase64Data } from '../../utils/imageUtils';
import { Intent } from '../../prompting/dsl/types';
import { buildAnalysisInstructions, buildVisualAnalysisRequest } from './analysisRequest';
import type { AnalysisExecutionOptions, AnalysisResult } from '../../domain/analysis/contracts';
import { normalizeVisualAnalysisOutput } from '../../domain/analysis/validation';

const abortReason = (signal: AbortSignal): Error =>
  signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Análisis cancelado.', 'AbortError');

const throwIfAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) throw abortReason(signal);
};

/** Also guards adapters that fail to settle promptly when aborted. */
const withAbort = <T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> => {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(abortReason(signal));
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
};

export const analyzeMediaContent = async (
  media: UploadedMedia,
  preset: AnalysisPreset,
  customInstructions: string,
  count: number,
  formats: PromptFormat[],
  styles: PromptStyle[],
  detailLevel: PromptDetailLevel,
  existingPrompts: PromptResult[],
  enableHighFidelity: boolean,
  previousTechnicalAnalysis?: string | null,
  _previousVisualAnalysis?: VisualAnalysis,
  signal?: AbortSignal,
  intent?: Intent,
  selectedVariants?: string[],
  generateTechnicalReport = true,
  generateGeneralPrompts = true,
  execution?: AnalysisExecutionOptions,
  video?: Partial<VideoTargetSettings>,
): Promise<AnalysisResult> => {
  throwIfAborted(signal);
  if (!execution?.execute)
    throw new Error('El cliente seleccionado no tiene un transporte de análisis conectado.');
  const activeBase64 = await withAbort(ensureBase64Data(media), signal);
  throwIfAborted(signal);
  const options = {
    preset,
    customInstructions,
    count,
    formats,
    styles,
    detailLevel,
    enableHighFidelity,
    aspectRatio: media.aspectRatio,
    intent: intent ?? Intent.IMAGE_ANALYSIS,
    selectedVariants,
    generateTechnicalReport,
    generateGeneralPrompts,
    existingPromptContents: existingPrompts.map(({ content }) => content),
    previousTechnicalAnalysis,
    video,
  };
  const instructions = buildAnalysisInstructions(options);
  const request = buildVisualAnalysisRequest({
    ...options,
    providerId: execution.providerId,
    image: { mimeType: media.mimeType, base64: activeBase64 },
  });
  if (execution.model) request.model = execution.model;
  if (execution.effort) request.effort = execution.effort;
  if (execution.timeoutMs) request.timeoutMs = execution.timeoutMs;
  if (execution.sessionId) request.sessionId = execution.sessionId;
  const raw = await withAbort(execution.execute(request, signal), signal);
  throwIfAborted(signal);
  return normalizeVisualAnalysisOutput(raw, {
    providerId: execution.providerId,
    model: execution.model,
    preset,
    formats,
    styles,
    detailLevel,
    intent,
    generateTechnicalReport,
    generateGeneralPrompts,
    expectedPromptCount: instructions.expectedPromptCount,
    ...(video ? { video } : {}),
  });
};
