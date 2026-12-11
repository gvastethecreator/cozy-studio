import { beforeEach, expect, it, vi } from 'vitest';
import type { VisualAnalysisRequest } from '../../domain/analysis/contracts';
import { createClaudeImageInput, executeClaudeAnalysis, inspectClaudeSession } from './claudeCode';
import { runIsolatedVisualProcess, VisualProcessError } from './processRunner';

vi.mock('node:fs/promises', () => ({ writeFile: vi.fn(async () => undefined) }));
vi.mock('./processRunner', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./processRunner')>()),
  runIsolatedVisualProcess: vi.fn(),
}));

const run = vi.mocked(runIsolatedVisualProcess);
const request: VisualAnalysisRequest = {
  schemaVersion: 3,
  providerId: 'claude-code',
  scope: 'full',
  options: { generateTechnicalReport: true, generateGeneralPrompts: true },
  image: { mimeType: 'image/png', base64: 'YWJj' },
  systemInstruction: 'Describe the image.',
  outputSchema: { type: 'object' },
};
const signedIn = {
  stdout: JSON.stringify({
    loggedIn: true,
    authMethod: 'claude.ai',
    apiProvider: 'firstParty',
    email: 'fixture@example.invalid',
    configDirectory: 'private fixture path',
  }),
  exitCode: 0,
};

beforeEach(() => run.mockReset());

it('returns only the native authentication status and bounds the credential-free command', async () => {
  run.mockResolvedValueOnce(signedIn);

  await expect(inspectClaudeSession({ executable: 'fixture.exe' })).resolves.toEqual({
    authentication: 'succeeded',
    authMode: 'claude.ai',
  });
  expect(run.mock.calls[0]?.[0]).toMatchObject({
    executable: 'fixture.exe',
    timeoutMs: 7000,
    maxOutputBytes: 16 * 1024,
    acceptedExitCodes: [1],
    invocation: { args: ['auth', 'status'], stripInheritedCredentials: true },
  });
});

it.each([
  ['{"loggedIn":false,"authMethod":"none"}', 1, 'CLIENT_AUTH_REQUIRED'],
  [
    '{"loggedIn":true,"authMethod":"api_key","apiProvider":"firstParty"}',
    0,
    'CLIENT_AUTH_REQUIRED',
  ],
  [
    '{"loggedIn":true,"authMethod":"claude.ai","apiProvider":"bedrock"}',
    0,
    'CLIENT_AUTH_UNVERIFIED',
  ],
  ['{"loggedIn":true,"authMethod":"claude.ai"}', 0, 'CLIENT_AUTH_UNVERIFIED'],
  ['{"loggedIn":false,"loggedIn":true,"authMethod":"claude.ai"}', 1, 'CLIENT_AUTH_UNVERIFIED'],
])(
  'does not start the analysis for an unusable authentication report',
  async (stdout, exitCode, code) => {
    run.mockResolvedValueOnce({ stdout, exitCode });

    await expect(executeClaudeAnalysis(request, { timeoutMs: 1000 })).rejects.toMatchObject({
      code,
      retryable: false,
    });
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[0].invocation).not.toHaveProperty('stdin');
  },
);

it('uses the same executable and native login environment for preflight and image delivery', async () => {
  run.mockResolvedValueOnce(signedIn);
  run.mockRejectedValueOnce(new VisualProcessError('PROCESS_FAILED'));
  const signal = new AbortController().signal;

  await expect(
    executeClaudeAnalysis(
      { ...request, model: 'sonnet', effort: 'low' },
      { executable: 'fixture.exe', signal, timeoutMs: 480_000 },
    ),
  ).rejects.toMatchObject({ code: 'PROCESS_FAILED' });

  const [auth, analysis] = run.mock.calls.map(([options]) => options);
  expect(auth.executable).toBe(analysis.executable);
  expect(auth.signal).toBe(analysis.signal);
  if (typeof auth.invocation === 'function' || typeof analysis.invocation !== 'function') {
    throw new Error('Unexpected fixture invocation');
  }
  const invocation = await analysis.invocation({
    directory: 'fixture',
    workingDirectory: 'fixture',
  });
  expect(invocation.env).toBe(auth.invocation.env);
  // With this variable Claude Code reports a claude.ai subscription as signed out.
  expect(invocation.env).not.toHaveProperty('CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST');
  expect(analysis.timeoutMs).toBe(480_000);
  expect(invocation.args.join(' ')).toContain('--model sonnet --effort low');
  expect(invocation.stripInheritedCredentials).toBe(true);
  expect(invocation.omitInheritedEnv).toBe(auth.invocation.omitInheritedEnv);
  expect(invocation.omitInheritedEnv?.('ANTHROPIC_BASE_URL')).toBe(true);
  expect(invocation.omitInheritedEnv?.('claude_code_use_bedrock')).toBe(true);
  expect(invocation.omitInheritedEnv?.('CLAUDE_CONFIG_DIR')).toBe(false);
  expect(invocation.stdin).toContain(request.image!.base64);
  expect(analysis.acceptedExitCodes).toBeUndefined();
});

it('sends the result and then the reference of a comparison', () => {
  const input = createClaudeImageInput({
    ...request,
    scope: 'comparison',
    referenceImage: { mimeType: 'image/webp', base64: 'ZGVm' },
  });
  const content = JSON.parse(input).message.content;
  expect(content.map((block: { type: string }) => block.type)).toEqual(['text', 'image', 'image']);
  expect(content[1].source.data).toBe('YWJj');
  expect(content[2].source).toMatchObject({ media_type: 'image/webp', data: 'ZGVm' });
  // A comparison without its reference, or a reference outside a comparison, is refused.
  expect(() => createClaudeImageInput({ ...request, scope: 'comparison' })).toThrow();
  expect(() => createClaudeImageInput({ ...request, referenceImage: request.image })).toThrow();
});
