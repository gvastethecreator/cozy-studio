import type { RepositoryUpdateStatus } from '../packages/shared/src/repositoryUpdates';
import type { StudioMcpHealthStatus } from '../packages/shared/src/studioMcp';
import type { StudioMcpAccess } from '../packages/shared/src/studioSettings';
import {
  formatChatgptCreditBalance,
  type ChatgptUsageStatus,
} from '../packages/shared/src/chatgptUsage';
import type {
  CommandCenterProviderProjection,
  StudioCommandCenterProjection,
} from './commandCenterProjection';
import { t } from './i18n';
import { providerRuntimeStatusDotClass } from './providerBrand';
import type { StudioUsageSummary } from './studioDiagnostics';

export type McpStatusTone = 'hidden' | 'idle' | 'active' | 'blocked' | 'error';

export interface StatusBarMcpSummary {
  tone: McpStatusTone;
  label: string;
  /** Why it is blocked or failed; null while nothing is wrong. */
  problem: string | null;
}

export const MCP_ACCESS_LABELS = {
  off: 'settings.agents.access.off',
  read: 'settings.agents.access.read',
  organize: 'settings.agents.access.organize',
  write: 'settings.agents.access.write',
} as const satisfies Record<StudioMcpAccess, string>;

export type ProviderUsageSummaries = Partial<
  Record<'codex' | 'chatgpt' | 'antigravity', StudioUsageSummary>
>;

export function chatgptCreditBalanceLabel(status: ChatgptUsageStatus) {
  return status.creditsUnlimited ? t('usageCopy.unlimited') : formatChatgptCreditBalance(status);
}

export interface StatusBarUpdateSummary {
  visible: boolean;
  label: string;
  shimmer: boolean;
}

export function resolveMcpStatusSummary(
  status: StudioMcpHealthStatus | null | undefined,
  nowMs = Date.now(),
): StatusBarMcpSummary {
  if (!status || (status.access === 'off' && !status.lastCallAt)) {
    return { tone: 'hidden', label: '', problem: null };
  }
  if (status.lastResult === 'denied') {
    return {
      tone: 'blocked',
      label: t('statusBar.mcp.blocked'),
      problem: t('statusBar.mcp.blockedDetail', {
        tool: status.lastTool ?? t('statusBar.mcp.callFallback'),
        required: status.lastDeniedRequired
          ? t(MCP_ACCESS_LABELS[status.lastDeniedRequired])
          : t('statusBar.mcp.higherAccess'),
      }),
    };
  }
  if (status.lastResult === 'error') {
    return {
      tone: 'error',
      label: t('statusBar.mcp.error'),
      problem:
        status.lastError ||
        t('statusBar.mcp.errorDetail', {
          tool: status.lastTool ?? t('statusBar.mcp.callFallback'),
        }),
    };
  }
  const lastMs = status.lastCallAt ? Date.parse(status.lastCallAt) : Number.NaN;
  const isActive = Number.isFinite(lastMs) && nowMs - lastMs <= 2 * 60_000;
  return {
    tone: isActive ? 'active' : 'idle',
    label: isActive ? t('statusBar.mcp.active') : t('statusBar.mcp.idle'),
    problem: null,
  };
}

export function resolveUpdateStatusSummary(
  updateStatus: RepositoryUpdateStatus | null | undefined,
  skippedVersion: string | null | undefined,
): StatusBarUpdateSummary {
  if (!updateStatus) return { visible: false, label: '', shimmer: false };
  if (updateStatus.phase === 'updating') {
    return { visible: true, label: t('statusBar.update.updating'), shimmer: true };
  }
  if (updateStatus.phase === 'restarting') {
    return { visible: true, label: t('statusBar.update.restarting'), shimmer: true };
  }
  if (updateStatus.phase === 'error' || updateStatus.error || updateStatus.behind <= 0) {
    return { visible: false, label: '', shimmer: false };
  }
  const targetVersion = updateStatus.latestVersion ?? updateStatus.latestCommit;
  if (skippedVersion && targetVersion && skippedVersion === targetVersion) {
    return { visible: false, label: '', shimmer: false };
  }
  return { visible: true, label: t('statusBar.update.available'), shimmer: true };
}

export function projectStatusBarItems({
  currentView = 'studio',
  isAllWorkspaces = false,
  selectedCount = 0,
  totalCount = 0,
  isLoadingCatalog = false,
  commandCenter,
  providerUsage,
  mcpStatus,
  updateStatus,
  skippedVersion,
}: {
  currentView?:
    | 'studio'
    | 'recipes'
    | 'styles'
    | 'prompt-wizard'
    | 'jobs'
    | 'comfy'
    | `ext/${string}`;
  isAllWorkspaces?: boolean;
  selectedCount?: number;
  totalCount?: number;
  isLoadingCatalog?: boolean;
  commandCenter: StudioCommandCenterProjection;
  providerUsage: ProviderUsageSummaries;
  mcpStatus?: StudioMcpHealthStatus | null;
  updateStatus?: RepositoryUpdateStatus | null;
  skippedVersion?: string | null;
}) {
  const showCatalogCount = currentView === 'studio';
  const showProviderUsage = currentView === 'studio' || currentView === 'recipes';
  const showWorkspace = currentView === 'studio' || currentView === 'recipes';
  const showActivityToggle = currentView !== 'jobs';
  const selectedProvider = commandCenter.provider;
  const activeUsage =
    selectedProvider.id === 'codex'
      ? providerUsage.codex
      : selectedProvider.id === 'chatgpt'
        ? providerUsage.chatgpt
        : selectedProvider.id === 'antigravity'
          ? providerUsage.antigravity
          : undefined;
  const mcpSummary = resolveMcpStatusSummary(mcpStatus);
  const updateSummary = resolveUpdateStatusSummary(updateStatus, skippedVersion);

  return {
    workspaceLabel: isAllWorkspaces ? t('statusBar.allWorkspaces') : undefined,
    selectionText:
      showCatalogCount && selectedCount > 0
        ? t('statusBar.selectedCount', { count: selectedCount })
        : null,
    catalogText: showCatalogCount
      ? isLoadingCatalog
        ? t('statusBar.loadingImages')
        : t('statusBar.imageCount', { count: totalCount })
      : null,
    showProviderUsage,
    showWorkspace,
    showActivityToggle,
    activeUsage,
    mcpSummary,
    updateSummary,
  };
}

/** What the bar's pill and the Studio status panel say about a provider's usage. */
export function projectProviderUsage(
  provider: CommandCenterProviderProjection,
  providerUsage: ProviderUsageSummaries,
) {
  const usage =
    provider.id === 'codex'
      ? providerUsage.codex
      : provider.id === 'chatgpt'
        ? providerUsage.chatgpt
        : provider.id === 'antigravity'
          ? providerUsage.antigravity
          : undefined;
  const weeklyLimit = usage?.limits.find((limit) => /weekly/i.test(limit.label));
  const antigravityLowestPercent =
    provider.id === 'antigravity' && usage?.limits.length
      ? Math.min(...usage.limits.map((limit) => limit.availablePercent))
      : null;
  const usageCopy = provider.id === 'chatgpt' ? usage?.usageCopy : null;
  const creditBalance =
    provider.id === 'chatgpt' && usage?.usageStatus
      ? chatgptCreditBalanceLabel(usage.usageStatus)
      : null;
  const usageText =
    provider.id === 'chatgpt'
      ? usageCopy?.state === 'credits' && !usageCopy.blocksGeneration && creditBalance
        ? t('statusBar.provider.usingCredits', { balance: creditBalance })
        : [
            usageCopy?.short,
            creditBalance && t('statusBar.provider.credits', { balance: creditBalance }),
          ]
            .filter(Boolean)
            .join(' · ') || null
      : provider.id === 'antigravity'
        ? usage?.tone === 'available'
          ? usage.value
          : null
        : weeklyLimit && usage?.tone !== 'offline'
          ? t('statusBar.provider.percentLeft', {
              percent: Math.round(weeklyLimit.availablePercent),
            })
          : null;
  const usageDot =
    provider.canExecute && usageCopy?.tone === 'warning'
      ? 'bg-[color:var(--wb-warning)]'
      : provider.canExecute && usageCopy?.tone === 'danger'
        ? 'bg-[color:var(--wb-danger)]'
        : provider.canExecute && antigravityLowestPercent !== null && antigravityLowestPercent <= 0
          ? 'bg-[color:var(--wb-danger)]'
          : provider.canExecute &&
              antigravityLowestPercent !== null &&
              antigravityLowestPercent <= 15
            ? 'bg-[color:var(--wb-warning)]'
            : providerRuntimeStatusDotClass(provider);
  const meterPercent =
    weeklyLimit && usage?.tone !== 'offline'
      ? weeklyLimit.availablePercent
      : antigravityLowestPercent !== null
        ? antigravityLowestPercent
        : provider.id === 'chatgpt' && usage?.limits.length
          ? Math.min(...usage.limits.map((limit) => limit.availablePercent))
          : null;
  const ariaLabel = `${provider.shortLabel}: ${provider.statusDetail}${usageCopy?.line ? `. ${usageCopy.line}` : ''}${creditBalance ? `. ${t('statusBar.provider.creditBalanceAria', { balance: creditBalance })}` : ''}`;
  return { usage, usageText, usageDot, ariaLabel, meterPercent };
}
