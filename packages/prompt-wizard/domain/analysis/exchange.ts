import {
  AnalysisContractError,
  isAnalysisProviderId,
  VISUAL_ANALYSIS_SCHEMA_VERSION,
  type AnalysisNormalizationOptions,
  type AnalysisProviderId,
  type AnalysisResult,
  type ScopedAnalysisResult,
  type VisualAnalysisRequest,
} from './contracts';
import {
  MAX_ANALYSIS_OUTPUT_BYTES,
  normalizeScopedAnalysisOutput,
  normalizeVisualAnalysisOutput,
} from './validation';
import type { WizardMessageKey } from '../../i18n';

/**
 * Oldest report contract a prepared package may still import: a v2 report reads without its retired
 * sections and its style stays at four fields. A v1 package must be prepared again.
 */
const OLDEST_IMPORTABLE_SCHEMA_VERSION = 2;

/** Cozy's translator, passed in: the domain holds no UI text. */
export type ExchangeTranslate = (
  key: WizardMessageKey,
  params?: Record<string, string | number>,
) => string;

/** The selected image remains in the session. This receipt stores no duplicate media or credentials. */
export interface ManualAnalysisExchange {
  schemaVersion: 1;
  requestId: string;
  sessionId: string;
  providerId: AnalysisProviderId;
  imageSha256: string;
  imageFilename: string;
  /** Scope `comparison`: the reference, a second file after the result. */
  referenceImageSha256?: string;
  referenceImageFilename?: string;
  createdAt: number;
  status: 'prepared' | 'imported';
  importedAt?: number;
  /** `schemaVersion` is a number: a package prepared before v3 keeps its own. No `scope` means full. */
  request: Pick<VisualAnalysisRequest, 'providerId' | 'systemInstruction' | 'outputSchema'> &
    Partial<Pick<VisualAnalysisRequest, 'scope'>> & { schemaVersion: number };
  normalization: AnalysisNormalizationOptions;
}

/** A prepared package that can still take its answer. */
export function isImportableExchange(exchange: ManualAnalysisExchange): boolean {
  return (
    exchange.status === 'prepared' &&
    exchange.request.schemaVersion >= OLDEST_IMPORTABLE_SCHEMA_VERSION &&
    exchange.request.schemaVersion <= VISUAL_ANALYSIS_SCHEMA_VERSION
  );
}

export interface ExchangeFile {
  name: string;
  data: Uint8Array;
}

export function decodeImageBytes(base64: string): Uint8Array {
  if (
    !base64 ||
    base64.length > 12 * 1024 * 1024 ||
    base64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
  ) {
    throw new AnalysisContractError('invalid_image');
  }
  const binary = atob(base64);
  // A plain loop: `Uint8Array.from` with a mapper took ~100 ms on a 1.4 MB image in one task.
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export async function imageDigest(base64: string): Promise<string> {
  const bytes = decodeImageBytes(base64);
  const hash = await crypto.subtle.digest('SHA-256', bytes.buffer as ArrayBuffer);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function createAnalysisExchange(
  sessionId: string,
  request: VisualAnalysisRequest,
  normalization: AnalysisNormalizationOptions,
): Promise<ManualAnalysisExchange> {
  if (!sessionId || sessionId.length > 200) throw new AnalysisContractError('invalid_session');
  if (!isAnalysisProviderId(request.providerId))
    throw new AnalysisContractError('invalid_provider');
  // The manual exchange always packs an image; a chat turn never goes through it.
  if (!request.image) throw new AnalysisContractError('invalid_image');
  const image = request.image;
  const extension = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
  }[image.mimeType];
  if (!extension) throw new AnalysisContractError('unsupported_media');
  const referenceExtension = request.referenceImage
    ? {
        'image/png': 'png',
        'image/jpeg': 'jpg',
        'image/webp': 'webp',
        'image/gif': 'gif',
      }[request.referenceImage.mimeType]
    : undefined;
  if (request.referenceImage && !referenceExtension)
    throw new AnalysisContractError('unsupported_media');
  return {
    schemaVersion: 1,
    requestId: `analysis-${crypto.randomUUID()}`,
    sessionId,
    providerId: request.providerId,
    imageSha256: await imageDigest(image.base64),
    // A comparison names its result `result` and its reference `reference`.
    imageFilename: `${request.referenceImage ? 'result' : 'reference'}.${extension}`,
    ...(request.referenceImage
      ? {
          referenceImageSha256: await imageDigest(request.referenceImage.base64),
          referenceImageFilename: `reference.${referenceExtension}`,
        }
      : {}),
    createdAt: Date.now(),
    status: 'prepared',
    request: {
      schemaVersion: request.schemaVersion,
      scope: request.scope,
      providerId: request.providerId,
      systemInstruction: request.systemInstruction,
      outputSchema: structuredClone(request.outputSchema),
    },
    normalization: structuredClone(normalization),
  };
}

/** The package's INSTRUCTIONS.txt, in the UI language. The agent instruction stays as is. */
export function analysisExchangeInstructions(
  exchange: ManualAnalysisExchange,
  t: ExchangeTranslate,
): string {
  return [
    t('promptWizard.exchange.instructions.title'),
    '',
    ...(exchange.referenceImageFilename
      ? [
          // Two files, the result first and the reference second.
          t('promptWizard.exchange.instructions.attachTwo', {
            result: exchange.imageFilename,
            reference: exchange.referenceImageFilename,
          }),
          t('promptWizard.exchange.instructions.onlyImages'),
        ]
      : [
          t('promptWizard.exchange.instructions.attach', { filename: exchange.imageFilename }),
          t('promptWizard.exchange.instructions.onlyImage'),
        ]),
    t('promptWizard.exchange.instructions.noCommands'),
    t('promptWizard.exchange.instructions.json'),
    t('promptWizard.exchange.instructions.noExtra'),
    t('promptWizard.exchange.instructions.distinguish'),
    '',
    t('promptWizard.exchange.instructions.ids'),
    JSON.stringify(
      { schemaVersion: 1, requestId: exchange.requestId, imageSha256: exchange.imageSha256 },
      null,
      2,
    ),
    '',
    t('promptWizard.exchange.instructions.report'),
    exchange.request.systemInstruction,
    '',
    t('promptWizard.exchange.instructions.schema'),
    JSON.stringify(exchange.request.outputSchema, null, 2),
    '',
    t('promptWizard.exchange.instructions.save'),
  ].join('\n');
}

export async function analysisExchangeFiles(
  exchange: ManualAnalysisExchange,
  imageBase64: string,
  t: ExchangeTranslate,
  /** Scope `comparison`: the reference, the package's second image. */
  referenceBase64?: string,
): Promise<ExchangeFile[]> {
  if ((await imageDigest(imageBase64)) !== exchange.imageSha256)
    throw new AnalysisContractError('image_changed');
  if (
    Boolean(exchange.referenceImageFilename) !== Boolean(referenceBase64) ||
    (referenceBase64 && (await imageDigest(referenceBase64)) !== exchange.referenceImageSha256)
  )
    throw new AnalysisContractError('image_changed');
  const encoder = new TextEncoder();
  const responseSchema = {
    type: 'object',
    additionalProperties: false,
    required: ['schemaVersion', 'requestId', 'imageSha256', 'report'],
    properties: {
      schemaVersion: { type: 'integer', const: 1 },
      requestId: { type: 'string', const: exchange.requestId },
      imageSha256: { type: 'string', const: exchange.imageSha256 },
      report: exchange.request.outputSchema,
    },
  };
  return [
    { name: exchange.imageFilename, data: decodeImageBytes(imageBase64) },
    ...(referenceBase64 && exchange.referenceImageFilename
      ? [{ name: exchange.referenceImageFilename, data: decodeImageBytes(referenceBase64) }]
      : []),
    { name: 'INSTRUCTIONS.txt', data: encoder.encode(analysisExchangeInstructions(exchange, t)) },
    { name: 'response.schema.json', data: encoder.encode(JSON.stringify(responseSchema, null, 2)) },
    { name: 'request.json', data: encoder.encode(JSON.stringify(exchange, null, 2)) },
  ];
}

/** Checks the answer's envelope against its package and returns the report inside. */
function exchangeReport(
  text: string,
  exchange: ManualAnalysisExchange,
  currentImageSha256: string,
): unknown {
  if (exchange.status !== 'prepared') throw new AnalysisContractError('already_imported');
  if (currentImageSha256 !== exchange.imageSha256) throw new AnalysisContractError('image_changed');
  if (!isImportableExchange(exchange)) throw new AnalysisContractError('outdated_package');
  if (new TextEncoder().encode(text).byteLength > MAX_ANALYSIS_OUTPUT_BYTES)
    throw new AnalysisContractError('report_too_large');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new AnalysisContractError('not_json');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new AnalysisContractError('not_object');
  const response = value as Record<string, unknown>;
  if (
    Object.keys(response).some(
      (key) => !['schemaVersion', 'requestId', 'imageSha256', 'report'].includes(key),
    ) ||
    response.schemaVersion !== 1 ||
    response.requestId !== exchange.requestId ||
    response.imageSha256 !== exchange.imageSha256
  ) {
    throw new AnalysisContractError('request_mismatch');
  }
  return response.report;
}

/** The answer to a full-report package. A v2 report reads (see `normalizeVisualAnalysisOutput`). */
export function importAnalysisExchangeReport(
  text: string,
  exchange: ManualAnalysisExchange,
  currentImageSha256: string,
): AnalysisResult {
  if ((exchange.request.scope ?? 'full') !== 'full')
    throw new AnalysisContractError('scope_mismatch');
  return normalizeVisualAnalysisOutput(exchangeReport(text, exchange, currentImageSha256), {
    ...exchange.normalization,
    providerId: exchange.providerId,
  });
}

/** The answer to a bounded package (`element`, `transferable_style` or `comparison`). */
export function importScopedExchangeReport(
  text: string,
  exchange: ManualAnalysisExchange,
  currentImageSha256: string,
): ScopedAnalysisResult {
  const scope = exchange.request.scope;
  if (!scope || scope === 'full') throw new AnalysisContractError('scope_mismatch');
  return normalizeScopedAnalysisOutput(exchangeReport(text, exchange, currentImageSha256), scope);
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** A small standards-compliant ZIP writer (stored entries), with no remote dependency. */
export function createExchangeZip(files: ExchangeFile[]): Blob {
  if (
    files.length > 16 ||
    files.reduce((sum, file) => sum + file.data.length, 0) > 16 * 1024 * 1024
  )
    throw new AnalysisContractError('package_too_large');
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(file.name))
      throw new AnalysisContractError('invalid_file_name');
    const name = new TextEncoder().encode(file.name);
    const crc = crc32(file.data);
    const header = new Uint8Array(30 + name.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x800, true);
    view.setUint16(12, 33, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, file.data.length, true);
    view.setUint32(22, file.data.length, true);
    view.setUint16(26, name.length, true);
    header.set(name, 30);
    local.push(header, file.data);
    const directory = new Uint8Array(46 + name.length);
    const entry = new DataView(directory.buffer);
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x800, true);
    entry.setUint16(14, 33, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, file.data.length, true);
    entry.setUint32(24, file.data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    directory.set(name, 46);
    central.push(directory);
    offset += header.length + file.data.length;
  }
  const end = new Uint8Array(22);
  const ending = new DataView(end.buffer);
  ending.setUint32(0, 0x06054b50, true);
  ending.setUint16(8, files.length, true);
  ending.setUint16(10, files.length, true);
  ending.setUint32(
    12,
    central.reduce((sum, entry) => sum + entry.length, 0),
    true,
  );
  ending.setUint32(16, offset, true);
  return new Blob(
    [...local, ...central, end].map((data) => data.slice().buffer),
    { type: 'application/zip' },
  );
}
