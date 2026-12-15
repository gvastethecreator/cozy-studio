import { Button } from '@/components/ui/button';
import { useCallback, useEffect, useState } from 'react';

import {
  formatAntigravityModelLabel,
  formatAntigravityWindowLabel,
  type AntigravityModelOption,
  type AntigravityUsageStatus,
} from '../../packages/shared/src/antigravityUsage';
import type { GenerationProviderRuntimePreflight } from '../../packages/shared/src/providerCapabilities';
import {
  getAntigravityUsageStatus,
  launchAntigravityLoginTerminal,
  refreshAntigravityProviderRuntime,
} from '../../services/studio-api/providers';
import { t } from '../../lib/i18n';

export const ANTIGRAVITY_REFRESHED_EVENT = 'cozy:antigravity-refreshed';

function summarizeAntigravityUsageLine(usage: AntigravityUsageStatus | null): string | null {
  if (!usage?.available) return null;
  const byWindow = new Map<string, number>();
  for (const bucket of usage.buckets) {
    const key = formatAntigravityWindowLabel(bucket.window);
    const current = byWindow.get(key);
    if (current === undefined || bucket.remainingPercent < current) {
      byWindow.set(key, bucket.remainingPercent);
    }
  }
  const parts = Array.from(byWindow.entries()).map(
    ([label, remaining]) =>
      `${label}: ${t('statusBar.provider.percentLeft', { percent: Math.round(remaining) })}`,
  );
  if (usage.remainingCredits !== null) {
    parts.push(t('diag.g1Credits', { credits: usage.remainingCredits }));
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function AntigravityProviderControls({
  canExecute,
  localRuntimeState,
  cliVersion,
  defaultModel,
  availableModelOptions,
  onRefreshProviders,
}: {
  canExecute: boolean;
  localRuntimeState?: GenerationProviderRuntimePreflight['localRuntimeState'];
  cliVersion?: string | null;
  defaultModel?: string | null;
  availableModelOptions?: readonly AntigravityModelOption[];
  onRefreshProviders?: () => Promise<void> | void;
}) {
  const [usage, setUsage] = useState<AntigravityUsageStatus | null>(null);
  const [busyAction, setBusyAction] = useState<'login' | 'refresh' | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadUsage = useCallback(
    async (signal?: AbortSignal) => {
      if (!canExecute) {
        setUsage(null);
        return;
      }
      try {
        const next = await getAntigravityUsageStatus({ signal });
        if (signal?.aborted) return;
        setUsage(next);
      } catch {
        // Quota display is optional; keep card clean when offline or unavailable.
      }
    },
    [canExecute],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadUsage(controller.signal);
    return () => controller.abort();
  }, [loadUsage]);

  const handleLaunchLogin = async () => {
    setBusyAction('login');
    setError(null);
    setStatusMessage(null);
    try {
      const result = await launchAntigravityLoginTerminal();
      // The route answers 200 with `ok: false` when no terminal could be opened.
      if (result.ok)
        setStatusMessage(t('settings.antigravity.terminalOpened', { command: result.command }));
      else
        setError(
          result.command
            ? t('settings.antigravity.launchFailedRun', { command: result.command })
            : t('settings.antigravity.launchFailed'),
        );
    } catch (loginError) {
      setError(
        loginError instanceof Error ? loginError.message : t('settings.antigravity.launchFailed'),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefresh = async () => {
    setBusyAction('refresh');
    setError(null);
    setStatusMessage(null);
    try {
      const result = await refreshAntigravityProviderRuntime();
      setUsage(result.usage);
      await onRefreshProviders?.();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(ANTIGRAVITY_REFRESHED_EVENT));
      }
      const ready = result.capabilities.providers.find(
        (provider) => provider.providerId === 'antigravity',
      )?.canExecute;
      setStatusMessage(
        ready
          ? t('settings.antigravity.refreshedQuota')
          : t('settings.antigravity.refreshedPending'),
      );
    } catch (refreshError) {
      setError(
        refreshError instanceof Error
          ? refreshError.message
          : t('settings.antigravity.refreshFailed'),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const usageLine = summarizeAntigravityUsageLine(usage);
  const defaultModelLabel = defaultModel
    ? formatAntigravityModelLabel(
        defaultModel,
        availableModelOptions?.find((entry) => entry.id === defaultModel)?.label,
      )
    : null;
  const runtimeMetaLine = [
    cliVersion ? `agy v${cliVersion}` : null,
    defaultModelLabel ? `Default: ${defaultModelLabel}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const showLoginButton = !canExecute && localRuntimeState !== 'missing';

  return (
    <div className="settings-account-auth" data-compact="true">
      {runtimeMetaLine ? <p className="settings-google-meta">{runtimeMetaLine}</p> : null}
      {usageLine ? <p className="settings-google-meta">{usageLine}</p> : null}
      <div className="settings-google-actions">
        {showLoginButton ? (
          <Button
            variant="default"
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleLaunchLogin()}
            size="sm"
          >
            {busyAction === 'login'
              ? t('settings.antigravity.openingTerminal')
              : t('settings.antigravity.signIn')}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          type="button"
          disabled={busyAction !== null}
          onClick={() => void handleRefresh()}
          size="sm"
        >
          {busyAction === 'refresh'
            ? t('settings.antigravity.refreshing')
            : t('settings.antigravity.refresh')}
        </Button>
      </div>
      <p
        role="status"
        aria-live="polite"
        className={statusMessage ? 'settings-google-status' : 'sr-only'}
      >
        {statusMessage ?? ''}
      </p>
      {error ? (
        <p role="alert" className="text-[12px] leading-relaxed text-[color:var(--wb-danger)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
