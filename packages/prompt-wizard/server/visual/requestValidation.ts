import { isDeepStrictEqual } from 'node:util';
import {
  ANALYSIS_SCOPES,
  VISUAL_ANALYSIS_SCHEMA_VERSION,
  type AnalysisImageRef,
  type VisualAnalysisCall,
  type VisualAnalysisRequest,
} from '../../domain/analysis/contracts';
import { CATALOG_ID_PATTERN } from '../local/cozyCatalog';
import { IMAGE_ID_PATTERN } from '../local/validate';
import {
  isAnalysisTimeoutOverride,
  MAX_ANALYSIS_IMAGE_BYTES,
  MAX_ANALYSIS_INSTRUCTION_CHARS,
} from '../../domain/analysis/limits';
import {
  isClaudeCodeEffort,
  isClaudeCodeModel,
  isCustomAcpId,
  OLLAMA_MODEL_NAME,
  parseAnalysisProviderId,
} from '../../domain/analysis/providers';
import { createRequestOutputSchema } from '../../domain/analysis/schema';
import { resolveVideoTarget } from '../../domain/video/generators';
import type { VideoTargetSettings } from '../../types/ai';

/** `reason` is one English word for logs and the route body; it never carries request content. */
export class AnalysisRequestError extends Error {
  constructor(
    readonly code: 'invalid_request',
    readonly reason: string,
  ) {
    super(`Invalid analysis request: ${reason}.`);
    this.name = 'AnalysisRequestError';
  }
}

const REQUEST_KEYS = new Set([
  'schemaVersion',
  'providerId',
  'sessionId',
  'scope',
  'options',
  'image',
  'referenceImage',
  'systemInstruction',
  'outputSchema',
  'model',
  'effort',
  'timeoutMs',
  'withoutWaiting',
]);
const OPTION_KEYS = new Set([
  'generateTechnicalReport',
  'generateGeneralPrompts',
  'expectedPromptCount',
  'video',
]);
const LOCAL_PROVIDERS = new Set(['claude-code', 'codex', 'opencode', 'ollama', 'local-model']);
const SESSION_ID = /^[A-Za-z0-9._:-]{1,128}$/;

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

const invalid = (reason: string): never => {
  throw new AnalysisRequestError('invalid_request', reason);
};

function validateOptions(value: unknown): VisualAnalysisRequest['options'] {
  if (!record(value) || Object.keys(value).some((key) => !OPTION_KEYS.has(key)))
    return invalid('options');
  const { generateTechnicalReport, generateGeneralPrompts, expectedPromptCount, video } = value;
  if (typeof generateTechnicalReport !== 'boolean' || typeof generateGeneralPrompts !== 'boolean')
    return invalid('options');
  if (
    expectedPromptCount !== undefined &&
    (typeof expectedPromptCount !== 'number' ||
      !Number.isInteger(expectedPromptCount) ||
      expectedPromptCount < 0 ||
      expectedPromptCount > 48)
  )
    return invalid('options');
  if (video !== undefined && !record(video)) return invalid('options');
  return {
    generateTechnicalReport,
    generateGeneralPrompts,
    ...(expectedPromptCount === undefined ? {} : { expectedPromptCount }),
    ...(video === undefined ? {} : { video: video as Partial<VideoTargetSettings> }),
  };
}

/** The image a call names, a Cozy catalog id or a v3 session's kept-bytes id. */
function validateImageRef(value: unknown): AnalysisImageRef {
  if (!record(value) || Object.keys(value).length !== 1) return invalid('image');
  if (typeof value.catalogImageId === 'string' && CATALOG_ID_PATTERN.test(value.catalogImageId))
    return { catalogImageId: value.catalogImageId };
  if (typeof value.imageId === 'string' && IMAGE_ID_PATTERN.test(value.imageId))
    return { imageId: value.imageId };
  return invalid('image');
}

/** The bytes the route read for a call: type, size and signature, as an agent receives them. */
export function validateAnalysisImage(value: unknown): VisualAnalysisRequest['image'] {
  if (!record(value) || Object.keys(value).some((key) => !['mimeType', 'base64'].includes(key)))
    return invalid('image');
  const { mimeType, base64 } = value;
  if (
    !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(String(mimeType)) ||
    typeof base64 !== 'string' ||
    base64.length < 16 ||
    base64.length > Math.ceil(MAX_ANALYSIS_IMAGE_BYTES / 3) * 4 ||
    base64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
  )
    return invalid('image');
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > MAX_ANALYSIS_IMAGE_BYTES || bytes.toString('base64') !== base64)
    return invalid('image');
  const validMagic =
    mimeType === 'image/png'
      ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : mimeType === 'image/jpeg'
        ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        : mimeType === 'image/gif'
          ? ['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString('ascii'))
          : bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
            bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (!validMagic) return invalid('image');
  return value as VisualAnalysisRequest['image'];
}

/**
 * The agent of an in-app Organizer run, with the same rules as an analysis call: an automatic
 * local client or registered ACP client, and a model or effort only where that client takes one.
 */
export function validateOrganizerAgent(value: unknown): {
  providerId: VisualAnalysisCall['providerId'];
  model?: string;
  effort?: VisualAnalysisCall['effort'];
  timeoutMs?: number;
} {
  if (
    !record(value) ||
    Object.keys(value).some((key) => !['providerId', 'model', 'effort', 'timeoutMs'].includes(key))
  )
    return invalid('agent');
  const providerId = parseAnalysisProviderId(value.providerId);
  if (!providerId || (!LOCAL_PROVIDERS.has(providerId) && !isCustomAcpId(providerId)))
    return invalid('provider');
  if (
    providerId === 'ollama'
      ? typeof value.model !== 'string' || !OLLAMA_MODEL_NAME.test(value.model)
      : providerId === 'claude-code'
        ? value.model !== undefined && !isClaudeCodeModel(value.model)
        : value.model !== undefined
  )
    return invalid('model');
  if (
    value.effort !== undefined &&
    (providerId !== 'claude-code' || !isClaudeCodeEffort(value.effort))
  )
    return invalid('effort');
  if (value.timeoutMs !== undefined && !isAnalysisTimeoutOverride(providerId, value.timeoutMs))
    return invalid('timeout');
  return {
    providerId,
    ...(typeof value.model === 'string' ? { model: value.model } : {}),
    ...(value.effort !== undefined ? { effort: value.effort as VisualAnalysisCall['effort'] } : {}),
    ...(typeof value.timeoutMs === 'number' ? { timeoutMs: value.timeoutMs } : {}),
  };
}

/**
 * Accepts only calls the installed Wizard builds: the schema must equal the one rebuilt from
 * the request's own options, so a browser cannot supply an arbitrary schema, references, regular
 * expressions or provider authority. The image is an id; the route reads and checks its bytes.
 */
export function validateVisualRequest(value: unknown): VisualAnalysisCall {
  if (!record(value) || Object.keys(value).some((key) => !REQUEST_KEYS.has(key)))
    return invalid('fields');
  if (value.schemaVersion !== VISUAL_ANALYSIS_SCHEMA_VERSION) return invalid('schemaVersion');
  const providerId = parseAnalysisProviderId(value.providerId);
  if (!providerId || (!LOCAL_PROVIDERS.has(providerId) && !isCustomAcpId(providerId)))
    return invalid('provider');
  if (
    value.sessionId !== undefined &&
    (typeof value.sessionId !== 'string' || !SESSION_ID.test(value.sessionId))
  )
    return invalid('sessionId');
  // `organizer` names a contact sheet the server builds; the browser never sends it.
  if (!(ANALYSIS_SCOPES as readonly unknown[]).includes(value.scope) || value.scope === 'organizer')
    return invalid('scope');
  const scope = value.scope as VisualAnalysisRequest['scope'];
  if (
    providerId === 'ollama'
      ? typeof value.model !== 'string' || !OLLAMA_MODEL_NAME.test(value.model)
      : providerId === 'claude-code'
        ? value.model !== undefined && !isClaudeCodeModel(value.model)
        : value.model !== undefined
  )
    return invalid('model');
  if (
    value.effort !== undefined &&
    (providerId !== 'claude-code' || !isClaudeCodeEffort(value.effort))
  )
    return invalid('effort');
  if (value.timeoutMs !== undefined && !isAnalysisTimeoutOverride(providerId, value.timeoutMs))
    return invalid('timeout');
  // "Analyze without waiting" places the local engine; no other client has a GPU wait.
  if (
    value.withoutWaiting !== undefined &&
    (value.withoutWaiting !== true || providerId !== 'local-model')
  )
    return invalid('withoutWaiting');
  const options = validateOptions(value.options);
  const image = validateImageRef(value.image);
  // A comparison carries its reference image; no other scope does.
  const referenceImage =
    value.referenceImage === undefined ? undefined : validateImageRef(value.referenceImage);
  if ((scope === 'comparison') !== (referenceImage !== undefined)) return invalid('referenceImage');
  if (
    typeof value.systemInstruction !== 'string' ||
    !value.systemInstruction.trim() ||
    value.systemInstruction.length > MAX_ANALYSIS_INSTRUCTION_CHARS
  )
    return invalid('instruction');
  if (!record(value.outputSchema) || JSON.stringify(value.outputSchema).length > 64_000)
    return invalid('schema');
  let canonical: unknown;
  try {
    canonical = createRequestOutputSchema(scope, {
      generateTechnicalReport: options.generateTechnicalReport,
      generateGeneralPrompts: options.generateGeneralPrompts,
      expectedPromptCount: options.expectedPromptCount,
      videoFamily: resolveVideoTarget(options.video).generator.family,
    });
  } catch {
    return invalid('options');
  }
  if (!isDeepStrictEqual(value.outputSchema, canonical)) return invalid('schema');
  return {
    ...value,
    options,
    image,
    ...(referenceImage ? { referenceImage } : {}),
  } as unknown as VisualAnalysisCall;
}
