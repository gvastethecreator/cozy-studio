import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  IconAlertCircleFilled as CircleAlert,
  IconArrowRight as ArrowRight,
  IconChevronDown as ChevronDown,
  IconCircle as CircleDashed,
  IconCircleCheckFilled as CheckCircle2,
  IconClipboardCheckFilled as ClipboardCheck,
  IconClipboardFilled as Clipboard,
  IconFolderFilled as Folder,
  IconPhotoFilled as MediaImage,
  IconPlayerPlayFilled as Play,
  IconRefresh as RefreshCw,
  IconSettingsFilled as Settings,
  IconSparklesFilled as Sparkles,
  IconTerminal2Filled as Terminal,
  IconX as X,
} from '@tabler/icons-react';
import React from 'react';
import { useT } from '../lib/i18n';
import { MotionDiv } from '../lib/gsapMotion';
import {
  appendOnboardingLogLine,
  ONBOARDING_LOG_PANEL_EMPTY,
  onboardingLogLineFromStage,
  onboardingLogLineFromSystemLog,
  type OnboardingLogLine,
} from '../lib/onboardingEventLog';
import {
  grokRowNeedsInstall,
  grokRowNeedsLogin,
  ONBOARDING_GROK_INSTALL_URL,
} from '../lib/onboardingGrokRow';
import {
  buildInAppSetupRequest,
  inAppSetupCanSubmit,
  resolveInAppSetupDraftPath,
} from '../lib/onboardingInAppSetup';
import { resolveOnboardingPrimaryAction } from '../lib/onboardingPrimaryAction';
import {
  buildCozyStudioSetupPrompt,
  COZY_STUDIO_SETUP_SKILL_PATH,
} from '../lib/onboardingSetupPrompt';
import {
  detectCloudSyncLibraryPath,
  type ChatgptUsageCopy,
  type HealthResponse,
  type LocalCodexSessionResponse,
  type OnboardingCheck,
  type OnboardingProbe,
  type StudioReadinessSnapshot,
} from '../packages/shared/src';
import type {
  GenerationProviderCapabilitiesResponse,
  GenerationProviderRuntimePreflightResponse,
} from '../packages/shared/src/providerCapabilities';
import { STUDIO_OFFLINE_MESSAGE, StudioApiError } from '../services/studio-api/http';
import {
  getGenerationProviderCapabilities,
  getGenerationProviderRuntimePreflight,
  invalidateGenerationProviderReads,
} from '../services/studio-api/providers';
import { runOnboardingSetup } from '../services/studio-api/runtime';
import { createStudioEventStream } from '../services/studioEventSource';
import { CozyLoader, CozyMascot } from './CozyMascot';
import { LibraryRuntimeCard } from './onboarding/LibraryRuntimeCard';
import { OnboardingStatusPill } from './onboarding/OnboardingPrimitives';
import { ProvidersAuthSection } from './onboarding/ProvidersAuthSection';
import { StylesReadyCard } from './onboarding/StylesReadyCard';
import { ProviderBrandMark } from './ProviderBrandMark';

type OnboardingStatus = 'idle' | 'checking' | 'starting' | 'ready';
type CheckTone = 'ready' | 'warning' | 'error' | 'pending';

const CODEX_RUNTIME_REPAIR_COMMANDS = [
  {
    label: 'Remove old shim',
    command: 'npm uninstall -g codex',
  },
  {
    label: 'Login ChatGPT',
    command: 'codex login',
  },
  {
    label: 'Check runtime',
    command: 'bun run runtime:doctor',
  },
] as const;

interface OnboardingModalProps {
  apiBase: string;
  error: string | null;
  health: HealthResponse | null;
  probe: OnboardingProbe | null;
  localCodexSession: LocalCodexSessionResponse | null;
  /** The ChatGPT usage state in the wording the pill and composer use. */
  chatgptUsage?: ChatgptUsageCopy | null;
  readiness: StudioReadinessSnapshot;
  status: OnboardingStatus;
  isDesktopRuntime: boolean;
  isOpen: boolean;
  onOpenChangeComplete?: (open: boolean) => void;
  onClose: () => void;
  onComplete: () => void;
  onRefresh: () => void;
  onStartAppServer: () => void;
  onOpenSettings: () => void;
  onOpenStylePacks: () => void;
}

function getToneIcon(tone: CheckTone) {
  if (tone === 'ready') return CheckCircle2;
  if (tone === 'pending') return CircleDashed;
  return CircleAlert;
}

function CheckRow({
  detail,
  icon,
  meta,
  status,
  title,
  tone,
}: {
  detail: string;
  icon: React.ReactNode;
  meta?: string | null;
  status: string;
  title: string;
  tone: CheckTone;
}) {
  const StatusIcon = getToneIcon(tone);
  const toneClass = {
    ready: 'text-[color:var(--wb-success)]',
    warning: 'text-[color:var(--wb-warning)]',
    error: 'text-[color:var(--wb-danger)]',
    pending: 'text-[color:var(--wb-muted)]',
  }[tone];

  return (
    <div className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-start gap-3 border-b border-[color:var(--wb-line)] py-3 last:border-b-0">
      <div className="grid size-9 place-items-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] text-[color:var(--wb-ink)]">
        {icon}
      </div>
      <div className="min-w-0">
        <h4 className="text-sm font-semibold text-[color:var(--wb-ink)]">{title}</h4>
        <p className="mt-0.5 text-xs leading-5 text-[color:var(--wb-muted)]">{detail}</p>
        {meta ? (
          <p className="mt-1.5 inline-flex max-w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2 py-0.5 font-mono text-xs text-[color:var(--wb-muted)]">
            <span className="truncate">{meta}</span>
          </p>
        ) : null}
      </div>
      <div className={`flex items-center gap-1.5 pt-0.5 text-xs font-medium ${toneClass}`}>
        <span className="hidden sm:inline">{status}</span>
        <StatusIcon width={15} height={15} />
      </div>
    </div>
  );
}

function SetupPromptCard({ prompt }: { prompt: string }) {
  const [copyState, setCopyState] = React.useState<'idle' | 'copied' | 'failed'>('idle');
  const CopyIcon = copyState === 'copied' ? ClipboardCheck : Clipboard;

  const copyPrompt = React.useCallback(async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyState('copied');
      window.setTimeout(() => setCopyState('idle'), 1800);
    } catch {
      setCopyState('failed');
      window.setTimeout(() => setCopyState('idle'), 2200);
    }
  }, [prompt]);

  return (
    <div className="mt-4 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[color:var(--wb-ink)]">
            Setup prompt for your agent
          </p>
          <p className="mt-1 text-xs leading-5 text-[color:var(--wb-muted)]">
            Paste it into any coding agent opened in this folder. It runs the repo-local setup
            skill.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={copyPrompt}
          className="gap-1.5"
        >
          <CopyIcon width={14} height={14} />
          {copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Failed' : 'Copy'}
        </Button>
      </div>
      <p className="mt-2.5 truncate rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-2.5 py-1 font-mono text-xs text-[color:var(--wb-muted)]">
        {COZY_STUDIO_SETUP_SKILL_PATH}
      </p>
      <details className="mt-2.5">
        <summary className="cursor-pointer rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-2.5 py-1.5 text-xs font-semibold text-[color:var(--wb-muted)] transition-colors hover:text-[color:var(--wb-ink)]">
          Prompt preview
        </summary>
        <Textarea
          readOnly
          value={prompt}
          aria-label="Cozy Studio setup prompt preview"
          className="custom-scrollbar mt-2 h-28 w-full resize-none rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-2.5 font-mono text-xs leading-4 text-[color:var(--wb-ink)] outline-none"
        />
      </details>
    </div>
  );
}

function CopyCommandButton({ command, label }: { command: string; label: string }) {
  const [copyState, setCopyState] = React.useState<'idle' | 'copied' | 'failed'>('idle');
  const CopyIcon = copyState === 'copied' ? ClipboardCheck : Clipboard;

  const copyCommand = React.useCallback(async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopyState('copied');
      window.setTimeout(() => setCopyState('idle'), 1800);
    } catch {
      setCopyState('failed');
      window.setTimeout(() => setCopyState('idle'), 2200);
    }
  }, [command]);

  return (
    <Button
      variant="secondary"
      type="button"
      onClick={copyCommand}
      className="flex min-h-10 min-w-0 items-center justify-between gap-2 px-3 text-left"
    >
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-[color:var(--wb-ink)]">
          {copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Copy failed' : label}
        </span>
        <span className="mt-0.5 block truncate font-mono text-xs text-[color:var(--wb-muted)]">
          {command}
        </span>
      </span>
      <CopyIcon width={14} height={14} className="shrink-0 text-[color:var(--wb-ink)]" />
    </Button>
  );
}

function InAppSetupForm({
  cloudProvider,
  confirmCloudSync,
  consent,
  error,
  libraryPath,
  onConfirmCloudSyncChange,
  onConsentChange,
  onLibraryPathChange,
}: {
  cloudProvider: string | null;
  confirmCloudSync: boolean;
  consent: boolean;
  error: string | null;
  libraryPath: string;
  onConfirmCloudSyncChange: (value: boolean) => void;
  onConsentChange: (value: boolean) => void;
  onLibraryPathChange: (value: string) => void;
}) {
  return (
    <div
      className="rounded-[var(--wb-radius)] border p-3.5"
      style={{
        borderColor: 'color-mix(in srgb, var(--wb-info) 30%, transparent)',
        backgroundColor: 'color-mix(in srgb, var(--wb-info) 7%, var(--wb-well))',
      }}
    >
      <p className="text-sm font-semibold text-[color:var(--wb-ink)]">
        Configure Studio data folder
      </p>
      <p className="mt-1 text-xs leading-5 text-[color:var(--wb-muted)]">
        Choose an absolute folder. By default the Studio data folder is in Cozy Studio&apos;s
        private app-data folder. Images use the Pictures folder configured by your operating system,
        or you can change their destination under Images folder.
      </p>
      <label className="mt-2.5 block">
        <span className="sr-only">Studio data folder path</span>
        <Input
          type="text"
          value={libraryPath}
          onChange={(event) => onLibraryPathChange(event.target.value)}
          aria-label="Studio data folder path"
          className="w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-3 py-2 font-mono text-sm text-[color:var(--wb-ink)] outline-none"
        />
      </label>
      {cloudProvider ? (
        <label className="mt-2.5 flex items-start gap-2 text-xs leading-5 text-[color:var(--wb-warning)]">
          <Checkbox
            checked={confirmCloudSync}
            className="mt-0.5"
            onCheckedChange={(nextChecked) => onConfirmCloudSyncChange(Boolean(nextChecked))}
          />
          <span>
            This folder looks like it syncs through {cloudProvider}. SQLite and images can break if
            the folder syncs. Continue anyway.
          </span>
        </label>
      ) : null}
      <label className="mt-2.5 flex items-start gap-2 text-xs leading-5 text-[color:var(--wb-ink)]">
        <Checkbox
          checked={consent}
          className="mt-0.5"
          onCheckedChange={(nextChecked) => onConsentChange(Boolean(nextChecked))}
        />
        <span>
          Create this Studio data folder and write Bootstrap Configuration on this machine.
        </span>
      </label>
      {error ? (
        <p
          role="alert"
          className="mt-2.5 rounded-[var(--wb-radius)] border px-3 py-2 text-xs leading-5"
          style={{
            color: 'var(--wb-danger)',
            borderColor: 'color-mix(in srgb, var(--wb-danger) 30%, transparent)',
            backgroundColor: 'color-mix(in srgb, var(--wb-danger) 10%, transparent)',
          }}
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

function OptionalGrokRow({
  busy,
  onInstall,
  onLogin,
  row,
}: {
  busy: boolean;
  onInstall: () => void;
  onLogin: () => void;
  row: NonNullable<OnboardingProbe['grok']>;
}) {
  const needsInstall = grokRowNeedsInstall(row);
  const needsLogin = grokRowNeedsLogin(row);
  return (
    <div className="mt-4 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] p-3.5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <ProviderBrandMark providerId="grok" size="sm" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-[color:var(--wb-ink)]">{row.label}</p>
              <OnboardingStatusPill
                tone={row.loggedIn ? 'ready' : 'muted'}
                label={row.loggedIn ? 'Ready' : 'Optional'}
              />
            </div>
            <p className="mt-1 text-xs leading-5 text-[color:var(--wb-muted)]">{row.detail}</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {needsLogin ? (
            <Button variant="secondary" size="sm" type="button" onClick={onLogin} disabled={busy}>
              {busy ? 'Opening settings' : 'Sign in'}
            </Button>
          ) : null}
          {needsInstall ? (
            <Button variant="ghost" size="sm" type="button" onClick={onInstall}>
              Install Grok Build
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function CodexRuntimeRepairCard({
  health,
  subscriptionReady,
  onRefresh,
}: {
  health: HealthResponse | null;
  subscriptionReady: boolean;
  onRefresh: () => void;
}) {
  const runtime = health?.codexRuntime ?? null;
  if (!runtime || runtime.canRunJobs || subscriptionReady) return null;

  const primaryIssue = runtime.issues[0];
  const selectedCandidate = runtime.candidates.find((candidate) => candidate.selected);

  return (
    <div
      className="mt-4 rounded-[var(--wb-radius)] border p-3.5"
      style={{
        borderColor: 'color-mix(in srgb, var(--wb-danger) 30%, transparent)',
        backgroundColor: 'color-mix(in srgb, var(--wb-danger) 7%, var(--wb-well))',
      }}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[color:var(--wb-danger)]">
            Codex runtime repair
          </p>
          <p className="mt-1 text-xs leading-5 text-[color:var(--wb-danger)]">
            {primaryIssue?.message ?? runtime.recommendedAction}
          </p>
          <p className="mt-1 text-xs leading-5 text-[color:var(--wb-muted)]">
            {runtime.recommendedAction}
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={onRefresh}
          className="shrink-0 gap-1.5"
        >
          <RefreshCw width={13} height={13} />
          Refresh
        </Button>
      </div>

      <div className="mt-3 grid gap-2 xl:grid-cols-3">
        <p className="truncate rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-2.5 py-1 font-mono text-xs text-[color:var(--wb-muted)]">
          selected: {runtime.selectedExecutable}
        </p>
        <p className="truncate rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-2.5 py-1 font-mono text-xs text-[color:var(--wb-muted)]">
          command: {runtime.selectedCommand}
        </p>
        {selectedCandidate ? (
          <p className="truncate rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-2.5 py-1 font-mono text-xs text-[color:var(--wb-muted)]">
            source: {selectedCandidate.source}
          </p>
        ) : null}
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {CODEX_RUNTIME_REPAIR_COMMANDS.map((item) => (
          <CopyCommandButton key={item.command} label={item.label} command={item.command} />
        ))}
      </div>

      <div className="mt-3 grid gap-1.5 xl:hidden">
        {runtime.candidates.slice(0, 5).map((candidate) => (
          <div
            key={`${candidate.source}-${candidate.executable}`}
            className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-2.5 py-1 font-mono text-xs text-[color:var(--wb-muted)]"
          >
            <span
              className={
                candidate.selected ? 'text-[color:var(--wb-danger)]' : 'text-[color:var(--wb-ink)]'
              }
            >
              {candidate.selected ? 'selected' : candidate.exists ? 'exists' : 'missing'}
            </span>
            <span className="truncate">{candidate.executable}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function OnboardingLogPanel({ lines }: { lines: OnboardingLogLine[] }) {
  const endRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [lines]);

  return (
    <section
      aria-live="polite"
      aria-label="Setup log"
      className="mt-4 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-3.5 py-3"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-[color:var(--wb-muted)]">
          Agent & Setup Log
        </p>
        <span className="font-mono text-xs text-[color:var(--wb-muted)]">
          {lines.length} entries
        </span>
      </div>
      <div className="custom-scrollbar mt-2 max-h-36 overflow-y-auto font-mono text-xs leading-5 text-[color:var(--wb-muted)]">
        {lines.length === 0 ? (
          <p>{ONBOARDING_LOG_PANEL_EMPTY}</p>
        ) : (
          lines.map((line) => (
            <p
              key={line.id}
              className={line.kind === 'stage' ? 'text-[color:var(--wb-ink)]' : undefined}
            >
              {line.text}
            </p>
          ))
        )}
        <div ref={endRef} />
      </div>
    </section>
  );
}

function checkIcon(id: OnboardingCheck['id']) {
  if (id === 'studio_library' || id === 'bootstrap_config')
    return <Folder width={16} height={16} />;
  if (id === 'chatgpt_login') return <ProviderBrandMark providerId="chatgpt" size="xs" />;
  return <Terminal width={16} height={16} />;
}

function checkTone(ready: boolean, backendReachable: boolean): CheckTone {
  if (!backendReachable) return 'pending';
  return ready ? 'ready' : 'warning';
}

function useProviderReadiness(isOpen: boolean, offline: boolean) {
  const [capabilities, setCapabilities] =
    React.useState<GenerationProviderCapabilitiesResponse | null>(null);
  const [preflight, setPreflight] =
    React.useState<GenerationProviderRuntimePreflightResponse | null>(null);
  const [isLoadingProviders, setIsLoadingProviders] = React.useState(false);

  const loadProviders = React.useCallback(async (cancelledRef?: { current: boolean }) => {
    setIsLoadingProviders(true);
    try {
      const [nextCaps, nextPreflight] = await Promise.all([
        getGenerationProviderCapabilities(),
        getGenerationProviderRuntimePreflight(),
      ]);
      if (cancelledRef?.current) return;
      setCapabilities(nextCaps);
      setPreflight(nextPreflight);
    } catch {
      // Fall back smoothly to probe/health data when provider endpoints are unreachable.
    } finally {
      // react-doctor-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- cleared only when mount is active
      if (!cancelledRef?.current) setIsLoadingProviders(false);
    }
  }, []);

  React.useEffect(() => {
    if (!isOpen || offline) return;
    const cancelledRef = { current: false };
    void loadProviders(cancelledRef);
    return () => {
      cancelledRef.current = true;
    };
  }, [isOpen, offline, loadProviders]);

  const refreshProviders = React.useCallback(async () => {
    if (offline) return;
    invalidateGenerationProviderReads();
    await loadProviders();
  }, [loadProviders, offline]);

  return {
    capabilities,
    preflight,
    isLoadingProviders,
    refreshProviders,
  };
}

function useOnboardingSetup({
  apiBase,
  health,
  isDesktopRuntime,
  localCodexSession,
  readiness,
  probe,
  isOpen,
  onRefresh,
}: OnboardingModalProps) {
  const [libraryPathDraft, setLibraryPathDraft] = React.useState('');
  const [consent, setConsent] = React.useState(false);
  const [confirmCloudSync, setConfirmCloudSync] = React.useState(false);
  const [setupBusy, setSetupBusy] = React.useState(false);
  const [setupError, setSetupError] = React.useState<string | null>(null);
  const [logLines, setLogLines] = React.useState<OnboardingLogLine[]>([]);
  const [lastProbePath, setLastProbePath] = React.useState<string | null>(null);
  const setupPrompt = React.useMemo(
    () =>
      buildCozyStudioSetupPrompt({
        apiBase,
        health,
        isDesktopRuntime,
        localCodexSession,
        readiness,
      }),
    [apiBase, health, isDesktopRuntime, localCodexSession, readiness],
  );
  const probePath = resolveInAppSetupDraftPath(probe);
  if (lastProbePath !== probePath) {
    setLastProbePath(probePath);
    setLibraryPathDraft(probePath);
    setConfirmCloudSync(false);
    setSetupError(null);
  }

  React.useEffect(() => {
    if (!isOpen) return;
    const stream = createStudioEventStream(apiBase);
    const unstage = stream.onOnboardingStage((payload) => {
      setLogLines((lines) => appendOnboardingLogLine(lines, onboardingLogLineFromStage(payload)));
    });
    const unlog = stream.onLogAdded((entry) => {
      const line = onboardingLogLineFromSystemLog(entry);
      if (!line) return;
      setLogLines((lines) => appendOnboardingLogLine(lines, line));
    });
    return () => {
      unstage();
      unlog();
      stream.close();
    };
  }, [apiBase, isOpen]);

  const runSetup = React.useCallback(async () => {
    if (!inAppSetupCanSubmit({ consent, libraryPath: libraryPathDraft, confirmCloudSync })) {
      return;
    }
    setSetupBusy(true);
    setSetupError(null);
    try {
      await runOnboardingSetup(
        buildInAppSetupRequest({
          consent,
          libraryPath: libraryPathDraft,
          confirmCloudSync,
        }),
      );
      onRefresh();
    } catch (caught) {
      setSetupError(
        caught instanceof StudioApiError || caught instanceof Error
          ? caught.message
          : 'Setup failed.',
      );
    } finally {
      setSetupBusy(false);
    }
  }, [confirmCloudSync, consent, libraryPathDraft, onRefresh]);

  return {
    libraryPathDraft,
    setLibraryPathDraft,
    consent,
    setConsent,
    confirmCloudSync,
    setConfirmCloudSync,
    setupBusy,
    setupError,
    logLines,
    setupPrompt,
    runSetup,
  };
}

function onboardingCheckState({
  error,
  health,
  probe,
  localCodexSession,
}: Pick<OnboardingModalProps, 'error' | 'health' | 'probe' | 'localCodexSession'>) {
  const subscriptionReady = Boolean(probe?.facts.codexSubscriptionReady);
  const backendReachable = !error && Boolean(health);
  const codexRuntimeBlocked = Boolean(health?.codexRuntime && !health.codexRuntime.canRunJobs);
  const libraryReady = Boolean(health?.checks.libraryReady);
  const codexReady = Boolean(localCodexSession?.canRunLocalJobs || subscriptionReady);
  const appServerReady = Boolean(health?.appServer.running || subscriptionReady);
  const libraryTone: CheckTone = !backendReachable ? 'pending' : libraryReady ? 'ready' : 'warning';
  const sessionTone: CheckTone = !backendReachable
    ? 'pending'
    : codexReady
      ? 'ready'
      : localCodexSession?.state === 'unsupported_auth'
        ? 'error'
        : 'warning';
  const serverTone: CheckTone = !backendReachable
    ? 'pending'
    : appServerReady
      ? 'ready'
      : codexRuntimeBlocked
        ? 'error'
        : 'warning';
  const sessionDetail = codexReady
    ? 'You are signed in and ready to generate.'
    : codexRuntimeBlocked
      ? (health?.codexRuntime.recommendedAction ?? 'Repair the local Codex runtime.')
      : localCodexSession?.reason === 'chatgpt_login_required'
        ? 'Sign in with ChatGPT. A local Codex session is only for the Codex connection.'
        : localCodexSession?.error || 'Connect your local Codex session.';
  const appServerDetail = appServerReady
    ? 'Codex app-server is running and reachable.'
    : codexRuntimeBlocked
      ? (health?.codexRuntime.recommendedAction ?? 'Repair the local Codex runtime.')
      : 'Start the local app-server when the backend is ready.';
  return {
    backendReachable,
    codexRuntimeBlocked,
    libraryReady,
    codexReady,
    appServerReady,
    libraryTone,
    sessionTone,
    serverTone,
    sessionDetail,
    appServerDetail,
  };
}

function OnboardingChecks({
  apiBase,
  error,
  health,
  probe,
  localCodexSession,
}: OnboardingModalProps) {
  const {
    backendReachable,
    codexRuntimeBlocked,
    libraryReady,
    codexReady,
    appServerReady,
    libraryTone,
    sessionTone,
    serverTone,
    sessionDetail,
    appServerDetail,
  } = onboardingCheckState({ error, health, probe, localCodexSession });
  return (
    <div className="mt-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-3.5">
      {probe ? (
        probe.checks.map((row) => (
          <CheckRow
            key={row.id}
            icon={checkIcon(row.id)}
            title={row.label}
            detail={row.detail}
            meta={row.meta}
            status={
              row.requirement === 'not_required'
                ? row.ready
                  ? 'Available'
                  : 'Not required'
                : row.ready
                  ? 'Ready'
                  : 'Needs attention'
            }
            tone={
              row.requirement === 'not_required'
                ? row.ready
                  ? 'ready'
                  : 'pending'
                : checkTone(row.ready, backendReachable)
            }
          />
        ))
      ) : (
        <>
          <CheckRow
            icon={<Folder width={16} height={16} />}
            title="Studio data folder"
            detail={
              libraryReady
                ? 'Your assets and generations are stored locally.'
                : 'Repair the Studio data folder path or permissions.'
            }
            meta={health?.libraryDir || 'path not set'}
            status={libraryReady ? 'Ready' : 'Needs attention'}
            tone={libraryTone}
          />
          <CheckRow
            icon={<Sparkles width={16} height={16} />}
            title="ChatGPT Codex login"
            detail={sessionDetail}
            meta={localCodexSession?.authLabel}
            status={codexReady ? 'Ready' : 'Action needed'}
            tone={sessionTone}
          />
          <CheckRow
            icon={<Terminal width={16} height={16} />}
            title="app-server connection"
            detail={appServerDetail}
            meta={appServerReady ? health?.appServer.wsUrl : apiBase}
            status={appServerReady ? 'Running' : codexRuntimeBlocked ? 'Blocked' : 'Not running'}
            tone={serverTone}
          />
        </>
      )}
    </div>
  );
}

function onboardingPrimaryState(
  primaryAction: ReturnType<typeof resolveOnboardingPrimaryAction> | null,
  isStartingAppServer: boolean,
  canSubmitSetup: boolean,
  setupBusy: boolean,
  isReady: boolean,
) {
  if (primaryAction?.type === 'start_app_server' && isStartingAppServer)
    return { disabled: true, label: 'Starting' };
  if (primaryAction?.type === 'in_app_setup')
    return {
      disabled: !canSubmitSetup || setupBusy,
      label: setupBusy ? 'Setting up' : primaryAction.label,
    };
  if (isReady || primaryAction?.type === 'complete') {
    return { disabled: false, label: 'Start Creating' };
  }
  return { disabled: false, label: primaryAction?.label ?? 'Start Creating' };
}

function OnboardingPrimaryAction({
  primaryAction,
  isStartingAppServer,
  canSubmitSetup,
  setupBusy,
  isReady,
  onAction,
}: {
  primaryAction: ReturnType<typeof resolveOnboardingPrimaryAction> | null;
  isStartingAppServer: boolean;
  canSubmitSetup: boolean;
  setupBusy: boolean;
  isReady: boolean;
  onAction: () => void;
}) {
  if (primaryAction?.type === 'connect_chatgpt' && !isReady) return null;
  const { disabled, label } = onboardingPrimaryState(
    primaryAction,
    isStartingAppServer,
    canSubmitSetup,
    setupBusy,
    isReady,
  );
  return (
    <Button
      variant="default"
      type="button"
      onClick={onAction}
      disabled={disabled}
      className="onboarding-start disabled:cursor-not-allowed"
    >
      {label}
      <ArrowRight width={17} height={17} />
    </Button>
  );
}

function OnboardingActions({
  primaryAction,
  isStartingAppServer,
  canSubmitSetup,
  setupBusy,
  isReady,
  handlePrimaryCta,
  onClose,
  onOpenSettings,
  setupPrompt,
  showLegacyStartAppServer,
  onStartAppServer,
}: {
  primaryAction: ReturnType<typeof resolveOnboardingPrimaryAction> | null;
  isStartingAppServer: boolean;
  canSubmitSetup: boolean;
  setupBusy: boolean;
  isReady: boolean;
  handlePrimaryCta: () => void;
  onClose: () => void;
  onOpenSettings: () => void;
  setupPrompt: string;
  showLegacyStartAppServer: boolean;
  onStartAppServer: () => void;
}) {
  const { t } = useT();
  // Any coding agent (Claude Code, Codex, Cursor…) can run the setup skill from this prompt.
  const [promptCopy, setPromptCopy] = React.useState<'idle' | 'copied' | 'failed'>('idle');
  const askAgent = async () => {
    try {
      await navigator.clipboard.writeText(setupPrompt);
      setPromptCopy('copied');
    } catch {
      setPromptCopy('failed');
    }
  };
  return (
    <footer className="onboarding-footer shrink-0 border-t border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-5 py-4 sm:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <OnboardingPrimaryAction
            primaryAction={primaryAction}
            isStartingAppServer={isStartingAppServer}
            canSubmitSetup={canSubmitSetup}
            setupBusy={setupBusy}
            isReady={isReady}
            onAction={handlePrimaryCta}
          />
          <Button
            variant="secondary"
            type="button"
            onClick={onOpenSettings}
            className="onboarding-start gap-2"
          >
            <Settings width={15} height={15} aria-hidden="true" />
            Open Studio Settings
          </Button>
          {!isReady && (
            <Button variant="ghost" type="button" onClick={onClose} className="onboarding-start">
              Explore first
            </Button>
          )}
          {!isReady && (
            <Button
              variant="ghost"
              type="button"
              onClick={() => void askAgent()}
              className="onboarding-start gap-2"
            >
              {promptCopy === 'copied' ? (
                <ClipboardCheck width={15} height={15} aria-hidden="true" />
              ) : (
                <Clipboard width={15} height={15} aria-hidden="true" />
              )}
              {promptCopy === 'copied' ? t('onboarding.askAgent.done') : t('onboarding.askAgent')}
            </Button>
          )}
          {showLegacyStartAppServer ? (
            <Button
              variant="secondary"
              type="button"
              onClick={onStartAppServer}
              disabled={isStartingAppServer}
              className="onboarding-start gap-2"
            >
              <Play width={15} height={15} />
              {isStartingAppServer ? 'Starting' : 'Start app-server'}
            </Button>
          ) : null}
        </div>
        {promptCopy === 'idle' ? (
          <div className="hidden items-center gap-2 text-xs text-[color:var(--wb-muted)] md:flex">
            <Folder width={14} height={14} />
            Files stay on this device.
          </div>
        ) : (
          <p
            role="status"
            className={`max-w-sm text-xs text-balance ${promptCopy === 'failed' ? 'text-[color:var(--wb-danger)]' : 'text-[color:var(--wb-muted)]'}`}
          >
            {promptCopy === 'copied'
              ? t('onboarding.askAgent.copied')
              : t('onboarding.askAgent.failed')}
          </p>
        )}
      </div>
    </footer>
  );
}

function onboardingConnectionState({
  error,
  health,
  probe,
}: Pick<OnboardingModalProps, 'error' | 'health' | 'probe'>) {
  const canStartAppServer =
    !error &&
    Boolean(health) &&
    !health?.appServer.running &&
    health?.codexRuntime?.canRunJobs !== false;
  const subscriptionReady = Boolean(probe?.facts.codexSubscriptionReady);

  const primaryAction = probe ? resolveOnboardingPrimaryAction(probe.primaryCta) : null;
  const connectedProvider = probe?.facts.selectedProviderId ?? 'chatgpt';
  // app-server serves only the Codex connection; ChatGPT and other providers never need it.
  const showLegacyStartAppServer =
    connectedProvider === 'codex' &&
    canStartAppServer &&
    primaryAction?.type !== 'start_app_server';
  return { subscriptionReady, primaryAction, connectedProvider, showLegacyStartAppServer };
}

function OnboardingDiagnostics({
  modal,
  setup,
}: {
  modal: OnboardingModalProps;
  setup: ReturnType<typeof useOnboardingSetup>;
}) {
  const { error, health, probe, onRefresh, onOpenSettings } = modal;
  const { logLines, setupPrompt } = setup;
  const isReady = modal.status === 'ready';
  const subscriptionReady = Boolean(probe?.facts.codexSubscriptionReady);
  const codexRuntimeBlocked = Boolean(health?.codexRuntime && !health.codexRuntime.canRunJobs);
  const readyChecks = probe ? probe.checks.filter((check) => check.ready).length : 0;
  const totalChecks = probe ? probe.checks.length : 0;

  return (
    <details
      open={Boolean(error) || codexRuntimeBlocked}
      className="group rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-4 py-3 sm:px-5"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-[color:var(--wb-ink)]">
        <span className="flex items-center gap-2">
          <Terminal width={16} height={16} className="text-[color:var(--wb-muted)]" />
          <span>Technical Setup &amp; Agent Log</span>
        </span>
        <span className="flex items-center gap-2">
          {totalChecks > 0 ? (
            <OnboardingStatusPill
              tone={readyChecks === totalChecks ? 'ready' : 'muted'}
              label={`${readyChecks}/${totalChecks} checks`}
              showDot={false}
            />
          ) : null}
          {logLines.length > 0 ? (
            <OnboardingStatusPill tone="info" label={`${logLines.length} logs`} showDot={false} />
          ) : null}
          <ChevronDown
            width={16}
            height={16}
            className="text-[color:var(--wb-muted)] transition-transform group-open:rotate-180"
          />
        </span>
      </summary>

      <div className="pt-2">
        <OnboardingChecks {...modal} />
        <OnboardingLogPanel lines={logLines} />
        <CodexRuntimeRepairCard
          health={health}
          subscriptionReady={subscriptionReady}
          onRefresh={onRefresh}
        />
        {probe?.grok ? (
          <OptionalGrokRow
            row={probe.grok}
            busy={false}
            onInstall={() => {
              window.open(ONBOARDING_GROK_INSTALL_URL, '_blank', 'noopener,noreferrer');
            }}
            onLogin={onOpenSettings}
          />
        ) : null}
        {!isReady && <SetupPromptCard prompt={setupPrompt} />}
      </div>
    </details>
  );
}

export const OnboardingModal: React.FC<OnboardingModalProps> = (props) => {
  const {
    apiBase,
    error,
    health,
    probe,
    localCodexSession,
    status,
    isDesktopRuntime,
    isOpen,
    onClose,
    onComplete,
    onRefresh,
    onStartAppServer,
    onOpenSettings,
    onOpenStylePacks,
  } = props;
  const setup = useOnboardingSetup(props);
  const {
    libraryPathDraft,
    setLibraryPathDraft,
    consent,
    setConsent,
    confirmCloudSync,
    setConfirmCloudSync,
    setupBusy,
    setupError,
    runSetup,
  } = setup;
  const isChecking = status === 'checking';
  const isReady = status === 'ready';
  const isStartingAppServer = status === 'starting';

  const { primaryAction, showLegacyStartAppServer } = onboardingConnectionState({
    error,
    health,
    probe,
  });
  const canSubmitSetup = inAppSetupCanSubmit({
    consent,
    libraryPath: libraryPathDraft,
    confirmCloudSync,
  });

  const runtimeLabel = isDesktopRuntime ? 'Desktop runtime' : 'Web runtime';
  // When the local server does not answer, every other row would only repeat it with stale data.
  const offline = error === STUDIO_OFFLINE_MESSAGE;
  const { capabilities, preflight, isLoadingProviders, refreshProviders } = useProviderReadiness(
    isOpen,
    offline,
  );

  const handleReCheck = React.useCallback(() => {
    onRefresh();
    void refreshProviders();
  }, [onRefresh, refreshProviders]);

  const showInAppSetup = primaryAction?.type === 'in_app_setup';
  const cloudProvider = detectCloudSyncLibraryPath(libraryPathDraft);

  const headline = offline
    ? "Studio can't reach its local server."
    : isReady
      ? 'Ready for your next idea.'
      : 'Make yourself at home.';
  const intro = 'Set up your local Studio folder, sign in to a provider, and start creating.';

  const handlePrimaryCta = React.useCallback(() => {
    if (!primaryAction) {
      onComplete();
      return;
    }
    if (primaryAction.type === 'open_url') {
      window.open(primaryAction.url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (primaryAction.type === 'start_app_server') {
      onStartAppServer();
      return;
    }
    if (primaryAction.type === 'in_app_setup') {
      void runSetup();
      return;
    }
    if (primaryAction.type === 'codex_login') {
      onOpenSettings();
      return;
    }
    if (primaryAction.type === 'complete') {
      onComplete();
    }
  }, [onComplete, onOpenSettings, onStartAppServer, primaryAction, runSetup]);

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onOpenChangeComplete={props.onOpenChangeComplete}
    >
      <DialogContent
        aria-label="Cozy Studio"
        showCloseButton={false}
        finalFocus='[aria-label^="Open runtime status:"]'
        className="studio-onboarding max-w-[min(960px,calc(100%-2rem))] sm:max-w-[min(960px,calc(100%-2rem))] gap-0 p-0 overflow-hidden bg-[color:var(--wb-bg)]"
      >
        <header className="onboarding-header flex shrink-0 items-center justify-between border-b border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-5 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid size-10 place-items-center rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] text-[color:var(--wb-ink)]">
              <CozyMascot compact size={32} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-base font-semibold text-[color:var(--wb-ink)]">
                  Cozy <span className="text-[color:var(--wb-muted)]">Studio Setup</span>
                </p>
                <OnboardingStatusPill
                  tone={offline ? 'error' : isReady ? 'ready' : isChecking ? 'checking' : 'info'}
                  label={
                    offline ? 'Offline' : isReady ? 'Ready' : isChecking ? 'Checking' : runtimeLabel
                  }
                />
              </div>
              <p className="mt-0.5 text-xs text-[color:var(--wb-muted)]">{runtimeLabel}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={handleReCheck}
              disabled={isChecking}
              className="hidden gap-1.5 sm:inline-flex"
            >
              {isChecking ? <CozyLoader size={16} /> : <RefreshCw width={14} height={14} />}
              Re-check setup
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              onClick={onClose}
              aria-label="Close onboarding"
              className="text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
            >
              <X width={18} height={18} />
            </Button>
          </div>
        </header>

        <main className="onboarding-main custom-scrollbar min-h-0 overflow-y-auto overflow-x-hidden">
          <div className="grid gap-4">
            <section className="flex flex-col gap-4 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="min-w-0">
                <h2 className="text-xl font-semibold tracking-tight text-[color:var(--wb-ink)] sm:text-2xl">
                  {headline}
                </h2>
                <p className="mt-1.5 text-sm leading-6 text-[color:var(--wb-muted)]">
                  {offline
                    ? "Setup can't be checked until the local server answers."
                    : error
                      ? 'Studio could not reach the local backend. Check the details below.'
                      : intro}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {[
                    { label: '1. Pick a workflow', Icon: MediaImage },
                    { label: '2. Add your idea', Icon: Sparkles },
                    { label: '3. Keep creating', Icon: Folder },
                  ].map(({ label, Icon }, index) => (
                    <MotionDiv
                      key={label}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.16, delay: index * 0.05 }}
                      className="inline-flex items-center gap-1.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-2.5 py-1 text-xs font-medium text-[color:var(--wb-ink)]"
                    >
                      <Icon width={13} height={13} className="text-[color:var(--wb-muted)]" />
                      <span>{label}</span>
                    </MotionDiv>
                  ))}
                </div>
              </div>
              <div className="hidden shrink-0 sm:block">
                <CozyMascot size="96px" state="welcome" />
              </div>
            </section>

            <LibraryRuntimeCard
              apiBase={apiBase}
              isOpen={isOpen}
              offline={offline}
              error={error}
              isChecking={isChecking}
              isStartingAppServer={isStartingAppServer}
              isDesktopRuntime={isDesktopRuntime}
              health={health}
              probe={probe}
              primaryAction={primaryAction}
              libraryPathDraft={libraryPathDraft}
              setupBusy={setupBusy}
              canSubmitSetup={canSubmitSetup}
              onRefresh={handleReCheck}
              onRunSetup={() => void runSetup()}
              onPrimaryAction={handlePrimaryCta}
              inAppSetupForm={
                showInAppSetup ? (
                  <InAppSetupForm
                    libraryPath={libraryPathDraft}
                    consent={consent}
                    confirmCloudSync={confirmCloudSync}
                    cloudProvider={cloudProvider}
                    error={setupError}
                    onLibraryPathChange={setLibraryPathDraft}
                    onConsentChange={setConsent}
                    onConfirmCloudSyncChange={setConfirmCloudSync}
                  />
                ) : null
              }
            />

            <ProvidersAuthSection
              offline={offline}
              isReady={isReady}
              isChecking={isChecking}
              isStartingAppServer={isStartingAppServer}
              health={health}
              probe={probe}
              localCodexSession={localCodexSession}
              chatgptUsage={props.chatgptUsage ?? null}
              capabilities={capabilities}
              preflight={preflight}
              isLoadingProviders={isLoadingProviders}
              onRefresh={handleReCheck}
              onRefreshProviders={refreshProviders}
              onStartAppServer={onStartAppServer}
              onOpenSettings={onOpenSettings}
            />

            <StylesReadyCard
              isOpen={isOpen}
              offline={offline}
              isReady={isReady}
              isChecking={isChecking}
              onReCheck={handleReCheck}
              onOpenSettings={onOpenSettings}
              onOpenStylePacks={onOpenStylePacks}
              onComplete={onComplete}
            />

            {offline ? null : <OnboardingDiagnostics modal={props} setup={setup} />}
          </div>
        </main>

        <OnboardingActions
          primaryAction={primaryAction}
          isStartingAppServer={isStartingAppServer}
          canSubmitSetup={canSubmitSetup}
          setupBusy={setupBusy}
          isReady={isReady}
          handlePrimaryCta={handlePrimaryCta}
          onClose={onClose}
          onOpenSettings={onOpenSettings}
          setupPrompt={setup.setupPrompt}
          showLegacyStartAppServer={showLegacyStartAppServer}
          onStartAppServer={onStartAppServer}
        />
      </DialogContent>
    </Dialog>
  );
};
