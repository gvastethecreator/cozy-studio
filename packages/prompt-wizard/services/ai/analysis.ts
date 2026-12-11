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
import { getLanguage } from '../../../../lib/i18n';
import {
  buildAnalysisInstructions,
  buildVisualAnalysisCall,
  type AnalysisInstructionOptions,
  type ChatTurnInput,
} from './analysisRequest';
import {
  AnalysisContractError,
  type AnalysisExecutionOptions,
  type AnalysisImageRef,
  type AnalysisResult,
  type ChatReply,
  type ChatScope,
  type ScopedAnalysisResult,
  type VisualAnalysisCall,
} from '../../domain/analysis/contracts';
import {
  normalizeScopedAnalysisOutput,
  normalizeVisualAnalysisOutput,
} from '../../domain/analysis/validation';
import type { BoundedAnalysisScope } from '../../domain/analysis/schema';

const abortReason = (signal: AbortSignal): Error =>
  signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Analysis cancelled.', 'AbortError');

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

/**
 * The analysis names the image by id and the route reads the bytes, as
 * `wizard_compose_request` does. A v3 session's kept bytes go by their own id.
 */
const imageRef = (media: UploadedMedia): AnalysisImageRef => {
  // Image-only clients: a video never leaves the browser. The route checks the real bytes.
  if (!media.mimeType.startsWith('image/')) throw new AnalysisContractError('unsupported_media');
  if (media.imageId) return { imageId: media.imageId };
  if (media.catalogImageId) return { catalogImageId: media.catalogImageId };
  throw new AnalysisContractError('invalid_image');
};

/** Sends the request through the session's agent with the attempt's model, effort and deadline. */
async function execute(
  request: VisualAnalysisCall,
  execution: AnalysisExecutionOptions,
  signal?: AbortSignal,
): Promise<unknown> {
  if (execution.model) request.model = execution.model;
  if (execution.effort) request.effort = execution.effort;
  if (execution.timeoutMs) request.timeoutMs = execution.timeoutMs;
  if (execution.withoutWaiting) request.withoutWaiting = true;
  if (execution.sessionId) request.sessionId = execution.sessionId;
  if (execution.confirmCredits) request.confirmCredits = true;
  const raw = await withAbort(execution.execute!(request, signal), signal);
  throwIfAborted(signal);
  return raw;
}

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
  selectedVariants?: string[],
  generateTechnicalReport = true,
  generateGeneralPrompts = true,
  execution?: AnalysisExecutionOptions,
  video?: Partial<VideoTargetSettings>,
): Promise<AnalysisResult> => {
  throwIfAborted(signal);
  if (!execution?.execute) throw new AnalysisContractError('no_transport');
  const options = {
    language: getLanguage(),
    preset,
    customInstructions,
    count,
    formats,
    styles,
    detailLevel,
    enableHighFidelity,
    aspectRatio: media.aspectRatio,
    selectedVariants,
    generateTechnicalReport,
    generateGeneralPrompts,
    existingPromptContents: existingPrompts.map(({ content }) => content),
    previousTechnicalAnalysis,
    video,
  };
  const instructions = buildAnalysisInstructions(options);
  const request = buildVisualAnalysisCall({
    ...options,
    providerId: execution.providerId,
    image: imageRef(media),
  });
  const raw = await execute(request, execution, signal);
  return normalizeVisualAnalysisOutput(raw, {
    providerId: execution.providerId,
    model: execution.model,
    preset,
    formats,
    styles,
    detailLevel,
    selectedVariants,
    generateTechnicalReport,
    generateGeneralPrompts,
    expectedPromptCount: instructions.expectedPromptCount,
    ...(video ? { video } : {}),
  });
};

/**
 * A bounded analysis with the session's agent: one piece's prompt, the style
 * fields, or a result compared with its reference. A failed agent is not replaced by another.
 */
export const analyzeScope = async (
  media: UploadedMedia,
  scope: BoundedAnalysisScope,
  input: Pick<
    AnalysisInstructionOptions,
    'element' | 'styleFields' | 'comparison' | 'enableHighFidelity'
  > & {
    /** Scope `comparison`: the reference, sent after the result in `media`. */
    referenceMedia?: UploadedMedia;
  },
  execution: AnalysisExecutionOptions,
  signal?: AbortSignal,
): Promise<ScopedAnalysisResult> => {
  throwIfAborted(signal);
  if (!execution.execute) throw new AnalysisContractError('no_transport');
  const { referenceMedia, ...options } = input;
  if ((scope === 'comparison') !== Boolean(referenceMedia))
    throw new AnalysisContractError('invalid_scope_input');
  const request = buildVisualAnalysisCall({
    ...options,
    scope,
    language: getLanguage(),
    providerId: execution.providerId,
    image: imageRef(media),
    ...(referenceMedia ? { referenceImage: imageRef(referenceMedia) } : {}),
  });
  return normalizeScopedAnalysisOutput(await execute(request, execution, signal), scope);
};

/**
 * One Wizard Chat turn: `question`, `compose` or `variations`, through the same route,
 * instruction owner and validator as every analysis. Only `compose` may come without an image.
 */
export const runChatTurn = async (
  scope: ChatScope,
  chat: ChatTurnInput,
  image: AnalysisImageRef | undefined,
  execution: AnalysisExecutionOptions,
  signal?: AbortSignal,
): Promise<ChatReply> => {
  throwIfAborted(signal);
  if (!execution.execute) throw new AnalysisContractError('no_transport');
  const request = buildVisualAnalysisCall({
    scope,
    chat,
    language: getLanguage(),
    providerId: execution.providerId,
    ...(image ? { image } : {}),
  });
  const result = normalizeScopedAnalysisOutput(await execute(request, execution, signal), scope);
  if (!('reply' in result)) throw new AnalysisContractError('invalid_scope_input');
  return result.reply;
};
