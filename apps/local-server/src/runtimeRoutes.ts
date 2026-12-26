import { Hono } from 'hono';
import {
  buildOnboardingProbe,
  onboardingFactsFromHealth,
  type AppServerEnsureReason,
  type CodexRuntimeDoctorReport,
  type GenerationProviderId,
  type HealthResponse,
  type StudioReadinessRefreshReason,
  type StudioReadinessRefreshRequest,
} from '../../../packages/shared/src';
import type { getSettings } from './config';
import {
  createCheckingCodexRuntimeReport,
  readCodexRuntimeDoctor,
} from './providers/codex/codexRuntimeDoctor';
import type { getAppServerDiagnostics } from './codex/processSupervisor';
import type { inspectLibrary } from './library';
import type { StudioStorage } from './studioStorage';
import type { WorkerStatus } from './worker';
import type { StudioReadinessLifecycle } from './studioReadinessLifecycle';
import {
  applyOnboardingSetup,
  OnboardingSetupError,
  setupResultWithProbe,
} from './onboardingSetup';
import { getSubscriptionAuthStore, isSubscriptionLoggedIn } from './auth/store';
import {
  providerDispatchHeld,
  SUBSCRIPTION_HTTP_DIAGNOSTIC_REVISION,
} from './providerDispatchHold';
import { readXaiApiKey } from './auth/tokens';
import { readEventLoopStatus } from './eventLoopMonitor';
import {
  publishOnboardingActionFinished,
  publishOnboardingLog,
  publishOnboardingStage,
  reportOnboardingProgress,
} from './onboardingEvents';
import { serverText } from '../../../packages/shared/src/serverMessages';

interface RuntimeRoutesDependencies {
  portable?: HealthResponse['runtime']['portable'];
  readSettings: () => ReturnType<typeof getSettings>;
  inspectLibrary: () => ReturnType<typeof inspectLibrary>;
  readCodexRuntimeDoctor?: () => CodexRuntimeDoctorReport;
  getCodexWsUrl: () => string;
  getEnvLocalPath: () => string;
  hasEnvLocalFile: () => boolean;
  ensureAppServer: (reason?: AppServerEnsureReason) => void | Promise<void>;
  readAppServerDiagnostics: typeof getAppServerDiagnostics;
  isAppServerRunning: () => boolean;
  readWorkerStatus: () => WorkerStatus;
  readiness?: StudioReadinessLifecycle;
  applyOnboardingSetupFn?: typeof applyOnboardingSetup;
  readGrokOnboardingFacts?: () => { grokCliAvailable: boolean; grokLoggedIn: boolean };
  readSubscriptionFacts?: () => { codexSignedIn: boolean; grokSignedIn: boolean };
  readEditableSettings?: () => { defaultProviderId?: GenerationProviderId | null };
  /** The Library disk's free space and the database's size and schema; absent in tests. */
  readStorage?: () => StudioStorage;
  /** Open-job counts for the tray summary; absent in tests. */
  readOpenJobCounts?: () => { queued: number; running: number; needs_review: number };
}

function redactRuntimeDoctor(report: CodexRuntimeDoctorReport): CodexRuntimeDoctorReport {
  return {
    ...report,
    selectedExecutable: report.selectedVersion ? 'codex' : '',
    selectedCommand: report.selectedVersion ? 'codex --version' : '',
    candidates: [],
  };
}

const readinessRefreshReasons: readonly StudioReadinessRefreshReason[] = [
  'startup',
  'passive',
  'manual',
  'onboarding',
  'session_verify',
  'app_server_change',
];
const forceableReadinessReasons: readonly StudioReadinessRefreshReason[] = [
  'manual',
  'session_verify',
  'app_server_change',
];

function readSubscriptionOnboardingFacts() {
  try {
    const store = getSubscriptionAuthStore();
    return {
      codexSignedIn: isSubscriptionLoggedIn(store.readProvider('codex')),
      grokSignedIn: isSubscriptionLoggedIn(store.readProvider('xai')) || Boolean(readXaiApiKey()),
    };
  } catch {
    return { codexSignedIn: false, grokSignedIn: false };
  }
}

function mergeGrokOnboardingFacts(
  grok: { grokCliAvailable: boolean; grokLoggedIn: boolean },
  grokSignedIn: boolean,
) {
  return {
    grokCliAvailable: grok.grokCliAvailable,
    grokLoggedIn: grok.grokLoggedIn || grokSignedIn,
  };
}

/**
 * Keep the local readiness endpoint passive by default. A forced Runtime
 * Doctor probe must be an explicit, named action from the caller.
 */
export function normalizeReadinessRefreshRequest(value: unknown): StudioReadinessRefreshRequest {
  const input = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const requestedForce = input.force === true;
  const requestedReason = input.reason;
  const reason = readinessRefreshReasons.includes(requestedReason as StudioReadinessRefreshReason)
    ? (requestedReason as StudioReadinessRefreshReason)
    : requestedForce
      ? 'manual'
      : 'passive';

  return {
    reason,
    force: requestedForce && forceableReadinessReasons.includes(reason),
  };
}

export function createRuntimeRoutes({
  readSettings,
  inspectLibrary,
  readCodexRuntimeDoctor: readCodexRuntimeDoctorFn = readCodexRuntimeDoctor,
  getCodexWsUrl,
  getEnvLocalPath,
  hasEnvLocalFile,
  ensureAppServer,
  readAppServerDiagnostics,
  isAppServerRunning,
  readWorkerStatus,
  readiness,
  portable = null,
  applyOnboardingSetupFn = applyOnboardingSetup,
  readGrokOnboardingFacts = () => ({ grokCliAvailable: false, grokLoggedIn: false }),
  readSubscriptionFacts = readSubscriptionOnboardingFacts,
  readEditableSettings,
  readStorage,
  readOpenJobCounts,
}: RuntimeRoutesDependencies) {
  const routes = new Hono();

  const bunVersion =
    typeof globalThis === 'object' && 'Bun' in globalThis
      ? ((globalThis as { Bun?: { version?: string } }).Bun?.version ?? null)
      : null;

  const buildHealthResponse = () => {
    const settings = readSettings();
    const library = inspectLibrary();
    const readinessSnapshot = readiness?.readSnapshot();
    const fullCodexRuntime = readiness
      ? (readinessSnapshot?.codexRuntime ?? createCheckingCodexRuntimeReport())
      : readCodexRuntimeDoctorFn();
    const codexRuntime = redactRuntimeDoctor(fullCodexRuntime);
    const codexAvailable = codexRuntime.selectedVersion !== null;
    const appServerDiagnostics = readAppServerDiagnostics();
    const libraryReady = library.exists && library.writable && library.missingFolders.length === 0;
    const appServerRunning = isAppServerRunning();
    const localCodexSession = readinessSnapshot?.localCodexSession ?? null;
    const subscription = readSubscriptionFacts();
    const cliReady =
      fullCodexRuntime.canRunJobs &&
      appServerRunning &&
      localCodexSession?.canRunLocalJobs === true;
    const selectedProviderId = readEditableSettings?.().defaultProviderId ?? 'chatgpt';
    const onboardingReady =
      libraryReady &&
      (selectedProviderId === 'codex'
        ? cliReady
        : selectedProviderId === 'chatgpt'
          ? subscription.codexSignedIn
          : true);
    // The trayserve contract: a small status summary a tray icon can show without knowing Studio.
    // The whole tooltip is cut at 127 characters, so every line stays short.
    let openJobs: { queued: number; running: number; needs_review: number } | null = null;
    try {
      openJobs = readOpenJobCounts?.() ?? null;
    } catch {
      openJobs = null;
    }
    const lines: string[] = [];
    let status: 'ok' | 'warn';
    let text: string;
    if (!libraryReady) {
      status = 'warn';
      text = 'Library not ready';
      lines.push('Open Studio to repair it');
    } else if (!onboardingReady) {
      status = 'warn';
      text = 'Setup incomplete';
      lines.push('Open Studio to finish setup');
    } else {
      status = 'ok';
      const running = openJobs?.running ?? 0;
      const queued = openJobs?.queued ?? 0;
      const review = openJobs?.needs_review ?? 0;
      text =
        [running ? `${running} running` : null, queued ? `${queued} queued` : null]
          .filter((part) => part !== null)
          .join(', ') || 'Ready';
      if (review) lines.push(`${review} to review`);
      if (providerDispatchHeld()) lines.push('Maintenance in progress');
    }

    return {
      ok: true,
      status,
      text,
      lines,
      checkedAt: new Date().toISOString(),
      libraryDir: settings.libraryDir,
      runtime: {
        platform: process.platform,
        arch: process.arch,
        bunVersion,
        nodeVersion: process.versions.node,
        cwd: process.cwd(),
        portable,
        envLocalPath: getEnvLocalPath(),
        envLocalPresent: hasEnvLocalFile(),
      },
      config: {
        serverPort: settings.serverPort,
        codexWsPort: settings.codexWsPort,
      },
      library: {
        exists: library.exists,
        writable: library.writable,
        readmePresent: library.readmePresent,
        missingFolders: library.missingFolders,
      },
      codexCli: {
        available: codexAvailable,
        version: codexRuntime.selectedVersion,
        command: codexRuntime.selectedCommand,
      },
      codexRuntime,
      appServer: {
        running: appServerRunning,
        wsUrl: getCodexWsUrl(),
        pid: appServerDiagnostics.pid,
        lastExitCode: appServerDiagnostics.lastExitCode,
        lastExitAt: appServerDiagnostics.lastExitAt,
        lastInvocation: appServerDiagnostics.lastInvocation?.join(' ') ?? null,
        lastStartAt: appServerDiagnostics.lastStartAt,
        lastStartError: appServerDiagnostics.lastStartError,
        lastEnsureAt: appServerDiagnostics.lastEnsureAt,
        lastEnsureReason: appServerDiagnostics.lastEnsureReason,
      },
      checks: {
        libraryReady,
        codexReady: fullCodexRuntime.canRunJobs || subscription.codexSignedIn,
        onboardingReady,
      },
      worker: readWorkerStatus(),
      eventLoop: readEventLoopStatus(),
      providerDispatch: { hold: providerDispatchHeld() },
      subscriptionHttp: { revision: SUBSCRIPTION_HTTP_DIAGNOSTIC_REVISION },
      storage: readStorageOrNull(),
    };
  };

  const readStorageOrNull = () => {
    try {
      return readStorage?.() ?? null;
    } catch {
      return null;
    }
  };

  const buildOnboardingResponse = (health: ReturnType<typeof buildHealthResponse>) => {
    const session = readiness?.readSnapshot()?.localCodexSession ?? null;
    const subscription = readSubscriptionFacts();
    const selectedProviderId = readEditableSettings?.().defaultProviderId ?? 'chatgpt';
    return buildOnboardingProbe(
      onboardingFactsFromHealth({
        bunVersion: health.runtime.bunVersion,
        codexCliAvailable: health.codexCli.available,
        chatgptLoggedIn: subscription.codexSignedIn,
        codexSubscriptionReady: subscription.codexSignedIn,
        selectedProviderId,
        localCodexSessionReady: session?.canRunLocalJobs === true,
        studioLibraryReady: health.checks.libraryReady,
        studioLibraryPath: health.libraryDir,
        bootstrapConfigReady: health.runtime.envLocalPresent,
        appServerReady: health.appServer.running,
        ...mergeGrokOnboardingFacts(readGrokOnboardingFacts(), subscription.grokSignedIn),
      }),
    );
  };

  routes.get('/health', (c) => c.json(buildHealthResponse()));

  const readPublicReadiness = () => {
    const snapshot = readiness?.readSnapshot();
    if (!snapshot?.codexRuntime) return snapshot ?? null;
    return { ...snapshot, codexRuntime: redactRuntimeDoctor(snapshot.codexRuntime) };
  };

  routes.get('/runtime/snapshot', (c) => {
    const health = buildHealthResponse();
    return c.json({
      health,
      readiness: readPublicReadiness(),
      onboarding: buildOnboardingResponse(health),
    });
  });

  routes.get('/onboarding/probe', (c) => c.json(buildOnboardingResponse(buildHealthResponse())));

  routes.post('/onboarding/setup', async (c) => {
    let body: unknown = {};
    try {
      body = await c.req.json();
    } catch {
      body = {};
    }
    try {
      const result = applyOnboardingSetupFn(body, {
        report: (event) => reportOnboardingProgress('setup', event),
      });
      await readiness?.refresh({ reason: 'onboarding' });
      const probe = buildOnboardingResponse(buildHealthResponse());
      publishOnboardingActionFinished('setup', probe);
      return c.json(setupResultWithProbe(result, probe));
    } catch (error) {
      if (error instanceof OnboardingSetupError) {
        return c.json(error.body, error.status);
      }
      publishOnboardingStage('setup', 'failed', 'Setup failed.', serverText('setup.failed'));
      publishOnboardingLog('Setup failed.', 'error', serverText('setup.failed'));
      throw error;
    }
  });

  routes.get('/readiness', (c) => c.json(readPublicReadiness()));

  routes.post('/readiness/refresh', async (c) => {
    let body: unknown = null;
    try {
      body = await c.req.json();
    } catch {
      // Empty or malformed bodies intentionally use the passive default.
    }
    const request = normalizeReadinessRefreshRequest(body);
    return c.json(
      readiness
        ? await readiness.refresh(request).then(() => readPublicReadiness())
        : { codexRuntime: readCodexRuntimeDoctorFn() },
    );
  });

  routes.get('/runtime/doctor', async (c) => {
    if (!readiness) return c.json(readCodexRuntimeDoctorFn());
    const snapshot = await readiness.refresh({ reason: 'manual', force: true });
    return c.json(snapshot.codexRuntime ?? createCheckingCodexRuntimeReport());
  });

  routes.post('/app-server/start', async (c) => {
    const codexRuntime = readiness
      ? ((await readiness.refresh({ reason: 'app_server_change', force: true })).codexRuntime ??
        createCheckingCodexRuntimeReport())
      : readCodexRuntimeDoctorFn();
    if (!codexRuntime.canRunJobs) {
      const diagnostics = readAppServerDiagnostics();
      return c.json({
        running: false,
        wsUrl: getCodexWsUrl(),
        pid: diagnostics.pid,
        lastStartError: codexRuntime.recommendedAction,
        codexRuntime: redactRuntimeDoctor(codexRuntime),
      });
    }

    await ensureAppServer('user');
    // The first answer was read before the start; read again so health and readiness catch up.
    void readiness?.refresh({ reason: 'app_server_change', force: true }).catch(() => undefined);
    const diagnostics = readAppServerDiagnostics();
    return c.json({
      running: isAppServerRunning(),
      wsUrl: getCodexWsUrl(),
      pid: diagnostics.pid,
      lastStartError: diagnostics.lastStartError,
      codexRuntime: redactRuntimeDoctor(codexRuntime),
    });
  });

  routes.get('/bootstrap-config', (c) => c.json(readSettings()));

  return routes;
}
