import type { RepositoryUpdateStatus } from '../packages/shared/src/repositoryUpdates';
import type { StudioMcpHealthStatus } from '../packages/shared/src/studioMcp';
import type { StudioCommandCenterProjection } from './commandCenterProjection';
import { t } from './i18n';
import type { StudioUsageSummary } from './studioDiagnostics';

export type McpStatusTone = 'hidden' | 'idle' | 'active' | 'blocked' | 'error';

export interface StatusBarMcpSummary {
  tone: McpStatusTone;
  label: string;
  detail: string;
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
    return { tone: 'hidden', label: '', detail: '' };
  }
  if (status.lastResult === 'denied') {
    return {
      tone: 'blocked',
      label: t('statusBar.mcp.blocked'),
      detail: t('statusBar.mcp.blockedDetail', {
        tool: status.lastTool ?? t('statusBar.mcp.callFallback'),
        required: status.lastDeniedRequired ?? t('statusBar.mcp.higherAccess'),
      }),
    };
  }
  if (status.lastResult === 'error') {
    return {
      tone: 'error',
      label: t('statusBar.mcp.error'),
      detail:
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
    detail: status.client
      ? t('statusBar.mcp.clientRecentCalls', {
          client: status.client,
          count: status.recentCallCount,
        })
      : t('statusBar.mcp.recentCalls', { count: status.recentCallCount }),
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
  providerUsage: Partial<Record<'codex' | 'chatgpt' | 'antigravity', StudioUsageSummary>>;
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
