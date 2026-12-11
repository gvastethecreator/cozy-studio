// ChatGPT as a chat agent. Studio injects the access: its sign-in, its usage read and
// its HTTP call. The Wizard holds no credential and imports nothing from apps/. Every turn reads a
// fresh usage state and applies the user's credits setting before anything is sent.
import type {
  ChatgptCreditSpendPolicy,
  ChatgptUsageStatus,
} from '../../../shared/src/chatgptUsage';
import { isChatScope, type VisualAnalysisRequest } from '../../domain/analysis/contracts';
import type { VisualProviderDescriptor } from '../../domain/analysis/providers';
import { parseReportText } from './ollamaVisual';
import { VisualProviderError } from './claudeCode';
import { assertLocalImageRequest, visualPromptText } from './localImage';

/** One structured turn as Studio sends it to ChatGPT's Responses endpoint. */
export interface ChatgptTurn {
  instructions: string;
  prompt: string;
  /** OpenAI strict JSON schema: every property required, no length keywords. */
  schema: Record<string, unknown>;
  images: { mimeType: string; base64: string }[];
}

/** What Studio hands the Wizard (`appFactory.ts`). */
export interface ChatgptChatAccess {
  /** True when Studio holds a usable ChatGPT sign-in. No inference. */
  signedIn: (signal: AbortSignal) => Promise<boolean>;
  /** A fresh usage read and the user's "When the ChatGPT window is used up" setting. */
  usage: (signal: AbortSignal) => Promise<{
    usage: ChatgptUsageStatus;
    policy: ChatgptCreditSpendPolicy;
  }>;
  /** Sends the turn and returns the model's text. Rejects with Studio's provider error. */
  respond: (turn: ChatgptTurn, signal: AbortSignal) => Promise<string>;
}

export type ChatgptGateBlock =
  | 'CHATGPT_USAGE_EXHAUSTED'
  | 'CHATGPT_CREDITS_STOPPED'
  | 'CHATGPT_CREDITS_CONFIRMATION_REQUIRED';

/**
 * The chat's usage rule. Stricter than image jobs: an unknown state asks too, because a
 * chat turn is cheap to retry and nothing in the chat may spend credits unseen.
 */
export const chatgptTurnGate = (
  usage: ChatgptUsageStatus,
  policy: ChatgptCreditSpendPolicy,
  confirmed: boolean,
): ChatgptGateBlock | null => {
  if (usage.state === 'exhausted') return 'CHATGPT_USAGE_EXHAUSTED';
  if (usage.state === 'window') return null;
  if (usage.state === 'credits' && policy === 'stop') return 'CHATGPT_CREDITS_STOPPED';
  if (usage.state === 'credits' && policy === 'use') return null;
  return confirmed ? null : 'CHATGPT_CREDITS_CONFIRMATION_REQUIRED';
};

/** OpenAI strict mode rejects length keywords; the Wizard's validator bounds the reply instead. */
export const chatgptStrictSchema = (schema: unknown): unknown => {
  if (Array.isArray(schema)) return schema.map(chatgptStrictSchema);
  if (!schema || typeof schema !== 'object') return schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key]) => key !== 'minLength' && key !== 'maxLength')
      .map(([key, value]) => [key, chatgptStrictSchema(value)]),
  );
};

const providerCode = (error: unknown): string =>
  error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : '';

export const executeChatgptAnalysis = async (
  request: VisualAnalysisRequest,
  options: { access?: ChatgptChatAccess; signal?: AbortSignal; timeoutMs: number },
): Promise<unknown> => {
  if (!isChatScope(request.scope)) throw new VisualProviderError('UNSUPPORTED_PROVIDER');
  if (!options.access) throw new VisualProviderError('CLIENT_AUTH_REQUIRED');
  assertLocalImageRequest(request, 'chatgpt');
  const signal = AbortSignal.any([
    ...(options.signal ? [options.signal] : []),
    AbortSignal.timeout(options.timeoutMs),
  ]);
  const { usage, policy } = await options.access.usage(signal);
  const block = chatgptTurnGate(usage, policy, request.confirmCredits === true);
  if (block)
    throw new VisualProviderError(block, {
      usage: {
        state: usage.state,
        windowPercentLeft: usage.windowPercentLeft,
        windowLabel: usage.windowLabel,
        resetsAt: usage.resetsAt,
        creditBalance: usage.creditBalance,
        creditsUnlimited: usage.creditsUnlimited,
      },
      creditPolicy: policy,
    });
  let text: string;
  try {
    text = await options.access.respond(
      {
        instructions:
          'You are Prompt Wizard. Follow the task in the user message and return only the JSON object the schema asks for.',
        prompt: visualPromptText(request.systemInstruction, request.image !== undefined),
        schema: chatgptStrictSchema(request.outputSchema) as Record<string, unknown>,
        images: request.image ? [request.image] : [],
      },
      signal,
    );
  } catch (error) {
    if (options.signal?.aborted) throw error;
    const code = providerCode(error);
    if (code === 'not_signed_in' || code === 'invalid_grant')
      throw new VisualProviderError('CLIENT_AUTH_REQUIRED');
    if (code === 'rate_limit' || code === 'source_limit')
      throw new VisualProviderError('CLIENT_RATE_LIMITED');
    throw new VisualProviderError('CLIENT_ANALYSIS_FAILED');
  }
  return parseReportText(text);
};

/** Signed in or not, read through Studio; no inference and no usage spent. */
export const inspectChatgpt = async (
  descriptor: VisualProviderDescriptor,
  access: ChatgptChatAccess | undefined,
  signal?: AbortSignal,
): Promise<VisualProviderDescriptor> => {
  if (!access) return { ...descriptor, availability: 'not-detected' };
  let signedIn = false;
  try {
    signedIn = await access.signedIn(signal ?? new AbortController().signal);
  } catch {
    signedIn = false;
  }
  return {
    ...descriptor,
    availability: 'detected',
    authentication: signedIn ? 'succeeded' : 'required',
    // The Responses endpoint takes `input_image` parts, as the Codex client sends them.
    image: 'supported',
    text: 'supported',
    structuredReport: 'supported',
    structuredOutput: 'native-schema',
  };
};
