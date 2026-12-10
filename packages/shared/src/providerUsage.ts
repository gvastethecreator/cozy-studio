import type { AntigravityUsageStatus } from './antigravityUsage';
import { formatAntigravityWindowLabel } from './antigravityUsage';
import type {
  ChatgptCreditSpendPolicy,
  ChatgptModelCreditCost,
  ChatgptUsageState,
  ChatgptUsageStatus,
} from './chatgptUsage';
import { describeChatgptUsage } from './chatgptUsage';

/**
 * `window`: the provider's usage window has room. `credits`: the window is used up and jobs
 * spend paid credits. `exhausted`: jobs cannot run until the window resets. `unknown`: Studio
 * could not read the usage.
 */
export type ProviderUsageState = ChatgptUsageState;

/**
 * One provider's usage in the shape every provider fills (`GET /api/providers/:id/usage`).
 * `detail` keeps the provider's own fields for the screens that show them.
 */
export interface ProviderUsageStatus<TDetail = unknown> {
  providerId: string;
  state: ProviderUsageState;
  /** Percent left in the tightest usage window; null when the provider reports none. */
  percentLeft: number | null;
  /** The tightest window's label, such as `5h` or `Weekly`. */
  windowLabel: string | null;
  /** Unix seconds when the tightest window resets. */
  resetsAt: number | null;
  /** Paid credits left; null when the provider reports none. */
  credits: number | null;
  /** One sentence for people and agents. */
  summary: string | null;
  /** Studio stops this provider's jobs in this state. */
  blocksGeneration: boolean;
  /** What an agent tells the user before it plans jobs for this provider; null when nothing. */
  notice: string | null;
  detail: TDetail;
}

/** Below this percent left, the usage notice warns about a low window. */
export const LOW_USAGE_PERCENT = 15;

export interface ChatgptUsageDetail extends ChatgptUsageStatus {
  creditPolicy: ChatgptCreditSpendPolicy;
  /** Measured credits per image of each image model. */
  creditCost: ChatgptModelCreditCost[];
}

export function projectChatgptUsage(
  usage: ChatgptUsageStatus,
  creditPolicy: ChatgptCreditSpendPolicy,
  creditCost: ChatgptModelCreditCost[],
): ProviderUsageStatus<ChatgptUsageDetail> {
  const { line, blocksGeneration } = describeChatgptUsage(usage, creditPolicy);
  const spending = usage.state === 'credits' || usage.state === 'exhausted';
  return {
    providerId: 'chatgpt',
    state: usage.state,
    percentLeft: usage.windowPercentLeft,
    windowLabel: usage.windowLabel,
    resetsAt: usage.resetsAt,
    credits: usage.creditBalance,
    summary: line,
    blocksGeneration,
    notice: spending
      ? `${line ?? ''} Tell the user before planning ChatGPT generation.${usage.state === 'credits' && creditPolicy === 'ask' ? ' Studio asks before spending: ask the user, and only after they agree pass confirmCreditSpend: true.' : ''}`.trim()
      : null,
    detail: { ...usage, creditPolicy, creditCost },
  };
}

export function projectAntigravityUsage(
  usage: AntigravityUsageStatus,
): ProviderUsageStatus<AntigravityUsageStatus> {
  const percentLeft = usage.available ? usage.tightestPercentLeft : null;
  const window = usage.tightestWindowLabel ?? 'quota';
  const state: ProviderUsageState =
    percentLeft === null ? 'unknown' : percentLeft <= 0 ? 'exhausted' : 'window';
  const summary =
    percentLeft === null
      ? (usage.error ?? null)
      : percentLeft <= 0
        ? `Antigravity ${window} is exhausted (0% left).`
        : `${Math.round(percentLeft)}% of the Antigravity ${formatAntigravityWindowLabel(usage.tightestWindowLabel)} quota left.`;
  return {
    providerId: 'antigravity',
    state,
    percentLeft,
    windowLabel: usage.tightestWindowLabel,
    resetsAt: usage.resetsAt,
    credits: usage.remainingCredits,
    summary,
    blocksGeneration: false,
    notice:
      percentLeft === null || percentLeft > LOW_USAGE_PERCENT
        ? null
        : percentLeft <= 0
          ? `Antigravity ${window} is exhausted (0% left).`
          : `Antigravity ${window} is low (${Math.round(percentLeft)}% left).`,
    detail: usage,
  };
}
