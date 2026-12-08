import { Button } from '@/components/ui/button';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import type { StudioUsageSummary } from '../../lib/studioDiagnostics';
import Tooltip from '../Tooltip';
import { formatChatgptCreditBalance } from '../../packages/shared/src/chatgptUsage';
import { ChatgptCreditCost } from './ChatgptCreditCost';

interface UsageStatusCardProps {
  usage: StudioUsageSummary;
  onOpenDashboard: () => void;
  className?: string;
  popoverPlacement?: 'bottom' | 'top';
  providerLabel?: string;
  children: ReactNode;
}

function getUsageDetailLabel(label: string, meta: string) {
  const scope = meta.split(' · ').at(-1)?.trim();
  return scope && label.startsWith(`${scope} · `) ? label.slice(scope.length + 3) : label;
}

export function UsageStatusCard({
  usage,
  onOpenDashboard,
  className,
  popoverPlacement = 'bottom',
  providerLabel = 'Codex',
  children,
}: UsageStatusCardProps) {
  const [isOpen, setIsOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        trigger.current?.focus();
      }
    };
    const pointerdown = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setIsOpen(false);
    };
    document.addEventListener('keydown', keydown);
    document.addEventListener('pointerdown', pointerdown);
    return () => {
      document.removeEventListener('keydown', keydown);
      document.removeEventListener('pointerdown', pointerdown);
    };
  }, [isOpen]);
  const tooltip =
    usage.limits.length > 0
      ? `${usage.tooltip} · ${usage.limits
          .map(
            (limit) =>
              `${getUsageDetailLabel(limit.label, usage.meta)}: ${Math.round(limit.availablePercent)}% available${limit.resetLabel ? `, ${limit.resetLabel}` : ''}`,
          )
          .join(' · ')}`
      : usage.tooltip;
  // Only ChatGPT carries a usage status; its balance and measured cost show in the popover.
  const creditBalance = usage.usageStatus ? formatChatgptCreditBalance(usage.usageStatus) : null;

  return (
    <div ref={root} className="studio-status-flyout-anchor relative">
      <Tooltip content={tooltip} position={popoverPlacement === 'top' ? 'top' : 'bottom'}>
        <Button
          variant="ghost"
          type="button"
          ref={trigger}
          onClick={() => setIsOpen(!isOpen)}
          aria-expanded={isOpen}
          aria-label={`${providerLabel} usage status${usage.usageCopy?.short ? `: ${usage.usageCopy.short}` : ''}`}
          className={className}
        >
          {children}
        </Button>
      </Tooltip>
      {isOpen && (
        <div
          role="region"
          aria-label={`${providerLabel} account usage`}
          className={`studio-status-flyout absolute left-0 z-[100] w-80 rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] bg-[color:var(--wb-panel)] p-4 shadow-xl ${popoverPlacement === 'top' ? 'bottom-9' : 'top-11'}`}
        >
          <div className="flex items-center justify-between">
            <strong>{providerLabel} account usage</strong>
            <Button
              variant="ghost"
              type="button"
              aria-label="Close usage"
              onClick={() => {
                setIsOpen(false);
                trigger.current?.focus();
              }}
            >
              Close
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
              {limit.label}: {Math.round(limit.availablePercent)}% available · {limit.resetLabel}
            </p>
          ))}
          {creditBalance ? <p className="my-2 text-sm">Credit balance: {creditBalance}</p> : null}
          {usage.usageStatus ? <ChatgptCreditCost className="mt-3" /> : null}
          <Button
            variant="ghost"
            type="button"
            onClick={() => {
              setIsOpen(false);
              onOpenDashboard();
            }}
            className="mt-3 text-sm underline"
          >
            Studio summary
          </Button>
        </div>
      )}
    </div>
  );
}
