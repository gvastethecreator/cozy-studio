import { Button } from '@/components/ui/button';
import {
  IconClipboardCheckFilled as ClipboardCheck,
  IconClipboardFilled as Clipboard,
  IconExternalLink as OpenNewWindow,
  IconPlayerPlayFilled as Play,
  IconPlugConnected as ConnectIcon,
  IconRefresh as RefreshCw,
} from '@tabler/icons-react';
import React from 'react';
import { useT } from '../../lib/i18n';
import { providerBrandChipLabel } from '../../lib/providerBrand';
import {
  ONBOARDING_CODEX_INSTALL_URL,
  type ChatgptUsageCopy,
  type HealthResponse,
  type LocalCodexSessionResponse,
  type OnboardingProbe,
} from '../../packages/shared/src';
import type {
  GenerationProviderCapabilitiesResponse,
  GenerationProviderCapability,
  GenerationProviderRuntimePreflight,
  GenerationProviderRuntimePreflightResponse,
} from '../../packages/shared/src/providerCapabilities';
import { cancelSubscriptionAuth, startSubscriptionAuth } from '../../services/studio-api/auth';
import {
  launchAntigravityLoginTerminal,
  refreshAntigravityProviderRuntime,
} from '../../services/studio-api/providers';
import { ProviderBrandMark } from '../ProviderBrandMark';
import { useSubscriptionAuth } from '../settings/SubscriptionAuthControls';
import {
  OnboardingSectionCard,
  OnboardingStatusPill,
  type OnboardingPillTone,
} from './OnboardingPrimitives';

function ProviderMiniCard({
  providerId,
  title,
  badge,
  pill,
  canExecute,
  capabilityStatus,
  meta,
  detail,
  children,
  actions,
}: {
  providerId: string;
  title: string;
  badge?: string;
  pill: { tone: OnboardingPillTone; label: string };
  canExecute?: boolean;
  capabilityStatus?: string;
  meta?: string | null;
  detail: string;
  children?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col justify-between gap-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3.5">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <ProviderBrandMark
              providerId={providerId}
              size="sm"
              canExecute={canExecute}
              status={capabilityStatus}
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h4 className="truncate text-sm font-semibold text-[color:var(--wb-ink)]">
                  {title}
                </h4>
                {badge ? (
                  <span className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--wb-muted)]">
                    {badge}
                  </span>
                ) : null}
              </div>
              {meta ? (
                <p className="mt-0.5 truncate text-xs text-[color:var(--wb-muted)]">{meta}</p>
              ) : null}
            </div>
          </div>
          <OnboardingStatusPill tone={pill.tone} label={pill.label} />
        </div>
        <p className="mt-2.5 text-xs leading-5 text-[color:var(--wb-muted)]">{detail}</p>
        {children}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 pt-1">{actions}</div> : null}
    </div>
  );
}

function ChatGptProviderCard({
  isReady,
  isDefault,
  usage,
  onRefresh,
  onOpenSettings,
}: {
  isReady: boolean;
  isDefault: boolean;
  usage: ChatgptUsageCopy | null;
  onRefresh: () => void;
  onOpenSettings: () => void;
}) {
  const { t } = useT();
  const { status, error, copied, busy, isLoadingStatus, browserUrl, run, copyCode, loadStatus } =
    useSubscriptionAuth('codex');
  const state = status?.status ?? null;
  const pending = state === 'pending' && browserUrl ? status : null;

  const refreshReadiness = React.useEffectEvent(() => {
    if (!isReady) onRefresh();
  });
  React.useEffect(() => {
    if (state === 'logged_in') refreshReadiness();
  }, [state]);

  const pill: { tone: OnboardingPillTone; label: string } = pending
    ? { tone: 'info', label: 'Waiting' }
    : state === 'logged_in'
      ? { tone: 'ready', label: 'Ready' }
      : state === 'refresh_failed'
        ? { tone: 'error', label: 'Sign in needed' }
        : state === null && isLoadingStatus
          ? { tone: 'checking', label: 'Checking' }
          : state === null
            ? { tone: 'error', label: 'Unavailable' }
            : { tone: 'warning', label: 'Sign in needed' };

  const detail = pending
    ? pending.userCode
      ? t('onboarding.chatgpt.pendingCode')
      : t('onboarding.chatgpt.pendingApprove')
    : state === 'logged_in'
      ? usage?.line
        ? `${
            status?.accountLabel
              ? t('onboarding.chatgpt.signedInAsShort', { account: status.accountLabel })
              : t('onboarding.chatgpt.signedInShort')
          } ${usage.line}`
        : status?.accountLabel
          ? t('onboarding.chatgpt.signedInAs', { account: status.accountLabel })
          : t('onboarding.chatgpt.signedIn')
      : state === 'refresh_failed'
        ? t('onboarding.chatgpt.expired')
        : state === null && !isLoadingStatus
          ? t('onboarding.chatgpt.statusError')
          : state === null
            ? t('onboarding.chatgpt.checking')
            : t('onboarding.chatgpt.signedOut');

  const alert = error || status?.lastError;

  const actions = pending ? (
    <>
      <a
        href={browserUrl ?? undefined}
        target="_blank"
        rel="noreferrer"
        className="studio-primary-control inline-flex h-9 items-center gap-1.5 rounded-[var(--wb-radius)] px-3 text-xs font-semibold"
      >
        <OpenNewWindow width={14} height={14} aria-hidden="true" />
        {t('onboarding.chatgpt.open')}
      </a>
      <Button
        variant="secondary"
        size="sm"
        type="button"
        disabled={busy}
        onClick={() => void run(() => cancelSubscriptionAuth('codex'))}
      >
        {t('onboarding.chatgpt.cancel')}
      </Button>
    </>
  ) : state === 'logged_in' ? (
    <Button variant="secondary" size="sm" type="button" onClick={onOpenSettings}>
      {t('onboarding.manage')}
    </Button>
  ) : state === null && !isLoadingStatus ? (
    <Button variant="secondary" size="sm" type="button" onClick={() => void loadStatus()}>
      {t('onboarding.retry')}
    </Button>
  ) : (
    <>
      <Button
        variant="default"
        size="sm"
        type="button"
        disabled={busy || isLoadingStatus}
        onClick={() => void run(() => startSubscriptionAuth('codex'))}
      >
        {state === 'refresh_failed'
          ? t('onboarding.chatgpt.signInAgain')
          : t('onboarding.chatgpt.signIn')}
      </Button>
      <Button variant="ghost" size="sm" type="button" onClick={onOpenSettings}>
        {t('onboarding.otherProvider')}
      </Button>
    </>
  );

  return (
    <ProviderMiniCard
      providerId="chatgpt"
      title={providerBrandChipLabel('chatgpt')}
      badge={isDefault ? 'Default' : 'Recommended'}
      pill={pill}
      canExecute={state === 'logged_in'}
      capabilityStatus={state === 'logged_in' ? 'active' : 'not_configured'}
      meta={status?.accountLabel ?? 'ChatGPT HTTP subscription'}
      detail={detail}
      actions={actions}
    >
      {pending?.userCode ? (
        <div className="mt-2.5 flex items-center gap-2">
          <code className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-2.5 py-1 font-mono text-sm font-semibold tracking-wider text-[color:var(--wb-ink)]">
            {pending.userCode}
          </code>
          <Button
            variant="secondary"
            size="icon-sm"
            type="button"
            onClick={() => void copyCode()}
            aria-label={t('onboarding.chatgpt.copyCode')}
          >
            {copied ? (
              <ClipboardCheck width={14} height={14} />
            ) : (
              <Clipboard width={14} height={14} />
            )}
          </Button>
          <span role="status" aria-live="polite" className="sr-only">
            {copied ? t('onboarding.chatgpt.codeCopied') : ''}
          </span>
        </div>
      ) : null}
      {alert ? (
        <p role="alert" className="mt-2 text-xs leading-5 text-[color:var(--wb-danger)]">
          {alert}
        </p>
      ) : null}
    </ProviderMiniCard>
  );
}

function CodexCliProviderCard({
  capability,
  preflight,
  health,
  localCodexSession,
  chatgptReady,
  isChecking,
  isStartingAppServer,
  onStartAppServer,
  onOpenSettings,
}: {
  capability?: GenerationProviderCapability;
  preflight?: GenerationProviderRuntimePreflight;
  health: HealthResponse | null;
  localCodexSession: LocalCodexSessionResponse | null;
  chatgptReady: boolean;
  isChecking: boolean;
  isStartingAppServer: boolean;
  onStartAppServer: () => void;
  onOpenSettings: () => void;
}) {
  const cliAvailable = Boolean(
    health?.codexCli.available ?? preflight?.localRuntimeState === 'configured',
  );
  const appServerRunning = Boolean(health?.appServer.running);
  const runtimeBlocked = Boolean(health?.codexRuntime && !health.codexRuntime.canRunJobs);
  const sessionReady = Boolean(localCodexSession?.canRunLocalJobs);
  const isReady = Boolean(
    capability?.canExecute || (cliAvailable && appServerRunning && sessionReady),
  );

  const pill: { tone: OnboardingPillTone; label: string } =
    isChecking && !health
      ? { tone: 'checking', label: 'Checking' }
      : isReady
        ? { tone: 'ready', label: 'Ready' }
        : runtimeBlocked
          ? { tone: 'error', label: 'Needs repair' }
          : !cliAvailable
            ? { tone: 'muted', label: 'Optional' }
            : { tone: 'warning', label: 'Sign in needed' };

  const metaParts = [
    cliAvailable
      ? health?.codexCli.version
        ? `CLI ${health.codexCli.version}`
        : 'CLI available'
      : 'CLI not detected',
    appServerRunning ? 'app-server running' : 'app-server stopped',
  ];

  const detail = isReady
    ? 'Local Codex CLI and app-server session are ready.'
    : runtimeBlocked
      ? (health?.codexRuntime.recommendedAction ?? 'Repair the local Codex runtime.')
      : !cliAvailable
        ? chatgptReady
          ? 'Optional. ChatGPT HTTP works without Codex CLI.'
          : 'Install Codex CLI if you want to run jobs through codex app-server.'
        : !appServerRunning
          ? chatgptReady
            ? 'Optional for ChatGPT HTTP. Start app-server only if using Codex CLI jobs.'
            : 'Start codex app-server to check or use your local Codex CLI session.'
          : (localCodexSession?.error ??
            'Sign in inside Codex CLI (`codex login`) to run Codex provider jobs.');

  const actions = (
    <>
      {!cliAvailable ? (
        <a
          href={ONBOARDING_CODEX_INSTALL_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-9 items-center gap-1.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-3 text-xs font-semibold text-[color:var(--wb-ink)] transition-colors hover:bg-[color-mix(in_srgb,var(--wb-ink)_6%,transparent)]"
        >
          Install Codex CLI
          <OpenNewWindow width={13} height={13} aria-hidden="true" />
        </a>
      ) : !appServerRunning && !runtimeBlocked ? (
        <Button
          variant="secondary"
          size="sm"
          type="button"
          disabled={isStartingAppServer}
          onClick={onStartAppServer}
          className="gap-1.5"
        >
          <Play width={13} height={13} />
          {isStartingAppServer ? 'Starting…' : 'Start app-server'}
        </Button>
      ) : null}
      <Button variant="ghost" size="sm" type="button" onClick={onOpenSettings}>
        Manage
      </Button>
    </>
  );

  return (
    <ProviderMiniCard
      providerId="codex"
      title="Codex CLI"
      badge={capability?.isDefault ? 'Default' : undefined}
      pill={pill}
      canExecute={isReady}
      capabilityStatus={capability?.status ?? (isReady ? 'active' : 'not_configured')}
      meta={metaParts.join(' · ')}
      detail={detail}
      actions={actions}
    />
  );
}

function GoogleProviderCard({
  capability,
  preflight,
  isLoading,
  onOpenSettings,
}: {
  capability?: GenerationProviderCapability;
  preflight?: GenerationProviderRuntimePreflight;
  isLoading: boolean;
  onOpenSettings: () => void;
}) {
  const isReady = Boolean(capability?.canExecute);
  const pill: { tone: OnboardingPillTone; label: string } =
    isLoading && !capability
      ? { tone: 'checking', label: 'Checking' }
      : isReady
        ? { tone: 'ready', label: 'Ready' }
        : { tone: 'warning', label: 'Sign in needed' };

  const meta =
    preflight?.secretState === 'configured'
      ? `API key configured${preflight.secretSource ? ` (${preflight.secretSource})` : ''}`
      : preflight?.subscriptionAuthReady
        ? 'Google Cloud OAuth connected'
        : 'Gemini API key or Google Cloud OAuth';

  const detail = isReady
    ? capability?.detail || 'Google image generation is configured and ready.'
    : 'Add a Gemini API key from Google AI Studio or connect OAuth in Studio Settings.';

  return (
    <ProviderMiniCard
      providerId="google"
      title="Google"
      badge={capability?.isDefault ? 'Default' : undefined}
      pill={pill}
      canExecute={isReady}
      capabilityStatus={capability?.status ?? 'not_configured'}
      meta={meta}
      detail={detail}
      actions={
        <Button
          variant={isReady ? 'secondary' : 'default'}
          size="sm"
          type="button"
          onClick={onOpenSettings}
        >
          {isReady ? 'Manage' : 'Configure in Settings'}
        </Button>
      }
    />
  );
}

function AntigravityProviderCard({
  capability,
  preflight,
  isLoading,
  onRefreshProviders,
  onOpenSettings,
}: {
  capability?: GenerationProviderCapability;
  preflight?: GenerationProviderRuntimePreflight;
  isLoading: boolean;
  onRefreshProviders: () => Promise<void> | void;
  onOpenSettings: () => void;
}) {
  const [busyAction, setBusyAction] = React.useState<'login' | 'refresh' | null>(null);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const isReady = Boolean(capability?.canExecute);
  const cliMissing = preflight?.localRuntimeState === 'missing';

  const pill: { tone: OnboardingPillTone; label: string } =
    isLoading && !capability
      ? { tone: 'checking', label: 'Checking' }
      : isReady
        ? { tone: 'ready', label: 'Ready' }
        : cliMissing
          ? { tone: 'muted', label: 'CLI missing' }
          : { tone: 'warning', label: 'Sign in needed' };

  const meta = [
    preflight?.cliVersion
      ? `agy v${preflight.cliVersion}`
      : cliMissing
        ? 'agy CLI not detected'
        : 'agy CLI available',
    preflight?.defaultModel ? preflight.defaultModel : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const detail = isReady
    ? capability?.detail || 'Antigravity CLI is signed in and ready.'
    : cliMissing
      ? 'Install the Antigravity CLI (agy) to generate through your Antigravity quota.'
      : 'Sign in with Google through Antigravity CLI, then refresh status.';

  const handleLaunchLogin = async () => {
    setBusyAction('login');
    setError(null);
    setStatusMessage(null);
    try {
      const result = await launchAntigravityLoginTerminal();
      setStatusMessage(`Opened "${result.command}". Finish Google sign-in, then press Refresh.`);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not launch Antigravity login terminal.',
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
      await refreshAntigravityProviderRuntime();
      await onRefreshProviders();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not refresh Antigravity status.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <ProviderMiniCard
      providerId="antigravity"
      title="Antigravity"
      badge={capability?.isDefault ? 'Default' : undefined}
      pill={pill}
      canExecute={isReady}
      capabilityStatus={capability?.status ?? 'not_configured'}
      meta={meta}
      detail={detail}
      actions={
        <>
          {!isReady && !cliMissing ? (
            <Button
              variant="default"
              size="sm"
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleLaunchLogin()}
            >
              {busyAction === 'login' ? 'Opening…' : 'Sign in with Antigravity'}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleRefresh()}
            className="gap-1.5"
          >
            <RefreshCw
              width={13}
              height={13}
              className={busyAction === 'refresh' ? 'animate-spin' : undefined}
            />
            {busyAction === 'refresh' ? 'Refreshing…' : 'Refresh'}
          </Button>
          <Button variant="ghost" size="sm" type="button" onClick={onOpenSettings}>
            Manage
          </Button>
        </>
      }
    >
      {statusMessage ? (
        <p role="status" className="mt-2 text-xs leading-5 text-[color:var(--wb-info)]">
          {statusMessage}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-xs leading-5 text-[color:var(--wb-danger)]">
          {error}
        </p>
      ) : null}
    </ProviderMiniCard>
  );
}

/** Card 2: Providers & Authentication cards matching SettingsProvidersPanel without deprecated bloat. */
export function ProvidersAuthSection({
  offline,
  isReady,
  isChecking,
  isStartingAppServer,
  health,
  probe,
  localCodexSession,
  chatgptUsage,
  capabilities,
  preflight,
  isLoadingProviders,
  onRefresh,
  onRefreshProviders,
  onStartAppServer,
  onOpenSettings,
}: {
  offline: boolean;
  isReady: boolean;
  isChecking: boolean;
  isStartingAppServer: boolean;
  health: HealthResponse | null;
  probe: OnboardingProbe | null;
  localCodexSession: LocalCodexSessionResponse | null;
  chatgptUsage: ChatgptUsageCopy | null;
  capabilities: GenerationProviderCapabilitiesResponse | null;
  preflight: GenerationProviderRuntimePreflightResponse | null;
  isLoadingProviders: boolean;
  onRefresh: () => void;
  onRefreshProviders: () => Promise<void> | void;
  onStartAppServer: () => void;
  onOpenSettings: () => void;
}) {
  const capabilityMap = new Map(
    capabilities?.providers.map((provider) => [provider.providerId, provider]) ?? [],
  );
  const preflightMap = new Map(
    preflight?.providers.map((provider) => [provider.providerId, provider]) ?? [],
  );

  const chatgptReady = Boolean(
    capabilityMap.get('chatgpt')?.canExecute || probe?.facts.codexSubscriptionReady,
  );
  const trackedIds = ['chatgpt', 'codex', 'google', 'antigravity'] as const;
  const readyCount = trackedIds.filter((id) => {
    if (id === 'chatgpt') return chatgptReady;
    if (id === 'codex') {
      return Boolean(capabilityMap.get('codex')?.canExecute || localCodexSession?.canRunLocalJobs);
    }
    return Boolean(capabilityMap.get(id)?.canExecute);
  }).length;

  const sectionStatus: { tone: OnboardingPillTone; label: string } = offline
    ? { tone: 'muted', label: 'Offline' }
    : isLoadingProviders && !capabilities
      ? { tone: 'checking', label: 'Checking' }
      : readyCount > 0
        ? { tone: 'ready', label: `${readyCount} ready` }
        : { tone: 'warning', label: 'Sign in needed' };

  return (
    <OnboardingSectionCard
      step={2}
      icon={<ConnectIcon width={18} height={18} />}
      title="Providers & Authentication"
      subtitle="Sign in with ChatGPT for recommended HTTP generation, or configure Codex CLI, Google, and Antigravity."
      status={sectionStatus}
      headerAction={
        <Button variant="secondary" size="sm" type="button" onClick={onOpenSettings}>
          Open Providers
        </Button>
      }
    >
      {offline ? (
        <p className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3 text-sm text-[color:var(--wb-muted)]">
          Provider authentication checks are available once the local Studio server is online.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <ChatGptProviderCard
            isReady={isReady}
            isDefault={
              capabilityMap.get('chatgpt')?.isDefault ??
              (probe?.facts.selectedProviderId ?? 'chatgpt') === 'chatgpt'
            }
            usage={chatgptUsage}
            onRefresh={onRefresh}
            onOpenSettings={onOpenSettings}
          />
          <CodexCliProviderCard
            capability={capabilityMap.get('codex')}
            preflight={preflightMap.get('codex')}
            health={health}
            localCodexSession={localCodexSession}
            chatgptReady={chatgptReady}
            isChecking={isChecking}
            isStartingAppServer={isStartingAppServer}
            onStartAppServer={onStartAppServer}
            onOpenSettings={onOpenSettings}
          />
          <GoogleProviderCard
            capability={capabilityMap.get('google')}
            preflight={preflightMap.get('google')}
            isLoading={isLoadingProviders}
            onOpenSettings={onOpenSettings}
          />
          <AntigravityProviderCard
            capability={capabilityMap.get('antigravity')}
            preflight={preflightMap.get('antigravity')}
            isLoading={isLoadingProviders}
            onRefreshProviders={onRefreshProviders}
            onOpenSettings={onOpenSettings}
          />
        </div>
      )}
    </OnboardingSectionCard>
  );
}
