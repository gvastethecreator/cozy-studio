/** Bounded client contract for Cozy Studio's existing /api/mcp/call gateway. */
export const COZY_DEFAULT_BASE_URL = 'http://127.0.0.1:17223';
export const COZY_LINK_SCHEMA_VERSION = 1;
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
] as const;
export const COZY_IMAGE_SIZES = ['512px', '1K', '2K', '4K'] as const;
export const COZY_JOB_STATUSES = [
  'queued',
  'running',
  'needs_review',
  'completed',
  'failed',
  'cancelled',
] as const;
export const COZY_BATCH_STATUSES = [...COZY_JOB_STATUSES, 'partial'] as const;

export type CozyMcpAccess = 'off' | 'read' | 'organize' | 'write';
export type CozyJobStatus = (typeof COZY_JOB_STATUSES)[number];
export type CozyBatchStatus = (typeof COZY_BATCH_STATUSES)[number];
export type CozyLinkStatus = CozyBatchStatus | 'pending' | 'unknown' | 'rejected';
export type CozyErrorCode =
  | 'invalid_url'
  | 'invalid_request'
  | 'invalid_response'
  | 'unavailable'
  | 'timeout'
  | 'cancelled'
  | 'access_denied'
  | 'conflict'
  | 'not_found'
  | 'http_error'
  | 'payload_too_large';

export interface CozyStatus {
  readonly ok: boolean;
  readonly mcpAccess: CozyMcpAccess;
}

export interface CozyProvider {
  readonly providerId: string;
  readonly label: string;
  readonly hasAdapter: boolean;
  readonly canExecute: boolean;
}

export interface CozyJob {
  readonly id: string;
  readonly status: CozyJobStatus;
  readonly batchId?: string;
  readonly providerId?: string;
}

export interface CozyBatch {
  readonly id: string;
  readonly workspaceId: string;
  readonly status: CozyBatchStatus;
  readonly requestedCount: number;
  readonly jobs: readonly CozyJob[];
}

export interface CozyCatalogImage {
  readonly id: string;
  readonly publicUrl: string;
  readonly thumbnailUrl: string | null;
  readonly batchId: string | null;
  readonly jobId: string | null;
}

export interface CozyCatalogPage {
  readonly images: readonly CozyCatalogImage[];
  readonly total: number;
  readonly hasMore: boolean;
}

export interface CozyImportedReference {
  readonly requestId: string;
  readonly catalogImageId: string;
  readonly sha256: string;
  readonly mimeType: string;
  readonly byteLength: number;
}

/** Only fields supported by the verified gateway are permitted. No paths or credentials. */
export interface CozyGenerateRequest {
  readonly requestId: string;
  readonly prompt: string;
  readonly providerId: string;
  readonly task: 'image_generate' | 'image_edit';
  /** Existing Cozy workspace. Mutually exclusive with workspaceName. */
  readonly workspaceId?: string;
  /** Cozy finds or creates this workspace. Mutually exclusive with workspaceId. */
  readonly workspaceName?: string;
  /** Hashtags stored on every output. Absent only on receipts from before filing. */
  readonly tags?: readonly string[];
  /** Collection in that workspace. Null opts out. Absent only on older receipts. */
  readonly collection?: string | null;
  readonly negativePrompt?: string;
  readonly referenceIds: readonly string[];
  readonly aspectRatio: (typeof COZY_ASPECT_RATIOS)[number];
  readonly imageSize: (typeof COZY_IMAGE_SIZES)[number];
  readonly count: number;
}

/** Persist this receipt before POSTing. Retrying reuses request verbatim. */
export interface CozyGenerationLink {
  readonly schemaVersion: typeof COZY_LINK_SCHEMA_VERSION;
  readonly promptId: string;
  readonly analysisId?: string;
  readonly baseUrl: string;
  readonly requestId: string;
  readonly request: CozyGenerateRequest;
  readonly batchId: string | null;
  /** Workspace id returned by Cozy, used to read that batch in the catalog. */
  readonly cozyWorkspaceId?: string;
  readonly jobIds: readonly string[];
  readonly catalogImageIds: readonly string[];
  readonly localCopies?: readonly { catalogImageId: string; sha256: string }[];
  readonly status: CozyLinkStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastError?: { readonly code: CozyErrorCode; readonly message: string };
}

export class CozyContractError extends Error {
  constructor(message = 'El contrato de Cozy Studio no es válido.') {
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

export function normalizeCozyBaseUrl(value: string): string {
  // Check the literal authority too: URL alone normalizes integer/hex/short IPv4 hosts.
  if (!/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?\/?$/i.test(value.trim())) {
    throw new CozyContractError(
      'Cozy Studio requiere una URL HTTP de loopback, sin ruta ni credenciales.',
    );
  }
  try {
    const url = new URL(value.trim());
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error();
    return url.origin;
  } catch {
    throw new CozyContractError('La URL local de Cozy Studio no es válida.');
  }
}

function onlyKeys(value: Record<string, unknown>, keys: readonly string[]) {
  if (Object.keys(value).some((key) => !keys.includes(key))) throw new CozyContractError();
}

function cozyWorkspaceName(value: unknown): string {
  const name = cozyString(value, 80).trim();
  if (!name || name.length > 80) throw new CozyContractError();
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
  if (!name || name.length > 80) throw new CozyContractError();
  return name;
}

function ids(value: unknown, max: number): readonly string[] {
  if (!Array.isArray(value) || value.length > max) throw new CozyContractError();
  const parsed = value.map((id) => cozyId(id));
  if (new Set(parsed).size !== parsed.length) throw new CozyContractError();
  return Object.freeze(parsed);
}

export function parseCozyGenerateRequest(value: unknown): CozyGenerateRequest {
  const input = cozyRecord(value);
  onlyKeys(input, [
    'requestId',
    'prompt',
    'providerId',
    'task',
    'workspaceId',
    'workspaceName',
    'tags',
    'collection',
    'negativePrompt',
    'referenceIds',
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
  if (input.workspaceId !== undefined && input.workspaceName !== undefined)
    throw new CozyContractError();
  if (
    input.negativePrompt !== undefined &&
    (typeof input.negativePrompt !== 'string' || input.negativePrompt.length > 16000)
  )
    throw new CozyContractError();
  const request: CozyGenerateRequest = {
    requestId,
    prompt: cozyString(input.prompt, 32000),
    providerId: cozyId(input.providerId, 100),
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
    referenceIds: ids(input.referenceIds, 16),
    aspectRatio: cozyEnum(input.aspectRatio, COZY_ASPECT_RATIOS),
    imageSize: cozyEnum(input.imageSize, COZY_IMAGE_SIZES),
    count: Number(input.count),
  };
  if (request.task === 'image_edit' && !request.referenceIds.length) {
    throw new CozyContractError(
      'La edición requiere referencias que ya existan en el catálogo de Cozy.',
    );
  }
  return Object.freeze(request);
}

const FILE_PATH = /[\\/]|\.\.|^[a-zA-Z]:|^file:/i;

/** Keep only catalog ids Cozy already returned. Paths and unknown ids are rejected. */
export function bindCatalogReferences(
  knownIds: readonly string[],
  requested: readonly string[],
): readonly string[] {
  if (!Array.isArray(knownIds) || !Array.isArray(requested) || requested.length > 16) {
    throw new CozyContractError();
  }
  const known = new Set(knownIds.map((id) => cozyId(id)));
  const bound = requested.map((value) => {
    if (typeof value !== 'string' || FILE_PATH.test(value)) {
      throw new CozyContractError(
        'Las referencias deben ser identificadores del catálogo de Cozy, no rutas de archivo.',
      );
    }
    const id = cozyId(value);
    if (!known.has(id)) {
      throw new CozyContractError('La referencia no está en el catálogo conocido de Cozy.');
    }
    return id;
  });
  if (new Set(bound).size !== bound.length) throw new CozyContractError();
  return Object.freeze(bound);
}

export function createCozyGenerateRequest(
  input: {
    prompt: string;
    providerId?: string;
    aspectRatio?: string;
    imageSize?: string;
    count?: number;
    /** An existing Cozy workspace id. A Prompt Wizard library id is not valid here. */
    workspaceId?: string;
    referenceIds?: readonly string[];
    knownCatalogIds?: readonly string[];
  },
  requestId = `batch-${globalThis.crypto.randomUUID()}`,
): CozyGenerateRequest {
  const referenceIds = input.referenceIds?.length
    ? bindCatalogReferences(input.knownCatalogIds ?? [], input.referenceIds)
    : [];
  return parseCozyGenerateRequest({
    requestId,
    prompt: input.prompt,
    providerId: input.providerId ?? 'chatgpt',
    task: referenceIds.length ? 'image_edit' : 'image_generate',
    ...(input.workspaceId === undefined
      ? { workspaceName: COZY_WORKSPACE_NAME }
      : { workspaceId: input.workspaceId }),
    tags: [...COZY_FILING_TAGS],
    collection: COZY_COLLECTION_NAME,
    referenceIds,
    aspectRatio: input.aspectRatio ?? '1:1',
    imageSize: input.imageSize ?? '1K',
    count: input.count ?? 1,
  });
}

export function serializeCozyGenerateRequest(request: CozyGenerateRequest): string {
  return JSON.stringify({ name: 'studio_generate', arguments: parseCozyGenerateRequest(request) });
}

const ERROR_CODES: readonly CozyErrorCode[] = [
  'invalid_url',
  'invalid_request',
  'invalid_response',
  'unavailable',
  'timeout',
  'cancelled',
  'access_denied',
  'conflict',
  'not_found',
  'http_error',
  'payload_too_large',
];

/** Validate storage restores and project only non-secret integration fields. */
export function parseCozyGenerationLink(value: unknown): CozyGenerationLink {
  const input = cozyRecord(value);
  onlyKeys(input, [
    'schemaVersion',
    'promptId',
    'analysisId',
    'baseUrl',
    'requestId',
    'request',
    'batchId',
    'cozyWorkspaceId',
    'jobIds',
    'catalogImageIds',
    'localCopies',
    'status',
    'createdAt',
    'updatedAt',
    'lastError',
  ]);
  if (input.schemaVersion !== COZY_LINK_SCHEMA_VERSION) throw new CozyContractError();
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
  let lastError: CozyGenerationLink['lastError'];
  const catalogImageIds = ids(input.catalogImageIds, 100);
  let localCopies: CozyGenerationLink['localCopies'];
  if (input.localCopies !== undefined) {
    if (!Array.isArray(input.localCopies) || input.localCopies.length > 100)
      throw new CozyContractError();
    const seen = new Set<string>();
    localCopies = Object.freeze(
      input.localCopies.map((value) => {
        const copy = cozyRecord(value);
        onlyKeys(copy, ['catalogImageId', 'sha256']);
        const catalogImageId = cozyId(copy.catalogImageId);
        if (
          !catalogImageIds.includes(catalogImageId) ||
          seen.has(catalogImageId) ||
          typeof copy.sha256 !== 'string' ||
          !/^[a-f0-9]{64}$/.test(copy.sha256)
        )
          throw new CozyContractError();
        seen.add(catalogImageId);
        return Object.freeze({ catalogImageId, sha256: copy.sha256 });
      }),
    );
  }
  if (input.lastError !== undefined) {
    const error = cozyRecord(input.lastError);
    onlyKeys(error, ['code', 'message']);
    lastError = Object.freeze({
      code: cozyEnum(error.code, ERROR_CODES),
      message: cozyString(error.message, 1000),
    });
  }
  return Object.freeze({
    schemaVersion: COZY_LINK_SCHEMA_VERSION,
    promptId: cozyString(input.promptId),
    ...(input.analysisId === undefined ? {} : { analysisId: cozyString(input.analysisId) }),
    baseUrl: normalizeCozyBaseUrl(cozyString(input.baseUrl, 200)),
    requestId: request.requestId,
    request,
    batchId,
    ...(cozyWorkspaceId === undefined ? {} : { cozyWorkspaceId }),
    jobIds: ids(input.jobIds, 16),
    catalogImageIds,
    ...(localCopies ? { localCopies } : {}),
    status: cozyEnum(input.status, [...COZY_BATCH_STATUSES, 'pending', 'unknown', 'rejected']),
    createdAt,
    updatedAt,
    ...(lastError ? { lastError } : {}),
  });
}

export function createCozyGenerationLink(
  input: {
    promptId: string;
    analysisId?: string | null;
    baseUrl: string;
    request: CozyGenerateRequest;
  },
  now = new Date().toISOString(),
): CozyGenerationLink {
  return parseCozyGenerationLink({
    schemaVersion: COZY_LINK_SCHEMA_VERSION,
    promptId: input.promptId,
    ...(input.analysisId ? { analysisId: input.analysisId } : {}),
    baseUrl: input.baseUrl,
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
      | 'batchId'
      | 'cozyWorkspaceId'
      | 'jobIds'
      | 'catalogImageIds'
      | 'localCopies'
      | 'status'
      | 'lastError'
    >
  >,
): CozyGenerationLink {
  return parseCozyGenerationLink({ ...link, ...patch, updatedAt: new Date().toISOString() });
}

export function isCozyLinkSettled(link: CozyGenerationLink): boolean {
  return ['completed', 'partial', 'failed', 'cancelled'].includes(link.status);
}
