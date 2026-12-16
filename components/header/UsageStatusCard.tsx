import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Fragment, useState, type ReactNode } from 'react';
import { formatChatgptCredits } from '../../packages/shared/src/chatgptUsage';
import type { StudioUsageSummary } from '../../lib/studioDiagnostics';
import { chatgptCreditBalanceLabel } from '../../lib/statusBarProjection';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import { useT } from '../../lib/i18n';
import { usageLimitLabel } from '../../lib/usageLabels';
import { cn } from '../../lib/utils';
import { ProviderGlyph } from '../ProviderBrandMark';
import {
  WidgetHeader,
  WidgetNotice,
  WidgetRow,
  WidgetRows,
  WidgetSettingsButton,
} from '../shell/widgetParts';
import Tooltip from '../StudioTooltip';
import { useChatgptCreditCost } from './ChatgptCreditCost';

interface UsageStatusCardProps {
  usage: StudioUsageSummary;
  providerId: string;
  providerLabel: string;
  /** The provider's state in one word, and the dot every surface gives it. */
  stateLabel: string;
  dotClass: string;
  className?: string;
  /** The trigger's accessible name: the provider's full status. */
  label: string;
  children: ReactNode;
}

const meterColor = (percent: number) =>
  percent <= 0
    ? 'bg-[color:var(--wb-danger)]'
    : percent <= 15
      ? 'bg-[color:var(--wb-warning)]'
      : 'bg-[color:var(--wb-accent-fill)]';

/** A provider's pill in the status bar and the panel with its usage windows and credits. */
export function UsageStatusCard({
  usage,
  providerId,
  providerLabel,
  stateLabel,
  dotClass,
  className,
  label,
  children,
}: UsageStatusCardProps) {
  const { t } = useT();
  const [isOpen, setIsOpen] = useState(false);
  // Studio measures the cost only for ChatGPT's own jobs.
  const costs = useChatgptCreditCost(isOpen && providerId === 'chatgpt');
  const credits = usage.usageStatus
    ? chatgptCreditBalanceLabel(usage.usageStatus)
    : (usage.credits ?? null);
  const measured = (costs ?? []).filter((cost) => cost.perImage !== null).slice(0, 3);
  const copy = usage.usageCopy;
  // The rows say what is left and when it renews; the sentence says what that does to jobs.
  const problem = copy && (copy.tone === 'warning' || copy.tone === 'danger') ? copy : null;
  const nothing = !usage.limits.length && !problem;
  // Every row is a window here, so its name alone says which.
  const limits = usage.limits.map((limit) => ({
    ...limit,
    name: usageLimitLabel(limit.label.replace(/ window$/, '')),
  }));
  const tooltip = [
    providerLabel,
    ...limits.map((limit) =>
      t(limit.resetLabel ? 'usage.limitDetailReset' : 'usage.limitDetail', {
        label: limit.name,
        percent: Math.round(limit.availablePercent),
        reset: limit.resetLabel ?? '',
      }),
    ),
    ...(nothing ? [usage.tooltip] : []),
  ].join(' · ');

  return (
    <div className="relative">
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <Tooltip content={tooltip} position="top" hidden={isOpen}>
          <PopoverTrigger
            render={<Button variant="ghost" />}
            type="button"
            aria-expanded={isOpen}
            aria-label={label}
            className={className}
          >
            {children}
          </PopoverTrigger>
        </Tooltip>
        <PopoverContent
          side="top"
          align="start"
          aria-label={t('header.usage.accountUsage', { provider: providerLabel })}
          className="w-88 max-w-[92vw] p-3 text-xs"
        >
          <WidgetHeader
            icon={<ProviderGlyph providerId={providerId} size={20} />}
            title={providerLabel}
            action={
              <WidgetSettingsButton
                label={t('header.usage.settings')}
                onClick={() => {
                  setIsOpen(false);
                  openStudioSettings('providers', 'accounts');
                }}
              />
            }
          >
            <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', dotClass)} />
            <span className="truncate">
              {[
                problem?.short ?? stateLabel,
                usage.plan ? t('header.usage.plan', { plan: usage.plan }) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </WidgetHeader>

          {problem ? (
            <WidgetNotice tone={problem.tone === 'danger' ? 'danger' : 'warning'}>
              {t(
                problem.state === 'exhausted'
                  ? 'usageCopy.exhausted'
                  : problem.blocksGeneration
                    ? 'usageCopy.stopLine'
                    : 'usageCopy.spends',
              )}
            </WidgetNotice>
          ) : null}
          {nothing ? (
            <p className="m-0 text-[color:var(--wb-muted)]" aria-busy={usage.isLoading}>
              {usage.isLoading ? usage.value : usage.tooltip}
            </p>
          ) : null}

          {limits.length ? (
            <dl
              className="comfy-fade m-0 grid grid-cols-[auto_minmax(2.5rem,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-[var(--wb-radius)] bg-[color-mix(in_srgb,var(--wb-ink)_5%,transparent)] px-3 py-2.5"
              data-tooltip={t('header.usage.windowNote')}
            >
              {limits.map((limit) => {
                const percent = Math.max(0, Math.min(100, Math.round(limit.availablePercent)));
                const left = t('statusBar.provider.percentLeft', { percent });
                return (
                  <Fragment key={limit.id}>
                    <dt className="text-[color:var(--wb-muted)]">{limit.name}</dt>
                    <dd
                      role="meter"
                      aria-label={limit.name}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percent}
                      aria-valuetext={left}
                      className="m-0 h-1.5 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--wb-ink)_14%,transparent)]"
                    >
                      <span
                        className={cn('block h-full rounded-full', meterColor(percent))}
                        style={{ inlineSize: `${percent}%` }}
                      />
                    </dd>
                    <dd className="m-0 text-right whitespace-nowrap text-[color:var(--wb-ink)] tabular-nums">
                      {left}
                    </dd>
                    {limit.resetLabel ? (
                      <dd className="col-span-2 col-start-2 m-0 -mt-1.5 text-right text-[color:var(--wb-muted)] tabular-nums">
                        {limit.resetLabel}
                      </dd>
                    ) : null}
                  </Fragment>
                );
              })}
            </dl>
          ) : null}

          {credits || measured.length ? (
            <WidgetRows>
              {credits ? (
                <WidgetRow
                  label={t('header.usage.credits')}
                  note={t('header.usage.creditsNote')}
                  className="tabular-nums"
                >
                  {credits}
                </WidgetRow>
              ) : null}
              {measured.length ? (
                <WidgetRow
                  label={t('header.usage.imageCost')}
                  note={t('header.usage.imageCostNote')}
                  className="tabular-nums"
                >
                  {measured.map((cost) => (
                    <span key={cost.imageModel} className="block">
                      {t('header.usage.imageCostValue', {
                        credits: formatChatgptCredits(cost.perImage ?? 0),
                      })}{' '}
                      <span className="whitespace-nowrap text-[color:var(--wb-muted)]">
                        {cost.imageModel}
                      </span>
                    </span>
                  ))}
                </WidgetRow>
              ) : null}
            </WidgetRows>
          ) : null}
        </PopoverContent>
      </Popover>
    </div>
  );
}
