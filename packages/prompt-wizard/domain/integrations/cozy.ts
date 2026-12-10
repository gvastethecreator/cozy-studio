/** Generation receipts for images Prompt Wizard asks Cozy Studio to make. */
import {
  GOOGLE_EXTENDED_IMAGE_RATIOS,
  isGoogleImageModel,
  isGoogleImageSizeSupported,
  resolveGoogleImageModel,
  resolveGoogleMaxReferenceImages,
  supportsGoogleExtendedImageRatios,
  type GoogleImageModel,
} from '../../../shared/src/googleImageContract';
export const COZY_LINK_SCHEMA_VERSION = 2;
/** Cozy workspace found or created by name. Never a Prompt Wizard library id. */
export const COZY_WORKSPACE_NAME = 'Prompt Wizard';
export const COZY_FILING_TAGS = ['prompt-wizard', 'generated'] as const;
export const COZY_COLLECTION_NAME = 'Prompt Wizard';
export const COZY_ASPECT_RATIOS = [
  '1:1',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '4:5',
  '5:4',
  '9:16',
  '16:9',
  '21:9',
  ...GOOGLE_EXTENDED_IMAGE_RATIOS,
] as const;
export const COZY_IMAGE_SIZES = ['512px', '1K', '2K', '4K', '8K'] as const;
export const COZY_JOB_STATUSES = [
  'queued',
  'running',
  'needs_review',
  'completed',
  'failed',
  'cancelled',
] as const;
export const COZY_BATCH_STATUSES = [...COZY_JOB_STATUSES, 'partial'] as const;
export const COZY_ERROR_CODES = [
  'invalid_request',
  'rejected',
  'conflict',
  'not_found',
  'unavailable',
  'uncertain',
  'cancelled',
  'invalid_response',
  'http_error',
] as const;

export type CozyJobStatus = (typeof COZY_JOB_STATUSES)[number];
export type CozyBatchStatus = (typeof COZY_BATCH_STATUSES)[number];
export type CozyLinkStatus = CozyBatchStatus | 'pending' | 'unknown' | 'rejected';
export type CozyErrorCode = (typeof COZY_ERROR_CODES)[number];

export interface CozyProvider {
  readonly providerId: string;
  readonly label: string;
  readonly canExecute: boolean;
}

export interface CozyJob {
  readonly id: string;
  readonly status: CozyJobStatus;
  readonly providerId: string;
}

export interface CozyBatch {
  readonly id: string;
  readonly workspaceId: string;
  readonly status: CozyBatchStatus;
  readonly jobs: readonly CozyJob[];
}

export interface CozyResultImage {
  readonly id: string;
  /** Library path such as `/library/...`, served by Cozy. */
  readonly publicUrl: string;
  readonly thumbnailUrl: string | null;
}

/** Everything Cozy needs to rebuild the same batch. Retrying sends it unchanged. */
export interface CozyGenerateRequest {
  readonly requestId: string;
  readonly prompt: string;
  readonly providerId: string;
  readonly googleImageModel?: GoogleImageModel;
  readonly task: 'image_generate' | 'image_edit';
  /** Existing Cozy workspace. Mutually exclusive with workspaceName. */
  readonly workspaceId?: string;
  /** Cozy workspace found or created by name. Only on receipts from before version 2. */
  readonly workspaceName?: string;
  readonly tags?: readonly string[];
  /** Collection in that workspace. Null opts out. */
  readonly collection?: string | null;
  readonly negativePrompt?: string;
  /** Catalog images used as references. */
  readonly referenceIds: readonly string[];
  /** Library paths of references saved by the reference handoff. */
  readonly referenceUrls?: readonly string[];
  readonly aspectRatio: (typeof COZY_ASPECT_RATIOS)[number];
  readonly imageSize: (typeof COZY_IMAGE_SIZES)[number];
  readonly count: number;
}

/** Saved before the request is sent, so an uncertain answer can be retried with the same identity. */
export interface CozyGenerationLink {
  readonly schemaVersion: typeof COZY_LINK_SCHEMA_VERSION;
  readonly promptId: string;
  readonly analysisId?: string;
  readonly requestId: string;
  readonly request: CozyGenerateRequest;
  readonly batchId: string | null;
  /** Workspace id returned by Cozy, used to read that batch in the catalog. */
  readonly cozyWorkspaceId?: string;
  readonly jobIds: readonly string[];
  readonly catalogImageIds: readonly string[];
  readonly status: CozyLinkStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastError?: { readonly code: CozyErrorCode };
}

export class CozyContractError extends Error {
  constructor(message = 'The Cozy Studio contract is not valid.') {
    super(message);
    this.name = 'CozyContractError';
  }
}

export function cozyRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new CozyContractError();
  return value as Record<string, unknown>;
}

export function cozyString(value: unknown, max = 512): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0')) {
    throw new CozyContractError();
  }
  return value;
}

export function cozyId(value: unknown, max = 512): string {
  const id = cozyString(value, max);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(id)) throw new CozyContractError();
  return id;
}

export function cozyEnum<T extends string>(value: unknown, choices: readonly T[]): T {
  if (typeof value !== 'string' || !choices.includes(value as T)) throw new CozyContractError();
  return value as T;
}

/** A path inside Cozy's Library, such as `/library/references/ab.webp`. No host, no `..`. */
export function cozyLibraryUrl(value: unknown): string {
  const url = cozyString(value, 2048);
  if (!/^\/library\/[A-Za-z0-9._~%/-]+$/.test(url) || url.includes('..') || url.includes('//')) {
    throw new CozyContractError();
  }
  return url;
}

function onlyKeys(value: Record<string, unknown>, keys: readonly string[]) {
  const allowed = new Set(keys);
  if (Object.keys(value).some((key) => !allowed.has(key))) throw new CozyContractError();
}

function cozyWorkspaceName(value: unknown): string {
  const name = cozyString(value, 80).trim();
  if (!name) throw new CozyContractError();
  return name;
}

function cozyTags(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length > 8) throw new CozyContractError();
  const tags = value.map((tag) => {
    const name = cozyString(tag, 64).trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(name)) throw new CozyContractError();
    return name;
  });
  if (new Set(tags).size !== tags.length) throw new CozyContractError();
  return Object.freeze(tags);
}

function cozyCollection(value: unknown): string | null {
  if (value === null) return null;
  const name = cozyString(value, 80).trim();
  if (!name) throw new CozyContractError();
  return name;
}

function unique<T>(value: unknown, max: number, parse: (item: unknown) => T): readonly T[] {
  if (!Array.isArray(value) || value.length > max) throw new CozyContractError();
  const parsed = value.map(parse);
  if (new Set(parsed).size !== parsed.length) throw new CozyContractError();
  return Object.freeze(parsed);
}

const ids = (value: unknown, max: number) => unique(value, max, (id) => cozyId(id));

export function parseCozyGenerateRequest(value: unknown): CozyGenerateRequest {
  const input = cozyRecord(value);
  onlyKeys(input, [
    'requestId',
    'prompt',
    'providerId',
    'googleImageModel',
    'task',
    'workspaceId',
    'workspaceName',
    'tags',
    'collection',
    'negativePrompt',
    'referenceIds',
    'referenceUrls',
    'aspectRatio',
    'imageSize',
    'count',
  ]);
  const requestId = cozyString(input.requestId, 128);
  if (requestId.length < 8 || !/^batch-[a-zA-Z0-9-]+$/.test(requestId))
    throw new CozyContractError();
  if (!Number.isInteger(input.count) || Number(input.count) < 1 || Number(input.count) > 16) {
    throw new CozyContractError();
  }
  if ((input.workspaceId === undefined) === (input.workspaceName === undefined))
    throw new CozyContractError();
  if (
    input.negativePrompt !== undefined &&
    (typeof input.negativePrompt !== 'string' || input.negativePrompt.length > 16000)
  )
    throw new CozyContractError();
  const referenceIds = ids(input.referenceIds, 16);
  const referenceUrls =
    input.referenceUrls === undefined ? [] : unique(input.referenceUrls, 16, cozyLibraryUrl);
  if (referenceIds.length + referenceUrls.length > 16) throw new CozyContractError();
  if (
    input.googleImageModel !== undefined &&
    (input.providerId !== 'google' || !isGoogleImageModel(input.googleImageModel))
  )
    throw new CozyContractError();
  const request: CozyGenerateRequest = {
    requestId,
    prompt: cozyString(input.prompt, 32000),
    providerId: cozyId(input.providerId, 100),
    ...(isGoogleImageModel(input.googleImageModel)
      ? { googleImageModel: input.googleImageModel }
      : {}),
    task: cozyEnum(input.task, ['image_generate', 'image_edit']),
    ...(input.workspaceId === undefined ? {} : { workspaceId: cozyId(input.workspaceId) }),
    ...(input.workspaceName === undefined
      ? {}
      : { workspaceName: cozyWorkspaceName(input.workspaceName) }),
    ...(input.tags === undefined ? {} : { tags: cozyTags(input.tags) }),
    ...(input.collection === undefined ? {} : { collection: cozyCollection(input.collection) }),
    ...(input.negativePrompt === undefined
      ? {}
      : { negativePrompt: input.negativePrompt as string }),
    referenceIds,
    ...(referenceUrls.length ? { referenceUrls } : {}),
    aspectRatio: cozyEnum(input.aspectRatio, COZY_ASPECT_RATIOS),
    imageSize: cozyEnum(input.imageSize, COZY_IMAGE_SIZES),
    count: Number(input.count),
  };
  if (request.task === 'image_edit' && !referenceIds.length && !referenceUrls.length) {
    throw new CozyContractError('An edit needs a reference image.');
  }
  const model = request.googleImageModel;
  if (model && !isGoogleImageSizeSupported(model, request.imageSize)) throw new CozyContractError();
  if (model && referenceIds.length + referenceUrls.length > resolveGoogleMaxReferenceImages(model))
    throw new CozyContractError();
  if (request.imageSize === '8K' && !model) throw new CozyContractError();
  if (
    GOOGLE_EXTENDED_IMAGE_RATIOS.some((ratio) => ratio === request.aspectRatio) &&
    (!model || !supportsGoogleExtendedImageRatios(model))
  )
    throw new CozyContractError();
  return Object.freeze(request);
}

export function createCozyGenerateRequest(
  input: {
    prompt: string;
    providerId: string;
    googleImageModel?: GoogleImageModel;
    workspaceId: string;
    aspectRatio?: string;
    imageSize?: string;
    count?: number;
    referenceIds?: readonly string[];
    referenceUrls?: readonly string[];
  },
  requestId = `batch-${globalThis.crypto.randomUUID()}`,
): CozyGenerateRequest {
  const referenceIds = input.referenceIds ?? [];
  const referenceUrls = input.referenceUrls ?? [];
  return parseCozyGenerateRequest({
    requestId,
    prompt: input.prompt,
    providerId: input.providerId,
    ...(input.providerId === 'google'
      ? { googleImageModel: resolveGoogleImageModel(input.googleImageModel) }
      : {}),
    task: referenceIds.length || referenceUrls.length ? 'image_edit' : 'image_generate',
    workspaceId: input.workspaceId,
    tags: [...COZY_FILING_TAGS],
    collection: COZY_COLLECTION_NAME,
    referenceIds,
    ...(referenceUrls.length ? { referenceUrls } : {}),
    aspectRatio: input.aspectRatio ?? '1:1',
    imageSize: input.imageSize ?? '1K',
    count: input.count ?? 1,
  });
}

/** Codes only the version 1 gateway client wrote. */
const LEGACY_ERROR_CODES: Readonly<Record<string, CozyErrorCode>> = {
  timeout: 'uncertain',
  access_denied: 'rejected',
  invalid_url: 'invalid_request',
  payload_too_large: 'invalid_response',
};

/** Version 1 receipts carried the gateway address and a message; both are dropped on read. */
function parseLastError(value: unknown): CozyGenerationLink['lastError'] {
  const error = cozyRecord(value);
  onlyKeys(error, ['code', 'message']);
  const code = COZY_ERROR_CODES.includes(error.code as CozyErrorCode)
    ? (error.code as CozyErrorCode)
    : (LEGACY_ERROR_CODES[String(error.code)] ?? 'http_error');
  return Object.freeze({ code });
}

/** Validate stored receipts and keep only non-secret integration fields. */
export function parseCozyGenerationLink(value: unknown): CozyGenerationLink {
  const input = cozyRecord(value);
  const legacy = input.schemaVersion === 1;
  if (!legacy && input.schemaVersion !== COZY_LINK_SCHEMA_VERSION) throw new CozyContractError();
  onlyKeys(input, [
    'schemaVersion',
    'promptId',
    'analysisId',
    ...(legacy ? ['baseUrl'] : []),
    'requestId',
    'request',
    'batchId',
    'cozyWorkspaceId',
    'jobIds',
    'catalogImageIds',
    'status',
    'createdAt',
    'updatedAt',
    'lastError',
  ]);
  const request = parseCozyGenerateRequest(input.request);
  if (input.requestId !== request.requestId) throw new CozyContractError();
  const batchId = input.batchId === null ? null : cozyId(input.batchId);
  if (batchId !== null && batchId !== request.requestId) throw new CozyContractError();
  const cozyWorkspaceId =
    input.cozyWorkspaceId === undefined ? undefined : cozyId(input.cozyWorkspaceId);
  const createdAt = cozyString(input.createdAt, 40);
  const updatedAt = cozyString(input.updatedAt, 40);
  if (!Number.isFinite(Date.parse(createdAt)) || !Number.isFinite(Date.parse(updatedAt))) {
    throw new CozyContractError();
  }
  const lastError = input.lastError === undefined ? undefined : parseLastError(input.lastError);
  return Object.freeze({
    schemaVersion: COZY_LINK_SCHEMA_VERSION,
    promptId: cozyString(input.promptId),
    ...(input.analysisId === undefined ? {} : { analysisId: cozyString(input.analysisId) }),
    requestId: request.requestId,
    request,
    batchId,
    ...(cozyWorkspaceId === undefined ? {} : { cozyWorkspaceId }),
    jobIds: ids(input.jobIds, 16),
    catalogImageIds: ids(input.catalogImageIds, 100),
    status: cozyEnum(input.status, [...COZY_BATCH_STATUSES, 'pending', 'unknown', 'rejected']),
    createdAt,
    updatedAt,
    ...(lastError ? { lastError } : {}),
  });
}

export function createCozyGenerationLink(
  input: { promptId: string; analysisId?: string | null; request: CozyGenerateRequest },
  now = new Date().toISOString(),
): CozyGenerationLink {
  return parseCozyGenerationLink({
    schemaVersion: COZY_LINK_SCHEMA_VERSION,
    promptId: input.promptId,
    ...(input.analysisId ? { analysisId: input.analysisId } : {}),
    requestId: input.request.requestId,
    request: input.request,
    batchId: null,
    jobIds: [],
    catalogImageIds: [],
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  });
}

export function updateCozyGenerationLink(
  link: CozyGenerationLink,
  patch: Partial<
    Pick<
      CozyGenerationLink,
      'batchId' | 'cozyWorkspaceId' | 'jobIds' | 'catalogImageIds' | 'status' | 'lastError'
    >
  >,
): CozyGenerationLink {
  const next: Record<string, unknown> = { ...link, ...patch, updatedAt: new Date().toISOString() };
  if (next.lastError === undefined) delete next.lastError;
  return parseCozyGenerationLink(next);
}

export function isCozyLinkSettled(link: CozyGenerationLink): boolean {
  return ['completed', 'partial', 'failed', 'cancelled', 'rejected'].includes(link.status);
}
