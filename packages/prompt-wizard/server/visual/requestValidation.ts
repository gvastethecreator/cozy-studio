import {
  VISUAL_ANALYSIS_SCHEMA_VERSION,
  type VisualAnalysisRequest,
} from '../../domain/analysis/contracts';
import { VIDEO_FAMILIES } from '../../domain/video/generators';
import type { VideoFamily } from '../../types/ai';
import {
  isCustomAcpId,
  OLLAMA_MODEL_NAME,
  parseAnalysisProviderId,
} from '../../domain/analysis/providers';
import { createAnalysisOutputSchema } from '../../domain/analysis/schema';
import { isDeepStrictEqual } from 'node:util';

export const MAX_VISUAL_REQUEST_BYTES = 8 * 1024 * 1024;
export const MAX_VISUAL_IMAGE_BYTES = 5 * 1024 * 1024;

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertSchema(value: unknown, depth = 0): void {
  if (depth > 18 || !record(value)) throw new Error('Esquema de informe inválido.');
  const allowed = new Set([
    'type',
    'description',
    'properties',
    'required',
    'items',
    'additionalProperties',
    'minItems',
    'maxItems',
    'minLength',
    'maxLength',
    'minimum',
    'maximum',
    'pattern',
    'enum',
    'anyOf',
    'const',
  ]);
  if (Object.keys(value).some((key) => !allowed.has(key)))
    throw new Error('El esquema contiene directivas no permitidas.');
  if (value.properties !== undefined) {
    if (!record(value.properties) || Object.keys(value.properties).length > 100)
      throw new Error('Esquema de informe inválido.');
    for (const [key, child] of Object.entries(value.properties)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key))
        throw new Error('Esquema de informe inválido.');
      assertSchema(child, depth + 1);
    }
  }
  if (value.items !== undefined) assertSchema(value.items, depth + 1);
  if (value.anyOf !== undefined) {
    if (!Array.isArray(value.anyOf) || value.anyOf.length > 10)
      throw new Error('Esquema de informe inválido.');
    for (const child of value.anyOf) assertSchema(child, depth + 1);
  }
  if (value.additionalProperties !== undefined && typeof value.additionalProperties !== 'boolean')
    throw new Error('Esquema de informe inválido.');
}

export function validateVisualRequest(value: unknown): VisualAnalysisRequest {
  const localProviders = new Set(['claude-code', 'codex', 'opencode', 'ollama']);
  const providerId = record(value) ? parseAnalysisProviderId(value.providerId) : undefined;
  if (
    !record(value) ||
    value.schemaVersion !== VISUAL_ANALYSIS_SCHEMA_VERSION ||
    !providerId ||
    (!localProviders.has(providerId) && !isCustomAcpId(providerId)) ||
    Object.keys(value).some(
      (key) =>
        ![
          'schemaVersion',
          'providerId',
          'image',
          'systemInstruction',
          'outputSchema',
          'model',
        ].includes(key),
    )
  ) {
    throw new Error(
      'Esta ruta acepta solicitudes visuales de Claude Code, Codex, OpenCode u Ollama.',
    );
  }
  if (
    providerId === 'ollama'
      ? typeof value.model !== 'string' || !OLLAMA_MODEL_NAME.test(value.model)
      : value.model !== undefined
  ) {
    throw new Error('Elige un modelo de visión instalado en Ollama.');
  }
  if (
    !record(value.image) ||
    Object.keys(value.image).some((key) => !['mimeType', 'base64'].includes(key))
  ) {
    throw new Error('Adjunta los bytes de una imagen; no se admiten rutas de archivos.');
  }
  const { mimeType, base64 } = value.image;
  if (
    !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(String(mimeType)) ||
    typeof base64 !== 'string' ||
    base64.length < 16 ||
    base64.length > Math.ceil(MAX_VISUAL_IMAGE_BYTES / 3) * 4 ||
    base64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
  ) {
    throw new Error('Usa una imagen PNG, JPEG, WebP o GIF de hasta 5 MiB.');
  }
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > MAX_VISUAL_IMAGE_BYTES || bytes.toString('base64') !== base64)
    throw new Error('La imagen excede el límite o su codificación no es válida.');
  const validMagic =
    mimeType === 'image/png'
      ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : mimeType === 'image/jpeg'
        ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        : mimeType === 'image/gif'
          ? ['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString('ascii'))
          : bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
            bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  if (!validMagic) throw new Error('El contenido del archivo no coincide con su tipo de imagen.');
  if (
    typeof value.systemInstruction !== 'string' ||
    !value.systemInstruction.trim() ||
    value.systemInstruction.length > 64_000
  ) {
    throw new Error('Las instrucciones del análisis están vacías o son demasiado largas.');
  }
  if (!record(value.outputSchema) || JSON.stringify(value.outputSchema).length > 64_000)
    throw new Error('El esquema del informe es inválido o demasiado grande.');
  assertSchema(value.outputSchema);
  if (
    !record(value.outputSchema) ||
    value.outputSchema.type !== 'object' ||
    !record(value.outputSchema.properties) ||
    !value.outputSchema.properties.visualAnalysis ||
    !value.outputSchema.properties.sessionTitle
  ) {
    throw new Error('La solicitud no contiene el esquema visual de Prompt Wizard.');
  }
  const required = value.outputSchema.required;
  const prompts = value.outputSchema.properties.prompts;
  if (!Array.isArray(required) || !record(prompts))
    throw new Error('Falta el contrato del informe.');
  const count = prompts.minItems;
  // Only accept the schema shipped with the application. A browser cannot supply
  // an arbitrary schema, references, regular expressions, or provider authority.
  const options = {
    generateTechnicalReport: required.includes('technicalAnalysis'),
    generateGeneralPrompts: required.includes('prompts'),
  };
  const canonical = (videoFamily: VideoFamily) =>
    createAnalysisOutputSchema({
      ...options,
      ...(typeof count === 'number' && prompts.maxItems === count
        ? { expectedPromptCount: count }
        : {}),
      videoFamily,
    });
  if (!VIDEO_FAMILIES.some((family) => isDeepStrictEqual(value.outputSchema, canonical(family))))
    throw new Error('El esquema no coincide con la versión de Prompt Wizard instalada.');
  return value as unknown as VisualAnalysisRequest;
}
