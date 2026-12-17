import { existsSync, statSync } from 'node:fs';
import {
  listGrokExecutableCandidates,
  resolveGrokHome,
  type GrokExecutableCandidate,
} from './grokExecutable';
import { runCliProbe, type CliProbeResult, type CliProbeRunner } from '../../cliProbe';
import { createRuntimeDoctorCache } from '../../runtimeDoctorCache';
import { serverText, type ServerText } from '../../../../../packages/shared/src/serverMessages';

export type GrokRuntimeDoctorIssueCode =
  | 'grok_cli_unavailable'
  | 'grok_cli_outdated'
  | 'grok_headless_unsupported'
  | 'grok_login_required'
  | 'grok_model_unavailable'
  | 'grok_imagine_unavailable';

export interface GrokRuntimeDoctorIssue {
  code: GrokRuntimeDoctorIssueCode;
  message: string;
  action: string;
  messageText?: ServerText;
  actionText?: ServerText;
}

export interface GrokRuntimeDoctorReport {
  status: 'ready' | 'blocked';
  canRunJobs: boolean;
  checkedAt: string;
  selectedExecutable: string;
  selectedVersion: string | null;
  selectedVersionNumber: string | null;
  defaultModel: string | null;
  availableModels: string[];
  headlessSupported: boolean;
  imagineAvailable: boolean;
  recommendedAction: string;
  recommendedActionText?: ServerText;
  issues: GrokRuntimeDoctorIssue[];
  candidates: Array<GrokExecutableCandidate & { exists: boolean; selected: boolean }>;
}

export interface GrokRuntimeDoctorDependencies {
  now?: () => Date;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  exists?: (filePath: string) => boolean;
  run?: CliProbeRunner;
  listCandidates?: (env: NodeJS.ProcessEnv, cwd: string) => GrokExecutableCandidate[];
}

const MINIMUM_GROK_VERSION = '0.2.114';
const PROBE_TIMEOUT_MS = 10_000;
const DEFAULT_DOCTOR_CACHE_MS = 30_000;
const MAX_PROBE_OUTPUT_BYTES = 4 * 1024 * 1024;

function outputText(result: CliProbeResult) {
  return [result.stdout, result.stderr]
    .map((value) => (value == null ? '' : String(value)))
    .join('\n')
    .trim();
}

function parseVersionNumber(raw: string | null) {
  return (
    raw?.match(/^(?:grok(?: build)?|cursor-agent)\s+(?:version\s+)?v?(\d+\.\d+\.\d+)\b/i)?.[1] ??
    null
  );
}

function semverParts(value: string | null) {
  const match = value?.match(/^(\d+)\.(\d+)\.(\d+)$/);
  return match ? match.slice(1).map(Number) : null;
}

function isVersionAtLeast(actual: string | null, minimum: string) {
  const actualParts = semverParts(actual);
  const minimumParts = semverParts(minimum);
  if (!actualParts || !minimumParts) return false;
  for (let index = 0; index < minimumParts.length; index += 1) {
    if (actualParts[index]! > minimumParts[index]!) return true;
    if (actualParts[index]! < minimumParts[index]!) return false;
  }
  return true;
}

const MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

export function parseAvailableGrokModels(output: string) {
  const lines = output.split(/\r?\n/);
  const models: string[] = [];
  let defaultModel: string | null = null;
  let inModels = false;
  for (const line of lines) {
    const trimmed = line.trim();
    const headerDefault = trimmed.match(/^Default model:\s+(\S+)/i);
    if (headerDefault) {
      const headerModel = headerDefault[1]!;
      if (MODEL_ID_PATTERN.test(headerModel)) defaultModel = headerModel;
      continue;
    }
    if (/^Available models:\s*$/i.test(trimmed)) {
      inModels = true;
      continue;
    }
    if (!inModels || !trimmed) continue;
    const match = trimmed.match(/^(?:[-*]\s+)?(\S+?)(?:\s+\(default\))?\s*$/i);
    if (!match) continue;
    const model = match[1]!;
    if (!MODEL_ID_PATTERN.test(model)) continue;
    models.push(model);
    if (/\(default\)/i.test(trimmed)) defaultModel = model;
  }
  if (defaultModel && !models.includes(defaultModel)) models.unshift(defaultModel);
  return { models: [...new Set(models)], defaultModel };
}

function parseImagineAvailability(stdout: string) {
  try {
    const report = JSON.parse(stdout) as { skills?: Array<{ name?: unknown }> };
    return Array.isArray(report.skills) && report.skills.some((skill) => skill.name === 'imagine');
  } catch {
    return false;
  }
}

function executableIdentity(executable: string) {
  try {
    const stat = statSync(executable);
    return stat.isFile()
      ? `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`
      : null;
  } catch {
    return null;
  }
}

async function inspectCandidate({
  executable,
  cwd,
  env,
  run,
}: {
  executable: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  run: CliProbeRunner;
}) {
  const probe = (args: string[]) =>
    run(executable, args, {
      cwd,
      env,
      maxOutputBytes: MAX_PROBE_OUTPUT_BYTES,
      timeoutMs: PROBE_TIMEOUT_MS,
    });
  const issues: GrokRuntimeDoctorIssue[] = [];
  const identity = executable ? executableIdentity(executable) : null;
  const versionResult = executable ? await probe(['version']) : null;
  const selectedVersion =
    versionResult?.status === 0 ? outputText(versionResult).split(/\r?\n/)[0]!.trim() : null;
  const selectedVersionNumber = parseVersionNumber(selectedVersion);

  if (versionResult?.status !== 0) {
    issues.push({
      code: 'grok_cli_unavailable',
      message: 'Grok Build CLI is not available from the selected executable.',
      messageText: serverText('grok.unavailable'),
      actionText: serverText('grok.unavailableAction'),
      action: 'Install Grok Build or configure STUDIO_GROK_CLI_PATH, then restart Studio.',
    });
  } else if (!selectedVersionNumber || isVersionAtLeast(selectedVersionNumber, '2.0.0')) {
    issues.push({
      code: 'grok_imagine_unavailable',
      message: `Studio has not verified ${selectedVersionNumber ? `Grok Build ${selectedVersionNumber}` : 'this Grok Build version'} for Imagine generation and editing.`,
      messageText: selectedVersionNumber
        ? serverText('grok.unverified', { version: selectedVersionNumber })
        : undefined,
      actionText: serverText('grok.unverifiedAction'),
      action:
        'Sign in with xAI in Studio Settings or configure XAI_API_KEY to use Grok Imagine over HTTP. For CLI use, set STUDIO_GROK_CLI_PATH to a compatible Grok Build release before 2.0.',
    });
  } else if (!isVersionAtLeast(selectedVersionNumber, MINIMUM_GROK_VERSION)) {
    issues.push({
      code: 'grok_cli_outdated',
      message: `Grok Build ${selectedVersionNumber ?? 'unknown'} is older than the verified ${MINIMUM_GROK_VERSION} media contract.`,
      messageText: serverText('grok.outdated', {
        version: selectedVersionNumber ?? '?',
        minimum: MINIMUM_GROK_VERSION,
      }),
      actionText: serverText('grok.outdatedAction'),
      action: 'Update Grok Build, then restart Studio.',
    });
  }

  let headlessSupported = false;
  let availableModels: string[] = [];
  let defaultModel: string | null = null;
  let imagineAvailable = false;

  if (issues.length === 0) {
    const helpResult = await probe(['--no-auto-update', '--help']);
    const helpText = outputText(helpResult);
    headlessSupported =
      helpResult.status === 0 &&
      ['--prompt-file', '--output-format', '--tools', '--session-id'].every((flag) =>
        helpText.includes(flag),
      );
    if (!headlessSupported) {
      issues.push({
        code: 'grok_headless_unsupported',
        message: 'Grok Build does not expose the required bounded headless controls.',
        messageText: serverText('grok.headless'),
        actionText: serverText('grok.headlessAction'),
        action: 'Update Grok Build to a release with headless prompt, tool, and session controls.',
      });
    }
  }

  if (issues.length === 0) {
    const modelsResult = await probe(['--no-auto-update', 'models']);
    const modelsText = outputText(modelsResult);
    ({ models: availableModels, defaultModel } = parseAvailableGrokModels(modelsResult.stdout));
    const loginBlocked = /not logged in|login required|run\s+`?grok login`?/i.test(modelsText);
    if (modelsResult.status !== 0 || loginBlocked || availableModels.length === 0) {
      issues.push({
        code: loginBlocked ? 'grok_login_required' : 'grok_model_unavailable',
        messageText: serverText(loginBlocked ? 'grok.loginRequired' : 'grok.noModel'),
        actionText: serverText(loginBlocked ? 'grok.loginRequiredAction' : 'grok.noModelAction'),
        message: loginBlocked
          ? 'Grok Build does not have a usable local login.'
          : 'Grok Build did not report an available model.',
        action: loginBlocked
          ? 'Run `grok login`, complete browser authentication, then retry provider preflight.'
          : 'Open Grok Build and confirm that at least one model is available.',
      });
    }
  }

  if (issues.length === 0) {
    const inspectResult = await probe(['--no-auto-update', 'inspect', '--json']);
    imagineAvailable = inspectResult.status === 0 && parseImagineAvailability(inspectResult.stdout);
    if (!imagineAvailable) {
      issues.push({
        code: 'grok_imagine_unavailable',
        message: 'The installed Grok Build runtime does not expose the bundled Imagine capability.',
        messageText: serverText('grok.imagineMissing'),
        actionText: serverText('grok.imagineMissingAction'),
        action: 'Update or repair Grok Build, then retry provider preflight.',
      });
    }
  }

  return {
    identity,
    canRunJobs: issues.length === 0,
    selectedVersion,
    selectedVersionNumber,
    defaultModel,
    availableModels,
    headlessSupported,
    imagineAvailable,
    issues,
  };
}

async function inspectGrokRuntimeSelection({
  now = () => new Date(),
  cwd = process.cwd(),
  env = process.env,
  exists = existsSync,
  run = runCliProbe,
  listCandidates = listGrokExecutableCandidates,
}: GrokRuntimeDoctorDependencies = {}): Promise<{
  report: GrokRuntimeDoctorReport;
  grokHome: string;
  identity: string | null;
}> {
  const candidates = listCandidates(env, cwd).map((candidate) => ({
    ...candidate,
    exists: exists(candidate.path),
  }));
  const [initial, ...alternates] = candidates.filter((candidate) => candidate.exists);
  const grokHome = resolveGrokHome(env);
  const probeEnv = { ...env, GROK_HOME: grokHome };
  let selectedExecutable = initial?.path ?? '';
  let selected = await inspectCandidate({
    executable: selectedExecutable,
    cwd,
    env: probeEnv,
    run,
  });

  for (const candidate of alternates) {
    if (selected.canRunJobs) break;
    const probe = await inspectCandidate({ executable: candidate.path, cwd, env: probeEnv, run });
    if (probe.canRunJobs) {
      selectedExecutable = candidate.path;
      selected = probe;
    }
  }

  const report: GrokRuntimeDoctorReport = {
    status: selected.canRunJobs ? 'ready' : 'blocked',
    canRunJobs: selected.canRunJobs,
    checkedAt: now().toISOString(),
    selectedExecutable,
    selectedVersion: selected.selectedVersion,
    selectedVersionNumber: selected.selectedVersionNumber,
    defaultModel: selected.defaultModel,
    availableModels: selected.availableModels,
    headlessSupported: selected.headlessSupported,
    imagineAvailable: selected.imagineAvailable,
    recommendedAction: selected.canRunJobs
      ? 'Grok Imagine is ready through the local Grok Build login.'
      : (selected.issues[0]?.action ?? 'Install Grok Build and run `grok login`.'),
    recommendedActionText: selected.canRunJobs
      ? serverText('grok.ready')
      : selected.issues[0]
        ? selected.issues[0].actionText
        : serverText('grok.installAndLogin'),
    issues: selected.issues,
    candidates: candidates.map((candidate) => ({
      ...candidate,
      selected: candidate.path === selectedExecutable,
    })),
  };
  return { report, grokHome, identity: selected.identity };
}

export async function inspectGrokRuntime(dependencies?: GrokRuntimeDoctorDependencies) {
  return (await inspectGrokRuntimeSelection(dependencies)).report;
}

export function grokOnboardingFactsFromDoctor(
  report: Pick<GrokRuntimeDoctorReport, 'canRunJobs' | 'selectedVersion' | 'issues'>,
) {
  const grokCliAvailable =
    Boolean(report.selectedVersion) &&
    !report.issues.some((issue) => issue.code === 'grok_cli_unavailable');
  return {
    grokCliAvailable,
    grokLoggedIn: grokCliAvailable && report.canRunJobs,
  };
}

function createCheckingGrokRuntimeReport(): GrokRuntimeDoctorReport {
  return {
    status: 'blocked',
    canRunJobs: false,
    checkedAt: new Date(0).toISOString(),
    selectedExecutable: '',
    selectedVersion: null,
    selectedVersionNumber: null,
    defaultModel: null,
    availableModels: [],
    headlessSupported: false,
    imagineAvailable: false,
    recommendedAction: 'Grok Build readiness is still being checked.',
    recommendedActionText: serverText('grok.checking'),
    issues: [],
    candidates: [],
  };
}

export function createGrokRuntimeDoctor(dependencies?: GrokRuntimeDoctorDependencies) {
  const doctorCache = createRuntimeDoctorCache({
    maxAgeMs: DEFAULT_DOCTOR_CACHE_MS,
    probe: () => inspectGrokRuntimeSelection(dependencies),
    checking: () => ({ report: createCheckingGrokRuntimeReport(), grokHome: '', identity: null }),
  });
  const executableChanged = ({
    report,
    identity,
  }: Awaited<ReturnType<typeof inspectGrokRuntimeSelection>>) =>
    report.canRunJobs && (!identity || identity !== executableIdentity(report.selectedExecutable));

  return {
    /** The last report, or a checking report before the first probe. Never waits on the CLI. */
    read: () => doctorCache.read().report,
    /** The last report. Waits only while the first probe runs. */
    load: async () => (await doctorCache.load()).report,
    /** The verified report and GROK_HOME for starting a job. */
    async loadSelection(this: void) {
      let selection = await doctorCache.load();
      if (executableChanged(selection)) {
        selection = await doctorCache.refresh({ fresh: true });
        if (executableChanged(selection)) {
          throw new Error('Grok Build executable changed while checking readiness. Retry the job.');
        }
      }
      const { report, grokHome } = selection;
      return { report, grokHome };
    },
  };
}

export const {
  read: readGrokRuntimeDoctor,
  load: loadGrokRuntimeDoctor,
  loadSelection: loadGrokRuntimeSelection,
} = createGrokRuntimeDoctor();
