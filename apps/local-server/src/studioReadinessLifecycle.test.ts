import { UNKNOWN_CHATGPT_USAGE } from '../../../packages/shared/src/chatgptUsage';
import { describe, expect, it, vi } from 'vitest';
import type { CodexRuntimeDoctorReport } from '../../../packages/shared/src';
import { createStudioReadinessLifecycle } from './studioReadinessLifecycle';

const readyReport: CodexRuntimeDoctorReport = {
  status: 'ready',
  canRunJobs: true,
  checkedAt: '2026-07-10T00:00:00.000Z',
  selectedExecutable: 'codex',
  selectedCommand: 'codex --version',
  selectedVersion: 'codex-cli 1.0.0',
  selectedVersionNumber: '1.0.0',
  appServerSupported: true,
  recommendedAction: 'Codex Product Runtime is ready.',
  issues: [],
  candidates: [],
};

const studioSession = {
  authMode: 'chatgpt' as const,
  planType: 'pro',
  usage: null,
  source: 'chatgpt-http' as const,
  fetchedAt: '2026-07-10T00:00:00.000Z',
  error: null,
  authLabel: 'ChatGPT login',
  state: 'ready' as const,
  reason: null,
  isChatgptLogin: true,
  isSupportedAuthMode: true,
  canRunLocalJobs: false,
  usageStatus: UNKNOWN_CHATGPT_USAGE,
};

describe('Studio Readiness lifecycle', () => {
  it('returns immediately without probing and deduplicates concurrent refreshes', async () => {
    const probeCodexRuntime = vi.fn(async () => readyReport);
    const readLocalCodexSession = vi.fn(async () => ({
      authMode: 'chatgpt' as const,
      planType: null,
      usage: null,
      source: 'app-server' as const,
      fetchedAt: '2026-07-10T00:00:00.000Z',
      error: null,
      authLabel: 'ChatGPT login',
      state: 'ready' as const,
      reason: null,
      isChatgptLogin: true,
      isSupportedAuthMode: true,
      canRunLocalJobs: true,
      usageStatus: UNKNOWN_CHATGPT_USAGE,
    }));
    const lifecycle = createStudioReadinessLifecycle({
      isAppServerRunning: () => true,
      probeCodexRuntime,
      readLocalCodexSession,
      readChatgptSession: async () => studioSession,
    });

    expect(lifecycle.readSnapshot()).toMatchObject({ revision: 0, freshness: 'unknown' });
    expect(probeCodexRuntime).not.toHaveBeenCalled();
    const first = lifecycle.refresh({ reason: 'startup' });
    const second = lifecycle.refresh({ reason: 'onboarding' });
    const [a, b] = await Promise.all([first, second]);

    expect(a).toBe(b);
    expect(a).toMatchObject({ revision: 1, freshness: 'fresh' });
    expect(probeCodexRuntime).toHaveBeenCalledTimes(1);
    expect(readLocalCodexSession).toHaveBeenCalledTimes(1);
    expect(a.localCodexSession?.source).toBe('app-server');
    expect(a.chatgptSession).toBe(studioSession);
  });

  it('does not open a doomed session probe when Codex is blocked', async () => {
    const readLocalCodexSession = vi.fn();
    const lifecycle = createStudioReadinessLifecycle({
      isAppServerRunning: () => true,
      probeCodexRuntime: async () => ({ ...readyReport, status: 'blocked', canRunJobs: false }),
      readLocalCodexSession,
      readChatgptSession: async () => null,
    });

    await lifecycle.refresh({ reason: 'manual' });
    expect(readLocalCodexSession).not.toHaveBeenCalled();
  });

  it('reads the Studio ChatGPT sign-in over HTTP when app-server is not running', async () => {
    const readLocalCodexSession = vi.fn();
    const httpSession = {
      authMode: 'chatgpt' as const,
      planType: 'pro',
      usage: null,
      source: 'chatgpt-http' as const,
      fetchedAt: '2026-07-10T00:00:00.000Z',
      error: null,
      authLabel: 'ChatGPT login',
      state: 'ready' as const,
      reason: null,
      isChatgptLogin: true,
      isSupportedAuthMode: true,
      canRunLocalJobs: false,
      usageStatus: UNKNOWN_CHATGPT_USAGE,
    };
    const lifecycle = createStudioReadinessLifecycle({
      isAppServerRunning: () => false,
      probeCodexRuntime: async () => readyReport,
      readLocalCodexSession,
      readChatgptSession: async () => httpSession,
    });

    const snapshot = await lifecycle.refresh({ reason: 'manual' });
    expect(readLocalCodexSession).not.toHaveBeenCalled();
    expect(snapshot.localCodexSession).toBe(httpSession);
    expect(snapshot.chatgptSession).toBe(httpSession);
  });

  it('uses the fresh cache for passive refreshes and only probes again when forced', async () => {
    const probeCodexRuntime = vi
      .fn<() => Promise<CodexRuntimeDoctorReport>>()
      .mockResolvedValue(readyReport);
    const readLocalCodexSession = vi.fn(async () => ({
      authMode: 'chatgpt' as const,
      planType: null,
      usage: null,
      source: 'app-server' as const,
      fetchedAt: '2026-07-10T00:00:00.000Z',
      error: null,
      authLabel: 'ChatGPT login',
      state: 'ready' as const,
      reason: null,
      isChatgptLogin: true,
      isSupportedAuthMode: true,
      canRunLocalJobs: true,
      usageStatus: UNKNOWN_CHATGPT_USAGE,
    }));
    const lifecycle = createStudioReadinessLifecycle({
      isAppServerRunning: () => true,
      probeCodexRuntime,
      readLocalCodexSession,
      readChatgptSession: async () => null,
    });

    await lifecycle.refresh({ reason: 'startup' });
    await lifecycle.refresh({ reason: 'passive' });
    await lifecycle.refresh({ reason: 'passive', force: true });
    expect(probeCodexRuntime).toHaveBeenCalledTimes(1);
    expect(readLocalCodexSession).toHaveBeenCalledTimes(1);

    await lifecycle.refresh({ reason: 'manual', force: true });
    expect(probeCodexRuntime).toHaveBeenCalledTimes(2);
    expect(readLocalCodexSession).toHaveBeenCalledTimes(2);
  });

  it('starts a fresh probe for a forced refresh and drops the answer of an older one', async () => {
    const pending: Array<(report: CodexRuntimeDoctorReport) => void> = [];
    const probeCodexRuntime = vi.fn(
      () => new Promise<CodexRuntimeDoctorReport>((resolve) => pending.push(resolve)),
    );
    const lifecycle = createStudioReadinessLifecycle({
      isAppServerRunning: () => false,
      probeCodexRuntime,
      readLocalCodexSession: vi.fn(),
      readChatgptSession: async () => null,
    });

    const before = lifecycle.refresh({ reason: 'startup' });
    const after = lifecycle.refresh({ reason: 'manual', force: true });
    expect(probeCodexRuntime).toHaveBeenCalledTimes(2);
    expect(probeCodexRuntime).toHaveBeenLastCalledWith({ fresh: true });

    // The probe that began before the action ends last and must not overwrite the new answer.
    pending[1]?.(readyReport);
    pending[0]?.({ ...readyReport, status: 'blocked', canRunJobs: false });
    const [a, b] = await Promise.all([before, after]);
    expect(a.codexRuntime?.canRunJobs).toBe(true);
    expect(b.codexRuntime?.canRunJobs).toBe(true);
    expect(lifecycle.readSnapshot()).toMatchObject({ revision: 1, refreshState: 'idle' });
  });

  it('keeps local session truth in the readiness snapshot', async () => {
    const lifecycle = createStudioReadinessLifecycle({
      isAppServerRunning: () => true,
      probeCodexRuntime: async () => readyReport,
      readChatgptSession: async () => null,
      readLocalCodexSession: async () => ({
        authMode: 'chatgpt' as const,
        planType: null,
        usage: null,
        source: 'app-server' as const,
        fetchedAt: '2026-07-10T00:00:00.000Z',
        error: null,
        authLabel: 'ChatGPT login',
        state: 'unsupported_auth' as const,
        reason: 'api_key_not_supported' as const,
        isChatgptLogin: false,
        isSupportedAuthMode: false,
        canRunLocalJobs: false,
        usageStatus: UNKNOWN_CHATGPT_USAGE,
      }),
    });

    const snapshot = await lifecycle.refresh({ reason: 'startup' });

    expect(snapshot.localCodexSession).toMatchObject({
      state: 'unsupported_auth',
      canRunLocalJobs: false,
      usageStatus: UNKNOWN_CHATGPT_USAGE,
    });
  });
});
