/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StudioCommandCenterProjection } from '../../lib/commandCenterProjection';
import type { StudioUsageSummary } from '../../lib/studioDiagnostics';
import { StudioStatusBar } from './StudioStatusBar';

afterEach(cleanup);

const usage: StudioUsageSummary = {
  value: '120',
  meta: 'ChatGPT Pro',
  tooltip: 'Available usage for ChatGPT Pro',
  unitLabel: 'credits',
  limits: [
    { id: 'secondary', label: 'Weekly', availablePercent: 55, usedPercent: 45, resetLabel: null },
  ],
  tone: 'available',
  isLoading: false,
};

const commandCenter: StudioCommandCenterProjection = {
  compactMode: false,
  runtimeStatus: { label: 'Ready', tone: 'success', tooltip: 'Runtime ready.' },
  provider: {
    id: 'codex',
    label: 'Codex app-server',
    shortLabel: 'Codex',
    toolbarLabel: 'Codex',
    status: 'active',
    tone: 'success',
    tooltip: 'Ready',
    canExecute: true,
    statusDetail: 'Ready',
  },
  providerOptions: [
    {
      id: 'codex',
      label: 'Codex app-server',
      shortLabel: 'Codex',
      toolbarLabel: 'Codex',
      status: 'active',
      tone: 'success',
      tooltip: 'Ready',
      canExecute: true,
      statusDetail: 'Ready',
    },
    {
      id: 'grok',
      label: 'Grok Imagine',
      shortLabel: 'Grok',
      toolbarLabel: 'Grok',
      status: 'active',
      tone: 'success',
      tooltip: 'Grok ready',
      canExecute: true,
      statusDetail: 'Ready',
    },
  ],
  queue: { activeCount: 1, reviewCount: 4, isOpen: false },
};

describe('StudioStatusBar', () => {
  it('shows provider, health, usage and queue landmarks', async () => {
    const onToggleQueue = vi.fn();
    render(
      <StudioStatusBar
        providerUsage={{
          codex: usage,
          chatgpt: {
            ...usage,
            limits: [
              {
                id: 'primary',
                label: 'Weekly',
                availablePercent: 91,
                usedPercent: 9,
                resetLabel: null,
              },
            ],
            // The shell derives this from the server's usage state; the pill reads only it.
            usageCopy: {
              state: 'window',
              short: '91% left',
              tone: 'ok',
              line: '91% of the weekly window left.',
              blocksGeneration: false,
            },
          },
        }}
        commandCenter={{
          ...commandCenter,
          providerOptions: [
            ...commandCenter.providerOptions,
            { ...commandCenter.provider, id: 'chatgpt', shortLabel: 'ChatGPT' },
            {
              ...commandCenter.provider,
              id: 'google',
              shortLabel: 'Google',
              status: 'not_configured',
            },
          ],
        }}
        isQueueOpen={false}
        onToggleQueue={onToggleQueue}
        onOpenOnboarding={vi.fn()}
      />,
    );

    expect(screen.getByRole('contentinfo', { name: 'Studio status' })).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Provider status' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Codex: Ready' }).textContent).toContain('55%');
    expect(
      screen.getByRole('button', { name: 'ChatGPT: Ready. 91% of the weekly window left.' })
        .textContent,
    ).toContain('91%');
    expect(screen.queryByText('Google: Ready')).toBeNull();
    expect(screen.getByRole('button', { name: 'Open runtime status: Ready' }).textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Codex: Ready' }));
    const weekly = within(screen.getByRole('dialog', { name: 'Codex account usage' })).getByRole(
      'meter',
      { name: 'Weekly' },
    );
    expect(weekly.getAttribute('aria-valuetext')).toBe('55% left');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Codex account usage' })).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Codex: Ready' })),
    );
    expect(screen.getByRole('button', { name: 'Open runtime status: Ready' })).toBeTruthy();
    const activityToggle = screen.getByRole('button', { name: /open activity/i });
    expect(activityToggle.hasAttribute('data-jobs-trigger')).toBe(true);
    expect(activityToggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(activityToggle);
    expect(onToggleQueue).toHaveBeenCalled();
  });

  it('always shows the selected provider and keeps pills while readiness refreshes', () => {
    const chatgpt = {
      ...commandCenter.provider,
      id: 'chatgpt' as const,
      label: 'ChatGPT',
      shortLabel: 'ChatGPT',
      status: 'not_configured' as const,
      canExecute: false,
      statusDetail: 'Not signed in',
    };
    const props = {
      providerUsage: {},
      isQueueOpen: false,
      onToggleQueue: vi.fn(),
      onOpenOnboarding: vi.fn(),
    };
    const { rerender } = render(
      <StudioStatusBar
        {...props}
        commandCenter={{
          ...commandCenter,
          provider: chatgpt,
          providerOptions: [chatgpt, ...commandCenter.providerOptions],
        }}
      />,
    );
    expect(screen.getByText('ChatGPT: Not signed in')).toBeTruthy();

    const announcement = screen.getByText('1 active, 4 need review');
    expect(announcement.getAttribute('aria-live')).toBe('polite');
    rerender(
      <StudioStatusBar
        {...props}
        commandCenter={{ ...commandCenter, queue: { ...commandCenter.queue, activeCount: 0 } }}
      />,
    );
    expect(announcement.textContent).toBe('0 active, 4 need review');

    const onOpen = vi.fn();
    rerender(
      <StudioStatusBar
        {...props}
        commandCenter={commandCenter}
        setupReminder={{ reminder: { kind: 'finish', left: 2 }, onOpen, onHide: vi.fn() }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Finish setup · 2 left' }));
    expect(onOpen).toHaveBeenCalledOnce();

    const refreshing = { ...commandCenter.providerOptions[0]!, status: 'unknown' as const };
    rerender(
      <StudioStatusBar
        {...props}
        commandCenter={{
          ...commandCenter,
          provider: chatgpt,
          providerOptions: [chatgpt, refreshing, commandCenter.providerOptions[1]!],
        }}
      />,
    );
    expect(screen.getByText('Codex: Ready')).toBeTruthy();
    expect(screen.getByText('ChatGPT: Not signed in')).toBeTruthy();

    // A lost local server is named as the server, not as a provider, and its return is announced.
    const offline = { ...chatgpt, status: 'offline' as const, statusDetail: 'Offline' };
    rerender(
      <StudioStatusBar
        {...props}
        commandCenter={{ ...commandCenter, provider: offline, providerOptions: [offline] }}
      />,
    );
    expect(screen.getByRole('button', { name: 'Studio server offline' })).toBeTruthy();
    rerender(<StudioStatusBar {...props} commandCenter={commandCenter} />);
    expect(screen.queryByRole('button', { name: 'Studio server offline' })).toBeNull();
    expect(screen.getByText('Studio server is back online.')).toBeTruthy();

    // The first connect at startup is not a return.
    const startup = render(
      <StudioStatusBar
        {...props}
        commandCenter={{ ...commandCenter, provider: offline, providerOptions: [offline] }}
      />,
    );
    startup.rerender(<StudioStatusBar {...props} commandCenter={commandCenter} />);
    expect(within(startup.container).queryByText('Studio server is back online.')).toBeNull();
  });

  it('shows the image total and recovery action in the status bar', () => {
    const loadMore = vi.fn().mockResolvedValue(undefined);
    const refresh = vi.fn().mockResolvedValue(undefined);
    render(
      <StudioStatusBar
        providerUsage={{ codex: usage }}
        commandCenter={commandCenter}
        imageHistory={{
          total: 6094,
          isLoading: false,
          error: new Error('Connection lost'),
          hasMore: true,
          loadMore,
          refresh,
        }}
        isQueueOpen={false}
        onToggleQueue={vi.fn()}
        onOpenOnboarding={vi.fn()}
      />,
    );

    const statusBar = screen.getByRole('contentinfo', { name: 'Studio status' });
    expect(statusBar.querySelector('[role="status"]')?.textContent).toBe('6,094 images');
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading images' }));
    expect(loadMore).toHaveBeenCalledOnce();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('shows selection indicator with clear action, MCP status pill, and update shimmer popover', () => {
    const onClearSelection = vi.fn();
    const skipVersion = vi.fn();
    const apply = vi.fn().mockResolvedValue(undefined);

    render(
      <StudioStatusBar
        currentView="studio"
        selectedCount={3}
        notifyOnUpdates
        onClearSelection={onClearSelection}
        providerUsage={{ codex: usage }}
        commandCenter={commandCenter}
        isQueueOpen={false}
        onToggleQueue={vi.fn()}
        onOpenOnboarding={vi.fn()}
        mcpStatus={{
          access: 'read',
          recentCallCount: 4,
          recentDenials: 1,
          lastCallAt: new Date().toISOString(),
          lastTool: 'studio_generate',
          lastResult: 'denied',
          lastDeniedRequired: 'write',
          lastError: null,
          client: 'codex',
        }}
        updateState={{
          status: {
            source: 'git',
            channel: 'commits',
            phase: 'idle',
            currentCommit: 'abc1234',
            currentVersion: '0.1.0',
            latestCommit: 'def5678',
            latestVersion: '0.2.0',
            behind: 3,
            commits: [],
            canUpdate: true,
            canForceUpdate: false,
            canRestart: false,
            managedRestart: true,
            canForceRestart: false,
            activeJobs: 0,
            blocker: null,
            error: null,
            checkedAt: new Date().toISOString(),
            instanceId: 'test',
          },
          apply,
          check: vi.fn().mockResolvedValue(undefined),
          skipVersion,
        }}
      />,
    );

    const statuses = screen.getAllByRole('status');
    expect(statuses.map((node) => node.textContent)).toEqual(['3 selected', 'Update available']);
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(onClearSelection).toHaveBeenCalledOnce();

    const mcpButton = screen.getByRole('button', { name: 'MCP agent status: Agent blocked' });
    expect(mcpButton.textContent).toContain('Agent blocked');
    fireEvent.click(mcpButton);
    expect(screen.getByText('studio_generate requires Full control access')).toBeTruthy();

    const updateButton = screen.getByRole('button', { name: 'Update available' });
    expect(updateButton.className).toContain('studio-update-shimmer');
    fireEvent.click(updateButton);
    fireEvent.click(screen.getByRole('button', { name: 'Skip version' }));
    expect(skipVersion).toHaveBeenCalledWith('0.2.0');
  });

  it('hides context-specific controls outside Library/Create, hides Activity on Jobs, and suppresses update errors', () => {
    const { rerender } = render(
      <StudioStatusBar
        currentView="styles"
        activeWorkspace={{ id: 'default', name: 'Outputs' }}
        providerUsage={{ codex: usage }}
        commandCenter={commandCenter}
        isQueueOpen={false}
        onToggleQueue={vi.fn()}
        onOpenOnboarding={vi.fn()}
        updateState={{
          status: {
            source: 'git',
            channel: 'commits',
            phase: 'error',
            currentCommit: 'abc1234',
            currentVersion: '0.1.0',
            latestCommit: null,
            latestVersion: null,
            behind: 0,
            commits: [],
            canUpdate: false,
            canForceUpdate: false,
            canRestart: false,
            managedRestart: true,
            canForceRestart: false,
            activeJobs: 0,
            blocker: null,
            error: 'No remote configured',
            checkedAt: new Date().toISOString(),
            instanceId: 'test',
          },
        }}
      />,
    );

    expect(screen.queryByRole('list', { name: 'Provider status' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Workspace Outputs/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Update failed/i })).toBeNull();
    // Update live region stays mounted even when no notice is visible.
    expect(screen.getByRole('status').textContent).toBe('');
    expect(screen.getByRole('button', { name: /open activity/i })).toBeTruthy();

    rerender(
      <StudioStatusBar
        currentView="jobs"
        activeWorkspace={{ id: 'default', name: 'Outputs' }}
        providerUsage={{ codex: usage }}
        commandCenter={commandCenter}
        isQueueOpen={false}
        onToggleQueue={vi.fn()}
        onOpenOnboarding={vi.fn()}
      />,
    );

    expect(screen.queryByRole('list', { name: 'Provider status' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Workspace Outputs/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /open activity/i })).toBeNull();
  });

  it('restarts from the status button only after confirming how many jobs it interrupts', async () => {
    const restart = vi.fn().mockResolvedValue(undefined);
    const status = {
      source: 'git' as const,
      channel: 'commits' as const,
      phase: 'idle' as const,
      currentCommit: null,
      currentVersion: null,
      latestCommit: null,
      latestVersion: null,
      behind: 0,
      commits: [],
      canUpdate: false,
      canForceUpdate: false,
      canRestart: false,
      managedRestart: true,
      canForceRestart: true,
      activeJobs: 2,
      blocker: null,
      error: null,
      checkedAt: null,
      instanceId: 'test',
    };
    render(
      <StudioStatusBar
        providerUsage={{}}
        commandCenter={commandCenter}
        isQueueOpen={false}
        onToggleQueue={vi.fn()}
        onOpenOnboarding={vi.fn()}
        updateState={{ status, refresh: vi.fn().mockResolvedValue(status), restart }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Open runtime status: Ready' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restart Studio' }));
    expect(await screen.findByText(/2 running or queued jobs will be interrupted/)).toBeTruthy();
    expect(restart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Restart Studio' }));
    expect(restart).toHaveBeenCalledWith(true);
  });
});
