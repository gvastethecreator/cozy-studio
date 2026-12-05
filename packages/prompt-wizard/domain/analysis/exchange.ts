import {
  isAnalysisProviderId,
  VISUAL_ANALYSIS_SCHEMA_VERSION,
  type AnalysisNormalizationOptions,
  type AnalysisProviderId,
  type AnalysisResult,
  type VisualAnalysisRequest,
} from './contracts';
import { MAX_ANALYSIS_OUTPUT_BYTES, normalizeVisualAnalysisOutput } from './validation';
import type { WizardMessageKey } from '../../i18n';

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
  createdAt: number;
  status: 'prepared' | 'imported';
  importedAt?: number;
  request: Pick<
    VisualAnalysisRequest,
    'schemaVersion' | 'providerId' | 'systemInstruction' | 'outputSchema'
  >;
  normalization: AnalysisNormalizationOptions;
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
    throw new Error('La imagen del paquete no tiene una codificación válida.');
  }
  const binary = atob(base64);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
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
  if (!sessionId || sessionId.length > 200) throw new Error('Selecciona una sesión local.');
  if (!isAnalysisProviderId(request.providerId))
    throw new Error('El cliente de análisis no es válido.');
  const extension = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
  }[request.image.mimeType];
  if (!extension) throw new Error('El intercambio admite imágenes PNG, JPEG, WebP o GIF.');
  return {
    schemaVersion: 1,
    requestId: `analysis-${crypto.randomUUID()}`,
    sessionId,
    providerId: request.providerId,
    imageSha256: await imageDigest(request.image.base64),
    imageFilename: `reference.${extension}`,
    createdAt: Date.now(),
    status: 'prepared',
    request: {
      schemaVersion: request.schemaVersion,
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
    t('promptWizard.exchange.instructions.attach', { filename: exchange.imageFilename }),
    t('promptWizard.exchange.instructions.onlyImage'),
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
): Promise<ExchangeFile[]> {
  if ((await imageDigest(imageBase64)) !== exchange.imageSha256)
    throw new Error('La imagen cambió desde que se preparó el paquete.');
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
    { name: 'INSTRUCTIONS.txt', data: encoder.encode(analysisExchangeInstructions(exchange, t)) },
    { name: 'response.schema.json', data: encoder.encode(JSON.stringify(responseSchema, null, 2)) },
    { name: 'request.json', data: encoder.encode(JSON.stringify(exchange, null, 2)) },
  ];
}

export function importAnalysisExchangeReport(
  text: string,
  exchange: ManualAnalysisExchange,
  currentImageSha256: string,
): AnalysisResult {
  if (exchange.status !== 'prepared')
    throw new Error('Este paquete ya fue importado. Prepara otro para un análisis nuevo.');
  if (currentImageSha256 !== exchange.imageSha256)
    throw new Error('La imagen de la sesión cambió. Prepara un nuevo paquete.');
  if (exchange.request.schemaVersion !== VISUAL_ANALYSIS_SCHEMA_VERSION)
    throw new Error('Este paquete usa un informe anterior. Prepara un paquete nuevo.');
  if (new TextEncoder().encode(text).byteLength > MAX_ANALYSIS_OUTPUT_BYTES)
    throw new Error('El informe excede 2 MiB.');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('Importa el documento JSON completo, sin texto adicional.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('El informe debe ser un objeto JSON.');
  const response = value as Record<string, unknown>;
  if (
    Object.keys(response).some(
      (key) => !['schemaVersion', 'requestId', 'imageSha256', 'report'].includes(key),
    ) ||
    response.schemaVersion !== 1 ||
    response.requestId !== exchange.requestId ||
    response.imageSha256 !== exchange.imageSha256
  ) {
    throw new Error('El informe corresponde a otra solicitud, imagen o versión del contrato.');
  }
  return normalizeVisualAnalysisOutput(response.report, {
    ...exchange.normalization,
    providerId: exchange.providerId,
  });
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
    throw new Error('El paquete excede el límite permitido.');
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(file.name))
      throw new Error('Nombre de archivo inválido en el paquete.');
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
