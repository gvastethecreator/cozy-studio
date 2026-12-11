// Client for the engine the local model manager runs (plan 6.2): `llama-server`, which speaks the
// OpenAI chat API on loopback. It is the `local-model` provider. It never starts the process:
// `ensureEngine()` of the manager does, and the handle says where and with which key to call.
import { request as requestHttp } from 'node:http';
import type { AnalysisPhaseListener, VisualAnalysisRequest } from '../../domain/analysis/contracts';
import { LOCAL_MODEL_MAX_OUTPUT_TOKENS } from '../../domain/analysis/limits';
import type { LocalModelState, VisualProviderDescriptor } from '../../domain/analysis/providers';
import type { LocalEngineHandle, LocalEngineStatus, LocalModelManager } from '../localModels';
import { LocalEngineError } from '../localModels';
import { parseStrictJson } from '../strictJson';
import { VisualProviderError } from './claudeCode';
import { assertLocalImageRequest, visualStructuredPrompt } from './localImage';
import { parseReportText } from './ollamaVisual';
import { VISUAL_PROCESS_OUTPUT_LIMIT, VisualProcessError } from './processRunner';

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Same sampling as the 4.5 measurements: the schema constrains decoding, so this stays low. */
const TEMPERATURE = 0.2;
/** How long to wait for the manager to notice a dead process before calling the failure a plain error. */
const CRASH_WAIT_MS = 2_000;

/** Loopback only: the handle comes from the manager, but the image must never leave this machine. */
function loopbackOrigin(value: string): string {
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
    /* An invalid URL cannot name the local engine. */
  }
  throw new LocalEngineError('start_failed');
}

const dataUrl = (image: { mimeType: string; base64: string }) =>
  `data:${image.mimeType};base64,${image.base64}`;

/**
 * One non-streaming chat turn. The images go before the text (a text-first prompt lost pieces in the
 * 4.5 measurements), the grammar is the output schema, and Qwen's reasoning pass is off: the
 * schema-bound report needs none.
 */
export const buildLocalModelChatRequest = (request: VisualAnalysisRequest, modelId: string) => {
  assertLocalImageRequest(request, 'local-model');
  return {
    model: modelId,
    stream: false,
    temperature: TEMPERATURE,
    max_tokens: LOCAL_MODEL_MAX_OUTPUT_TOKENS,
    chat_template_kwargs: { enable_thinking: false },
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'report', strict: true, schema: request.outputSchema },
    },
    messages: [
      {
        role: 'user',
        content: [
          ...(request.image
            ? [{ type: 'image_url', image_url: { url: dataUrl(request.image) } }]
            : []),
          ...(request.referenceImage
            ? [{ type: 'image_url', image_url: { url: dataUrl(request.referenceImage) } }]
            : []),
          {
            type: 'text',
            text: visualStructuredPrompt(
              request.systemInstruction,
              request.outputSchema,
              request.image !== undefined,
            ),
          },
        ],
      },
    ],
  };
};

/** Returns untrusted report data. The route's domain validation runs after this. */
export const parseLocalModelChatResponse = (body: unknown): Record<string, unknown> => {
  const choice = record(body) && Array.isArray(body.choices) ? body.choices[0] : undefined;
  if (!record(choice) || !record(choice.message) || typeof choice.message.content !== 'string')
    throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
  // `length` means the output cap cut the report; a cut report is never repaired.
  if (choice.finish_reason === 'length') throw new VisualProviderError('CLIENT_REPORT_MISSING');
  if (Array.isArray(choice.message.tool_calls) && choice.message.tool_calls.length)
    throw new VisualProviderError('CLIENT_TOOL_ACTIVITY');
  const report = parseReportText(choice.message.content);
  if (!record(report)) throw new VisualProviderError('CLIENT_REPORT_MISSING');
  return report;
};

class EngineHttpError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(detail);
  }
}

class EngineUnreachable extends Error {}

/** A direct loopback call: no proxy, no redirects, and the key only in the header. */
const postChat = (
  origin: string,
  apiKey: string,
  body: unknown,
  signal: AbortSignal,
): Promise<unknown> =>
  new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const request = requestHttp(
      `${origin}/v1/chat/completions`,
      {
        agent: false,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          Authorization: `Bearer ${apiKey}`,
        },
        signal,
      },
      (incoming) => {
        const chunks: Buffer[] = [];
        let size = 0;
        incoming.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > VISUAL_PROCESS_OUTPUT_LIMIT) {
            incoming.destroy(new VisualProviderError('CLIENT_PROTOCOL_INVALID'));
            return;
          }
          chunks.push(chunk);
        });
        incoming.once('error', reject);
        incoming.once('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const status = incoming.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            let detail = '';
            try {
              const parsed = JSON.parse(text) as unknown;
              if (
                record(parsed) &&
                record(parsed.error) &&
                typeof parsed.error.message === 'string'
              )
                detail = parsed.error.message;
            } catch {
              /* Non-JSON error bodies carry no usable detail. */
            }
            reject(new EngineHttpError(status, detail.slice(0, 500)));
            return;
          }
          try {
            resolve(parseStrictJson(text));
          } catch {
            reject(new VisualProviderError('CLIENT_PROTOCOL_INVALID'));
          }
        });
      },
    );
    request.once('error', (error) =>
      reject(error instanceof VisualProviderError ? error : new EngineUnreachable()),
    );
    request.end(payload);
  });

/** The process fell mid-request: the manager marks it `failed` a moment after the socket breaks. */
async function engineCrashed(manager: LocalModelManager, signal?: AbortSignal): Promise<boolean> {
  const until = Date.now() + CRASH_WAIT_MS;
  for (;;) {
    if (manager.engineStatus().state === 'failed') return true;
    if (signal?.aborted || Date.now() >= until) return false;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export interface LocalModelAnalysisOptions {
  signal?: AbortSignal;
  timeoutMs: number;
  localModels?: LocalModelManager;
  /** `writing` once the engine is ready and the report is being generated. */
  onPhase?: AnalysisPhaseListener;
}

/** Runs one analysis on the local engine. Returns untrusted report data. */
export const executeLocalModelAnalysis = async (
  request: VisualAnalysisRequest,
  { signal, timeoutMs, localModels, onPhase }: LocalModelAnalysisOptions,
): Promise<unknown> => {
  // Validate before the engine loads: a bad request must not cost a model load.
  assertLocalImageRequest(request, 'local-model');
  if (!localModels) throw new LocalEngineError('engine_missing');
  const timeout = AbortSignal.timeout(timeoutMs);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  // The deadline covers the GPU wait and the load as well as the generation. The wait and the
  // load reach the screen as `starting` progress; the phases stay the same.
  const engine: LocalEngineHandle = await localModels
    .ensureEngine({
      signal: requestSignal,
      ...(request.withoutWaiting ? { withoutWaiting: true } : {}),
      onState: (status) => {
        const progress =
          status.state === 'loading'
            ? 'loading'
            : status.state === 'waiting_gpu'
              ? status.waitReason === 'comfy'
                ? 'waiting_comfy'
                : 'waiting_gpu'
              : undefined;
        if (progress) onPhase?.('starting', { engine: progress });
      },
    })
    .catch((error: unknown) => {
      // The manager reports both an aborted GPU wait and load as cancelled.
      // Distinguish our deadline from a cancellation by the caller.
      if (!signal?.aborted && timeout.aborted) throw new VisualProcessError('PROCESS_TIMEOUT');
      throw error;
    });
  try {
    const body = buildLocalModelChatRequest(request, engine.modelId);
    onPhase?.('writing', { model: engine.modelId });
    try {
      return parseLocalModelChatResponse(
        await postChat(loopbackOrigin(engine.baseUrl), engine.apiKey, body, requestSignal),
      );
    } catch (error) {
      if (signal?.aborted || error instanceof VisualProviderError) throw error;
      if (timeout.aborted) throw new VisualProcessError('PROCESS_TIMEOUT');
      if (error instanceof EngineUnreachable) {
        if (await engineCrashed(localModels, requestSignal)) throw new LocalEngineError('crashed');
        throw new VisualProviderError('CLIENT_ANALYSIS_FAILED');
      }
      if (!(error instanceof EngineHttpError)) throw error;
      if (error.status === 400 && /image|mmproj|multimodal/i.test(error.detail))
        throw new VisualProviderError('CLIENT_IMAGE_REJECTED');
      if (error.status === 401 || error.status === 403)
        throw new VisualProviderError('CLIENT_PROTOCOL_INVALID');
      throw new VisualProviderError('CLIENT_ANALYSIS_FAILED');
    }
  } finally {
    engine.done();
  }
};

/** `unavailable`, `no_engine` and `no_model` need the manager's screen; everything else starts on demand. */
const LOCAL_STATE: Record<LocalEngineStatus['state'], LocalModelState> = {
  unavailable: 'unsupported',
  no_engine: 'missing',
  no_model: 'missing',
  stopped: 'ready',
  sleeping: 'ready',
  waiting_gpu: 'loading',
  loading: 'loading',
  ready: 'in-use',
  failed: 'failed',
};

/**
 * Read-only: asks the manager, which reads files and its own process table. It never starts the
 * engine, downloads or runs inference.
 */
export const inspectLocalModel = (
  descriptor: VisualProviderDescriptor,
  localModels?: LocalModelManager,
): VisualProviderDescriptor => {
  const base = {
    ...descriptor,
    authentication: 'not-checked' as const,
    structuredOutput: 'native-schema' as const,
    doctor: {
      versionCommand: 'not-run' as const,
      helpCommand: 'not-run' as const,
      advertisedFlags: [],
    },
  };
  if (!localModels)
    return {
      ...base,
      availability: 'not-detected',
      automaticAnalysis: false,
      protocol: 'error',
      localState: 'missing',
    };
  const status = localModels.engineStatus();
  const localState = LOCAL_STATE[status.state];
  const usable = localState !== 'missing' && localState !== 'unsupported';
  return {
    ...base,
    availability:
      localState === 'unsupported'
        ? 'unsupported-client'
        : localState === 'missing'
          ? 'not-detected'
          : 'detected',
    protocol: usable ? 'v1' : 'not-checked',
    automaticAnalysis: usable,
    image: usable ? 'supported' : 'not-checked',
    text: usable ? 'supported' : 'not-checked',
    structuredReport: usable ? 'supported' : 'not-checked',
    localState,
  };
};
