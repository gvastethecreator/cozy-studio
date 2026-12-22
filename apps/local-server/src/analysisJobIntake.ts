import { NeonConnectionError } from './providers/neon/connection';
import { NeonAnalysisError, neonVisionModels } from './providers/neon/analysis';
import { z } from 'zod';
import type {
  AnalysisInput,
  AnalysisOutcome,
  AnalysisClient,
} from '../../../packages/shared/src/extensionApi/analysis';
import {
  isClaudeCodeModel,
  isCustomAcpId,
  OLLAMA_MODEL_NAME,
  CLAUDE_CODE_EFFORTS,
  type AnalysisJsonSchema,
  type VisualAnalysisRequest,
  type AnalysisPhase,
} from '../../../packages/analysis/clients';
import {
  MAX_ANALYSIS_IMAGE_BYTES,
  MAX_ANALYSIS_INSTRUCTION_CHARS,
  MAX_ANALYSIS_REPORT_CHARS,
  MAX_ANALYSIS_SCHEMA_BYTES,
  PROVIDER_INSPECTION_MS,
  isAnalysisTimeoutOverride,
  analysisAgentTimeoutMs,
} from '../../../packages/analysis/limits';
import { VisualProviderError } from '../../../packages/analysis/claudeCode';
import { VisualProcessError } from '../../../packages/analysis/processRunner';
import { ExtensionHostError } from './extensions/host/supervisor';

export interface AnalysisClients {
  list(signal: AbortSignal): Promise<AnalysisClient[]>;
  execute(
    request: VisualAnalysisRequest,
    signal: AbortSignal,
    progress: (phase: AnalysisPhase) => void,
  ): Promise<unknown>;
}

const image = z.strictObject({
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  base64: z
    .string()
    .min(4)
    .max(Math.ceil(MAX_ANALYSIS_IMAGE_BYTES / 3) * 4)
    .base64()
    .refine((value) => Buffer.byteLength(value, 'base64') <= MAX_ANALYSIS_IMAGE_BYTES),
});

// Accept a bounded tree of JSON Schema values. Never resolve a file, URL or reference.
const schema: z.ZodType<AnalysisJsonSchema> = z.lazy(() =>
  z.strictObject({
    type: z.enum(['object', 'string', 'number', 'integer', 'array', 'boolean']),
    properties: z.record(z.string(), schema).optional(),
    items: schema.optional(),
    description: z.string().optional(),
    required: z.array(z.string()).optional(),
    additionalProperties: z.boolean().optional(),
    enum: z.array(z.union([z.string(), z.number(), z.boolean()])).optional(),
    minimum: z.number().optional(),
    maximum: z.number().optional(),
    pattern: z.string().optional(),
    minLength: z.int().nonnegative().optional(),
    maxLength: z.int().nonnegative().optional(),
    minItems: z.int().nonnegative().optional(),
    maxItems: z.int().nonnegative().optional(),
  }),
);

const inputSchema = z.strictObject({
  providerId: z.union([
    z.enum(['claude-code', 'opencode', 'codex', 'ollama', 'chatgpt', 'neon']),
    z.custom<`acp:${string}`>(isCustomAcpId),
  ]),
  kind: z.enum(['chat', 'analysis']),
  image: image.optional(),
  referenceImage: image.optional(),
  systemInstruction: z.string().trim().min(1).max(MAX_ANALYSIS_INSTRUCTION_CHARS),
  outputSchema: schema,
  model: z.string().max(128).optional(),
  effort: z.enum(CLAUDE_CODE_EFFORTS).optional(),
  timeoutMs: z.int().positive().optional(),
});

function validate(raw: unknown): AnalysisInput {
  const invalid = () => new ExtensionHostError('invalid_arguments', 'Invalid analysis input.', 400);
  try {
    const input = inputSchema.parse(raw);
    const { providerId, kind, model, effort, outputSchema, timeoutMs } = input;
    if (
      outputSchema.type !== 'object' ||
      Buffer.byteLength(JSON.stringify(outputSchema)) > MAX_ANALYSIS_SCHEMA_BYTES ||
      (kind === 'analysis' && !input.image) ||
      (kind === 'chat' && input.referenceImage) ||
      (providerId === 'chatgpt' && kind !== 'chat') ||
      (providerId === 'neon' && (!model || !neonVisionModels.includes(model))) ||
      (providerId === 'ollama' && (!model || !OLLAMA_MODEL_NAME.test(model))) ||
      (providerId === 'claude-code' && model !== undefined && !isClaudeCodeModel(model)) ||
      (providerId !== 'claude-code' &&
        (effort || (model !== undefined && providerId !== 'ollama' && providerId !== 'neon'))) ||
      (timeoutMs !== undefined && !isAnalysisTimeoutOverride(providerId, timeoutMs))
    )
      throw invalid();
    return input;
  } catch {
    throw invalid();
  }
}

interface Grant {
  id: string;
  owner: string;
  current: () => boolean;
  request: VisualAnalysisRequest;
  needsConfirmation: boolean;
  timer: ReturnType<typeof setTimeout>;
}

const denied = () =>
  new ExtensionHostError('permission_denied', 'This analysis needs a new user action.', 403);

/** One process-local job slot. Inputs and results never enter the image queue or a replay log. */
export function createAnalysisJobIntake(clients: AnalysisClients) {
  const pending = new Map<string, Grant>();
  let active:
    | { grant: Grant; controller: AbortController; done: Promise<AnalysisOutcome> }
    | undefined;
  let inspection: Promise<AnalysisClient[]> | undefined;

  function discard(owner: string) {
    const grant = pending.get(owner);
    if (grant) clearTimeout(grant.timer);
    pending.delete(owner);
  }
  function issue(
    owner: string,
    current: () => boolean,
    request: VisualAnalysisRequest,
    needsConfirmation = false,
  ) {
    discard(owner);
    const id = crypto.randomUUID();
    const timer = setTimeout(() => discard(owner), 60_000);
    timer.unref();
    pending.set(owner, { id, owner, current, request, needsConfirmation, timer });
    return { id };
  }
  function take(owner: string, id: string, confirmation: boolean) {
    const grant = pending.get(owner);
    if (!grant || grant.id !== id || grant.needsConfirmation !== confirmation || !grant.current())
      throw denied();
    discard(owner);
    return grant;
  }
  async function execute(
    grant: Grant,
    controller: AbortController,
    notify: (phase: AnalysisPhase) => void,
  ): Promise<AnalysisOutcome> {
    const { request, current, owner } = grant;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(request.timeoutMs ?? analysisAgentTimeoutMs(request.providerId)),
    ]);
    const progress = (phase: AnalysisPhase) => {
      if (current() && !signal.aborted) notify(phase);
    };
    try {
      signal.throwIfAborted();
      if (!current()) return { ok: false, code: 'cancelled' };
      progress('starting');
      const value = await clients.execute(request, signal, progress);
      signal.throwIfAborted();
      if (!current()) return { ok: false, code: 'cancelled' };
      if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        JSON.stringify(value).length > MAX_ANALYSIS_REPORT_CHARS
      )
        return { ok: false, code: 'invalid_output' };
      return { ok: true, value: value as Record<string, unknown> };
    } catch (error) {
      if (!current() || controller.signal.aborted) return { ok: false, code: 'cancelled' };
      if (signal.aborted) return { ok: false, code: 'deadline_exceeded' };
      if (
        error instanceof VisualProviderError &&
        error.code === 'CHATGPT_CREDITS_CONFIRMATION_REQUIRED'
      ) {
        const challenge = issue(owner, current, request, true);
        return {
          ok: false,
          code: 'chatgpt_credits_confirmation_required',
          confirmationId: challenge.id,
        };
      }
      if (error instanceof NeonAnalysisError || error instanceof NeonConnectionError)
        return { ok: false, code: 'neon_' + error.issue };
      const code =
        error instanceof VisualProviderError || error instanceof VisualProcessError
          ? error.code.toLowerCase()
          : 'analysis_failed';
      return { ok: false, code };
    }
  }
  return {
    async list() {
      inspection ??= clients
        .list(AbortSignal.timeout(PROVIDER_INSPECTION_MS))
        .catch(() => {
          throw new ExtensionHostError(
            'extension_unavailable',
            'Cannot inspect analysis clients.',
            503,
          );
        })
        .finally(() => {
          inspection = undefined;
        });
      return inspection;
    },
    authorize(owner: string, current: () => boolean, raw: unknown) {
      if (!current()) throw denied();
      if (
        typeof raw === 'object' &&
        raw &&
        'confirmationId' in raw &&
        typeof raw.confirmationId === 'string' &&
        Object.keys(raw).length === 1
      ) {
        const previous = take(owner, raw.confirmationId, true);
        return issue(owner, current, { ...previous.request, confirmCredits: true });
      }
      return issue(owner, current, validate(raw));
    },
    async run(owner: string, id: string, notify: (phase: AnalysisPhase) => void) {
      if (active)
        throw new ExtensionHostError('extension_unavailable', 'An analysis is running.', 409);
      const grant = take(owner, id, false);
      const controller = new AbortController();
      const done = Promise.resolve().then(() => execute(grant, controller, notify));
      active = { grant, controller, done };
      try {
        return await done;
      } finally {
        active = undefined;
      }
    },
    async cancel(owner: string, id?: string) {
      const grant = pending.get(owner);
      if (grant && (!id || grant.id === id)) discard(owner);
      if (active?.grant.owner === owner && (!id || active.grant.id === id)) {
        active.controller.abort();
        await active.done;
      }
    },
  };
}
export type AnalysisJobIntake = ReturnType<typeof createAnalysisJobIntake>;
