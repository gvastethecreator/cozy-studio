import type { RepositoryUpdateStatus } from '../packages/shared/src/repositoryUpdates';
import type { StudioMcpHealthStatus } from '../packages/shared/src/studioMcp';
import type { StudioCommandCenterProjection } from './commandCenterProjection';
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
      label: 'Agent blocked',
      detail: `${status.lastTool ?? 'MCP call'} requires ${status.lastDeniedRequired ?? 'higher'} access`,
    };
  }
  if (status.lastResult === 'error') {
    return {
      tone: 'error',
      label: 'Agent error',
      detail: status.lastError || `${status.lastTool ?? 'MCP call'} failed`,
    };
  }
  const lastMs = status.lastCallAt ? Date.parse(status.lastCallAt) : Number.NaN;
  const isActive = Number.isFinite(lastMs) && nowMs - lastMs <= 2 * 60_000;
  return {
    tone: isActive ? 'active' : 'idle',
    label: isActive ? 'Agent active' : 'Agent idle',
    detail: status.client
      ? `${status.client} · ${status.recentCallCount} recent calls`
      : `${status.recentCallCount} recent calls`,
  };
}

export function resolveUpdateStatusSummary(
  updateStatus: RepositoryUpdateStatus | null | undefined,
  skippedVersion: string | null | undefined,
): StatusBarUpdateSummary {
  if (!updateStatus) return { visible: false, label: '', shimmer: false };
  if (updateStatus.phase === 'updating') {
    return { visible: true, label: 'Updating…', shimmer: true };
  }
  if (updateStatus.phase === 'restarting') {
    return { visible: true, label: 'Restarting…', shimmer: true };
  }
  if (updateStatus.phase === 'error') {
    return { visible: true, label: 'Update failed', shimmer: false };
  }
  if (updateStatus.error || updateStatus.behind <= 0) {
    return { visible: false, label: '', shimmer: false };
  }
  const targetVersion = updateStatus.latestVersion ?? updateStatus.latestCommit;
  if (skippedVersion && targetVersion && skippedVersion === targetVersion) {
    return { visible: false, label: '', shimmer: false };
  }
  return { visible: true, label: 'Update available', shimmer: true };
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
  currentView?: 'studio' | 'recipes' | 'styles' | 'prompt-wizard' | 'jobs';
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
    workspaceLabel: isAllWorkspaces ? 'All workspaces' : undefined,
    selectionText: showCatalogCount && selectedCount > 0 ? `${selectedCount} selected` : null,
    catalogText: showCatalogCount
      ? isLoadingCatalog
        ? 'Loading images…'
        : `${totalCount} images`
      : null,
    activityText:
      commandCenter.queue.activeCount > 0 || commandCenter.queue.reviewCount > 0
        ? [
            commandCenter.queue.activeCount > 0
              ? `${commandCenter.queue.activeCount} running`
              : null,
            commandCenter.queue.reviewCount > 0
              ? `${commandCenter.queue.reviewCount} to review`
              : null,
          ]
            .filter(Boolean)
            .join(' · ')
        : null,
    showProviderUsage,
    activeUsage,
    mcpSummary,
    updateSummary,
  };
}
