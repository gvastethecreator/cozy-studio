import type { AnalysisProviderId, VisualAnalysisRequest } from '../../domain/analysis/contracts';
import { isCustomAcpId } from '../../domain/analysis/providers';
import { normalizeVisualAnalysisOutput } from '../../domain/analysis/validation';
import { parseStrictJson } from '../strictJson';
import { loadAcpAgents } from './acpConfig';
import { VisualProviderError } from './claudeCode';
import { assertLocalImageRequest, visualStructuredPrompt } from './localImage';
import {
  runIsolatedVisualProcess,
  VisualProcessError,
  type VisualProcessStdin,
} from './processRunner';

export const OPENCODE_ACP_ARGS = ['acp', '--pure'] as const;

const OPENCODE_DENY_TOOLS = [
  '*',
  'bash',
  'doom_loop',
  'edit',
  'external_directory',
  'glob',
  'grep',
  'list',
  'lsp',
  'read',
  'skill',
  'task',
  'todowrite',
  'webfetch',
  'websearch',
] as const;

const permissionDeny = (): Record<string, 'deny'> =>
  Object.fromEntries(OPENCODE_DENY_TOOLS.map((tool) => [tool, 'deny' as const]));

/** OpenCode's own permission merge. This is not a credential map. */
export const openCodeDenyEnv = (): Record<string, string> => {
  const permission = JSON.stringify(permissionDeny());
  return {
    OPENCODE_PURE: '1',
    OPENCODE_DISABLE_DEFAULT_PLUGINS: '1',
    OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    OPENCODE_DISABLE_EXTERNAL_SKILLS: '1',
    OPENCODE_DISABLE_CLAUDE_CODE: '1',
    OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: '1',
    OPENCODE_PERMISSION: permission,
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      $schema: 'https://opencode.ai/config.json',
      plugin: [],
      permission: permissionDeny(),
    }),
  };
};

export const openCodeExecutable = (platform: NodeJS.Platform = process.platform): string =>
  platform === 'win32' ? 'opencode.exe' : 'opencode';

export interface AcpLaunch {
  executable: string;
  args: readonly string[];
  env?: Record<string, string>;
}

export const resolveAcpLaunch = async (
  id: AnalysisProviderId,
  executableOverride?: string,
): Promise<AcpLaunch | undefined> => {
  if (id === 'opencode') {
    return {
      executable: executableOverride || openCodeExecutable(),
      args: OPENCODE_ACP_ARGS,
      env: openCodeDenyEnv(),
    };
  }
  if (!isCustomAcpId(id)) return undefined;
  const agent = (await loadAcpAgents()).find((item) => item.id === id);
  if (!agent) return undefined;
  return { executable: agent.executable, args: agent.args };
};

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const rpc = (id: number, method: string, params: unknown) =>
  JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';

const response = (id: number, result: unknown) =>
  JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n';

const initializeParams = () => ({
  protocolVersion: 1,
  clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
  clientInfo: { name: 'prompt-wizard', version: '1' },
});

const promptBlocks = (request: VisualAnalysisRequest) => {
  const image = assertLocalImageRequest(request, request.providerId);
  return [
    {
      type: 'text',
      text: visualStructuredPrompt(
        request.systemInstruction,
        request.outputSchema,
        image.image !== undefined,
      ),
    },
    ...(image.image && request.image
      ? [
          {
            type: 'image',
            data: image.image.bytes.toString('base64'),
            mimeType: request.image.mimeType,
          },
        ]
      : []),
    ...(request.referenceImage && image.reference
      ? [
          {
            type: 'image',
            data: image.reference.bytes.toString('base64'),
            mimeType: request.referenceImage.mimeType,
          },
        ]
      : []),
  ];
};

const classifyRemoteError = (error: unknown): VisualProviderError => {
  const blob = JSON.stringify(error).slice(0, 800).toLowerCase();
  if (/\b(429|quota|rate limit|rate_limit|usage limit|insufficient_quota)\b/.test(blob)) {
    return new VisualProviderError('CLIENT_RATE_LIMITED');
  }
  if (
    (record(error) && error.code === -32000) ||
    /\b(unauthorized|unauthenticated|not logged|login required|auth[_ ]required|sign in)\b/.test(
      blob,
    )
  ) {
    return new VisualProviderError('CLIENT_AUTH_REQUIRED');
  }
  return new VisualProviderError('CLIENT_ANALYSIS_FAILED');
};

const permissionRefusal = (id: number, params: unknown): string => {
  const options = record(params) && Array.isArray(params.options) ? params.options : [];
  const reject = options.find(
    (option) =>
      record(option) &&
      (option.kind === 'reject_once' || option.kind === 'reject_always') &&
      typeof option.optionId === 'string',
  );
  const outcome = record(reject)
    ? { outcome: 'selected', optionId: reject.optionId }
    : { outcome: 'cancelled' };
  return response(id, { outcome });
};

export interface AcpProbeResult {
  version?: string;
  errorCode?: string;
  protocol: 'v1' | 'unsupported' | 'error';
  image: 'supported' | 'unsupported' | 'not-checked';
  text: 'supported' | 'not-checked';
}

/** initialize only. No session and no inference. */
export const probeAcpInitialize = async (
  launch: AcpLaunch,
  signal?: AbortSignal,
): Promise<AcpProbeResult> => {
  const found: AcpProbeResult = { protocol: 'error', image: 'not-checked', text: 'not-checked' };
  let settled = false;
  try {
    await runIsolatedVisualProcess({
      executable: launch.executable,
      signal,
      // ACP starts the agent runtime; a cold OpenCode initialize measured 7.4s before teardown.
      timeoutMs: 20_000,
      maxOutputBytes: 256 * 1024,
      invocation: {
        args: launch.args,
        stdin: rpc(1, 'initialize', initializeParams()),
        keepStdinOpen: true,
        env: launch.env,
        stripInheritedCredentials: true,
      },
      onStdoutLine: (line, stdin) => {
        if (settled) return;
        settled = true;
        try {
          readInitialize(line, found);
        } catch {
          found.protocol = 'error';
          found.errorCode = 'CLIENT_PROTOCOL_INVALID';
        }
        stdin.end();
      },
    });
  } catch (error) {
    if (
      signal?.aborted ||
      (error instanceof VisualProcessError && error.code === 'PROCESS_CANCELLED')
    )
      throw error;
    if (!settled)
      found.errorCode =
        error instanceof VisualProcessError ? error.code : 'CLIENT_PROTOCOL_INVALID';
    if (!settled) return found;
  }
  if (!settled) return found;
  return found;
};

const readInitialize = (line: string, found: AcpProbeResult): void => {
  const message = parseStrictJson(line.replace(/^\uFEFF/, ''));
  if (!record(message) || message.id !== 1 || message.method != null)
    throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
  if (message.error != null) throw classifyRemoteError(message.error);
  const result = record(message.result) ? message.result : undefined;
  if (!result || typeof result.protocolVersion !== 'number')
    throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
  const version = record(result.agentInfo) ? result.agentInfo.version : undefined;
  if (
    typeof version === 'string' &&
    /^\d{1,4}\.\d{1,4}\.\d{1,6}(?:-[A-Za-z0-9.-]{1,40})?$/.test(version)
  )
    found.version = version;
  if (result.protocolVersion !== 1) {
    found.protocol = 'unsupported';
    return;
  }
  found.protocol = 'v1';
  found.text = 'supported';
  const capabilities = record(result.agentCapabilities) ? result.agentCapabilities : {};
  const prompt = record(capabilities.promptCapabilities) ? capabilities.promptCapabilities : {};
  found.image = prompt.image === true ? 'supported' : 'unsupported';
};

const schemaOptions = (request: VisualAnalysisRequest) => ({
  providerId: request.providerId,
  ...request.options,
});

const parseReport = (text: string, request: VisualAnalysisRequest): unknown => {
  let parsed: unknown;
  try {
    parsed = parseStrictJson(text.trim());
  } catch {
    throw new VisualProviderError('CLIENT_REPORT_MISSING');
  }
  if (!record(parsed)) throw new VisualProviderError('CLIENT_REPORT_MISSING');
  try {
    normalizeVisualAnalysisOutput(parsed, schemaOptions(request));
  } catch {
    throw new VisualProviderError('CLIENT_REPORT_MISSING');
  }
  return parsed;
};

class AcpAnalysisStream {
  failure?: VisualProviderError;
  cancelled = false;
  private text = '';
  private result?: unknown;
  private sessionId?: string;
  private step: 'initialize' | 'session' | 'prompt' | 'done' = 'initialize';
  private cwd = '.';

  constructor(private readonly request: VisualAnalysisRequest) {}

  setCwd(cwd: string) {
    this.cwd = cwd;
  }

  cancelFrame(): string | undefined {
    this.cancelled = true;
    if (!this.sessionId) return undefined;
    return (
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'session/cancel',
        params: { sessionId: this.sessionId },
      }) + '\n'
    );
  }

  accept(line: string, io: VisualProcessStdin) {
    if (this.cancelled || this.failure) return;
    try {
      this.acceptMessage(parseStrictJson(line.replace(/^\uFEFF/, '')), io);
    } catch (error) {
      this.failure =
        error instanceof VisualProviderError
          ? error
          : new VisualProviderError('CLIENT_PROTOCOL_INVALID');
      try {
        io.end();
      } catch {
        /* the runner still stops the process */
      }
      throw this.failure;
    }
  }

  private acceptMessage(message: unknown, io: VisualProcessStdin) {
    if (!record(message)) throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
    if (this.step === 'done') throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
    if (typeof message.method === 'string') {
      this.acceptRequest(message, io);
      return;
    }
    if (message.error != null) throw classifyRemoteError(message.error);
    if (message.id === 1) this.acceptInitialize(message.result, io);
    else if (message.id === 2) this.acceptSession(message.result, io);
    else if (message.id === 3) this.acceptPromptResult(message.result, io);
    else throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
  }

  private acceptRequest(message: Record<string, unknown>, io: VisualProcessStdin) {
    if (message.method === 'session/update') {
      this.acceptUpdate(message.params);
      return;
    }
    if (message.method === 'session/request_permission') {
      if (typeof message.id === 'number') io.write(permissionRefusal(message.id, message.params));
      throw new VisualProviderError('CLIENT_TOOL_ACTIVITY');
    }
    if (typeof message.id === 'number') {
      io.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: message.id,
          error: { code: -32601, message: 'denied' },
        }) + '\n',
      );
    }
    throw new VisualProviderError('CLIENT_TOOL_ACTIVITY');
  }

  private acceptInitialize(result: unknown, io: VisualProcessStdin) {
    if (this.step !== 'initialize') throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
    const found: AcpProbeResult = { protocol: 'error', image: 'not-checked', text: 'not-checked' };
    const message = { id: 1, result };
    readInitialize(JSON.stringify(message), found);
    if (found.protocol === 'unsupported') throw new VisualProviderError('ACP_PROTOCOL_UNSUPPORTED');
    if (found.protocol !== 'v1') throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
    if (found.image !== 'supported') throw new VisualProviderError('ACP_IMAGE_UNSUPPORTED');
    io.write(rpc(2, 'session/new', { cwd: this.cwd, mcpServers: [] }));
    this.step = 'session';
  }

  private acceptSession(result: unknown, io: VisualProcessStdin) {
    if (this.step !== 'session') throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
    if (!record(result) || typeof result.sessionId !== 'string' || result.sessionId.length > 200) {
      throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
    }
    this.sessionId = result.sessionId;
    io.write(
      rpc(3, 'session/prompt', { sessionId: this.sessionId, prompt: promptBlocks(this.request) }),
    );
    this.step = 'prompt';
  }

  private acceptPromptResult(result: unknown, io: VisualProcessStdin) {
    if (this.step !== 'prompt' || !record(result))
      throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
    const reason = result.stopReason;
    if (
      reason != null &&
      reason !== 'end_turn' &&
      reason !== 'endTurn' &&
      reason !== 'stop' &&
      reason !== 'end'
    ) {
      throw new VisualProviderError('CLIENT_ANALYSIS_FAILED');
    }
    const fromResult = typeof result.text === 'string' ? result.text.trim() : '';
    const fromChunks = this.text.trim();
    if (fromChunks && fromResult && fromChunks !== fromResult)
      throw new VisualProviderError('CLIENT_REPORT_MISSING');
    this.result = parseReport(fromChunks || fromResult, this.request);
    this.step = 'done';
    io.end();
  }

  private acceptUpdate(params: unknown) {
    if (!record(params) || !record(params.update))
      throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
    const update = params.update;
    const kind = typeof update.sessionUpdate === 'string' ? update.sessionUpdate : '';
    if (
      [
        'agent_thought_chunk',
        'user_message_chunk',
        'available_commands_update',
        'current_mode_update',
        'config_option_update',
        'session_info_update',
        'usage_update',
        'plan',
      ].includes(kind)
    )
      return;
    if (kind !== 'agent_message_chunk') throw new VisualProviderError('CLIENT_TOOL_ACTIVITY');
    const content = update.content;
    if (
      !record(content) ||
      typeof content.text !== 'string' ||
      (content.type != null && content.type !== 'text')
    ) {
      throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
    }
    this.text += content.text;
    if (Buffer.byteLength(this.text, 'utf8') > 2 * 1024 * 1024)
      throw new VisualProviderError('CLIENT_REPORT_MISSING');
  }

  finish(): unknown {
    if (this.cancelled) throw new VisualProcessError('PROCESS_CANCELLED');
    if (this.failure) throw this.failure;
    if (!this.result) throw new VisualProviderError('CLIENT_REPORT_MISSING');
    return this.result;
  }
}

export const executeAcpAnalysis = async (
  request: VisualAnalysisRequest,
  options: { signal?: AbortSignal; executable?: string; timeoutMs: number },
): Promise<unknown> => {
  const launch = await resolveAcpLaunch(request.providerId, options.executable);
  if (!launch) throw new VisualProviderError('UNSUPPORTED_PROVIDER');
  promptBlocks(request);
  const stream = new AcpAnalysisStream(request);
  try {
    await runIsolatedVisualProcess({
      executable: launch.executable,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
      invocation: async (paths) => {
        stream.setCwd(paths.workingDirectory);
        return {
          args: launch.args,
          stdin: rpc(1, 'initialize', initializeParams()),
          keepStdinOpen: true,
          env: launch.env,
          stripInheritedCredentials: true,
        };
      },
      onTerminate: () => stream.cancelFrame(),
      onStdoutLine: (line, io) => stream.accept(line, io),
    });
  } catch (error) {
    if (stream.cancelled || options.signal?.aborted) {
      throw error instanceof VisualProcessError
        ? error
        : new VisualProcessError('PROCESS_CANCELLED');
    }
    if (stream.failure) throw stream.failure;
    throw error;
  }
  options.signal?.throwIfAborted();
  return stream.finish();
};
