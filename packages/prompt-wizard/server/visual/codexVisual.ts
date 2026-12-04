import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseStrictJson } from '../companion/strictJson';
import type { VisualAnalysisRequest } from '../../domain/analysis/contracts';
import { VisualProviderError } from './claudeCode';
import { assertLocalImageRequest, visualPromptText } from './localImage';
import {
  runIsolatedVisualProcess,
  type VisualProcessInvocation,
  type VisualProcessPaths,
} from './processRunner';

const require = createRequire(import.meta.url);
const CODEX_RUNTIME_VERSION = '0.147.0';

const nativeTargetByPlatform: Readonly<Record<string, string>> = {
  'win32:x64': 'x86_64-pc-windows-msvc',
  'win32:arm64': 'aarch64-pc-windows-msvc',
  'linux:x64': 'x86_64-unknown-linux-musl',
  'linux:arm64': 'aarch64-unknown-linux-musl',
  'darwin:x64': 'x86_64-apple-darwin',
  'darwin:arm64': 'aarch64-apple-darwin',
};

const nativePackageByTarget: Readonly<Record<string, string>> = {
  'x86_64-pc-windows-msvc': '@openai/codex-win32-x64',
  'aarch64-pc-windows-msvc': '@openai/codex-win32-arm64',
  'x86_64-unknown-linux-musl': '@openai/codex-linux-x64',
  'aarch64-unknown-linux-musl': '@openai/codex-linux-arm64',
  'x86_64-apple-darwin': '@openai/codex-darwin-x64',
  'aarch64-apple-darwin': '@openai/codex-darwin-arm64',
};

/** Native binary from the pinned package, never the global CLI. */
export const resolvePinnedCodexExecutable = (): string => {
  const target = nativeTargetByPlatform[`${process.platform}:${process.arch}`];
  const packageName = target ? nativePackageByTarget[target] : undefined;
  if (!target || !packageName) throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
  const codexPackagePath = require.resolve('@openai/codex/package.json');
  const codexRequire = createRequire(codexPackagePath);
  const nativePackagePath = codexRequire.resolve(`${packageName}/package.json`);
  const filename = process.platform === 'win32' ? 'codex.exe' : 'codex';
  return path.join(path.dirname(nativePackagePath), 'vendor', target, 'bin', filename);
};

export const codexVisualHelpConforms = (version: string | undefined, help: string): boolean =>
  version === CODEX_RUNTIME_VERSION &&
  [
    '--image',
    '--output-schema',
    '--sandbox',
    '--json',
    '--ephemeral',
    '--ignore-user-config',
  ].every((flag) => help.includes(flag));

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const ALLOWED_ITEMS = new Set(['agent_message', 'reasoning']);

/** Incremental rejection. The report is the last agent message, never a tool payload. */
export class CodexAnalysisStream {
  failure?: VisualProviderError;
  private result?: unknown;
  private sawTurn = false;

  accept(line: string) {
    try {
      this.acceptRecord(parseStrictJson(line));
    } catch (error) {
      this.failure =
        error instanceof VisualProviderError
          ? error
          : new VisualProviderError('CLIENT_PROTOCOL_INVALID');
      throw this.failure;
    }
  }

  private acceptRecord(event: unknown) {
    if (!record(event) || typeof event.type !== 'string')
      throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
    if (/tool|hook|mcp|command_execution|file_change|web_search/i.test(event.type)) {
      throw new VisualProviderError('CLIENT_TOOL_ACTIVITY');
    }
    if (event.type === 'thread.started' || event.type === 'turn.started') {
      this.sawTurn = true;
      return;
    }
    if (event.type === 'error' || event.type === 'turn.failed') {
      const diagnostic = JSON.stringify(event);
      if (
        /authentication|not logged in|login required|unauthorized|api key|401/i.test(diagnostic)
      ) {
        throw new VisualProviderError('CLIENT_AUTH_REQUIRED');
      }
      if (/rate.?limit|usage.?limit|quota|429/i.test(diagnostic))
        throw new VisualProviderError('CLIENT_RATE_LIMITED');
      throw new VisualProviderError('CLIENT_ANALYSIS_FAILED');
    }
    if (
      event.type === 'item.started' ||
      event.type === 'item.completed' ||
      event.type === 'item.updated'
    ) {
      if (!record(event.item) || typeof event.item.type !== 'string')
        throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
      if (event.item.type === 'error') {
        const message = typeof event.item.message === 'string' ? event.item.message : '';
        // The pinned CLI reports this when the skill list is too long. The turn continues.
        if (/exceeded skills context budget/i.test(message)) return;
        if (/authentication|not logged in|login required|unauthorized|api key|401/i.test(message)) {
          throw new VisualProviderError('CLIENT_AUTH_REQUIRED');
        }
        if (/rate.?limit|usage.?limit|quota|429/i.test(message))
          throw new VisualProviderError('CLIENT_RATE_LIMITED');
        throw new VisualProviderError('CLIENT_ANALYSIS_FAILED');
      }
      if (!ALLOWED_ITEMS.has(event.item.type))
        throw new VisualProviderError('CLIENT_TOOL_ACTIVITY');
      if (event.item.type === 'agent_message' && event.type === 'item.completed') {
        if (typeof event.item.text !== 'string' || !event.item.text.trim())
          throw new VisualProviderError('CLIENT_REPORT_MISSING');
        try {
          this.result = parseStrictJson(event.item.text);
        } catch {
          throw new VisualProviderError('CLIENT_REPORT_MISSING');
        }
        if (!record(this.result)) throw new VisualProviderError('CLIENT_REPORT_MISSING');
      }
      return;
    }
    if (event.type === 'turn.completed') return;
    throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
  }

  finish(): unknown {
    if (this.failure) throw this.failure;
    if (!this.sawTurn || !this.result) throw new VisualProviderError('CLIENT_REPORT_MISSING');
    return this.result;
  }
}

export const parseCodexAnalysisOutput = (stdout: string): unknown => {
  const stream = new CodexAnalysisStream();
  for (const line of stdout.split(/\r?\n/)) if (line.trim()) stream.accept(line);
  return stream.finish();
};

/** Codex response_format requires every property key to be listed in required. */
const strictSchemaForCodex = (value: unknown): unknown => {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(strictSchemaForCodex);
  const schema = { ...(value as Record<string, unknown>) };
  if (
    schema.properties &&
    typeof schema.properties === 'object' &&
    !Array.isArray(schema.properties)
  ) {
    const properties = Object.fromEntries(
      Object.entries(schema.properties as Record<string, unknown>).map(([key, child]) => [
        key,
        strictSchemaForCodex(child),
      ]),
    );
    schema.properties = properties;
    schema.required = Object.keys(properties);
  }
  if (schema.items) schema.items = strictSchemaForCodex(schema.items);
  if (Array.isArray(schema.anyOf)) schema.anyOf = schema.anyOf.map(strictSchemaForCodex);
  return schema;
};

/** Image bytes stay in the private job directory. The review profile is not loaded. */
export const prepareCodexInvocation = async (
  request: VisualAnalysisRequest,
  paths: VisualProcessPaths,
): Promise<VisualProcessInvocation> => {
  const image = assertLocalImageRequest(request, 'codex');
  const imagePath = path.join(paths.workingDirectory, `input.${image.extension}`);
  const schemaPath = path.join(paths.workingDirectory, 'output.schema.json');
  await writeFile(imagePath, image.bytes, { mode: 0o600, flag: 'wx' });
  await writeFile(schemaPath, JSON.stringify(strictSchemaForCodex(request.outputSchema)), {
    mode: 0o600,
    flag: 'wx',
  });
  return {
    args: [
      'exec',
      '--ephemeral',
      '--ignore-user-config',
      '--ignore-rules',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--color',
      'never',
      '--json',
      '--image',
      imagePath,
      '--output-schema',
      schemaPath,
      '-',
    ],
    stdin: visualPromptText(request.systemInstruction),
  };
};

export const executeCodexAnalysis = async (
  request: VisualAnalysisRequest,
  options: { signal?: AbortSignal; executable?: string } = {},
): Promise<unknown> => {
  assertLocalImageRequest(request, 'codex');
  const stream = new CodexAnalysisStream();
  try {
    await runIsolatedVisualProcess({
      executable: options.executable ?? resolvePinnedCodexExecutable(),
      signal: options.signal,
      invocation: (paths) => prepareCodexInvocation(request, paths),
      onStdoutLine: (line) => stream.accept(line),
    });
  } catch (error) {
    if (stream.failure) throw stream.failure;
    throw error;
  }
  return stream.finish();
};
