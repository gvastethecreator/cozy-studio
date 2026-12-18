import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { VisualAnalysisRequest } from '../../domain/analysis/contracts';
import { createAnalysisOutputSchema } from '../../domain/analysis/schema';
import {
  AcpConfigError,
  loadAcpAgents,
  parseAcpAgentConfig,
  resolveAgentsConfigPath,
} from './acpConfig';
import { executeVisualAnalysis, inspectVisualProviders } from './providers';
import { validateVisualRequest } from './requestValidation';
import { installVisualFixture } from '../../test/fixtures/nativeVisualFixture';
import { validVisualAnalysisOutput } from '../../test/fixtures/visualAnalysis';

const roots: string[] = [];
const temporaryDirectory = async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'acp-visual-test-'));
  roots.push(directory);
  return directory;
};
const request = (providerId: VisualAnalysisRequest['providerId']): VisualAnalysisRequest => ({
  schemaVersion: 3,
  providerId,
  scope: 'full',
  options: { generateTechnicalReport: true, generateGeneralPrompts: true },
  image: { mimeType: 'image/png', base64: 'iVBORw0KGgo=' },
  systemInstruction: 'Analyze only the image supplied by the user. Return the entire report.',
  outputSchema: createAnalysisOutputSchema(),
});
const reportText = () => JSON.stringify(validVisualAnalysisOutput);
const SENTINEL = 'PW_GEMINI_SENTINEL_9f3a';

afterEach(async () => {
  for (const directory of roots.splice(0)) await rm(directory, { recursive: true, force: true });
});

const withEnv = async <T>(
  values: Record<string, string | undefined>,
  run: () => Promise<T>,
): Promise<T> => {
  const previous = new Map(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

const acpFixtureScript = [
  "const fs = require('node:fs');",
  "const readline = require('node:readline');",
  'const args = process.argv.slice(2);',
  "const mode = process.env.VISUAL_FIXTURE_MODE || 'success';",
  'const proof = process.env.VISUAL_FIXTURE_PROOF;',
  'const seen = [];',
  "const respond = (payload) => fs.writeSync(1, JSON.stringify(payload) + '\\n');",
  'const record = (message) => {',
  '  seen.push({ method: message.method, id: message.id, params: message.params, result: message.result });',
  '  if (!proof) return;',
  '  fs.writeFileSync(proof, JSON.stringify({ args, cwd: process.cwd(), seen, env: {',
  '    permission: process.env.OPENCODE_PERMISSION || null,',
  '    pure: process.env.OPENCODE_PURE || null,',
  '    plugins: process.env.OPENCODE_DISABLE_DEFAULT_PLUGINS || null,',
  '    project: process.env.OPENCODE_DISABLE_PROJECT_CONFIG || null,',
  '    gemini: process.env.GEMINI_API_KEY || null,',
  '    opencodeKey: process.env.OPENCODE_API_KEY || null,',
  '  } }));',
  '};',
  "if (args[0] === '--version' || args[0] === '--help') { process.exit(1); }",
  'const rl = readline.createInterface({ input: process.stdin });',
  "rl.on('line', (line) => {",
  '  let message;',
  "  try { message = JSON.parse(String(line).replace(/^\\uFEFF/, '')); } catch { return; }",
  '  record(message);',
  "  if (message.method === 'session/cancel') { process.exit(0); return; }",
  "  if (message.method === 'initialize') {",
  "    const initialize = { jsonrpc: '2.0', id: message.id, result: {",
  "      protocolVersion: mode === 'bad-protocol' ? 2 : 1,",
  "      agentInfo: { name: 'fixture', version: '1.2.3' },",
  "      authMethods: [{ id: 'agent-login' }],",
  "      agentCapabilities: { promptCapabilities: { image: mode !== 'no-image' } },",
  '    } };',
  "    if (mode === 'out-of-order') respond({ jsonrpc: '2.0', id: 2, result: { sessionId: 'visual-session' } });",
  '    respond(initialize);',
  "    if (mode === 'duplicate-initialize') respond(initialize);",
  '    return;',
  '  }',
  "  if (message.method === 'session/new') {",
  "    if (mode === 'auth') { respond({ jsonrpc: '2.0', id: message.id, error: { code: -32000, message: 'Authentication required' } }); return; }",
  "    const session = { jsonrpc: '2.0', id: message.id, result: { sessionId: 'visual-session' } };",
  '    respond(session);',
  "    if (mode === 'duplicate-session') respond(session);",
  '    return;',
  '  }',
  "  if (message.method !== 'session/prompt') return;",
  "  for (const sessionUpdate of ['user_message_chunk', 'config_option_update', 'session_info_update', 'usage_update']) respond({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'visual-session', update: { sessionUpdate } } });",
  "  if (mode === 'cancel') {",
  "    fs.writeFileSync(process.env.VISUAL_FIXTURE_READY, 'ready');",
  "    setTimeout(() => respond({ jsonrpc: '2.0', id: message.id, result: { stopReason: 'end_turn', text: process.env.VISUAL_FIXTURE_REPORT } }), 4000);",
  '    return;',
  '  }',
  "  if (mode === 'permission') {",
  "    respond({ jsonrpc: '2.0', id: 9, method: 'session/request_permission', params: {",
  "      options: [{ kind: 'allow_once', optionId: 'allow' }, { kind: 'reject_once', optionId: 'reject' }],",
  '    } });',
  '    return;',
  '  }',
  "  if (mode === 'tool') {",
  "    respond({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'tool_call', tool: 'bash' } } });",
  '    return;',
  '  }',
  "  if (mode === 'invalid') {",
  "    respond({ jsonrpc: '2.0', id: message.id, result: { stopReason: 'end_turn', text: '{\"a\":1}{\"b\":2}' } });",
  '    return;',
  '  }',
  "  if (mode === 'ambiguous') {",
  '    const text = process.env.VISUAL_FIXTURE_REPORT;',
  "    respond({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } } });",
  "    respond({ jsonrpc: '2.0', id: message.id, result: { stopReason: 'end_turn', text: '{\"other\":true}' } });",
  '    return;',
  '  }',
  "  const final = { jsonrpc: '2.0', id: message.id, result: { stopReason: 'end_turn', text: process.env.VISUAL_FIXTURE_REPORT } };",
  '    respond(final);',
  "    if (mode === 'duplicate-prompt') respond(final);",
  '});',
  "rl.on('close', () => process.exit(0));",
].join('\n');

const readProof = async (proofPath: string) =>
  JSON.parse(await readFile(proofPath, 'utf8')) as {
    args: string[];
    cwd: string;
    seen: {
      method?: string;
      id?: number;
      params?: {
        cwd?: string;
        mcpServers?: unknown[];
        prompt?: { type: string; text?: string; data?: string; mimeType?: string }[];
      };
      result?: { outcome?: string; optionId?: string };
    }[];
    env: {
      permission: string | null;
      pure: string | null;
      plugins: string | null;
      project: string | null;
      gemini: string | null;
      opencodeKey: string | null;
    };
  };

describe('generic ACP registry', () => {
  it('rejects shell config, bad ids, and a relative override without reading secrets', () => {
    const executable = 'C:\\Tools\\agent.exe';
    const valid = [{ id: 'acp:desk', label: 'Desk', executable, args: ['acp'] }];
    expect(parseAcpAgentConfig(JSON.stringify(valid), 'win32')).toEqual([
      { ...valid[0], label: 'Desk' },
    ]);
    expect(() =>
      parseAcpAgentConfig(JSON.stringify([{ ...valid[0], env: { TOKEN: 'hidden' } }]), 'win32'),
    ).toThrow(AcpConfigError);
    expect(() =>
      parseAcpAgentConfig(JSON.stringify([{ ...valid[0], args: ['run.bat'] }]), 'win32'),
    ).toThrow(AcpConfigError);
    expect(() =>
      parseAcpAgentConfig(
        JSON.stringify([{ ...valid[0], executable: 'C:\\Windows\\System32\\cmd.exe' }]),
        'win32',
      ),
    ).toThrow(AcpConfigError);
    expect(() =>
      parseAcpAgentConfig(JSON.stringify([{ ...valid[0], id: 'opencode' }]), 'win32'),
    ).toThrow(AcpConfigError);
    expect(() => parseAcpAgentConfig(JSON.stringify([valid[0], valid[0]]), 'win32')).toThrow(
      AcpConfigError,
    );
    expect(() =>
      resolveAgentsConfigPath(
        { PROMPT_WIZARD_AGENTS_FILE: 'agents.json' },
        'win32',
        'C:\\Users\\me',
      ),
    ).toThrow(AcpConfigError);
    expect(
      resolveAgentsConfigPath(
        { PROMPT_WIZARD_AGENTS_FILE: 'C:\\data\\agents.json' },
        'win32',
        'C:\\Users\\me',
      ),
    ).toBe('C:\\data\\agents.json');
    expect(
      resolveAgentsConfigPath(
        { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
        'win32',
        'C:\\Users\\me',
      ),
    ).toBe(path.win32.join('C:\\Users\\me\\AppData\\Local', 'Prompt Wizard', 'agents.json'));
    expect(resolveAgentsConfigPath({ PROMPT_WIZARD_DATA_DIR: 'C:\\isolated' }, 'win32')).toBe(
      'C:\\isolated\\agents.json',
    );
    expect(resolveAgentsConfigPath({}, 'linux', '/home/me')).toBe(
      '/home/me/.local/share/prompt-wizard/agents.json',
    );
    // The browser names the image by id; the route reads the bytes.
    const shipped = { ...request('opencode'), image: { catalogImageId: 'cat-1' } };
    expect(validateVisualRequest(shipped).providerId).toBe('opencode');
    expect(validateVisualRequest({ ...shipped, providerId: 'acp:desk' }).providerId).toBe(
      'acp:desk',
    );
    expect(() => validateVisualRequest({ ...shipped, providerId: 'antigravity' })).toThrow(
      /provider/,
    );
    expect(() => validateVisualRequest({ ...shipped, providerId: 'gemini' })).toThrow(/provider/);
    expect(() => validateVisualRequest({ ...shipped, providerId: 'acp:Bad' })).toThrow(/provider/);
  });

  it('initializes, sends the image block, denies tools, and drops invalid or cancelled output', async () => {
    const directory = await temporaryDirectory();
    const executable = await installVisualFixture(directory, 'opencode-acp', acpFixtureScript);
    const proofPath = path.join(directory, 'proof.json');
    const missingAgents = path.join(directory, 'missing-agents.json');
    const baseEnv = {
      PROMPT_WIZARD_AGENTS_FILE: missingAgents,
      VISUAL_FIXTURE_PROOF: proofPath,
      VISUAL_FIXTURE_REPORT: reportText(),
      GEMINI_API_KEY: SENTINEL,
      OPENCODE_API_KEY: SENTINEL,
    };
    const input = request('opencode');

    await withEnv({ ...baseEnv, VISUAL_FIXTURE_MODE: 'success' }, async () => {
      await expect(executeVisualAnalysis(input, { executable })).resolves.toEqual(
        validVisualAnalysisOutput,
      );
    });
    const proof = await readProof(proofPath);
    expect(proof.args).toEqual(['acp', '--pure']);
    expect(proof.seen.map((item) => item.method).filter(Boolean)).toEqual([
      'initialize',
      'session/new',
      'session/prompt',
    ]);
    expect(proof.seen[0]?.params).toMatchObject({
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    });
    const session = proof.seen.find((item) => item.method === 'session/new');
    expect(session?.params?.mcpServers).toEqual([]);
    expect(session?.params?.cwd).toBe(proof.cwd);
    expect(proof.cwd.endsWith(`${path.sep}workspace`)).toBe(true);
    const prompt =
      proof.seen.find((item) => item.method === 'session/prompt')?.params?.prompt ?? [];
    expect(prompt[0]?.text).toContain(input.systemInstruction);
    expect(prompt[0]?.text).toContain('visualAnalysis');
    expect(prompt[1]).toEqual({
      type: 'image',
      mimeType: 'image/png',
      data: Buffer.from(input.image!.base64, 'base64').toString('base64'),
    });
    const permission = JSON.parse(proof.env.permission ?? '{}') as Record<string, string>;
    expect(permission.bash).toBe('deny');
    expect(permission.read).toBe('deny');
    expect(permission['*']).toBe('deny');
    expect(proof.env.pure).toBe('1');
    expect(proof.env.plugins).toBe('1');
    expect(proof.env.project).toBe('1');
    expect(proof.env.gemini).toBeNull();
    expect(proof.env.opencodeKey).toBeNull();
    expect(proof.seen.some((item) => item.method === 'authenticate')).toBe(false);
    await expect(access(proof.cwd)).rejects.toBeDefined();

    await withEnv({ ...baseEnv, VISUAL_FIXTURE_MODE: 'no-image' }, async () => {
      await expect(executeVisualAnalysis(input, { executable })).rejects.toMatchObject({
        code: 'ACP_IMAGE_UNSUPPORTED',
      });
    });
    expect((await readProof(proofPath)).seen.map((item) => item.method)).toEqual(['initialize']);

    await withEnv({ ...baseEnv, VISUAL_FIXTURE_MODE: 'bad-protocol' }, async () => {
      await expect(executeVisualAnalysis(input, { executable })).rejects.toMatchObject({
        code: 'ACP_PROTOCOL_UNSUPPORTED',
      });
    });
    expect((await readProof(proofPath)).seen.map((item) => item.method)).toEqual(['initialize']);

    for (const mode of [
      'out-of-order',
      'duplicate-initialize',
      'duplicate-session',
      'duplicate-prompt',
    ]) {
      await withEnv({ ...baseEnv, VISUAL_FIXTURE_MODE: mode }, async () => {
        await expect(executeVisualAnalysis(input, { executable })).rejects.toMatchObject({
          code: 'CLIENT_PROTOCOL_INVALID',
        });
      });
    }

    await withEnv({ ...baseEnv, VISUAL_FIXTURE_MODE: 'auth' }, async () => {
      await expect(executeVisualAnalysis(input, { executable })).rejects.toMatchObject({
        code: 'CLIENT_AUTH_REQUIRED',
      });
    });
    expect((await readProof(proofPath)).seen.map((item) => item.method)).toEqual([
      'initialize',
      'session/new',
    ]);

    await withEnv({ ...baseEnv, VISUAL_FIXTURE_MODE: 'permission' }, async () => {
      await expect(executeVisualAnalysis(input, { executable })).rejects.toMatchObject({
        code: 'CLIENT_TOOL_ACTIVITY',
      });
    });
    await expect
      .poll(
        async () =>
          JSON.stringify((await readProof(proofPath)).seen).includes('"optionId":"reject"'),
        { timeout: 2_000 },
      )
      .toBe(true);

    await withEnv({ ...baseEnv, VISUAL_FIXTURE_MODE: 'tool' }, async () => {
      await expect(executeVisualAnalysis(input, { executable })).rejects.toMatchObject({
        code: 'CLIENT_TOOL_ACTIVITY',
      });
    });
    await withEnv({ ...baseEnv, VISUAL_FIXTURE_MODE: 'invalid' }, async () => {
      await expect(executeVisualAnalysis(input, { executable })).rejects.toMatchObject({
        code: 'CLIENT_REPORT_MISSING',
      });
    });
    await withEnv({ ...baseEnv, VISUAL_FIXTURE_MODE: 'ambiguous' }, async () => {
      await expect(executeVisualAnalysis(input, { executable })).rejects.toMatchObject({
        code: 'CLIENT_REPORT_MISSING',
      });
    });

    const ready = path.join(directory, 'ready');
    const controller = new AbortController();
    let settled = false;
    let workspace = '';
    const pending = withEnv(
      { ...baseEnv, VISUAL_FIXTURE_MODE: 'cancel', VISUAL_FIXTURE_READY: ready },
      async () => {
        await executeVisualAnalysis(input, { executable, signal: controller.signal });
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
    workspace = (await readProof(proofPath)).cwd;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'PROCESS_CANCELLED' });
    expect(settled).toBe(false);
    await expect
      .poll(
        async () =>
          (await readProof(proofPath)).seen.some((item) => item.method === 'session/cancel'),
        { timeout: 3_000 },
      )
      .toBe(true);
    await expect(access(workspace)).rejects.toBeDefined();
  }, 40_000);

  it('publishes configured ACP capabilities and reports invalid configuration', async () => {
    const directory = await temporaryDirectory();
    const executable = await installVisualFixture(directory, 'custom-acp', acpFixtureScript);
    const agentsPath = path.join(directory, 'agents.json');
    const quiet = {
      'claude-code': process.execPath,
      opencode: process.execPath,
    };
    await writeFile(
      agentsPath,
      JSON.stringify([{ id: 'acp:desk', label: 'Desk', executable, args: ['acp'] }]),
    );
    const detected = await withEnv(
      { PROMPT_WIZARD_AGENTS_FILE: agentsPath, VISUAL_FIXTURE_MODE: 'success' },
      async () => inspectVisualProviders({ executables: quiet }),
    );
    expect(detected.find((item) => item.id === 'acp:desk')).toMatchObject({
      label: 'Desk',
      transport: 'acp',
      availability: 'detected',
      automaticAnalysis: true,
      version: '1.2.3',
      doctor: { versionCommand: 'not-run', helpCommand: 'not-run' },
      protocol: 'v1',
      image: 'supported',
      authentication: 'not-checked',
      structuredReport: 'not-checked',
    });
    const customRequest = request('acp:desk');
    const proofPath = path.join(directory, 'custom-proof.json');
    await withEnv(
      {
        PROMPT_WIZARD_AGENTS_FILE: agentsPath,
        VISUAL_FIXTURE_MODE: 'success',
        VISUAL_FIXTURE_PROOF: proofPath,
        VISUAL_FIXTURE_REPORT: reportText(),
        GEMINI_API_KEY: SENTINEL,
      },
      async () => {
        await expect(
          executeVisualAnalysis(customRequest, { executable: 'C:\\never-run.exe' }),
        ).resolves.toEqual(validVisualAnalysisOutput);
      },
    );
    const proof = await readProof(proofPath);
    expect(proof.args).toEqual(['acp']);
    expect(proof.env.permission).toBeNull();
    expect(proof.env.gemini).toBeNull();

    const invalidPath = path.join(directory, 'invalid-agents.json');
    await writeFile(invalidPath, '[{"id":"acp:desk","env":{"TOKEN":"hidden"}}]');
    await expect(
      withEnv({ PROMPT_WIZARD_AGENTS_FILE: invalidPath }, async () =>
        inspectVisualProviders({ executables: quiet }),
      ),
    ).rejects.toBeInstanceOf(AcpConfigError);
    await expect(
      loadAcpAgents({ PROMPT_WIZARD_AGENTS_FILE: path.join(directory, 'absent.json') }),
    ).resolves.toEqual([]);
    expect(() =>
      resolveAgentsConfigPath({ PROMPT_WIZARD_AGENTS_FILE: 'relative.json' }, 'win32', directory),
    ).toThrow(AcpConfigError);
  }, 40_000);
});
