import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VisualAnalysisRequest } from '../../domain/analysis/contracts';
import {
  createAnalysisOutputSchema,
  createRequestOutputSchema,
} from '../../domain/analysis/schema';
import { UNKNOWN_CHATGPT_USAGE } from '../../../shared/src/chatgptUsage';
import type { ChatgptChatAccess } from './chatgptVisual';
import {
  CLAUDE_REQUIRED_FLAGS,
  CLAUDE_SCHEMA_ARGUMENT_LIMIT,
  ClaudeAnalysisStream,
  createClaudeImageInput,
  executeClaudeAnalysis,
  parseClaudeAnalysisOutput,
  prepareClaudeInvocation,
  VisualProviderError,
} from './claudeCode';
import { executeCodexAnalysis } from './codexVisual';
import { LOCAL_MODEL_MAX_OUTPUT_TOKENS } from '../../domain/analysis/limits';
import { providerReadyForAnalysis, providerStatusLabel } from '../../domain/analysis/providers';
import { executeVisualAnalysis, inspectVisualProviders, listVisualProviders } from './providers';
import { executeLocalModelAnalysis, inspectLocalModel } from './openaiCompatibleVisual';
import { LocalEngineError } from '../localModels';
import {
  assertVisualExecutable,
  runIsolatedVisualProcess,
  VisualProcessError,
} from './processRunner';
import { installVisualFixture } from '../../test/fixtures/nativeVisualFixture';

const spawnedExecutables = vi.hoisted(() => ({ list: [] as string[] }));
vi.mock('node:child_process', async (importActual) => {
  const actual = await importActual<typeof import('node:child_process')>();
  return {
    ...actual,
    spawn: ((...args: Parameters<typeof actual.spawn>) => {
      spawnedExecutables.list.push(String(args[0]));
      return actual.spawn(...args);
    }) as typeof actual.spawn,
  };
});
import { validVisualAnalysisOutput } from '../../test/fixtures/visualAnalysis';

const roots: string[] = [];
const temporaryDirectory = async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'visual-provider-test-'));
  roots.push(directory);
  return directory;
};
const request = (): VisualAnalysisRequest => ({
  schemaVersion: 3,
  providerId: 'claude-code',
  scope: 'full',
  options: { generateTechnicalReport: true, generateGeneralPrompts: true },
  image: { mimeType: 'image/png', base64: 'iVBORw0KGgo=' },
  systemInstruction: 'Analyze only the image supplied by the user. Return the entire report.',
  outputSchema: createAnalysisOutputSchema(),
});
const init = {
  type: 'system',
  subtype: 'init',
  tools: [],
  mcp_servers: [],
  session_id: 'visual-test-session',
  claude_code_version: '2.1.260',
};
const terminal = () => ({
  type: 'result',
  subtype: 'success',
  is_error: false,
  session_id: init.session_id,
  structured_output: structuredClone(validVisualAnalysisOutput),
});
const ndjson = (...events: unknown[]) =>
  events.map((event) => JSON.stringify(event)).join('\n') + '\n';
const missingAgentsFile = path.join(tmpdir(), 'prompt-wizard-agents-missing.json');
let previousAgentsFile: string | undefined;

beforeEach(() => {
  previousAgentsFile = process.env.PROMPT_WIZARD_AGENTS_FILE;
  process.env.PROMPT_WIZARD_AGENTS_FILE = missingAgentsFile;
});

afterEach(async () => {
  vi.useRealTimers();
  if (previousAgentsFile === undefined) delete process.env.PROMPT_WIZARD_AGENTS_FILE;
  else process.env.PROMPT_WIZARD_AGENTS_FILE = previousAgentsFile;
  for (const directory of roots.splice(0)) await rm(directory, { recursive: true, force: true });
});

describe('Claude image transport', () => {
  it('sends actual multimodal bytes on stdin and keeps prompt/image data out of argv', async () => {
    const directory = await temporaryDirectory();
    const workingDirectory = path.join(directory, 'workspace');
    await mkdir(workingDirectory);
    const input = request();
    input.systemInstruction += '\nLiteral data: $(touch /tmp/not-a-command) `whoami` & more.';
    const invocation = await prepareClaudeInvocation(input, { directory, workingDirectory });
    const message = JSON.parse(invocation.stdin!);
    expect(message.message.content[1]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: input.image!.base64 },
    });
    expect(invocation.args).toContain('--safe-mode');
    expect(invocation.args).not.toContain('--bare');
    expect(invocation.args[invocation.args.indexOf('--tools') + 1]).toBe('');
    expect(invocation.args[invocation.args.indexOf('--disallowedTools') + 1]).toBe('mcp__*');
    expect(invocation.args[invocation.args.indexOf('--mcp-config') + 1]).toBe('{"mcpServers":{}}');
    expect(invocation.args).not.toContain(input.image!.base64);
    expect(invocation.args).not.toContain(input.systemInstruction);
    expect(
      await readFile(invocation.args[invocation.args.indexOf('--system-prompt-file') + 1], 'utf8'),
    ).toBe(input.systemInstruction);
    expect(await readdir(workingDirectory)).toEqual([]);
    expect(Buffer.byteLength(JSON.stringify(input.outputSchema))).toBeLessThan(
      CLAUDE_SCHEMA_ARGUMENT_LIMIT,
    );
  });

  it('rejects malformed image envelopes before running a client', async () => {
    const input = request();
    input.image!.base64 = 'not a base64 image';
    expect(() => createClaudeImageInput(input)).toThrow(VisualProviderError);
    await expect(
      executeClaudeAnalysis(input, { executable: '/never-run-this', timeoutMs: 30_000 }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    const oversized = request();
    oversized.outputSchema.description = 'a'.repeat(CLAUDE_SCHEMA_ARGUMENT_LIMIT);
    await expect(
      executeClaudeAnalysis(oversized, { executable: '/never-run-this', timeoutMs: 30_000 }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });

  it('uses only a successful structured result and keeps the complete report', () => {
    const parsed = parseClaudeAnalysisOutput(
      ndjson(
        init,
        {
          type: 'assistant',
          message: { content: [{ type: 'text', text: 'progress is not the report' }] },
        },
        terminal(),
      ),
    );
    expect(parsed).toEqual(validVisualAnalysisOutput);
    // The account's model reaches the route's log through the phase notice.
    const phases: unknown[] = [];
    const stream = new ClaudeAnalysisStream((...notice) => phases.push(notice));
    stream.accept(JSON.stringify({ ...init, model: 'claude-sonnet-5-5' }));
    stream.accept(JSON.stringify({ type: 'assistant', message: { content: [] } }));
    expect(phases).toEqual([
      ['thinking', { model: 'claude-sonnet-5-5' }],
      ['writing', { model: 'claude-sonnet-5-5' }],
    ]);
  });

  it('rejects successful text-only, partial, duplicate and ambiguous JSON outputs', () => {
    const cases = [
      ndjson(init),
      ndjson(init, {
        type: 'result',
        subtype: 'success',
        result: JSON.stringify(validVisualAnalysisOutput),
      }),
      ndjson(terminal()),
      ndjson(init, terminal(), terminal()),
      ndjson(init) + '{"type":"result","type":"assistant"}\n',
      ndjson(init) + '{"type":"result"',
    ];
    for (const stdout of cases)
      expect(() => parseClaudeAnalysisOutput(stdout)).toThrow(VisualProviderError);
  });

  it('fails closed when a client exposes tools, invokes a tool, or launches hooks', () => {
    const cases = [
      ndjson({ ...init, tools: ['Read'] }, terminal()),
      ndjson({ ...init, mcp_servers: [{ name: 'unexpected' }] }, terminal()),
      ndjson(
        init,
        {
          type: 'assistant',
          message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'private' } }] },
        },
        terminal(),
      ),
      ndjson({ type: 'system', subtype: 'hook_started', command: 'private' }, init, terminal()),
      ndjson(init, { type: 'system', subtype: 'task_started' }, terminal()),
      ndjson(init, { ...terminal(), permission_denials: [{ tool_name: 'Read' }] }),
    ];
    for (const stdout of cases) {
      expect(() => parseClaudeAnalysisOutput(stdout)).toThrow(
        providerError('CLIENT_TOOL_ACTIVITY'),
      );
    }
  });

  it('allows only the documented internal StructuredOutput tool and uses the final report', () => {
    const tool = {
      type: 'assistant',
      session_id: init.session_id,
      parent_tool_use_id: null,
      message: {
        content: [
          {
            type: 'tool_use',
            id: 'schema-call-1',
            name: 'StructuredOutput',
            input: { ignored: 'intermediate tool input' },
          },
        ],
      },
    };
    const receipt = {
      type: 'user',
      session_id: init.session_id,
      message: {
        content: [{ type: 'tool_result', tool_use_id: 'schema-call-1', content: 'Success' }],
      },
    };
    expect(
      parseClaudeAnalysisOutput(
        ndjson({ ...init, tools: ['StructuredOutput'] }, tool, receipt, terminal()),
      ),
    ).toEqual(validVisualAnalysisOutput);
    for (const events of [
      [{ ...init, claude_code_version: '2.1.205' }, tool, receipt, terminal()],
      [init, receipt, terminal()],
      [init, tool, receipt, receipt, terminal()],
      [init, tool, tool, terminal()],
      [init, { ...tool, parent_tool_use_id: 'subagent-call' }, terminal()],
      [
        init,
        {
          ...tool,
          message: {
            content: [
              { type: 'tool_use', id: 'schema-call-1', name: 'mcp__StructuredOutput', input: {} },
            ],
          },
        },
        terminal(),
      ],
    ])
      expect(() => parseClaudeAnalysisOutput(ndjson(...events))).toThrow(VisualProviderError);
  });

  it('rejects session mismatches, unsupported init frames, and every event after a result', () => {
    for (const events of [
      [{ ...init, session_id: undefined }, terminal()],
      [{ ...init, claude_code_version: '2.1.204' }, terminal()],
      [init, { ...terminal(), session_id: 'different-session' }],
      [init, { ...terminal(), session_id: undefined }],
      [
        init,
        { type: 'assistant', session_id: 'different-session', message: { content: 'text' } },
        terminal(),
      ],
      [init, terminal(), { type: 'assistant', message: { content: 'late output' } }],
      [init, terminal(), { type: 'system', subtype: 'status' }],
      [init, { type: 'stream_event', event: { type: 'content_block_start' } }, terminal()],
    ])
      expect(() => parseClaudeAnalysisOutput(ndjson(...events))).toThrow(
        providerError('CLIENT_PROTOCOL_INVALID'),
      );
  });

  it('classifies auth/quota/image errors without including private provider text', () => {
    for (const [diagnostic, code] of [
      ['authentication failed token=secret-person@example.com', 'CLIENT_AUTH_REQUIRED'],
      ['429 quota exhausted private-path', 'CLIENT_RATE_LIMITED'],
      ['image invalid private-path', 'CLIENT_IMAGE_REJECTED'],
    ]) {
      try {
        parseClaudeAnalysisOutput(
          ndjson(init, {
            type: 'result',
            subtype: 'error_during_execution',
            is_error: true,
            result: diagnostic,
          }),
        );
        throw new Error('Expected rejection');
      } catch (error) {
        expect(error).toBeInstanceOf(VisualProviderError);
        expect((error as VisualProviderError).code).toBe(code);
        expect((error as Error).message).not.toContain(diagnostic);
      }
    }
    expect(() =>
      parseClaudeAnalysisOutput(
        ndjson(
          init,
          {
            type: 'user',
            message: { content: '[Image could not be processed: invalid source]' },
          },
          terminal(),
        ),
      ),
    ).toThrow(providerError('CLIENT_IMAGE_REJECTED'));
  });

  it('runs the full adapter against a local protocol fixture, without inference', async () => {
    const directory = await temporaryDirectory();
    // This child is a transport fixture, never a selectable production provider. It answers the
    // sign-in check (`auth status`) the adapter makes first, then the stdin analysis protocol.
    // The Windows launcher stub may prefix stdin with a BOM, so the script strips it.
    const signedIn = JSON.stringify({
      loggedIn: true,
      authMethod: 'claude.ai',
      apiProvider: 'firstParty',
    });
    const fixture = await installVisualFixture(
      directory,
      'claude-fixture',
      `if(process.argv[2]==='auth'){process.stdout.write(${JSON.stringify(signedIn)});}else{let data='';process.stdin.on('data',c=>data+=c);process.stdin.on('end',()=>{const m=JSON.parse(data.replace(/^\\uFEFF/,''));if(m.message.content[1].type!=='image')process.exit(4);process.stdout.write(${JSON.stringify(ndjson(init, terminal()))});});}\n`,
    );
    await expect(
      executeClaudeAnalysis(request(), { executable: fixture, timeoutMs: 30_000 }),
    ).resolves.toEqual(validVisualAnalysisOutput);
  });
});

const providerError = (code: ConstructorParameters<typeof VisualProviderError>[0]) =>
  new VisualProviderError(code).message;

describe('bounded native process runner', () => {
  it('uses an empty temporary cwd and cleans it after the process has exited', async () => {
    const result = await runIsolatedVisualProcess({
      executable: process.execPath,
      invocation: {
        args: [
          '-e',
          "process.stdout.write(JSON.stringify({cwd:process.cwd(),files:require('node:fs').readdirSync('.')}))",
        ],
      },
    });
    const output = JSON.parse(result.stdout);
    expect(output.files).toEqual([]);
    expect(output.cwd).not.toBe(process.cwd());
    await expect(access(output.cwd)).rejects.toBeDefined();
  });

  it('bounds stderr and never discloses it in the returned error', async () => {
    const privateText = 'PRIVATE_TOKEN_DO_NOT_ECHO';
    const error = await runIsolatedVisualProcess({
      executable: process.execPath,
      invocation: {
        args: [
          '-e',
          `process.stderr.write('${privateText}'.repeat(10000));setInterval(()=>{},1000);`,
        ],
      },
      maxOutputBytes: 1024,
    }).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(VisualProcessError);
    expect(error).toMatchObject({ code: 'OUTPUT_TOO_LARGE' });
    expect((error as Error).message).not.toContain(privateText);
  });

  it('cancels a running process, waits for exit, and removes its temporary cwd', async () => {
    const controller = new AbortController();
    let observedPid = 0;
    let observedCwd = '';
    const pending = runIsolatedVisualProcess({
      executable: process.execPath,
      invocation: {
        args: [
          '-e',
          "process.stdout.write(JSON.stringify({pid:process.pid,cwd:process.cwd()})+'\\n');setInterval(()=>{},1000);",
        ],
      },
      signal: controller.signal,
      onStdoutLine(line) {
        const item = JSON.parse(line);
        observedPid = item.pid;
        observedCwd = item.cwd;
        controller.abort();
      },
    });
    await expect(pending).rejects.toMatchObject({ code: 'PROCESS_CANCELLED' });
    expect(observedPid).toBeGreaterThan(0);
    expect(() => process.kill(observedPid, 0)).toThrow();
    await expect(access(observedCwd)).rejects.toBeDefined();
  });

  it('terminates a process when its deadline expires', async () => {
    await expect(
      runIsolatedVisualProcess({
        executable: process.execPath,
        invocation: { args: ['-e', 'setInterval(()=>{},1000);'] },
        timeoutMs: 150,
      }),
    ).rejects.toMatchObject({ code: 'PROCESS_TIMEOUT' });
  });

  it.runIf(process.platform !== 'win32')(
    'escalates cancellation when the client ignores SIGTERM and awaits exit',
    async () => {
      const controller = new AbortController();
      let observedPid = 0;
      await expect(
        runIsolatedVisualProcess({
          executable: process.execPath,
          invocation: {
            args: [
              '-e',
              "process.on('SIGTERM',()=>{});process.stdout.write(String(process.pid)+'\\n');setInterval(()=>{},1000);",
            ],
          },
          signal: controller.signal,
          onStdoutLine(line) {
            observedPid = Number(line);
            controller.abort();
          },
        }),
      ).rejects.toMatchObject({ code: 'PROCESS_CANCELLED' });
      expect(observedPid).toBeGreaterThan(0);
      expect(() => process.kill(observedPid, 0)).toThrow();
    },
  );

  it('never kills a process that already exited after a cancel', async () => {
    // The child exits cleanly on the stdin end the cancel releases, well inside the
    // termination timer: no taskkill or signal may reach the dead (and reusable) pid.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    spawnedExecutables.list.length = 0;
    const controller = new AbortController();
    const pending = runIsolatedVisualProcess({
      executable: process.execPath,
      invocation: {
        keepStdinOpen: true,
        args: [
          '-e',
          "process.stdout.write('ready\\n');process.stdin.on('data',()=>{});process.stdin.on('end',()=>process.exit(0));",
        ],
      },
      signal: controller.signal,
      onStdoutLine() {
        controller.abort();
      },
    });
    await expect(pending).rejects.toMatchObject({ code: 'PROCESS_CANCELLED' });
    // The unfixed runner's unstored timer fires 200 ms after the cancel; advance past it.
    await vi.advanceTimersByTimeAsync(400);
    const kills = spawnedExecutables.list.filter((executable) =>
      /taskkill\.exe$/i.test(executable),
    );
    expect(kills).toEqual([]);
  });

  it('rejects Windows shell shims even when shell:false is used', () => {
    for (const executable of [
      'claude.cmd',
      'claude.bat',
      'C:\\cli.cmd\\..\\claude.exe',
      'C:\\cli.cmd:stream.exe',
      'claude',
    ]) {
      expect(() => assertVisualExecutable(executable, 'win32')).toThrow(VisualProcessError);
    }
    expect(() =>
      assertVisualExecutable('C:\\Program Files\\Claude\\claude.exe', 'win32'),
    ).not.toThrow();
  });
});

describe('honest provider registration and doctor', () => {
  it('registers manual integrations without inventing automatic support or authentication', async () => {
    const descriptors = listVisualProviders();
    expect(descriptors.map((item) => item.id)).toEqual([
      'claude-code',
      'codex',
      'opencode',
      'ollama',
      'local-model',
      'manual',
      'chatgpt',
    ]);
    expect(descriptors.find((item) => item.id === 'codex')).toMatchObject({
      automaticAnalysis: false,
      manualTransfer: true,
      authentication: 'not-checked',
      runtimeVerification: 'not-run',
    });
    expect(descriptors.find((item) => item.id === 'opencode')).toMatchObject({
      automaticAnalysis: false,
      transport: 'acp',
      manualTransfer: true,
      authentication: 'not-checked',
      image: 'not-checked',
      protocol: 'not-checked',
      runtimeVerification: 'not-run',
    });
    // Manual exchange is its own option and never runs a client.
    expect(descriptors.find((item) => item.id === 'manual')).toMatchObject({
      automaticAnalysis: false,
      transport: 'manual',
      manualTransfer: true,
      structuredOutput: 'manual-import',
    });
    // Dropped clients, and manual exchange, are not routed to another agent.
    for (const providerId of ['grok', 'antigravity', 'manual'])
      await expect(
        executeVisualAnalysis({ ...request(), providerId } as never),
      ).rejects.toMatchObject({ code: 'UNSUPPORTED_PROVIDER' });
    // Without the Codex binary Cozy owns, nothing runs and nothing falls back.
    await expect(
      executeVisualAnalysis({ ...request(), providerId: 'codex' }),
    ).rejects.toMatchObject({ code: 'CODEX_NOT_PROVIDED' });
  });

  it('doctor performs protocol/version probes and does not claim a client is authenticated', async () => {
    // Node is a harmless probe target. It supports --version and --help and
    // would fail if the doctor attempted an inference/login command instead.
    const descriptors = await inspectVisualProviders({
      executables: {
        'claude-code': process.execPath,
        opencode: path.join(tmpdir(), 'missing-opencode-fixture.exe'),
        ollama: path.join(tmpdir(), 'missing-ollama-fixture.exe'),
      },
      codexExecutable: process.execPath,
      ollamaBaseUrl: 'http://127.0.0.1:9',
    });
    expect(descriptors.map((item) => item.id)).toEqual([
      'claude-code',
      'codex',
      'opencode',
      'ollama',
      'local-model',
      'manual',
      'chatgpt',
    ]);
    for (const descriptor of descriptors) {
      if (descriptor.id === 'manual') {
        expect(descriptor).toMatchObject({ availability: 'not-checked', automaticAnalysis: false });
        expect(descriptor.doctor).toBeUndefined();
        continue;
      }
      // Without Studio's ChatGPT access there is nothing to use; no sign-in is claimed.
      if (descriptor.id === 'chatgpt') {
        expect(descriptor).toMatchObject({
          availability: 'not-detected',
          authentication: 'not-checked',
        });
        continue;
      }
      if (
        descriptor.id === 'opencode' ||
        descriptor.id === 'ollama' ||
        descriptor.id === 'local-model'
      ) {
        expect(descriptor).toMatchObject({
          availability: 'not-detected',
          automaticAnalysis: false,
          protocol: 'error',
          authentication: 'not-checked',
        });
        continue;
      }
      expect(descriptor.availability).toBe('detected');
      expect(descriptor.authentication).toBe('not-checked');
      expect(descriptor.runtimeVerification).toBe('not-run');
      expect(descriptor.automaticAnalysis).toBe(false);
      // Node answers --version/--help. Codex is probed with `exec --help`, which Node cannot serve.
      if (descriptor.id === 'codex') {
        expect(descriptor.doctor?.versionCommand).toBe('passed');
        expect(descriptor.doctor?.helpCommand).toBe('failed');
      } else {
        expect(descriptor.doctor).toMatchObject({
          versionCommand: 'passed',
          helpCommand: 'passed',
        });
      }
    }
  });

  it('reports Codex as not detected, with the reason, when Cozy injects no executable', async () => {
    const descriptors = await inspectVisualProviders({
      executables: {
        'claude-code': path.join(tmpdir(), 'missing-claude-fixture.exe'),
        opencode: path.join(tmpdir(), 'missing-opencode-fixture.exe'),
        ollama: path.join(tmpdir(), 'missing-ollama-fixture.exe'),
      },
      ollamaBaseUrl: 'http://127.0.0.1:9',
    });
    const codex = descriptors.find((item) => item.id === 'codex')!;
    expect(codex).toMatchObject({ availability: 'not-detected', automaticAnalysis: false });
    expect(codex.detail).toMatch(/Cozy did not provide/);
    expect(providerStatusLabel(codex, (key) => key)).toBe(
      'promptWizard.settings.status.notDetected',
    );
  });

  it.runIf(process.platform !== 'win32')(
    'waits for every doctor process and cleanup before rejecting cancellation',
    async () => {
      const directory = await temporaryDirectory();
      const controller = new AbortController();
      const ids = ['claude-code', 'codex', 'opencode'] as const;
      const executables: Partial<Record<(typeof ids)[number], string>> = {};
      let observed: { pid: number; cwd: string }[] = [];
      for (const [index, id] of ids.entries()) {
        const fixture = path.join(directory, id);
        const readyFile = path.join(directory, `${id}.ready.json`);
        // One probe exits immediately on SIGTERM; the other two require the runner's SIGKILL
        // escalation. All write their identity before aborting. The ACP agent is started with
        // its own arguments, not --version, so no probe may depend on its first argument.
        await writeFile(
          fixture,
          `#!${process.execPath}\nconst fs=require('node:fs');${index ? "process.on('SIGTERM',()=>{});" : ''}fs.writeFileSync(${JSON.stringify(readyFile)},JSON.stringify({pid:process.pid,cwd:process.cwd()}));setInterval(()=>{},1000);\n`,
          { mode: 0o700 },
        );
        executables[id] = fixture;
      }
      const { codex: codexExecutable, ...executableById } = executables;
      const inspection = inspectVisualProviders({
        signal: controller.signal,
        executables: executableById,
        codexExecutable,
      }).then(
        (value) => ({ status: 'fulfilled' as const, value }),
        (reason: unknown) => ({ status: 'rejected' as const, reason }),
      );
      const exited = (pid: number) => {
        try {
          process.kill(pid, 0);
          return false;
        } catch {
          return true;
        }
      };
      try {
        await expect
          .poll(
            async () => {
              const files = (await readdir(directory)).filter((name) =>
                name.endsWith('.ready.json'),
              );
              try {
                observed = await Promise.all(
                  files.map(async (name) =>
                    JSON.parse(await readFile(path.join(directory, name), 'utf8')),
                  ),
                );
              } catch {
                return false;
              }
              return observed.length === ids.length;
            },
            { timeout: 3_000 },
          )
          .toBe(true);
        controller.abort();
        expect(await inspection).toMatchObject({
          status: 'rejected',
          reason: { code: 'PROCESS_CANCELLED' },
        });
        // These assertions fail with Promise.all: the fast probe rejects while
        // slow siblings are still alive and still own their working directories.
        for (const item of observed) {
          expect(exited(item.pid)).toBe(true);
          await expect(access(item.cwd)).rejects.toBeDefined();
        }
      } finally {
        controller.abort();
        await inspection;
        // Even a failing regression run must allow all child cleanup to finish.
        await expect
          .poll(() => observed.every((item) => exited(item.pid)), { timeout: 3_000 })
          .toBe(true);
      }
    },
    10_000,
  );
});

const reportText = () => JSON.stringify(validVisualAnalysisOutput);
const SENTINEL = 'PW_GEMINI_SENTINEL_9f3a';
const withFixtureEnv = async (
  values: Record<string, string | undefined>,
  run: () => Promise<void>,
) => {
  const previous = new Map(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    await run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};
const doctorScript = (version: string, help: string) =>
  [
    'const args = process.argv.slice(2);',
    `if (args[0] === '--version') { process.stdout.write(${JSON.stringify(`${version}\n`)}); process.exit(0); }`,
    `if (args[0] === '--help' || (args[0] === 'exec' && args[1] === '--help')) { process.stdout.write(${JSON.stringify(help)}); process.exit(0); }`,
    'process.exit(9);',
  ].join('\n');
const codexFixtureScript = [
  "const fs = require('node:fs');",
  'const args = process.argv.slice(2);',
  'const proof = process.env.VISUAL_FIXTURE_PROOF;',
  "const imageIndex = args.indexOf('--image');",
  "const imageBase64 = imageIndex >= 0 ? fs.readFileSync(args[imageIndex + 1]).toString('base64') : null;",
  "const schemaIndex = args.indexOf('--output-schema');",
  "const schema = schemaIndex >= 0 ? fs.readFileSync(args[schemaIndex + 1], 'utf8') : '';",
  "let stdin = '';",
  "const writeProof = () => { if (proof) fs.writeFileSync(proof, JSON.stringify({ args, cwd: process.cwd(), files: fs.readdirSync('.'), imageBase64, schema, stdin, gemini: process.env.GEMINI_API_KEY || null, google: process.env.GOOGLE_API_KEY || null, generative: process.env.GOOGLE_GENERATIVE_AI_API_KEY || null })); };",
  "if (process.env.VISUAL_FIXTURE_MODE === 'cancel') {",
  "  fs.writeFileSync(process.env.VISUAL_FIXTURE_READY, 'ready');",
  "  setTimeout(() => { fs.writeSync(1, JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: process.env.VISUAL_FIXTURE_REPORT } }) + '\\n'); }, 4000);",
  '  setInterval(() => {}, 1000);',
  '} else {',
  "  process.stdin.on('data', (chunk) => { stdin += chunk; });",
  "  process.stdin.on('end', () => {",
  '    writeProof();',
  "    const mode = process.env.VISUAL_FIXTURE_MODE || 'success';",
  '    const text = process.env.VISUAL_FIXTURE_REPORT;',
  "    const lines = [{ type: 'thread.started' }, { type: 'turn.started' }];",
  "    if (mode === 'tool') lines.push({ type: 'item.completed', item: { type: 'command_execution', command: 'rm' } });",
  "    else if (mode === 'mcp') lines.push({ type: 'mcp_tool_call', tool: 'browser' });",
  "    else if (mode === 'hook') lines.push({ type: 'hook.started', command: 'format' });",
  "    else if (mode === 'skills') lines.push({ type: 'item.completed', item: { type: 'error', message: 'Exceeded skills context budget' } }, { type: 'item.completed', item: { type: 'agent_message', text } }, { type: 'turn.completed' });",
  "    else if (mode === 'fatal') lines.push({ type: 'item.completed', item: { type: 'error', message: 'The model stopped.' } });",
  "    else lines.push({ type: 'item.completed', item: { type: 'agent_message', text } }, { type: 'turn.completed' });",
  "    fs.writeSync(1, lines.map((line) => JSON.stringify(line)).join('\\n') + '\\n');",
  '    process.exit(0);',
  '  });',
  '}',
].join('\n');
describe('Codex visual transport', () => {
  const localRequest = (providerId: 'codex') => ({ ...request(), providerId });
  const geminiEnv = {
    GEMINI_API_KEY: SENTINEL,
    GOOGLE_API_KEY: SENTINEL,
    GOOGLE_GENERATIVE_AI_API_KEY: SENTINEL,
  };

  it('advertises automatic analysis only after the flag conformance check, with any Codex version', async () => {
    const directory = await temporaryDirectory();
    const codexHelp = [
      '--image',
      '--output-schema',
      '--sandbox',
      '--json',
      '--ephemeral',
      '--ignore-user-config',
    ].join('\n');
    const executables = {
      'claude-code': await installVisualFixture(
        directory,
        'claude-ok',
        doctorScript('2.1.285', CLAUDE_REQUIRED_FLAGS.join('\n')),
      ),
      opencode: await installVisualFixture(
        directory,
        'opencode-doctor',
        doctorScript('1.2.3', 'acp\n'),
      ),
    };
    const codexExecutable = await installVisualFixture(
      directory,
      'codex-ok',
      doctorScript('0.159.2', codexHelp),
    );
    const detected = await inspectVisualProviders({ executables, codexExecutable });
    for (const id of ['claude-code', 'codex'] as const) {
      expect(detected.find((item) => item.id === id)).toMatchObject({
        automaticAnalysis: true,
        transport: 'local-cli',
        structuredOutput: 'native-schema',
        authentication: 'not-checked',
        runtimeVerification: 'not-run',
        availability: 'detected',
        image: 'supported',
        text: 'supported',
        structuredReport: 'supported',
        protocol: 'not-checked',
      });
    }
    expect(detected.find((item) => item.id === 'opencode')).toMatchObject({
      availability: 'not-checked',
      automaticAnalysis: false,
      transport: 'acp',
      authentication: 'not-checked',
      protocol: 'error',
      image: 'not-checked',
      runtimeVerification: 'not-run',
      doctor: { errorCode: 'PROCESS_FAILED' },
    });
    const rejected = await inspectVisualProviders({
      executables: {
        'claude-code': await installVisualFixture(
          directory,
          'claude-gap',
          doctorScript('2.1.285', '--safe-mode\n'),
        ),
        opencode: executables.opencode,
      },
      codexExecutable: await installVisualFixture(
        directory,
        'codex-gap',
        doctorScript('0.159.2', '--image\n'),
      ),
    });
    for (const id of ['claude-code', 'codex'] as const) {
      expect(rejected.find((item) => item.id === id)?.automaticAnalysis).toBe(false);
    }
    const bracketHelp = CLAUDE_REQUIRED_FLAGS.map((flag) =>
      flag === '--system-prompt-file' ? '--system-prompt[-file]' : flag,
    ).join('\n');
    const bracketed = await inspectVisualProviders({
      executables: {
        'claude-code': await installVisualFixture(
          directory,
          'claude-bracket',
          doctorScript('2.1.285', bracketHelp),
        ),
        opencode: executables.opencode,
      },
      codexExecutable,
    });
    expect(bracketed.find((item) => item.id === 'claude-code')).toMatchObject({
      automaticAnalysis: true,
      transport: 'local-cli',
      structuredOutput: 'native-schema',
      authentication: 'not-checked',
      doctor: { advertisedFlags: expect.arrayContaining(['--system-prompt-file']) },
    });
  }, 30_000);

  it('gives Codex the image bytes in its private directory and returns only a complete report', async () => {
    const directory = await temporaryDirectory();
    const executable = await installVisualFixture(directory, 'codex-run', codexFixtureScript);
    const proofPath = path.join(directory, 'proof.json');
    const input = localRequest('codex');
    await withFixtureEnv(
      {
        ...geminiEnv,
        VISUAL_FIXTURE_PROOF: proofPath,
        VISUAL_FIXTURE_REPORT: reportText(),
        VISUAL_FIXTURE_MODE: 'success',
      },
      async () => {
        await expect(
          executeCodexAnalysis(input, { executable, timeoutMs: 30_000 }),
        ).resolves.toEqual(validVisualAnalysisOutput);
      },
    );
    const proof = JSON.parse(await readFile(proofPath, 'utf8'));
    expect(proof.imageBase64).toBe(Buffer.from(input.image!.base64, 'base64').toString('base64'));
    expect(proof.files).toEqual(expect.arrayContaining(['input.png', 'output.schema.json']));
    expect(proof.schema).toContain('"visualAnalysis"');
    const writtenSchema = JSON.parse(proof.schema);
    expect(writtenSchema.required).toEqual(
      expect.arrayContaining(Object.keys(writtenSchema.properties)),
    );
    expect(writtenSchema.properties.sceneComposition.required).toEqual(
      expect.arrayContaining(Object.keys(writtenSchema.properties.sceneComposition.properties)),
    );
    expect(proof.args).toContain('--sandbox');
    expect(proof.args[proof.args.indexOf('--sandbox') + 1]).toBe('read-only');
    expect(proof.args).toContain('--ephemeral');
    expect(proof.args).toContain('--ignore-user-config');
    expect(proof.args.join('\n')).not.toContain(input.image!.base64);
    expect(proof.args.join('\n')).not.toContain('--dangerously-bypass-approvals-and-sandbox');
    expect(proof.args.join('\n')).not.toContain('prompt-wizard-review');
    expect(proof.args.join('\n')).not.toContain('--strict-config');
    expect(proof.stdin).not.toContain(input.image!.base64);
    expect(proof.stdin).not.toContain(SENTINEL);
    expect(proof.gemini).toBeNull();
    expect(proof.google).toBeNull();
    expect(proof.generative).toBeNull();
    expect(JSON.stringify(proof)).not.toContain(SENTINEL);
  });

  it('keeps a Codex report that follows a skills-budget notice and rejects a fatal error item', async () => {
    const directory = await temporaryDirectory();
    const skills = await installVisualFixture(directory, 'codex-skills', codexFixtureScript);
    await withFixtureEnv(
      { VISUAL_FIXTURE_MODE: 'skills', VISUAL_FIXTURE_REPORT: reportText() },
      async () => {
        await expect(
          executeCodexAnalysis(localRequest('codex'), { executable: skills, timeoutMs: 30_000 }),
        ).resolves.toEqual(validVisualAnalysisOutput);
      },
    );
    const fatal = await installVisualFixture(directory, 'codex-fatal', codexFixtureScript);
    await withFixtureEnv(
      { VISUAL_FIXTURE_MODE: 'fatal', VISUAL_FIXTURE_REPORT: reportText() },
      async () => {
        await expect(
          executeCodexAnalysis(localRequest('codex'), { executable: fatal, timeoutMs: 30_000 }),
        ).rejects.toMatchObject({ code: 'CLIENT_ANALYSIS_FAILED' });
      },
    );
  }, 20_000);

  it('rejects Codex tool, hook, and MCP activity without publishing the report', async () => {
    for (const mode of ['tool', 'mcp', 'hook'] as const) {
      const directory = await temporaryDirectory();
      const executable = await installVisualFixture(directory, `codex-${mode}`, codexFixtureScript);
      await withFixtureEnv(
        {
          VISUAL_FIXTURE_MODE: mode,
          VISUAL_FIXTURE_REPORT: reportText(),
          VISUAL_FIXTURE_PROOF: path.join(directory, 'proof.json'),
        },
        async () => {
          await expect(
            executeCodexAnalysis(localRequest('codex'), { executable, timeoutMs: 30_000 }),
          ).rejects.toMatchObject({ code: 'CLIENT_TOOL_ACTIVITY' });
        },
      );
    }
  }, 20_000);

  it('does not publish a Codex report that arrives after cancellation', async () => {
    const directory = await temporaryDirectory();
    const executable = await installVisualFixture(directory, 'codex-cancel', codexFixtureScript);
    const ready = path.join(directory, 'ready');
    const controller = new AbortController();
    let settled = false;
    const pending = withFixtureEnv(
      {
        VISUAL_FIXTURE_MODE: 'cancel',
        VISUAL_FIXTURE_READY: ready,
        VISUAL_FIXTURE_REPORT: reportText(),
      },
      async () => {
        await executeCodexAnalysis(localRequest('codex'), {
          executable,
          signal: controller.signal,
          timeoutMs: 30_000,
        });
      },
    ).then(() => {
      settled = true;
    });
    await expect
      .poll(
        async () => {
          try {
            await access(ready);
            return true;
          } catch {
            return false;
          }
        },
        { timeout: 8_000 },
      )
      .toBe(true);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'PROCESS_CANCELLED' });
    expect(settled).toBe(false);
  }, 20_000);
});

describe('local model provider (llama.cpp)', () => {
  const localModelRequest = (): VisualAnalysisRequest => ({
    ...request(),
    providerId: 'local-model',
  });
  const fakeManager = (baseUrl: string, state: string, done: () => void) =>
    ({
      ensureEngine: async () => ({
        baseUrl,
        apiKey: 'test-key',
        modelId: 'qwen4-35b-a3b-iq4xs',
        mode: 'gpu' as const,
        done,
      }),
      engineStatus: () => ({ state }),
    }) as never;

  it('reports a deadline during GPU wait as a timeout, not a user cancellation', async () => {
    const waitingManager = {
      ensureEngine: ({ signal }: { signal: AbortSignal }) =>
        new Promise((_, reject) => {
          if (signal.aborted) reject(new LocalEngineError('cancelled'));
          else
            signal.addEventListener('abort', () => reject(new LocalEngineError('cancelled')), {
              once: true,
            });
        }),
    } as never;
    await expect(
      executeLocalModelAnalysis(localModelRequest(), {
        timeoutMs: 20,
        localModels: waitingManager,
      }),
    ).rejects.toMatchObject({ code: 'PROCESS_TIMEOUT' });

    const abort = new AbortController();
    const cancelled = executeLocalModelAnalysis(localModelRequest(), {
      timeoutMs: 10_000,
      signal: abort.signal,
      localModels: waitingManager,
    });
    abort.abort();
    await expect(cancelled).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('posts the image before the text, with the grammar and the key, then hands the handle back', async () => {
    const seen: { auth?: string; body?: Record<string, any> } = {};
    let reply: unknown = {
      choices: [{ finish_reason: 'stop', message: { content: reportText() } }],
    };
    const server = createServer((incoming, outgoing) => {
      seen.auth = incoming.headers.authorization;
      let text = '';
      incoming.on('data', (chunk) => (text += chunk));
      incoming.on('end', () => {
        seen.body = JSON.parse(text);
        if (reply === 'destroy') return incoming.socket.destroy();
        outgoing.setHeader('Content-Type', 'application/json');
        outgoing.end(JSON.stringify(reply));
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    let released = 0;
    const done = () => (released += 1);
    try {
      const report = await executeVisualAnalysis(localModelRequest(), {
        localModels: fakeManager(`http://127.0.0.1:${port}`, 'ready', done),
      });
      expect(report).toEqual(validVisualAnalysisOutput);
      expect(seen.auth).toBe('Bearer test-key');
      const content = seen.body?.messages[0].content;
      expect(content.map((part: { type: string }) => part.type)).toEqual(['image_url', 'text']);
      expect(content[0].image_url.url).toBe('data:image/png;base64,iVBORw0KGgo=');
      expect(seen.body).toMatchObject({
        model: 'qwen4-35b-a3b-iq4xs',
        stream: false,
        max_tokens: LOCAL_MODEL_MAX_OUTPUT_TOKENS,
        chat_template_kwargs: { enable_thinking: false },
        response_format: { type: 'json_schema', json_schema: { strict: true } },
      });
      expect(released).toBe(1);

      // A report the output cap cut is never repaired.
      reply = { choices: [{ finish_reason: 'length', message: { content: '{"a":' } }] };
      await expect(
        executeVisualAnalysis(localModelRequest(), {
          localModels: fakeManager(`http://127.0.0.1:${port}`, 'ready', done),
        }),
      ).rejects.toMatchObject({ code: 'CLIENT_REPORT_MISSING' });

      // The process falls mid-request: the manager reports `failed`, the error says so.
      reply = 'destroy';
      await expect(
        executeVisualAnalysis(localModelRequest(), {
          localModels: fakeManager(`http://127.0.0.1:${port}`, 'failed', done),
        }),
      ).rejects.toMatchObject({ name: 'LocalEngineError', code: 'crashed' });
      expect(released).toBe(3);
    } finally {
      server.close();
    }

    // Without a manager the request fails before anything loads; detection reads the manager only.
    await expect(executeVisualAnalysis(localModelRequest())).rejects.toMatchObject({
      code: 'engine_missing',
    });
    const localDescriptor = listVisualProviders().find((item) => item.id === 'local-model')!;
    const states = ['no_model', 'stopped', 'loading', 'ready'].map((state) => {
      const descriptor = inspectLocalModel(
        localDescriptor,
        fakeManager('http://127.0.0.1:1', state, done),
      );
      return [state, providerReadyForAnalysis('local-model', [descriptor]), descriptor.localState];
    });
    expect(states).toEqual([
      ['no_model', false, 'missing'],
      ['stopped', true, 'ready'],
      ['loading', true, 'loading'],
      ['ready', true, 'in-use'],
    ]);
  });
});

describe('ChatGPT chat turns', () => {
  it('checks the usage window before every call and never sends a blocked turn', async () => {
    const sent: unknown[] = [];
    const access = (
      state: 'window' | 'credits' | 'exhausted' | 'unknown',
      policy: 'ask' | 'use' | 'stop',
    ): ChatgptChatAccess => ({
      signedIn: async () => true,
      usage: async () => ({ usage: { ...UNKNOWN_CHATGPT_USAGE, state }, policy }),
      respond: async (turn) => {
        sent.push(turn);
        return JSON.stringify({ say: 'Here you go.', cards: [] });
      },
    });
    const compose = (confirmCredits?: true): VisualAnalysisRequest => ({
      schemaVersion: 3,
      providerId: 'chatgpt',
      scope: 'compose',
      options: { generateTechnicalReport: false, generateGeneralPrompts: false },
      systemInstruction: 'Write one prompt for a lighthouse at dusk.',
      outputSchema: createRequestOutputSchema('compose'),
      ...(confirmCredits ? { confirmCredits } : {}),
    });
    const blocked = async (chatgpt: ChatgptChatAccess, confirmCredits?: true) =>
      executeVisualAnalysis(compose(confirmCredits), { chatgpt }).then(
        () => 'sent',
        (error: VisualProviderError) => error.code,
      );

    expect(await blocked(access('exhausted', 'use'))).toBe('CHATGPT_USAGE_EXHAUSTED');
    expect(await blocked(access('credits', 'stop'), true)).toBe('CHATGPT_CREDITS_STOPPED');
    expect(await blocked(access('credits', 'ask'))).toBe('CHATGPT_CREDITS_CONFIRMATION_REQUIRED');
    expect(await blocked(access('unknown', 'use'))).toBe('CHATGPT_CREDITS_CONFIRMATION_REQUIRED');
    expect(sent).toHaveLength(0);

    expect(await blocked(access('credits', 'ask'), true)).toBe('sent');
    expect(await blocked(access('window', 'stop'))).toBe('sent');
    expect(sent).toHaveLength(2);
    // OpenAI strict mode rejects length keywords; the Wizard's validator bounds the reply instead.
    expect(JSON.stringify((sent[0] as { schema: unknown }).schema)).not.toContain('maxLength');
    // Analysis scopes never reach ChatGPT.
    expect(
      await executeVisualAnalysis(
        { ...request(), providerId: 'chatgpt' },
        { chatgpt: access('window', 'use') },
      ).catch((error: VisualProviderError) => error.code),
    ).toBe('UNSUPPORTED_PROVIDER');
  });
});
