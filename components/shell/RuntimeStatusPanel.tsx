import { PopoverContent } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { type ReactNode } from 'react';
import { IconX as X } from '@tabler/icons-react';

import type { StudioCommandCenterProjection } from '../../lib/commandCenterProjection';
import type { StudioRuntimeStatusItem, StudioUsageSummary } from '../../lib/studioDiagnostics';
import { formatDateTime, t, useT } from '../../lib/i18n';
import { providerRuntimeStatusDotClass } from '../../lib/providerBrand';
import { cn } from '../../lib/utils';
import { useWorkerDiagnostics } from '../../hooks/useWorkerDiagnostics';
import { ProviderBrandMark } from '../ProviderBrandMark';
import { usageLimitLabel } from '../../lib/usageLabels';

/** What the status button reports beyond the provider pills. */
export interface RuntimeStatusDetails {
  statusItems: StudioRuntimeStatusItem[];
  /** Running jobs with no update for 30 minutes. */
  stuckJobCount: number;
  lastJobError: { message: string; at: string } | null;
}

export interface RuntimeRestartAction {
  /** Why Studio cannot restart now; null leaves the reason line out. */
  reason: string | null;
  disabled: boolean;
  error: string | null;
  onRestart: () => void;
}

const ROW = 'flex items-start justify-between gap-3 py-1.5';
const BUTTON =
  'min-h-8 rounded-[var(--wb-radius)] border border-[color:var(--wb-border)] px-2.5 text-xs text-[color:var(--wb-ink)] hover:bg-[color-mix(in_srgb,var(--wb-ink)_8%,transparent)]';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-[color:var(--wb-line)] pt-2">
      <h4 className="text-[length:var(--wbp-label)] font-semibold text-[color:var(--wb-muted)]">
        {title}
      </h4>
      {children}
    </section>
  );
}

function usageLine(usage: StudioUsageSummary | undefined) {
  if (!usage) return null;
  if (usage.usageCopy?.line) return usage.usageCopy.line;
  if (usage.tone === 'offline') return usage.tooltip;
  const limits = usage.limits.map((limit) =>
    [
      usageLimitLabel(limit.label),
      t('statusBar.provider.percentLeft', { percent: Math.round(limit.availablePercent) }),
      limit.resetLabel,
    ]
      .filter(Boolean)
      .join(' · '),
  );
  return limits.length ? limits.join(' · ') : usage.tooltip;
}

/**
 * The status button's panel: server, each provider, usage and credits, jobs that need attention and
 * the last error. The welcome steps stay in the setup guide.
 */
export function RuntimeStatusPanel({
  commandCenter,
  providerUsage,
  details,
  onClose,
  onOpenSettings,
  onOpenSetupGuide,
  onOpenJobs,
  restart,
}: {
  commandCenter: StudioCommandCenterProjection;
  providerUsage: Partial<Record<'codex' | 'chatgpt' | 'antigravity', StudioUsageSummary>>;
  details: RuntimeStatusDetails;
  onClose: () => void;
  onOpenSettings?: () => void;
  onOpenSetupGuide: () => void;
  onOpenJobs: () => void;
  restart: RuntimeRestartAction;
}) {
  const { t } = useT();
  const worker = useWorkerDiagnostics();
  const backend = details.statusItems.find((item) => item.key === 'backend');
  const serverUp = backend?.tone === 'success';
  const { activeCount, reviewCount } = commandCenter.queue;
  const pauses = Object.values(worker.status?.pausedProviders ?? {});
  const usages = (['chatgpt', 'codex', 'antigravity'] as const).flatMap((id) => {
    const line = usageLine(providerUsage[id]);
    const label = id === 'chatgpt' ? 'ChatGPT' : id === 'codex' ? 'Codex' : 'Antigravity';
    return line ? [{ id, line, label }] : [];
  });

  return (
    <PopoverContent
      side="top"
      align="end"
      initialFocus="content"
      aria-label={t('statusBar.landmark')}
      className="studio-status-flyout max-h-[min(70vh,560px)] w-[min(22rem,calc(100vw-1.5rem))] gap-2 overflow-y-auto p-3"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{t('statusBar.landmark')}</h3>
        <Button
          variant="ghost"
          type="button"
          aria-label={t('statusBar.runtime.close')}
          data-icon-action=""
          onClick={onClose}
          className="studio-hit-target rounded-[var(--wb-radius)] p-1 text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
        >
          <X width={16} height={16} />
        </Button>
      </div>

      <Section title={t('statusBar.runtime.server')}>
        <div className={ROW}>
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={cn(
                'size-2 shrink-0 rounded-full',
                serverUp
                  ? 'bg-[color:var(--wb-success)]'
                  : backend
                    ? 'bg-[color:var(--wb-danger)]'
                    : 'bg-[color:var(--wb-warning)]',
              )}
            />
            {t('statusBar.runtime.localServer')}
          </span>
          <span
            className={
              serverUp ? 'text-[color:var(--wb-success)]' : 'text-[color:var(--wb-danger)]'
            }
          >
            {backend
              ? t(serverUp ? 'onboarding.providers.comfy.connected' : 'settings.providers.offline')
              : t('onboarding.providers.status.checking')}
          </span>
        </div>
        {backend && !serverUp ? (
          <p className="text-[color:var(--wb-muted)]">{t('statusBar.runtime.unreachable')}</p>
        ) : null}
        <div className="flex items-center gap-3 py-1.5">
          <Button
            variant="ghost"
            type="button"
            disabled={restart.disabled}
            aria-describedby={restart.reason ? 'studio-restart-reason' : undefined}
            onClick={restart.onRestart}
            className={cn(BUTTON, 'shrink-0')}
          >
            {t('statusBar.restart.action')}
          </Button>
          {restart.reason ? (
            <span id="studio-restart-reason" className="text-[color:var(--wb-muted)]">
              {restart.reason}
            </span>
          ) : null}
        </div>
        {restart.error ? (
          <p role="alert" className="text-[color:var(--wb-danger)]">
            {restart.error}
          </p>
        ) : null}
      </Section>

      <Section title={t('settings.health.tile.providers')}>
        <ul className="m-0 list-none p-0">
          {commandCenter.providerOptions.map((provider) => (
            <li key={provider.id} className={ROW} data-tooltip={provider.tooltip}>
              <span className="flex min-w-0 items-center gap-2">
                <ProviderBrandMark providerId={provider.id} size="xs" />
                <span className="truncate">
                  {provider.shortLabel}
                  {provider.id === commandCenter.provider.id ? (
                    <small className="ml-1 text-[color:var(--wb-muted)]">
                      {t('settings.providers.defaultPill')}
                    </small>
                  ) : null}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-[color:var(--wb-muted)]">
                {provider.statusDetail}
                <span
                  aria-hidden="true"
                  className={cn('size-2 rounded-full', providerRuntimeStatusDotClass(provider))}
                />
              </span>
            </li>
          ))}
        </ul>
      </Section>

      {usages.length ? (
        <Section title={t('statusBar.runtime.usage')}>
          {usages.map((usage) => (
            <p key={usage.id} className="py-1">
              <strong className="font-semibold">{usage.label}:</strong> {usage.line}
            </p>
          ))}
        </Section>
      ) : null}

      <Section title={t('nav.jobs')}>
        <div className={ROW}>
          <span>
            {t('statusBar.activity.summary', {
              active: activeCount,
              activeCaption: t('statusBar.activity.activeCaption', { count: activeCount }),
              count: reviewCount,
            })}
          </span>
          <Button variant="ghost" type="button" onClick={onOpenJobs} className="underline">
            {t('statusBar.runtime.openJobs')}
          </Button>
        </div>
        {details.stuckJobCount > 0 ? (
          <p className="py-1 text-[color:var(--wb-warning)]">
            {t('statusBar.runtime.stuck', { count: details.stuckJobCount })}
          </p>
        ) : null}
        {pauses.map((pause) => (
          <p key={pause.message} className="py-1 text-[color:var(--wb-warning)]">
            {pause.message}
          </p>
        ))}
      </Section>

      {details.lastJobError ? (
        <Section title={t('statusBar.runtime.error')}>
          <p className="line-clamp-3 py-1 text-[color:var(--wb-danger)]">
            {details.lastJobError.message}
          </p>
          <p className="text-[color:var(--wb-muted)]">{formatDateTime(details.lastJobError.at)}</p>
        </Section>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2 border-t border-[color:var(--wb-line)] pt-2">
        <Button variant="ghost" type="button" onClick={onOpenSetupGuide} className={BUTTON}>
          {t('onboarding.settingsRow.title')}
        </Button>
        {onOpenSettings ? (
          <Button variant="ghost" type="button" onClick={onOpenSettings} className={BUTTON}>
            {t('nav.settings')}
          </Button>
        ) : null}
      </div>
    </PopoverContent>
  );
}
