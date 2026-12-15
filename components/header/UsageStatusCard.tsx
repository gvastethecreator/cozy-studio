import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { useState, type ReactNode } from 'react';
import type { StudioUsageSummary } from '../../lib/studioDiagnostics';
import Tooltip from '../StudioTooltip';
import { formatChatgptCreditBalance } from '../../packages/shared/src/chatgptUsage';
import { ChatgptCreditCost } from './ChatgptCreditCost';
import { t } from '../../lib/i18n';
import { usageLimitLabel } from '../../lib/usageLabels';

interface UsageStatusCardProps {
  usage: StudioUsageSummary;
  onOpenDashboard?: () => void;
  className?: string;
  popoverPlacement?: 'bottom' | 'top';
  providerLabel?: string;
  /** The trigger's accessible name; the status bar passes the provider's full status. */
  label?: string;
  children: ReactNode;
}

function getUsageDetailLabel(label: string, meta: string) {
  const scope = meta.split(' · ').at(-1)?.trim();
  return scope && label.startsWith(`${scope} · `) ? label.slice(scope.length + 3) : label;
}

export function UsageStatusCard({
  usage,
  className,
  popoverPlacement = 'bottom',
  providerLabel = 'Codex',
  label,
  children,
}: UsageStatusCardProps) {
  const [isOpen, setIsOpen] = useState(false);
  const tooltip =
    usage.limits.length > 0
      ? `${usage.tooltip} · ${usage.limits
          .map((limit) =>
            t(limit.resetLabel ? 'usage.limitDetailReset' : 'usage.limitDetail', {
              label: usageLimitLabel(getUsageDetailLabel(limit.label, usage.meta)),
              percent: Math.round(limit.availablePercent),
              reset: limit.resetLabel ?? '',
            }),
          )
          .join(' · ')}`
      : usage.tooltip;
  // Only ChatGPT carries a usage status; its balance and measured cost show in the popover.
  const creditBalance = usage.usageStatus ? formatChatgptCreditBalance(usage.usageStatus) : null;

  return (
    <div className="studio-status-flyout-anchor relative">
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <Tooltip content={tooltip} position={popoverPlacement === 'top' ? 'top' : 'bottom'}>
          <PopoverTrigger
            render={<Button variant="ghost" />}
            type="button"
            aria-expanded={isOpen}
            aria-label={
              label ??
              (usage.usageCopy?.short
                ? t('header.usage.statusLabelWithDetail', {
                    provider: providerLabel,
                    detail: usage.usageCopy.short,
                  })
                : t('header.usage.statusLabel', { provider: providerLabel }))
            }
            className={className}
          >
            {children}
          </PopoverTrigger>
        </Tooltip>
        <PopoverContent
          side={popoverPlacement}
          align="start"
          aria-label={t('header.usage.accountUsage', { provider: providerLabel })}
          className="studio-status-flyout w-80 gap-1 p-4"
        >
          <div className="flex items-center justify-between">
            <strong>{t('header.usage.accountUsage', { provider: providerLabel })}</strong>
            <Button
              variant="ghost"
              type="button"
              aria-label={t('header.usage.closeLabel')}
              data-icon-action=""
              onClick={() => {
                setIsOpen(false);
              }}
            >
              {t('viewer.closeShort')}
            </Button>
          </div>
          <p className="my-3 text-sm text-[color:var(--wb-ink)]">{usage.tooltip}</p>
          {usage.usageCopy?.line ? (
            <p
              role="status"
              className={`my-3 text-sm ${usage.usageCopy.tone === 'danger' ? 'text-[color:var(--wb-danger)]' : usage.usageCopy.tone === 'warning' ? 'text-[color:var(--wb-warning)]' : 'text-[color:var(--wb-ink)]'}`}
            >
              {usage.usageCopy.line}
            </p>
          ) : null}
          {usage.limits.map((limit) => (
            <p key={limit.id} className="my-2 text-sm">
              {t('header.usage.limitLine', {
                label: usageLimitLabel(limit.label),
                percent: Math.round(limit.availablePercent),
                reset: limit.resetLabel ?? '',
              })}
            </p>
          ))}
          {creditBalance ? (
            <p className="my-2 text-sm">
              {t('header.usage.creditBalance', { balance: creditBalance })}
            </p>
          ) : null}
          {usage.usageStatus ? <ChatgptCreditCost className="mt-3" /> : null}
        </PopoverContent>
      </Popover>
    </div>
  );
}
