import { request as requestHttp } from 'node:http';
import type { VisualAnalysisRequest } from '../../domain/analysis/contracts';
import {
  OLLAMA_MINIMUM_PRIVATE_VERSION,
  OLLAMA_MODEL_NAME,
  type VisualProviderDescriptor,
} from '../../domain/analysis/providers';
import { parseStrictJson } from '../strictJson';
import { VisualProviderError } from './claudeCode';
import { assertLocalImageRequest, visualStructuredPrompt } from './localImage';
import {
  runIsolatedVisualProcess,
  VISUAL_PROCESS_OUTPUT_LIMIT,
  VisualProcessError,
} from './processRunner';

/** Loopback only. A remote OLLAMA_HOST would send the image off this machine. */
export const OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
const MAX_PROBED_MODELS = 20;
/** Context window for an analysis turn (above 16 384). */
export const OLLAMA_CONTEXT_TOKENS = 32_768;

interface OllamaOptions {
  signal?: AbortSignal;
  baseUrl?: string;
}

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const versionAtLeast = (value: string, minimum: string): boolean => {
  const actual = value.split(/[.-]/).slice(0, 3).map(Number);
  const expected = minimum.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (actual[index] !== expected[index]) return actual[index] > expected[index];
  }
  return true;
};

class OllamaHttpError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(detail);
  }
}

function localOllamaOrigin(value: string): string {
  try {
    const url = new URL(value);
    if (
      url.protocol === 'http:' &&
      (url.hostname === '127.0.0.1' || url.hostname === '[::1]') &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash
    )
      return url.origin;
  } catch {
    /* An invalid URL cannot name the local Ollama server. */
  }
  throw new VisualProviderError('LOCAL_SERVICE_UNAVAILABLE');
}

const ollamaJson = async (
  path: string,
  {
    signal,
    baseUrl = OLLAMA_BASE_URL,
    body,
    timeoutMs,
    maxBytes = 1024 * 1024,
  }: OllamaOptions & { body?: unknown; timeoutMs: number; maxBytes?: number },
): Promise<unknown> => {
  const origin = localOllamaOrigin(baseUrl);
  const timeout = AbortSignal.timeout(timeoutMs);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const payload = body === undefined ? undefined : JSON.stringify(body);
  let response: { status: number; text: string };
  try {
    response = await new Promise((resolve, reject) => {
      // A direct connection ignores process proxy configuration and does not follow redirects.
      const request = requestHttp(
        `${origin}${path}`,
        {
          agent: false,
          method: payload === undefined ? 'GET' : 'POST',
          headers:
            payload === undefined
              ? undefined
              : {
                  'Content-Type': 'application/json',
                  'Content-Length': Buffer.byteLength(payload),
                },
          signal: requestSignal,
        },
        (incoming) => {
          const chunks: Buffer[] = [];
          let size = 0;
          incoming.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > maxBytes) {
              incoming.destroy(new VisualProviderError('CLIENT_PROTOCOL_INVALID'));
              return;
            }
            chunks.push(chunk);
          });
          incoming.once('error', reject);
          incoming.once('end', () =>
            resolve({
              status: incoming.statusCode ?? 0,
              text: Buffer.concat(chunks).toString('utf8'),
            }),
          );
        },
      );
      request.once('error', reject);
      request.end(payload);
    });
  } catch (error) {
    if (signal?.aborted || error instanceof VisualProviderError) throw error;
    if (timeout.aborted) throw new VisualProcessError('PROCESS_TIMEOUT');
    throw new VisualProviderError('LOCAL_SERVICE_UNAVAILABLE');
  }
  const { status, text } = response;
  if (status < 200 || status >= 300) {
    let detail = '';
    try {
      const parsed = JSON.parse(text) as unknown;
      if (record(parsed) && typeof parsed.error === 'string') detail = parsed.error;
    } catch {
      /* Non-JSON error bodies carry no usable detail. */
    }
    throw new OllamaHttpError(status, detail.slice(0, 500));
  }
  try {
    return parseStrictJson(text);
  } catch {
    throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
  }
};

const cloudModelName = /(?:^|[:-])cloud(?=$|[:/])/i;
const remoteMetadata = (model: Record<string, unknown>) =>
  'remote_model' in model || 'remote_host' in model;

async function readOllamaVersion(options: OllamaOptions) {
  const body = await ollamaJson('/api/version', { ...options, timeoutMs: 3_000 });
  return record(body) &&
    typeof body.version === 'string' &&
    /^\d{1,4}\.\d{1,4}\.\d{1,6}(?:-[A-Za-z0-9.-]{1,40})?$/.test(body.version)
    ? body.version
    : undefined;
}

async function readInstalledModels(options: OllamaOptions) {
  const tags = await ollamaJson('/api/tags', { ...options, timeoutMs: 5_000 });
  if (!record(tags) || !Array.isArray(tags.models))
    throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');

  const models = new Map<string, string | null>();
  for (const model of tags.models) {
    if (!record(model) || typeof model.name !== 'string') continue;
    const { name } = model;
    const digest =
      typeof model.digest === 'string'
        ? /^(?:sha256[:-])?([a-f0-9]{64})$/i.exec(model.digest)?.[1]?.toLowerCase()
        : undefined;
    models.set(
      name,
      !models.has(name) &&
        OLLAMA_MODEL_NAME.test(name) &&
        !cloudModelName.test(name) &&
        (model.model === undefined || model.model === name) &&
        !remoteMetadata(model)
        ? (digest ?? null)
        : null,
    );
  }
  return models;
}

// Ollama v0.40.19 resolves sha256 manifest blobs in both Show and Chat. The explicit
// local source also prevents Ollama from proxying a stored remote manifest.
const localModelReference = (digest: string) => `sha256-${digest}:local`;

async function hasPrivateVisionModel(digest: string, options: OllamaOptions) {
  const show = await ollamaJson('/api/show', {
    ...options,
    body: { model: localModelReference(digest) },
    timeoutMs: 5_000,
    maxBytes: 4 * 1024 * 1024,
  });
  return (
    record(show) &&
    !remoteMetadata(show) &&
    Array.isArray(show.capabilities) &&
    show.capabilities.includes('vision')
  );
}

/**
 * Read-only probe: version, installed tags and per-model capabilities. Never pulls a model
 * and never runs inference. `executable` only distinguishes "not installed" from "not running".
 */
export const inspectOllama = async (
  descriptor: VisualProviderDescriptor,
  options: OllamaOptions & { executable?: string } = {},
): Promise<VisualProviderDescriptor> => {
  const base: VisualProviderDescriptor = {
    ...descriptor,
    automaticAnalysis: false,
    authentication: 'not-checked',
    structuredReport: 'not-checked',
    structuredOutput: 'native-schema',
    doctor: { versionCommand: 'not-run', helpCommand: 'not-run', advertisedFlags: [] },
  };
  let version: string | undefined;
  try {
    version = await readOllamaVersion(options);
  } catch (error) {
    if (options.signal?.aborted) throw error;
    try {
      await runIsolatedVisualProcess({
        executable: options.executable ?? (process.platform === 'win32' ? 'ollama.exe' : 'ollama'),
        invocation: { args: ['--version'] },
        signal: options.signal,
        timeoutMs: 8_000,
        maxOutputBytes: 64 * 1024,
      });
      return {
        ...base,
        availability: 'detected',
        protocol: 'error',
        doctor: { ...base.doctor!, versionCommand: 'passed' },
      };
    } catch (probeError) {
      if (options.signal?.aborted) throw probeError;
      const errorCode =
        probeError instanceof VisualProcessError ? probeError.code : 'PROCESS_START_FAILED';
      return {
        ...base,
        availability: 'not-detected',
        protocol: 'error',
        doctor: { ...base.doctor!, versionCommand: 'failed', errorCode },
      };
    }
  }
  if (!version || !versionAtLeast(version, OLLAMA_MINIMUM_PRIVATE_VERSION)) {
    return {
      ...base,
      availability: 'detected',
      protocol: 'unsupported',
      ...(version ? { version } : {}),
    };
  }
  const installedModels = await readInstalledModels(options);
  const candidates = Array.from(installedModels)
    .flatMap(([name, digest]) => (digest ? [{ name, digest }] : []))
    .slice(0, MAX_PROBED_MODELS);
  const shown = await Promise.all(
    candidates.map(({ digest }) =>
      hasPrivateVisionModel(digest, options).catch((error: unknown) => {
        if (options.signal?.aborted) throw error;
        return false;
      }),
    ),
  );
  const models = candidates.filter((_, index) => shown[index]).map(({ name }) => name);
  return {
    ...base,
    availability: 'detected',
    protocol: 'v1',
    version,
    models,
    automaticAnalysis: models.length > 0,
    image: models.length ? 'supported' : 'unsupported',
    text: 'supported',
    structuredReport: models.length ? 'supported' : 'not-checked',
  };
};

/** One non-streaming chat turn. The schema constrains decoding; the prompt repeats it for smaller models. */
export const buildOllamaChatRequest = (request: VisualAnalysisRequest) => {
  assertLocalImageRequest(request, 'ollama');
  if (typeof request.model !== 'string' || !OLLAMA_MODEL_NAME.test(request.model))
    throw new VisualProviderError('INVALID_REQUEST');
  return {
    model: request.model,
    stream: false,
    format: request.outputSchema,
    // Qwen reasons by default; the schema-bound report needs no reasoning pass.
    ...(/qwen/i.test(request.model) ? { think: false } : {}),
    // The instruction, the schema and an image overflow 16 384 tokens.
    options: { temperature: 0.2, num_ctx: OLLAMA_CONTEXT_TOKENS },
    messages: [
      {
        role: 'user',
        content: visualStructuredPrompt(
          request.systemInstruction,
          request.outputSchema,
          request.image !== undefined,
        ),
        images: [
          ...(request.image ? [request.image.base64] : []),
          ...(request.referenceImage ? [request.referenceImage.base64] : []),
        ],
      },
    ],
  };
};

/** Strict JSON first; then strip a Markdown fence or prose around a single object. The domain validator runs after this. */
export const parseReportText = (content: string): unknown => {
  try {
    return parseStrictJson(content);
  } catch {
    /* Repair below. */
  }
  const unfenced = content.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  const start = unfenced.indexOf('{');
  const end = unfenced.lastIndexOf('}');
  if (start < 0 || end <= start) throw new VisualProviderError('CLIENT_REPORT_MISSING');
  try {
    return parseStrictJson(unfenced.slice(start, end + 1));
  } catch {
    throw new VisualProviderError('CLIENT_REPORT_MISSING');
  }
};

/** Returns untrusted report data. The HTTP/domain boundary must validate it. */
export const parseOllamaChatResponse = (body: unknown): Record<string, unknown> => {
  if (!record(body) || !record(body.message) || typeof body.message.content !== 'string') {
    throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
  }
  if (body.done !== true || body.done_reason === 'length')
    throw new VisualProviderError('CLIENT_REPORT_MISSING');
  if (Array.isArray(body.message.tool_calls) && body.message.tool_calls.length)
    throw new VisualProviderError('CLIENT_TOOL_ACTIVITY');
  const report = parseReportText(body.message.content);
  if (!record(report)) throw new VisualProviderError('CLIENT_REPORT_MISSING');
  return report;
};

export const executeOllamaAnalysis = async (
  request: VisualAnalysisRequest,
  { timeoutMs, ...options }: OllamaOptions & { timeoutMs: number },
): Promise<unknown> => {
  const body = buildOllamaChatRequest(request);
  if (cloudModelName.test(body.model)) throw new VisualProviderError('LOCAL_MODEL_MISSING');
  try {
    const version = await readOllamaVersion(options);
    if (!version || !versionAtLeast(version, OLLAMA_MINIMUM_PRIVATE_VERSION))
      throw new VisualProviderError('LOCAL_MODEL_MISSING');

    const digest = (await readInstalledModels(options)).get(body.model);
    if (!digest || !(await hasPrivateVisionModel(digest, options)))
      throw new VisualProviderError('LOCAL_MODEL_MISSING');
    if ((await readInstalledModels(options)).get(body.model) !== digest)
      throw new VisualProviderError('LOCAL_MODEL_MISSING');

    return parseOllamaChatResponse(
      await ollamaJson('/api/chat', {
        ...options,
        body: { ...body, model: localModelReference(digest) },
        timeoutMs,
        maxBytes: VISUAL_PROCESS_OUTPUT_LIMIT,
      }),
    );
  } catch (error) {
    if (!(error instanceof OllamaHttpError)) throw error;
    if (error.status === 404 || /not found|does not support/i.test(error.detail))
      throw new VisualProviderError('LOCAL_MODEL_MISSING');
    if (/image/i.test(error.detail)) throw new VisualProviderError('CLIENT_IMAGE_REJECTED');
    throw new VisualProviderError('CLIENT_ANALYSIS_FAILED');
  }
};
