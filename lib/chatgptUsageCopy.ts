import {
  describeChatgptUsage,
  formatChatgptUsageReset,
  type ChatgptCreditSpendPolicy,
  type ChatgptUsageCopy,
} from '../packages/shared/src/chatgptUsage';
import type { ChatgptUsageStatus } from '../packages/shared/src';
import { formatNumber, t } from './i18n';

/** An amount of ChatGPT credits with the decimal mark of the UI language. */
export function formatCredits(credits: number) {
  return formatNumber(credits, { maximumFractionDigits: 2 });
}

export function chatgptCreditBalanceLabel(status: ChatgptUsageStatus) {
  if (status.creditsUnlimited) return t('usageCopy.unlimited');
  return status.creditBalance === null ? null : formatCredits(status.creditBalance);
}

/** How long until the tightest window resets, such as `3 h`. */
export function chatgptResetLabel(status: ChatgptUsageStatus, now = Date.now()) {
  const time = formatChatgptUsageReset(status.resetsAt, now);
  if (!time) return null;
  const value = Number.parseInt(time, 10);
  if (time.endsWith('d')) return t('usageCopy.time.days', { value });
  return t(time.endsWith('h') ? 'usageCopy.time.hours' : 'usageCopy.time.minutes', { value });
}

function windowName(label: string | null) {
  if (!label) return t('usageCopy.window.generic');
  if (label === '5h') return t('usageCopy.window.fiveHour');
  if (label === 'Weekly') return t('usageCopy.window.weekly');
  return t('usageCopy.window.named', { name: label.toLowerCase() });
}

export interface LocalizedChatgptUsageCopy extends ChatgptUsageCopy {
  /** The short text when Studio stops the jobs, with the time until the window resets. */
  block?: string;
}

/** The shared wording in the UI language. State, tone and blocking stay the shared answer. */
export function localizedChatgptUsage(
  status: ChatgptUsageStatus,
  policy: ChatgptCreditSpendPolicy,
  now = Date.now(),
): LocalizedChatgptUsageCopy {
  const copy = describeChatgptUsage(status, policy, now);
  const reset = chatgptResetLabel(status, now);
  const resets = reset ? t('usageCopy.resets', { time: reset }) : '';
  const block = (state: string) =>
    reset ? t('usageCopy.shortWithReset', { state, time: reset }) : state;
  const window = windowName(status.windowLabel);
  const usedUp =
    status.windowPercentLeft === null
      ? t('usageCopy.noWindowLeft')
      : t('usageCopy.usedUp', { window });
  const join = (...sentences: string[]) => sentences.filter(Boolean).join(' ');
  switch (copy.state) {
    case 'window': {
      const percent = Math.round(status.windowPercentLeft ?? 0);
      return {
        ...copy,
        short: t('statusBar.provider.percentLeft', { percent }),
        line: t('usageCopy.windowLeft', { percent, window }),
      };
    }
    case 'credits': {
      if (policy === 'stop') {
        return {
          ...copy,
          short: t('usageCopy.stopped'),
          block: block(t('usageCopy.stopped')),
          line: join(usedUp, t('usageCopy.stopLine'), resets),
        };
      }
      const balance = chatgptCreditBalanceLabel(status);
      const spend = balance ? t('usageCopy.spendsBalance', { balance }) : t('usageCopy.spends');
      return {
        ...copy,
        short: t('usageCopy.usingCredits'),
        line: join(usedUp, spend, policy === 'ask' ? t('usageCopy.asks') : '', resets),
      };
    }
    case 'exhausted':
      return {
        ...copy,
        short: t('usageCopy.limitReached'),
        block: block(t('usageCopy.limitReached')),
        line: join(t('usageCopy.exhausted'), resets),
      };
    default:
      return copy;
  }
}
