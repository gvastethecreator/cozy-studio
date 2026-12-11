import type { AnalysisPhaseListener, VisualAnalysisRequest } from '../../domain/analysis/contracts';
import { analysisDeadlines } from '../../domain/analysis/limits';
import {
  ANALYSIS_PROVIDER_REGISTRY,
  isCustomAcpId,
  type BuiltinAnalysisProviderId,
  type VisualProviderDescriptor,
} from '../../domain/analysis/providers';
import type { LocalModelManager } from '../localModels';
import { loadAcpAgents, type AcpAgentConfig } from './acpConfig';
import {
  executeAcpAnalysis,
  OPENCODE_ACP_ARGS,
  openCodeDenyEnv,
  openCodeExecutable,
  probeAcpInitialize,
  type AcpLaunch,
} from './acpVisual';
import {
  CLAUDE_REQUIRED_FLAGS,
  claudeHelpAdvertisesFlag,
  executeClaudeAnalysis,
  inspectClaudeSession,
  VisualProviderError,
} from './claudeCode';
import { executeChatgptAnalysis, inspectChatgpt, type ChatgptChatAccess } from './chatgptVisual';
import { codexVisualHelpConforms, executeCodexAnalysis } from './codexVisual';
import { executeLocalModelAnalysis, inspectLocalModel } from './openaiCompatibleVisual';
import { executeOllamaAnalysis, inspectOllama } from './ollamaVisual';
import { runIsolatedVisualProcess, VisualProcessError } from './processRunner';

type ProbedBuiltin = Exclude<
  BuiltinAnalysisProviderId,
  'ollama' | 'local-model' | 'manual' | 'chatgpt'
>;

const blank = (
  definition: (typeof ANALYSIS_PROVIDER_REGISTRY)[number],
): VisualProviderDescriptor => ({
  ...definition,
  availability: 'not-checked',
  authentication: 'not-checked',
  image: 'not-checked',
  text: 'not-checked',
  structuredReport: 'not-checked',
  protocol: 'not-checked',
  runtimeVerification: 'not-run',
  structuredOutput:
    definition.automaticAnalysis && definition.transport !== 'acp'
      ? 'native-schema'
      : 'manual-import',
});

/** automaticAnalysis on this list means an implemented transport, never a ready installation. */
export const listVisualProviders = (): VisualProviderDescriptor[] =>
  ANALYSIS_PROVIDER_REGISTRY.map(blank);

/** Codex has no default: Cozy injects its own binary, so without one it is not detected. */
const defaultExecutable = (id: ProbedBuiltin): string | null => {
  if (id === 'codex') return null;
  if (id === 'opencode') return openCodeExecutable();
  return process.platform === 'win32' ? 'claude.exe' : 'claude';
};

const conforms = (id: ProbedBuiltin, version: string | undefined, help: string): boolean => {
  if (id === 'claude-code')
    return CLAUDE_REQUIRED_FLAGS.every((flag) => claudeHelpAdvertisesFlag(help, flag));
  if (id === 'codex') return codexVisualHelpConforms(version, help);
  // OpenCode image support comes from initialize, not from help text.
  return false;
};

const customDescriptor = (agent: AcpAgentConfig): VisualProviderDescriptor => ({
  id: agent.id,
  label: agent.label,
  transport: 'acp',
  automaticAnalysis: false,
  manualTransfer: true,
  availability: 'not-checked',
  authentication: 'not-checked',
  image: 'not-checked',
  text: 'not-checked',
  structuredReport: 'not-checked',
  protocol: 'not-checked',
  runtimeVerification: 'not-run',
  structuredOutput: 'manual-import',
  detail:
    'ACP client from the local file. Image support is confirmed with initialize, without a session or inference.',
});

export interface VisualProviderInspectionOptions {
  signal?: AbortSignal;
  executables?: Partial<Record<BuiltinAnalysisProviderId, string>>;
  /** The Codex binary Cozy owns. Without it Codex is not detected. */
  codexExecutable?: string;
  ollamaBaseUrl?: string;
  /** The model manager. Without it `local-model` reads as not installed. */
  localModels?: LocalModelManager;
  /** Studio's ChatGPT access. Without it ChatGPT reads as not detected. */
  chatgpt?: ChatgptChatAccess;
}

const applyAcpProbe = async (
  descriptor: VisualProviderDescriptor,
  launch: AcpLaunch,
  signal?: AbortSignal,
): Promise<VisualProviderDescriptor> => {
  let probe: Awaited<ReturnType<typeof probeAcpInitialize>>;
  try {
    probe = await probeAcpInitialize(launch, signal);
  } catch (error) {
    if (
      signal?.aborted ||
      (error instanceof VisualProcessError && error.code === 'PROCESS_CANCELLED')
    )
      throw error;
    probe = { protocol: 'error', image: 'not-checked', text: 'not-checked' };
  }
  const ready = probe.protocol === 'v1' && probe.image === 'supported';
  return {
    ...descriptor,
    availability:
      probe.protocol !== 'error'
        ? 'detected'
        : probe.errorCode === 'EXECUTABLE_NOT_FOUND'
          ? 'not-detected'
          : probe.errorCode === 'EXECUTABLE_UNSUPPORTED'
            ? 'unsupported-client'
            : 'not-checked',
    version: probe.version,
    transport: 'acp',
    protocol: probe.protocol,
    image: probe.image,
    text: probe.text,
    automaticAnalysis: ready,
    structuredOutput: ready ? 'native-schema' : 'manual-import',
    structuredReport: 'not-checked',
    authentication: 'not-checked',
    doctor: {
      versionCommand: 'not-run',
      helpCommand: 'not-run',
      advertisedFlags: [],
      ...(probe.errorCode ? { errorCode: probe.errorCode } : {}),
    },
  };
};

interface ProbeTarget {
  descriptor: VisualProviderDescriptor;
  executable: string | null;
  helpArgs: readonly string[];
  acp?: AcpLaunch;
  recordClaudeFlags?: boolean;
}

const inspectTarget = async (
  target: ProbeTarget,
  signal?: AbortSignal,
): Promise<VisualProviderDescriptor> => {
  const { descriptor } = target;
  if (!target.executable)
    return {
      ...descriptor,
      availability: 'not-detected',
      ...(descriptor.id === 'codex'
        ? {
            detail:
              'Cozy did not provide its Codex executable, so there is no Codex Wizard can use. Export the package and import the report by hand.',
          }
        : {}),
    };
  // ACP defines initialize, not CLI --version or --help flags.
  if (target.acp)
    return applyAcpProbe(
      {
        ...descriptor,
        doctor: { versionCommand: 'not-run', helpCommand: 'not-run', advertisedFlags: [] },
      },
      target.acp,
      signal,
    );
  const doctor: NonNullable<VisualProviderDescriptor['doctor']> = {
    versionCommand: 'failed',
    helpCommand: 'not-run',
    advertisedFlags: [],
  };
  try {
    const versionResult = await runIsolatedVisualProcess({
      executable: target.executable,
      invocation: { args: ['--version'] },
      signal,
      timeoutMs: 8_000,
      maxOutputBytes: 256 * 1024,
    });
    doctor.versionCommand = 'passed';
    const version = /\b(\d{1,4}\.\d{1,4}\.\d{1,6}(?:-[A-Za-z0-9.-]{1,40})?)\b/.exec(
      versionResult.stdout,
    )?.[1];
    let helpText = '';
    try {
      const help = await runIsolatedVisualProcess({
        executable: target.executable,
        invocation: { args: target.helpArgs },
        signal,
        timeoutMs: 8_000,
        maxOutputBytes: 256 * 1024,
      });
      doctor.helpCommand = 'passed';
      helpText = help.stdout;
      if (target.recordClaudeFlags) {
        doctor.advertisedFlags = CLAUDE_REQUIRED_FLAGS.filter((flag) =>
          claudeHelpAdvertisesFlag(help.stdout, flag),
        );
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      doctor.helpCommand = 'failed';
      doctor.errorCode = error instanceof VisualProcessError ? error.code : 'PROCESS_START_FAILED';
    }
    const localId =
      descriptor.id === 'claude-code' || descriptor.id === 'codex' ? descriptor.id : undefined;
    const automatic = localId ? conforms(localId, version, helpText) : false;
    const claudeSession =
      descriptor.id === 'claude-code' && automatic
        ? await inspectClaudeSession({ executable: target.executable, signal })
        : undefined;
    const next: VisualProviderDescriptor = {
      ...descriptor,
      availability: 'detected',
      version,
      doctor,
      automaticAnalysis: automatic,
      transport: descriptor.transport === 'acp' ? 'acp' : automatic ? 'local-cli' : 'manual',
      structuredOutput: automatic ? 'native-schema' : 'manual-import',
      image: automatic ? 'supported' : 'not-checked',
      text: automatic ? 'supported' : 'not-checked',
      structuredReport: automatic ? 'supported' : 'not-checked',
      protocol: 'not-checked',
      authentication: claudeSession?.authentication ?? 'not-checked',
    };
    return next;
  } catch (error) {
    if (signal?.aborted) throw error;
    const code = error instanceof VisualProcessError ? error.code : 'PROCESS_START_FAILED';
    doctor.errorCode = code;
    return {
      ...descriptor,
      availability: code === 'EXECUTABLE_UNSUPPORTED' ? 'unsupported-client' : 'not-detected',
      doctor,
      authentication: 'not-checked',
    };
  }
};

/** Read-only, no-inference probes. CLI sign-in is checked through the client. */
export const inspectVisualProviders = async (
  options: VisualProviderInspectionOptions = {},
): Promise<VisualProviderDescriptor[]> => {
  const agents = (await loadAcpAgents()).slice(0, 8);
  const descriptors = listVisualProviders();
  const ollama = descriptors.find((descriptor) => descriptor.id === 'ollama')!;
  const localModel = descriptors.find((descriptor) => descriptor.id === 'local-model')!;
  // Manual exchange runs no client, so there is nothing to probe.
  const manual = descriptors.find((descriptor) => descriptor.id === 'manual')!;
  // ChatGPT runs through Studio's sign-in, so there is no executable to probe.
  const chatgpt = descriptors.find((descriptor) => descriptor.id === 'chatgpt')!;
  const targets: ProbeTarget[] = descriptors
    .filter(
      (descriptor) =>
        descriptor !== ollama &&
        descriptor !== localModel &&
        descriptor !== manual &&
        descriptor !== chatgpt,
    )
    .map((descriptor) => {
      const id = descriptor.id as ProbedBuiltin;
      const executable =
        id === 'codex'
          ? (options.codexExecutable ?? null)
          : (options.executables?.[id] ?? defaultExecutable(id));
      return {
        descriptor,
        executable,
        helpArgs: id === 'codex' ? ['exec', '--help'] : ['--help'],
        recordClaudeFlags: id === 'claude-code',
        acp:
          id === 'opencode' && executable
            ? { executable, args: OPENCODE_ACP_ARGS, env: openCodeDenyEnv() }
            : undefined,
      };
    });
  for (const agent of agents) {
    if (targets.some((target) => target.descriptor.id === agent.id)) continue;
    targets.push({
      descriptor: customDescriptor(agent),
      executable: agent.executable,
      helpArgs: ['--help'],
      acp: { executable: agent.executable, args: agent.args },
    });
  }
  const inspections = await Promise.allSettled([
    ...targets.map((target) => inspectTarget(target, options.signal)),
    inspectOllama(ollama, {
      signal: options.signal,
      baseUrl: options.ollamaBaseUrl,
      executable: options.executables?.ollama,
    }),
    inspectChatgpt(chatgpt, options.chatgpt, options.signal),
  ]);
  const inspected = inspections.map((inspection) => {
    if (inspection.status === 'rejected') throw inspection.reason;
    return inspection.value;
  });
  // ChatGPT was inspected last; it keeps its registry place after manual exchange.
  const chatgptInspected = inspected.pop()!;
  // The manager's state is read from memory, so it never delays the other probes.
  return [
    ...inspected,
    inspectLocalModel(localModel, options.localModels),
    manual,
    chatgptInspected,
  ];
};

export interface VisualAnalysisRunOptions {
  signal?: AbortSignal;
  executable?: string;
  codexExecutable?: string;
  /** Claude Code reports `thinking` and `writing`; the local model reports `writing`; others stay in `starting`. */
  onPhase?: AnalysisPhaseListener;
  /** The model manager the `local-model` provider runs its engine through. */
  localModels?: LocalModelManager;
  /** Studio's ChatGPT access for chat turns. */
  chatgpt?: ChatgptChatAccess;
}

/** Runs one analysis with the agent's deadline from `limits.ts` (or the request's "more time"). */
export const executeVisualAnalysis = (
  request: VisualAnalysisRequest,
  options: VisualAnalysisRunOptions = {},
): Promise<unknown> => {
  const timeoutMs = analysisDeadlines(request.providerId, request.timeoutMs).agentMs;
  const { signal } = options;
  if (request.providerId === 'claude-code')
    return executeClaudeAnalysis(request, {
      signal,
      executable: options.executable,
      timeoutMs,
      onPhase: options.onPhase,
    });
  if (request.providerId === 'codex') {
    if (!options.codexExecutable)
      return Promise.reject(new VisualProviderError('CODEX_NOT_PROVIDED'));
    return executeCodexAnalysis(request, {
      signal,
      executable: options.codexExecutable,
      timeoutMs,
    });
  }
  if (request.providerId === 'ollama') return executeOllamaAnalysis(request, { signal, timeoutMs });
  if (request.providerId === 'local-model')
    return executeLocalModelAnalysis(request, {
      signal,
      timeoutMs,
      localModels: options.localModels,
      onPhase: options.onPhase,
    });
  if (request.providerId === 'chatgpt')
    return executeChatgptAnalysis(request, { access: options.chatgpt, signal, timeoutMs });
  if (request.providerId === 'opencode' || isCustomAcpId(request.providerId))
    return executeAcpAnalysis(request, { signal, executable: options.executable, timeoutMs });
  return Promise.reject(new VisualProviderError('UNSUPPORTED_PROVIDER'));
};
