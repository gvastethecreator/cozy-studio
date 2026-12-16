import type {
  AntigravityUsageStatus,
  ChatgptUsageStatus,
  HealthResponse,
  LocalCodexSessionResponse,
} from '../packages/shared/src';
import { formatAntigravityWindowLabel } from '../packages/shared/src/antigravityUsage';
import type { ChatgptUsageCopy } from '../packages/shared/src/chatgptUsage';
import { t } from './i18n';

export type StudioStatusTone = 'success' | 'warning' | 'danger';
export type StudioUsageTone = 'available' | 'neutral' | 'offline';
export type StudioRuntimeStatusKey = 'backend' | 'codexCli' | 'appServer' | 'localCodexSession';

export interface StudioRuntimeStatusItem {
  key: StudioRuntimeStatusKey;
  label: string;
  value: string;
  detail: string;
  tone: StudioStatusTone;
}

export interface StudioUsageSummary {
  value: string;
  meta: string;
  tooltip: string;
  unitLabel: string | null;
  limits: {
    id: string;
    label: string;
    availablePercent: number;
    usedPercent: number;
    resetLabel: string | null;
  }[];
  tone: StudioUsageTone;
  isLoading: boolean;
  /** The account's plan, when the provider names one. */
  plan?: string | null;
  /** Extra credits the provider reports apart from its windows. */
  credits?: string | null;
  /** The derived account usage state; null while offline or loading. */
  usageStatus?: ChatgptUsageStatus | null;
  /** The shared wording for that state with the user's credits policy, added by the shell. */
  usageCopy?: ChatgptUsageCopy | null;
}

export interface StudioDiagnosticsSnapshot {
  health: HealthResponse | null;
  backendConnected: boolean;
  hasFetchedDiagnostics: boolean;
  localCodexSession: LocalCodexSessionResponse | null;
  statusItems: StudioRuntimeStatusItem[];
  usage: StudioUsageSummary;
  providerUsage: Record<'codex' | 'chatgpt', StudioUsageSummary> & {
    antigravity?: StudioUsageSummary;
  };
}

interface BuildStudioDiagnosticsSnapshotArgs {
  health: HealthResponse | null;
  localCodexSession: LocalCodexSessionResponse | null;
  chatgptSession?: LocalCodexSessionResponse | null;
  hasFetchedDiagnostics: boolean;
  isBackendConnected: boolean;
}

export function formatCodexPlan(planType: string | null | undefined) {
  if (!planType) return t('diag.codexAccount');

  return planType
    .replace(/chatgpt/gi, 'ChatGPT')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatUsageBucket(usage: LocalCodexSessionResponse['usage']) {
  return usage?.limitName?.toLowerCase() === 'gpt-reserve' ? 'Luna Reserve' : null;
}

function formatResetLabel(resetsAt: number | null | undefined, now = Date.now()) {
  if (!resetsAt) return null;

  const resetMs = resetsAt * 1000;
  if (!Number.isFinite(resetMs)) return null;

  const remainingMinutes = Math.max(0, Math.ceil((resetMs - now) / 60000));
  if (remainingMinutes < 60) return t('diag.reset.minutes', { value: remainingMinutes });

  const remainingHours = Math.ceil(remainingMinutes / 60);
  if (remainingHours < 48) return t('diag.reset.hours', { value: remainingHours });

  return t('diag.reset.days', { value: Math.ceil(remainingHours / 24) });
}

function summarizeProviderUsage(
  provider: 'Codex' | 'ChatGPT',
  session: LocalCodexSessionResponse | null,
  connected: boolean,
  isLoading: boolean,
): StudioUsageSummary {
  const limits =
    session?.usage?.limits?.map((limit) => ({
      id: limit.id,
      label: limit.label,
      availablePercent: limit.availablePercent,
      usedPercent: limit.usedPercent,
      resetLabel: formatResetLabel(limit.resetsAt),
    })) ?? [];
  return {
    value: !connected
      ? t('diag.offline')
      : isLoading
        ? t('diag.checking')
        : (session?.usage?.display ?? t('diag.unavailable')),
    meta: provider,
    tooltip: !connected
      ? t('diag.usage.offline', { provider })
      : session?.error
        ? t('diag.usage.error', { provider, error: session.error })
        : session?.usage
          ? t('diag.usage.account', { provider, plan: formatCodexPlan(session.planType) })
          : t('diag.usage.none', { provider }),
    unitLabel: session?.usage?.unit === 'credits' ? 'credits' : null,
    plan: session?.planType ? formatCodexPlan(session.planType) : null,
    limits,
    tone: !connected
      ? 'offline'
      : limits.length > 0 || session?.usage?.display
        ? 'available'
        : 'neutral',
    isLoading,
    usageStatus: connected && !isLoading ? (session?.usageStatus ?? null) : null,
  };
}

export function summarizeAntigravityUsage(
  usage: AntigravityUsageStatus | null,
  connected: boolean,
  isLoading: boolean,
): StudioUsageSummary {
  const byWindow = new Map<
    string,
    { id: string; label: string; availablePercent: number; resetEpochSeconds: number | null }
  >();
  for (const bucket of usage?.buckets ?? []) {
    const label = `${formatAntigravityWindowLabel(bucket.window)} window`;
    const parsedReset = bucket.resetTime ? Date.parse(bucket.resetTime) : Number.NaN;
    const resetEpochSeconds = Number.isFinite(parsedReset) ? Math.floor(parsedReset / 1000) : null;
    const existing = byWindow.get(bucket.window);
    if (!existing || bucket.remainingPercent < existing.availablePercent) {
      byWindow.set(bucket.window, {
        id: bucket.id,
        label,
        availablePercent: bucket.remainingPercent,
        resetEpochSeconds,
      });
    }
  }
  const limits = Array.from(byWindow.values()).map((entry) => ({
    id: entry.id,
    label: entry.label,
    availablePercent: entry.availablePercent,
    usedPercent: Math.max(0, 100 - entry.availablePercent),
    resetLabel: formatResetLabel(entry.resetEpochSeconds),
  }));
  const creditsNote =
    usage?.remainingCredits !== null && usage?.remainingCredits !== undefined
      ? t('diag.g1Credits', { credits: usage.remainingCredits })
      : null;
  return {
    value: !connected
      ? t('diag.offline')
      : isLoading && !usage
        ? t('diag.checking')
        : usage?.available && usage.tightestPercentLeft !== null
          ? t('statusBar.provider.percentLeft', {
              percent: Math.round(usage.tightestPercentLeft),
            })
          : t('diag.unavailable'),
    meta: 'Antigravity',
    tooltip: !connected
      ? t('diag.usage.offline', { provider: 'Antigravity' })
      : usage?.error
        ? t('diag.usage.error', { provider: 'Antigravity', error: usage.error })
        : usage?.available
          ? [t('diag.usage.antigravityAccount'), creditsNote].filter(Boolean).join(' · ')
          : t('diag.usage.none', { provider: 'Antigravity' }),
    unitLabel: creditsNote ? 'G1 credits' : null,
    credits: creditsNote,
    limits,
    tone: !connected
      ? 'offline'
      : usage?.available && (limits.length > 0 || usage.tightestPercentLeft !== null)
        ? 'available'
        : 'neutral',
    isLoading: isLoading && !usage,
    usageStatus: null,
  };
}

export function buildStudioDiagnosticsSnapshot({
  health,
  localCodexSession,
  chatgptSession = null,
  hasFetchedDiagnostics,
  isBackendConnected,
}: BuildStudioDiagnosticsSnapshotArgs): StudioDiagnosticsSnapshot {
  const codexRuntime = health?.codexRuntime ?? null;
  const httpCoversCodex = health?.checks.codexReady === true;
  const httpCoversOnboarding = health?.checks.onboardingReady === true;
  const blockedCodexRuntime =
    !httpCoversCodex && codexRuntime?.canRunJobs === false ? codexRuntime : null;
  const localSessionStatus =
    httpCoversOnboarding && !localCodexSession?.canRunLocalJobs
      ? {
          value: 'Studio Sign in',
          detail: 'ChatGPT Sign in is ready for HTTP jobs. Local Codex app-server is optional.',
          tone: 'success' as const,
        }
      : !localCodexSession
        ? {
            value: 'Checking',
            detail: 'Waiting for the first Local Codex Session check from the local backend.',
            tone: 'warning' as const,
          }
        : localCodexSession.canRunLocalJobs
          ? {
              value: 'ChatGPT Login',
              detail: localCodexSession.planType
                ? `Local session ready · ${formatCodexPlan(localCodexSession.planType)}`
                : 'Local ChatGPT login ready for Codex turns.',
              tone: 'success' as const,
            }
          : localCodexSession.reason === 'chatgpt_login_required'
            ? {
                value: 'Login Required',
                detail:
                  'Sign in from Studio Settings and use the ChatGPT provider. Use `codex login` only for an explicit Codex app-server job.',
                tone: 'warning' as const,
              }
            : localCodexSession.reason === 'api_key_not_supported'
              ? {
                  value: 'API Key',
                  detail:
                    'Local-only mode does not use API key sessions. Re-authenticate the local Codex CLI with ChatGPT.',
                  tone: 'danger' as const,
                }
              : localCodexSession.reason === 'external_tokens_not_supported'
                ? {
                    value: 'External Tokens',
                    detail:
                      'Cozy Studio expects the user-managed ChatGPT login from the local Codex CLI.',
                    tone: 'danger' as const,
                  }
                : {
                    value: 'Unavailable',
                    detail: localCodexSession.error
                      ? `Could not read the local session: ${localCodexSession.error}`
                      : 'The Local Codex Session is unavailable right now.',
                    tone: 'danger' as const,
                  };

  const statusItems: StudioRuntimeStatusItem[] = [
    {
      key: 'backend',
      label: t('diag.backend'),
      value: isBackendConnected ? t('diag.connected') : t('diag.offline'),
      detail: isBackendConnected
        ? t('diag.backend.ok', { port: String(health?.config.serverPort ?? 17223) })
        : t('diag.backend.down'),
      tone: isBackendConnected ? 'success' : 'danger',
    },
    {
      key: 'codexCli',
      label: 'Codex CLI',
      value: blockedCodexRuntime
        ? 'Blocked'
        : health?.codexCli.available === true
          ? 'Ready'
          : httpCoversCodex
            ? 'Sign in'
            : health
              ? 'Unavailable'
              : 'Checking',
      detail: blockedCodexRuntime
        ? blockedCodexRuntime.recommendedAction
        : health?.codexCli.available === true
          ? (health.codexCli.version ?? health.codexCli.command ?? 'Codex CLI detected.')
          : httpCoversCodex
            ? 'ChatGPT Sign in is ready for HTTP jobs. Codex CLI is optional for app-server jobs.'
            : health
              ? 'Install Codex CLI or confirm it is available on your PATH before running image tasks.'
              : 'Waiting for the first runtime check from the local backend.',
      tone: blockedCodexRuntime
        ? 'danger'
        : health?.codexCli.available === true || httpCoversCodex
          ? 'success'
          : health
            ? 'danger'
            : 'warning',
    },
    {
      key: 'appServer',
      label: 'App Server',
      value: blockedCodexRuntime
        ? 'Blocked'
        : health?.appServer.running === true
          ? 'Running'
          : httpCoversOnboarding
            ? 'Alternate'
            : health
              ? 'Standby'
              : 'Checking',
      detail: blockedCodexRuntime
        ? blockedCodexRuntime.recommendedAction
        : health?.appServer.running === true
          ? health.appServer.wsUrl || 'Codex app-server websocket is live.'
          : httpCoversOnboarding
            ? 'ChatGPT Sign in is ready for HTTP jobs. Start app-server to use the local route.'
            : health
              ? 'The App-Server Lifecycle will start codex app-server automatically when a generation or Local Codex Session check needs it.'
              : 'Waiting for the first runtime check from the local backend.',
      tone: blockedCodexRuntime
        ? 'danger'
        : health?.appServer.running === true || httpCoversOnboarding
          ? 'success'
          : 'warning',
    },
    {
      key: 'localCodexSession',
      label: 'Local Session',
      value: localSessionStatus.value,
      detail: localSessionStatus.detail,
      tone: localSessionStatus.tone,
    },
  ];

  const usageIsLoading = isBackendConnected && !hasFetchedDiagnostics;
  const usageBucket = formatUsageBucket(localCodexSession?.usage ?? null);
  const usagePlan = localCodexSession?.planType
    ? formatCodexPlan(localCodexSession.planType)
    : null;
  const usageMeta = !isBackendConnected
    ? t('diag.meta.backendOffline')
    : usagePlan
      ? [usagePlan, usageBucket].filter(Boolean).join(' · ')
      : httpCoversOnboarding
        ? t('diag.meta.studioSignIn')
        : localCodexSession?.reason === 'chatgpt_login_required'
          ? t('diag.meta.loginRequired')
          : localCodexSession?.reason === 'api_key_not_supported'
            ? t('diag.meta.apiKey')
            : t('diag.meta.localSession');
  const usageValue = !isBackendConnected
    ? t('diag.offline')
    : usageIsLoading
      ? t('diag.checking')
      : (localCodexSession?.usage?.display ??
        (httpCoversOnboarding
          ? t('diag.meta.studioSignIn')
          : localCodexSession?.reason === 'chatgpt_login_required'
            ? t('diag.signInChatgpt')
            : t('diag.unavailable')));
  const usageTooltip = !isBackendConnected
    ? t('diag.usage.reconnect')
    : localCodexSession?.error
      ? t('diag.usage.unavailableError', { error: localCodexSession.error })
      : t('diag.usage.availableFor', { meta: usageMeta });
  const usageTone: StudioUsageTone = !isBackendConnected
    ? 'offline'
    : localCodexSession?.usage?.display
      ? 'available'
      : 'neutral';
  const usageLimits =
    localCodexSession?.usage?.limits?.map((limit) => ({
      id: limit.id,
      label: usageBucket ? `${usageBucket} · ${limit.label}` : limit.label,
      availablePercent: limit.availablePercent,
      usedPercent: limit.usedPercent,
      resetLabel: formatResetLabel(limit.resetsAt),
    })) ?? [];

  return {
    health,
    backendConnected: isBackendConnected,
    hasFetchedDiagnostics,
    localCodexSession,
    statusItems,
    providerUsage: {
      codex: summarizeProviderUsage(
        'Codex',
        localCodexSession?.source === 'app-server' ? localCodexSession : null,
        isBackendConnected,
        usageIsLoading,
      ),
      chatgpt: summarizeProviderUsage(
        'ChatGPT',
        chatgptSession,
        isBackendConnected,
        usageIsLoading,
      ),
    },
    usage: {
      value: usageValue,
      meta: usageMeta,
      tooltip: usageTooltip,
      unitLabel: !usageIsLoading && localCodexSession?.usage?.unit === 'credits' ? 'credits' : null,
      limits: usageLimits,
      tone: usageTone,
      isLoading: usageIsLoading,
    },
  };
}
