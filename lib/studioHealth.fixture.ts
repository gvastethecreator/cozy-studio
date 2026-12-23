import type { HealthResponse } from '../packages/shared/src';

export function createHealth(overrides?: Partial<HealthResponse>): HealthResponse {
  return {
    ok: true,
    checkedAt: '2026-05-07T00:00:00.000Z',
    libraryDir: 'D:/StudioLibrary',
    runtime: {
      platform: 'win32',
      arch: 'x64',
      bunVersion: '1.3.13',
      nodeVersion: '25.0.0',
      cwd: 'D:/cozy-studio',
      envLocalPath: 'D:/cozy-studio/.env.local',
      envLocalPresent: true,
    },
    config: {
      serverPort: 17223,
      codexWsPort: 17224,
    },
    library: {
      exists: true,
      writable: true,
      readmePresent: true,
      missingFolders: [],
    },
    codexCli: {
      available: true,
      version: 'codex 1.0.0',
      command: 'codex --version',
    },
    codexRuntime: {
      status: 'ready',
      canRunJobs: true,
      checkedAt: '2026-05-07T00:00:00.000Z',
      selectedExecutable: 'codex',
      selectedCommand: 'codex --version',
      selectedVersion: 'codex-cli 1.0.0',
      selectedVersionNumber: '1.0.0',
      appServerSupported: true,
      recommendedAction: 'Codex Product Runtime is ready.',
      issues: [],
      candidates: [],
    },
    appServer: {
      running: true,
      wsUrl: 'ws://localhost:17224',
      pid: 1234,
      lastExitCode: null,
      lastExitAt: null,
      lastInvocation: 'codex app-server',
      lastStartAt: '2026-05-07T00:00:00.000Z',
      lastStartError: null,
      lastEnsureAt: '2026-05-07T00:00:00.000Z',
      lastEnsureReason: 'session',
    },
    checks: {
      libraryReady: true,
      codexReady: true,
      onboardingReady: true,
    },
    worker: {
      providerLimits: { codex: 1 },
      activeByProvider: {},
      waiting: [],
      stopping: false,
      maxConcurrentJobs: 1,
      activeWorkerCount: 0,
      queuedJobs: 0,
      trackedJobs: 0,
    },
    ...overrides,
  };
}
