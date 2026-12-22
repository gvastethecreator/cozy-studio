import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  IconCheck as Check,
  IconCopyFilled as CopyIcon,
  IconExternalLink as OpenNewWindow,
} from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import type {
  SubscriptionAuthPublicStatus,
  SubscriptionProviderId,
} from '../../packages/shared/src/subscriptionAuth';
import {
  cancelSubscriptionAuth,
  getSubscriptionAuthStatus,
  logoutSubscriptionAuth,
  startSubscriptionAuth,
} from '../../services/studio-api/auth';
import { createStudioEventStream } from '../../services/studioEventSource';
import { subscriptionAuthPillClass } from '../../lib/providerBrand';
import { t } from '../../lib/i18n';
import {
  subscriptionAuthOpenLabel,
  subscriptionAuthStatusLabel,
} from '../../lib/subscriptionAuthUi';
import { localizedServerText } from '../../lib/serverText';

export function useSubscriptionAuth(providerId: SubscriptionProviderId) {
  const [status, setStatus] = useState<SubscriptionAuthPublicStatus | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadStatus = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoadingStatus(true);
      setError(null);
      try {
        const next = await getSubscriptionAuthStatus(providerId, { signal });
        if (signal?.aborted) return;
        setStatus(next);
      } catch (loadError) {
        if (signal?.aborted) return;
        setError(loadError instanceof Error ? loadError.message : t('settings.account.loadFailed'));
      } finally {
        // react-doctor-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- already in finally; aborted superseded requests must not reset a current provider load
        if (!signal?.aborted) setIsLoadingStatus(false);
      }
    },
    [providerId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadStatus(controller.signal);
    return () => controller.abort();
  }, [loadStatus]);

  // User actions invalidate every read in flight: a slow poll or SSE refetch that started before
  // the click must not resurrect the state the action just left (Cancel resurrects "pending").
  const actionSeq = useRef(0);

  useEffect(() => {
    const stream = createStudioEventStream();
    const unsubscribe = stream.onAuthUpdated((payload) => {
      if (payload.providerId !== providerId) return;
      const seq = actionSeq.current;
      void getSubscriptionAuthStatus(providerId)
        .then((next) => {
          if (seq !== actionSeq.current) return;
          setStatus(next);
          setError(null);
        })
        .catch(() => undefined);
    });
    return () => {
      unsubscribe();
      stream.close();
    };
  }, [providerId]);

  useEffect(() => {
    if (status?.status !== 'pending') return;
    let tickController: AbortController | null = null;
    const timer = window.setInterval(() => {
      tickController?.abort();
      tickController = new AbortController();
      const signal = tickController.signal;
      const seq = actionSeq.current;
      void getSubscriptionAuthStatus(providerId, { signal })
        .then((next) => {
          if (signal.aborted || seq !== actionSeq.current) return;
          setStatus(next);
          setError(null);
        })
        .catch(() => undefined);
    }, 1500);
    return () => {
      window.clearInterval(timer);
      tickController?.abort();
    };
  }, [status?.status, providerId]);

  const statusLabel = subscriptionAuthStatusLabel(status?.status ?? null);
  const browserUrl = status?.authorizationUrl || status?.verificationUrl || null;
  const signInDisabled = busy || isLoadingStatus || status?.status === 'pending';

  const run = async (work: () => Promise<SubscriptionAuthPublicStatus>) => {
    actionSeq.current += 1;
    setBusy(true);
    setError(null);
    try {
      const next = await work();
      // The action settled: reads that started while it travelled still carry the pre-action
      // state, so they become stale now even though they began after the first bump.
      actionSeq.current += 1;
      setStatus(next);
    } catch (actionError) {
      setError(
        actionError instanceof Error ? actionError.message : t('settings.account.signInFailed'),
      );
    } finally {
      setBusy(false);
    }
  };

  const copyCode = async () => {
    if (!status?.userCode) return;
    try {
      await navigator.clipboard.writeText(status.userCode);
      setError(null);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
      setError(t('settings.account.copyFailed'));
    }
  };

  return {
    status,
    error,
    copied,
    busy,
    isLoadingStatus,
    browserUrl,
    statusLabel,
    signInDisabled,
    run,
    copyCode,
    loadStatus,
  };
}

export type SubscriptionAuth = ReturnType<typeof useSubscriptionAuth>;

function PendingSubscriptionAuth({
  providerId,
  status,
  browserUrl,
  busy,
  copied,
  copyCode,
  run,
}: {
  providerId: SubscriptionProviderId;
  status: SubscriptionAuthPublicStatus;
  browserUrl: string;
  busy: boolean;
  copied: boolean;
  copyCode: () => Promise<void>;
  run: (work: () => Promise<SubscriptionAuthPublicStatus>) => Promise<void>;
}) {
  const statusLabel = subscriptionAuthStatusLabel(status.status);
  return (
    <div className="grid gap-(--space-3) rounded-[var(--wb-radius)] bg-accent-tint p-(--space-3)">
      <div className="flex flex-wrap items-start justify-between gap-(--space-2)">
        <p className="text-xs leading-relaxed text-[color:var(--wb-ink)]">
          {status.userCode
            ? t('settings.account.confirmCode')
            : t('settings.account.approveAccess')}
        </p>
        <Badge tone="info">{statusLabel}</Badge>
      </div>
      {status.userCode ? (
        <div className="flex items-center gap-(--space-2)">
          <code className="min-w-0 flex-1 truncate rounded-[var(--wb-radius)] bg-[color:var(--wb-well)] px-(--space-3) py-(--space-2) font-mono text-sm tracking-normal text-[color:var(--wb-ink)]">
            {status.userCode}
          </code>
          <Button
            variant="ghost"
            type="button"
            onClick={() => void copyCode()}
            aria-label={t('settings.account.copyCodeLabel')}
            size="icon-sm"
          >
            {copied ? <Check width={15} height={15} /> : <CopyIcon width={15} height={15} />}
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-(--space-2)">
        <Button size="sm" className="grow" asChild>
          <a href={browserUrl} target="_blank" rel="noreferrer">
            <OpenNewWindow width={14} height={14} />
            {subscriptionAuthOpenLabel(providerId)}
          </a>
        </Button>
        <Button
          variant="ghost"
          type="button"
          disabled={busy}
          onClick={() => void run(() => cancelSubscriptionAuth(providerId))}
          size="sm"
        >
          {t('confirm.cancel')}
        </Button>
      </div>
    </div>
  );
}

function SubscriptionAccountAction({
  status,
  busy,
  isLoadingStatus,
  providerId,
  loadStatus,
  run,
  signInDisabled,
}: Pick<
  ReturnType<typeof useSubscriptionAuth>,
  'status' | 'busy' | 'isLoadingStatus' | 'loadStatus' | 'run' | 'signInDisabled'
> & { providerId: SubscriptionProviderId }) {
  return (
    <>
      {status?.status === 'logged_in' ? (
        <Button
          variant="outline"
          type="button"
          disabled={busy}
          onClick={() => void run(() => logoutSubscriptionAuth(providerId))}
          size="sm"
          className="settings-auth-remove"
        >
          {t('settings.account.signOut')}
        </Button>
      ) : status === null ? (
        <Button
          variant="ghost"
          type="button"
          disabled={busy || isLoadingStatus}
          onClick={() => void loadStatus()}
          size="sm"
        >
          {isLoadingStatus
            ? t('settings.account.loadingStatus')
            : t('settings.account.retryStatus')}
        </Button>
      ) : (
        <Button
          variant="default"
          type="button"
          disabled={signInDisabled}
          onClick={() => void run(() => startSubscriptionAuth(providerId))}
          size="sm"
        >
          {t('settings.account.signIn')}
        </Button>
      )}
    </>
  );
}

interface SubscriptionAuthProps {
  providerId: SubscriptionProviderId;
  compact?: boolean;
  /** The provider already runs another way (CLI or key), so signing in is extra. */
  optional?: boolean;
  /** Why the provider cannot generate, shown as the tooltip of its status. */
  statusHint?: string;
}

export function SubscriptionAuthControls(props: SubscriptionAuthProps) {
  return <SubscriptionAuthView {...props} auth={useSubscriptionAuth(props.providerId)} />;
}

/** The account of a sign-in someone else holds, such as a provider row with its own Sign in. */
export function SubscriptionAuthView({
  auth,
  providerId,
  compact = false,
  optional = false,
  statusHint,
  signInOutside = false,
}: SubscriptionAuthProps & {
  auth: SubscriptionAuth;
  /** The row above has the Sign in button, so a signed-out account shows nothing here. */
  signInOutside?: boolean;
}) {
  const {
    status,
    error,
    copied,
    busy,
    isLoadingStatus,
    browserUrl,
    statusLabel,
    signInDisabled,
    run,
    copyCode,
    loadStatus,
  } = auth;
  const signedIn = status?.status === 'logged_in' || status?.status === 'pending';
  const message = error || localizedServerText(status?.lastErrorText, status?.lastError ?? '');
  if (signInOutside && !signedIn && !message) return null;

  return (
    <div
      className="settings-account-auth"
      data-compact={compact || undefined}
      data-has-account={status?.status === 'logged_in' && status.accountLabel ? true : undefined}
    >
      {status?.status === 'pending' && browserUrl ? (
        <PendingSubscriptionAuth
          providerId={providerId}
          status={status}
          browserUrl={browserUrl}
          busy={busy}
          copied={copied}
          copyCode={copyCode}
          run={run}
        />
      ) : signInOutside && !signedIn ? null : (
        <div className="settings-account-auth-row">
          <div className="settings-account-identity">
            <span className="settings-account-label">{t('settings.account.webAccount')}</span>
            <Badge
              className={cn('settings-account-status', subscriptionAuthPillClass(status?.status))}
              data-tooltip={statusHint}
            >
              {optional && status?.status === 'logged_out'
                ? t('settings.providers.signInOptional')
                : statusLabel}
            </Badge>
            {status?.accountLabel && (
              <span className="settings-account-name">{status.accountLabel}</span>
            )}
          </div>
          <SubscriptionAccountAction
            status={status}
            busy={busy}
            isLoadingStatus={isLoadingStatus}
            providerId={providerId}
            loadStatus={loadStatus}
            run={run}
            signInDisabled={signInDisabled}
          />
        </div>
      )}
      <span role="status" aria-live="polite" className="sr-only">
        {copied ? t('settings.account.codeCopied') : ''}
      </span>
      {message ? (
        <p role="alert" className="text-xs leading-relaxed text-[color:var(--wb-danger)] ">
          {message}
        </p>
      ) : null}
      {providerId === 'google' && (
        <p className="settings-account-note">{t('settings.account.googleBilling')}</p>
      )}
    </div>
  );
}
