import {
  describeChatgptUsage,
  formatChatgptCreditBalance,
  formatChatgptUsageReset,
  type ChatgptCreditSpendPolicy,
  type ChatgptUsageCopy,
} from '../packages/shared/src/chatgptUsage';
import type { ChatgptUsageStatus } from '../packages/shared/src';
import { t } from './i18n';

function windowName(label: string | null) {
  if (!label) return t('usageCopy.window.generic');
  if (label === '5h') return t('usageCopy.window.fiveHour');
  if (label === 'Weekly') return t('usageCopy.window.weekly');
  return t('usageCopy.window.named', { name: label.toLowerCase() });
}

/** The shared wording in the UI language. State, tone and blocking stay the shared answer. */
export function localizedChatgptUsage(
  status: ChatgptUsageStatus,
  policy: ChatgptCreditSpendPolicy,
  now = Date.now(),
): ChatgptUsageCopy {
  const copy = describeChatgptUsage(status, policy, now);
  const reset = formatChatgptUsageReset(status.resetsAt, now);
  const resets = reset ? t('usageCopy.resets', { time: reset }) : '';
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
          line: join(usedUp, t('usageCopy.stopLine'), resets),
        };
      }
      const balance = formatChatgptCreditBalance(status);
      const spend = balance
        ? t('usageCopy.spendsBalance', {
            balance: balance === 'unlimited' ? t('usageCopy.unlimited') : balance,
          })
        : t('usageCopy.spends');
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
        line: join(t('usageCopy.exhausted'), resets),
      };
    default:
      return copy;
  }
}
