import {
  isAnalysisProviderId,
  VISUAL_ANALYSIS_SCHEMA_VERSION,
  type AnalysisJsonSchema,
  type AnalysisNormalizationOptions,
  type AnalysisProviderOutput,
  type AnalysisProviderPrompt,
  type AnalysisResult,
} from './contracts';
import { createAnalysisOutputSchema } from './schema';
import type { PromptElement, VisualAnalysis } from '../../types/session';
import {
  MOTION_INTENSITIES,
  type MotionIntensity,
  type VideoPromptSet,
  type VideoTake,
} from '../../types/ai';
import { resolveVideoTarget, videoGeneratorsOfFamily } from '../video/generators';

export const MAX_ANALYSIS_OUTPUT_BYTES = 2 * 1024 * 1024;

export class VisualAnalysisValidationError extends Error {
  constructor(message: string) {
    super(`El informe del cliente no es válido: ${message}`);
    this.name = 'VisualAnalysisValidationError';
  }
}

function fail(path: string, message: string): never {
  throw new VisualAnalysisValidationError(`${path}: ${message}`);
}

/** Reject non-JSON objects before reading fields, including accessors and cycles. */
const assertBoundedJson = (input: unknown): void => {
  let bytes = 0;
  let nodes = 0;
  const ancestors = new Set<object>();
  const visit = (value: unknown, path: string, depth: number): void => {
    if (++nodes > 40_000 || depth > 24) fail(path, 'estructura demasiado compleja.');
    if (typeof value === 'string') bytes += new TextEncoder().encode(value).byteLength;
    else if (typeof value === 'number') {
      if (!Number.isFinite(value)) fail(path, 'el número debe ser finito.');
      bytes += 24;
    } else if (value === null || typeof value === 'boolean') bytes += 5;
    else if (typeof value === 'object') {
      if (ancestors.has(value)) fail(path, 'referencia circular.');
      if (
        !Array.isArray(value) &&
        ![Object.prototype, null].includes(Object.getPrototypeOf(value))
      ) {
        fail(path, 'se esperaba un objeto JSON simple.');
      }
      if (Array.isArray(value)) {
        const keys = Object.keys(value);
        if (
          keys.length !== value.length ||
          keys.some((key) => !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length)
        ) {
          fail(path, 'lista incompleta o con propiedades no JSON.');
        }
      }
      ancestors.add(value);
      const descriptors = Object.getOwnPropertyDescriptors(value);
      if (Reflect.ownKeys(value).some((key) => typeof key !== 'string'))
        fail(path, 'clave no JSON.');
      for (const [key, descriptor] of Object.entries(descriptors)) {
        if (Array.isArray(value) && key === 'length') continue;
        if (['__proto__', 'prototype', 'constructor'].includes(key))
          fail(path, 'clave no permitida.');
        if (!Object.prototype.hasOwnProperty.call(descriptor, 'value') || !descriptor.enumerable) {
          fail(path, 'propiedad no JSON.');
        }
        bytes += key.length + 4;
        visit(descriptor.value, `${path}.${key}`, depth + 1);
      }
      ancestors.delete(value);
    } else fail(path, 'valor no JSON.');
    if (bytes > MAX_ANALYSIS_OUTPUT_BYTES) fail(path, 'respuesta demasiado grande.');
  };
  visit(input, 'result', 0);
};

export const validateAnalysisSchema = (
  input: unknown,
  schema: AnalysisJsonSchema,
  path = 'result',
): void => {
  switch (schema.type) {
    case 'object': {
      if (typeof input !== 'object' || input === null || Array.isArray(input))
        fail(path, 'se esperaba un objeto.');
      const value = input as Record<string, unknown>;
      for (const key of schema.required ?? []) {
        if (!Object.prototype.hasOwnProperty.call(value, key))
          fail(`${path}.${key}`, 'campo requerido.');
      }
      for (const [key, item] of Object.entries(value)) {
        const property =
          schema.properties && Object.prototype.hasOwnProperty.call(schema.properties, key)
            ? schema.properties[key]
            : undefined;
        if (!property && schema.additionalProperties === false)
          fail(`${path}.${key}`, 'campo no reconocido.');
        if (property) validateAnalysisSchema(item, property, `${path}.${key}`);
      }
      return;
    }
    case 'array': {
      if (!Array.isArray(input)) fail(path, 'se esperaba una lista.');
      if (schema.minItems !== undefined && input.length < schema.minItems)
        fail(path, 'faltan elementos.');
      if (schema.maxItems !== undefined && input.length > schema.maxItems)
        fail(path, 'demasiados elementos.');
      if (schema.items)
        input.forEach((item, index) =>
          validateAnalysisSchema(item, schema.items!, `${path}[${index}]`),
        );
      return;
    }
    case 'string': {
      if (typeof input !== 'string') fail(path, 'se esperaba texto.');
      if (schema.minLength !== undefined && input.trim().length < schema.minLength)
        fail(path, 'texto vacío.');
      if (schema.maxLength !== undefined && input.length > schema.maxLength)
        fail(path, 'texto demasiado largo.');
      if (schema.pattern && !new RegExp(schema.pattern).test(input))
        fail(path, 'formato de texto incorrecto.');
      break;
    }
    case 'number':
    case 'integer': {
      if (typeof input !== 'number' || !Number.isFinite(input))
        fail(path, 'se esperaba un número finito.');
      if (schema.type === 'integer' && !Number.isInteger(input))
        fail(path, 'se esperaba un entero.');
      if (schema.minimum !== undefined && input < schema.minimum)
        fail(path, 'número inferior al mínimo.');
      if (schema.maximum !== undefined && input > schema.maximum)
        fail(path, 'número superior al máximo.');
      break;
    }
    case 'boolean':
      if (typeof input !== 'boolean') fail(path, 'se esperaba verdadero o falso.');
      break;
  }
  if (schema.enum && !schema.enum.some((value) => value === input))
    fail(path, 'valor no reconocido.');
};

const parseOutput = (raw: unknown): unknown => {
  let input = raw;
  if (typeof raw === 'string') {
    if (new TextEncoder().encode(raw).byteLength > MAX_ANALYSIS_OUTPUT_BYTES) {
      fail('result', 'respuesta demasiado grande.');
    }
    const trimmed = raw.trim();
    // Accept one complete fenced JSON document, never salvage a truncated report.
    const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
    try {
      input = JSON.parse(fenced ? fenced[1] : trimmed);
    } catch {
      fail('result', 'se esperaba un documento JSON completo.');
    }
  }
  assertBoundedJson(input);
  return input;
};

const assertBoxes = (objects: readonly { box_2d: number[] }[], path: string): void => {
  objects.forEach(({ box_2d: [top, left, bottom, right] }, index) => {
    if (top >= bottom || left >= right)
      fail(`${path}[${index}].box_2d`, 'los límites están invertidos o vacíos.');
  });
};

function assertProviderOutput(
  input: unknown,
  options: AnalysisNormalizationOptions,
  videoFamily: VideoPromptSet['family'],
): asserts input is AnalysisProviderOutput {
  validateAnalysisSchema(input, createAnalysisOutputSchema({ ...options, videoFamily }));
}

const createId = (prefix: string, now: number, index: number): string => {
  const random =
    globalThis.crypto?.randomUUID?.() ?? `${Math.random().toString(36).slice(2)}-${index}`;
  return `${prefix}-${now}-${random}`;
};

/** Builds `contentVideo` from the agent's three takes and the target the request used. */
const toVideoPromptSet = (
  takes: AnalysisProviderPrompt['content_video'],
  target: ReturnType<typeof resolveVideoTarget>,
  promptIndex: number,
): VideoPromptSet => {
  const byLevel = new Map(takes.map((take) => [take.intensity, take]));
  if (byLevel.size !== MOTION_INTENSITIES.length) {
    fail(`result.prompts[${promptIndex}].content_video`, 'cada intensidad debe aparecer una vez.');
  }
  const intensity = (level: MotionIntensity): VideoTake => ({
    text: byLevel.get(level)!.text,
    anchor: byLevel.get(level)!.anchor,
    shots: byLevel.get(level)!.shots.map((shot, index) => ({
      id: `shot-${promptIndex + 1}-${level}-${index + 1}`,
      action: shot.action,
      camera: shot.camera,
      energy: shot.energy,
    })),
  });
  const { generator } = target;
  return {
    family: generator.family,
    generatorId: generator.id,
    ...(target.durationSeconds === undefined ? {} : { durationSeconds: target.durationSeconds }),
    cameraTags: target.cameraTags,
    compatibleGeneratorIds: videoGeneratorsOfFamily(generator.family).map(({ id }) => id),
    intensities: Object.fromEntries(
      MOTION_INTENSITIES.map((level) => [level, intensity(level)]),
    ) as VideoPromptSet['intensities'],
  };
};

export const normalizeVisualAnalysisOutput = (
  raw: unknown,
  options: AnalysisNormalizationOptions = {},
): AnalysisResult => {
  const input = parseOutput(raw);
  const videoTarget = resolveVideoTarget(options.video);
  assertProviderOutput(input, options, videoTarget.generator.family);
  const output = structuredClone(input);
  assertBoxes(
    (output.elements ?? []).filter(
      (item): item is typeof item & { box_2d: [number, number, number, number] } => !!item.box_2d,
    ),
    'result.elements',
  );
  assertBoxes(output.visualAnalysis.crops ?? [], 'result.visualAnalysis.crops');
  const nodes = output.visualAnalysis.sceneGraph.nodes;
  if (new Set(nodes.map(({ id }) => id)).size !== nodes.length) {
    fail('result.visualAnalysis.sceneGraph.nodes', 'identificadores duplicados.');
  }
  const knownNodes = new Set(nodes.flatMap(({ id, label }) => [id, label]));
  for (const relationship of output.visualAnalysis.sceneGraph.relationships) {
    if (!knownNodes.has(relationship.source) || !knownNodes.has(relationship.target)) {
      fail('result.visualAnalysis.sceneGraph.relationships', 'referencia a un nodo inexistente.');
    }
  }
  const providerId = options.providerId ?? 'claude-code';
  if (!isAnalysisProviderId(providerId)) fail('providerId', 'cliente no reconocido.');
  const now = options.now ?? Date.now();
  if (!Number.isFinite(now) || now < 0) fail('analyzedAt', 'fecha inválida.');
  const visualAnalysis: VisualAnalysis = {
    harmony: { scheme: '', description: '', psychological_impact: '' },
    aesthetic: { primary_style: '', fusion_technique: '', influences: [], visual_balance: '' },
    surfaces: [],
    temporal: {
      camera_movement: '',
      pacing: '',
      motion_intensity: '',
      pre_event_inference: '',
      post_event_prediction: '',
      kinetic_energy: '',
    },
    actors: [],
    keywords: [],
    replication_guide: '',
    ...output.visualAnalysis,
  };
  return {
    sessionTitle: output.sessionTitle,
    ...(output.technicalAnalysis !== undefined
      ? { technicalAnalysis: output.technicalAnalysis }
      : {}),
    visualAnalysis,
    results: (output.prompts ?? []).map((prompt, index) => ({
      id: createId('prompt', now, index),
      title: prompt.title,
      content: prompt.content_t2i,
      contentT2I: prompt.content_t2i,
      contentI2I: prompt.content_i2i,
      contentVideo: toVideoPromptSet(prompt.content_video, videoTarget, index),
      timestamp: now,
      tags: [...new Set(prompt.tags)],
      trace: {
        templateId: options.intent ?? 'visual-analysis-v1',
        appliedMethods: ['visual-analysis', 'validated-output'],
        providerId,
      },
      origin: {
        preset: options.preset,
        format: options.formats?.length
          ? options.formats[index % options.formats.length]
          : undefined,
        detailLevel: options.detailLevel,
        styles: options.styles,
      },
    })),
    elements: (output.elements ?? []).map((item, index): PromptElement => ({
      id: createId('element', now, index),
      kind: item.kind,
      label: item.label,
      prompt: item.prompt,
      selected: true,
      ...(item.box_2d ? { box_2d: [...item.box_2d] as PromptElement['box_2d'] } : {}),
      ...(item.confidence === undefined ? {} : { confidence: item.confidence }),
      origin: 'analysis',
      generations: [],
    })),
    detectedTags: [...new Set(output.detectedTags)],
    ...(output.sceneComposition ? { sceneComposition: output.sceneComposition } : {}),
    provenance: {
      schemaVersion: VISUAL_ANALYSIS_SCHEMA_VERSION,
      providerId,
      ...(options.model ? { model: options.model } : {}),
      analyzedAt: now,
    },
  };
};
