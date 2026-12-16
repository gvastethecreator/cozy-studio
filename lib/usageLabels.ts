import { t } from './i18n';

/**
 * A usage limit's name for the screen. The data keeps the provider's English name (`5h`,
 * `Weekly window`, `Luna Reserve · Weekly`): the status bar finds the weekly limit by it.
 */
export function usageLimitLabel(label: string) {
  const parts = label.split(' · ');
  const name = parts.pop() ?? label;
  const window = /^(.*) window$/.exec(name)?.[1];
  const base = window ?? name;
  const shown = base === 'Weekly' ? t('usage.weekly') : base === '5h' ? t('usage.fiveHours') : base;
  return [...parts, window ? t('usage.window', { name: shown }) : shown].join(' · ');
}
