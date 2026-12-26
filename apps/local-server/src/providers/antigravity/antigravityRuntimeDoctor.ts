import { existsSync } from 'node:fs';
import {
  formatAntigravityModelLabel,
  type AntigravityModelOption,
} from '../../../../../packages/shared/src/antigravityUsage';
import {
  createAntigravityChildEnvironment,
  listAntigravityExecutableCandidates,
  resolveAntigravityExecutable,
  type AntigravityExecutableCandidate,
} from './antigravityExecutable';
import { runCliProbe, type CliProbeResult, type CliProbeRunner } from '../../cliProbe';
import { createRuntimeDoctorCache } from '../../runtimeDoctorCache';
import { serverText, type ServerText } from '../../../../../packages/shared/src/serverMessages';

export type AntigravityRuntimeDoctorIssueCode =
  | 'antigravity_cli_unavailable'
  | 'antigravity_cli_outdated'
  | 'antigravity_headless_unsupported'
  | 'antigravity_login_required'
  | 'antigravity_models_timeout'
  | 'antigravity_model_unavailable';

export interface AntigravityRuntimeDoctorIssue {
  code: AntigravityRuntimeDoctorIssueCode;
  message: string;
  action: string;
  messageText?: ServerText;
  actionText?: ServerText;
}

export interface AntigravityRuntimeDoctorReport {
  status: 'ready' | 'blocked';
  canRunJobs: boolean;
  checkedAt: string;
  selectedExecutable: string;
  selectedVersion: string | null;
  selectedVersionNumber: string | null;
  defaultModel: string | null;
  availableModels: string[];
  availableModelOptions?: AntigravityModelOption[];
  headlessSupported: boolean;
  generateImageSupported: boolean;
  recommendedAction: string;
  recommendedActionText?: ServerText;
  issues: AntigravityRuntimeDoctorIssue[];
  candidates: Array<AntigravityExecutableCandidate & { exists: boolean; selected: boolean }>;
}

export interface AntigravityRuntimeDoctorDependencies {
  now?: () => Date;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  exists?: (filePath: string) => boolean;
  run?: CliProbeRunner;
  resolveExecutable?: (env: NodeJS.ProcessEnv) => string;
  listCandidates?: (env: NodeJS.ProcessEnv) => AntigravityExecutableCandidate[];
}

const MINIMUM_ANTIGRAVITY_VERSION = '1.1.23';
const PROBE_TIMEOUT_MS = 10_000;
const DEFAULT_DOCTOR_CACHE_MS = 30_000;
const MAX_PROBE_OUTPUT_BYTES = 4 * 1024 * 1024;
const MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

function outputText(result: CliProbeResult) {
  return [result.stdout, result.stderr]
    .map((value) => (value == null ? '' : String(value)))
    .join('\n')
    .trim();
}

function parseVersionNumber(raw: string | null) {
  return raw?.match(/\b(\d+\.\d+\.\d+)\b/)?.[1] ?? null;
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

export function parseAvailableAntigravityModelOptions(output: string): AntigravityModelOption[] {
  const seen = new Set<string>();
  const options: AntigravityModelOption[] = [];
  for (const line of output.split(/\r?\n/)) {
    const [rawId, ...rest] = line.split('\t');
    const id = rawId?.trim() ?? '';
    if (!MODEL_ID_PATTERN.test(id) || !id.includes('-') || seen.has(id)) continue;
    seen.add(id);
    const label = formatAntigravityModelLabel(id, rest.join(' ').trim());
    options.push({ id, label });
  }
  return options;
}

export function parseAvailableAntigravityModels(output: string) {
  return parseAvailableAntigravityModelOptions(output).map((option) => option.id);
}

/** Prefer a lightweight Gemini low-effort model so dispatching image generation does not spend heavy reasoning quota. */
export function pickRecommendedAntigravityModel(availableModels: readonly string[]): string | null {
  return (
    availableModels.find((model) => /^gemini-.*flash.*-low$/i.test(model)) ??
    availableModels.find((model) => /^gemini-.*hydrogen.*-low$/i.test(model)) ??
    availableModels.find((model) => /^gemini-.*carbon.*-low$/i.test(model)) ??
    availableModels.find((model) => /^gemini-(?!.*orchestrator).*-low$/i.test(model)) ??
    availableModels.find((model) => /^gemini-.*flash/i.test(model)) ??
    availableModels.find((model) => /^gemini-(?!.*orchestrator)/i.test(model)) ??
    availableModels[0] ??
    null
  );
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
  const issues: AntigravityRuntimeDoctorIssue[] = [];
  const versionResult = await probe(['--version']);
  const versionText = outputText(versionResult);
  const selectedVersion = versionResult.status === 0 ? versionText.split(/\r?\n/)[0]!.trim() : null;
  const selectedVersionNumber = parseVersionNumber(selectedVersion);
  if (versionResult.status !== 0) {
    issues.push({
      code: 'antigravity_cli_unavailable',
      message: 'Antigravity CLI is not available from the selected executable.',
      messageText: serverText('antigravity.unavailable'),
      actionText: serverText('antigravity.unavailableAction'),
      action: 'Install Antigravity CLI or configure STUDIO_ANTIGRAVITY_CLI_PATH.',
    });
  } else if (!isVersionAtLeast(selectedVersionNumber, MINIMUM_ANTIGRAVITY_VERSION)) {
    issues.push({
      code: 'antigravity_cli_outdated',
      message: `Antigravity CLI ${selectedVersionNumber ?? 'unknown'} is older than the verified ${MINIMUM_ANTIGRAVITY_VERSION} headless contract.`,
      messageText: serverText('antigravity.outdated', {
        version: selectedVersionNumber ?? '?',
        minimum: MINIMUM_ANTIGRAVITY_VERSION,
      }),
      actionText: serverText('antigravity.outdatedAction'),
      action: 'Run `agy update`, then restart Studio.',
    });
  }

  let headlessSupported = false;
  if (issues.length === 0) {
    const help = await probe(['--help']);
    const helpText = outputText(help);
    headlessSupported =
      help.status === 0 &&
      [
        '--input-format',
        '--output-format',
        '--print-timeout',
        '--sandbox',
        '--disable-slash-commands',
        '--mode',
      ].every((flag) => helpText.includes(flag));
    if (!headlessSupported) {
      issues.push({
        code: 'antigravity_headless_unsupported',
        message: 'Antigravity CLI does not expose the required bounded headless controls.',
        messageText: serverText('antigravity.headless'),
        actionText: serverText('antigravity.headlessAction'),
        action: 'Update Antigravity CLI to a release with stream JSON and sandbox controls.',
      });
    }
  }

  let availableModelOptions: AntigravityModelOption[] = [];
  let availableModels: string[] = [];
  if (issues.length === 0) {
    const models = await probe(['models']);
    const modelsText = outputText(models);
    availableModelOptions = parseAvailableAntigravityModelOptions(models.stdout);
    availableModels = availableModelOptions.map((option) => option.id);
    const loginBlocked = /authentication required|not logged in|login required|sign in/i.test(
      modelsText,
    );
    if (models.timedOut) {
      availableModels = [];
      availableModelOptions = [];
      issues.push({
        code: 'antigravity_models_timeout',
        message: 'Antigravity timed out while listing models. Try again.',
        messageText: serverText('antigravity.modelsTimeout'),
        action: 'Refresh the Antigravity status in Settings → Providers.',
        actionText: serverText('antigravity.retryModels'),
      });
    } else if (models.status !== 0 || loginBlocked || availableModels.length === 0) {
      issues.push({
        code: loginBlocked ? 'antigravity_login_required' : 'antigravity_model_unavailable',
        messageText: serverText(loginBlocked ? 'antigravity.loginRequired' : 'antigravity.noModel'),
        actionText: serverText(
          loginBlocked ? 'antigravity.loginRequiredAction' : 'antigravity.noModelAction',
        ),
        message: loginBlocked
          ? 'Antigravity CLI does not have a usable local login.'
          : 'Antigravity CLI did not report an available reasoning model.',
        action: loginBlocked
          ? 'Run `agy acp --login` (or open `agy`), complete Google authentication, then refresh status.'
          : 'Run `agy models` and confirm that at least one model is available.',
      });
    }
  }

  const generateImageSupported = isVersionAtLeast(
    selectedVersionNumber,
    MINIMUM_ANTIGRAVITY_VERSION,
  );
  return {
    canRunJobs: issues.length === 0 && generateImageSupported,
    selectedVersion,
    selectedVersionNumber,
    defaultModel: pickRecommendedAntigravityModel(availableModels),
    availableModels,
    availableModelOptions,
    headlessSupported,
    generateImageSupported,
    issues,
  };
}

export async function inspectAntigravityRuntime({
  now = () => new Date(),
  cwd = process.cwd(),
  env = process.env,
  exists = existsSync,
  run = runCliProbe,
  resolveExecutable = resolveAntigravityExecutable,
  listCandidates = listAntigravityExecutableCandidates,
}: AntigravityRuntimeDoctorDependencies = {}): Promise<AntigravityRuntimeDoctorReport> {
  const initialExecutable = resolveExecutable(env);
  const candidates = listCandidates(env);
  const childEnv = createAntigravityChildEnvironment(env);
  const ordered = [
    ...candidates.filter((candidate) => candidate.path === initialExecutable),
    ...candidates.filter((candidate) => candidate.path !== initialExecutable),
  ];
  let selectedExecutable = initialExecutable;
  let selected = await inspectCandidate({ executable: initialExecutable, cwd, env: childEnv, run });
  for (const candidate of ordered) {
    if (selected.canRunJobs || candidate.path === initialExecutable) continue;
    if (candidate.path !== 'agy' && !exists(candidate.path)) continue;
    const probe = await inspectCandidate({ executable: candidate.path, cwd, env: childEnv, run });
    if (probe.canRunJobs) {
      selectedExecutable = candidate.path;
      selected = probe;
    }
  }

  return {
    status: selected.canRunJobs ? 'ready' : 'blocked',
    canRunJobs: selected.canRunJobs,
    checkedAt: now().toISOString(),
    selectedExecutable,
    selectedVersion: selected.selectedVersion,
    selectedVersionNumber: selected.selectedVersionNumber,
    defaultModel: selected.defaultModel,
    availableModels: selected.availableModels,
    availableModelOptions: selected.availableModelOptions,
    headlessSupported: selected.headlessSupported,
    generateImageSupported: selected.generateImageSupported,
    recommendedAction: selected.canRunJobs
      ? 'Antigravity image generation is ready through the authenticated local CLI.'
      : (selected.issues[0]?.action ?? 'Install Antigravity CLI and complete its login.'),
    recommendedActionText: selected.canRunJobs
      ? serverText('antigravity.ready')
      : selected.issues[0]
        ? selected.issues[0].actionText
        : serverText('antigravity.installAndLogin'),
    issues: selected.issues,
    candidates: candidates.map((candidate) => ({
      ...candidate,
      exists: candidate.path === 'agy' || exists(candidate.path),
      selected: candidate.path === selectedExecutable,
    })),
  };
}

function createCheckingAntigravityRuntimeReport(): AntigravityRuntimeDoctorReport {
  return {
    status: 'blocked',
    canRunJobs: false,
    checkedAt: new Date(0).toISOString(),
    selectedExecutable: '',
    selectedVersion: null,
    selectedVersionNumber: null,
    defaultModel: null,
    availableModels: [],
    availableModelOptions: [],
    headlessSupported: false,
    generateImageSupported: false,
    recommendedAction: 'Antigravity CLI readiness is still being checked.',
    recommendedActionText: serverText('antigravity.checking'),
    issues: [],
    candidates: [],
  };
}

const doctorCache = createRuntimeDoctorCache({
  maxAgeMs: DEFAULT_DOCTOR_CACHE_MS,
  probe: () => inspectAntigravityRuntime(),
  checking: createCheckingAntigravityRuntimeReport,
});

/** The last Antigravity report, or a checking report before the first probe. Never waits on the CLI. */
export function readAntigravityRuntimeDoctor() {
  return doctorCache.read();
}

/** The last Antigravity report. Waits only while the first probe runs. */
export function loadAntigravityRuntimeDoctor() {
  return doctorCache.load();
}

/** Forces a fresh Antigravity CLI probe and updates the shared cache. */
export function refreshAntigravityRuntimeDoctor() {
  return doctorCache.refresh({ fresh: true });
}
