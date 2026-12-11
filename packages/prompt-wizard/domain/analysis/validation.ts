import {
  AnalysisContractError,
  isAnalysisProviderId,
  VISUAL_ANALYSIS_SCHEMA_VERSION,
  type AnalysisJsonSchema,
  type AnalysisNormalizationOptions,
  type AnalysisProviderOutput,
  type AnalysisProviderPrompt,
  type AnalysisResult,
  type AnalysisScope,
  type ChatPromptFormat,
  type ScopedAnalysisResult,
} from './contracts';
import {
  createAnalysisOutputSchema,
  createRequestOutputSchema,
  TRANSFERABLE_STYLE_V2_FIELDS,
  TRANSFERABLE_STYLE_V3_FIELDS,
  type BoundedAnalysisScope,
} from './schema';
import type { PromptElement, VisualAnalysis } from '../../types/session';
import {
  MOTION_INTENSITIES,
  type MotionIntensity,
  type VideoPromptSet,
  type VideoTake,
} from '../../types/ai';
import { resolveVideoTarget, videoGeneratorsOfFamily } from '../video/generators';

export const MAX_ANALYSIS_OUTPUT_BYTES = 2 * 1024 * 1024;

/**
 * Report sections retired with schema v3. A v2 report that still has them reads; stored
 * sessions drop them through `stripRetiredVisualAnalysisFields`.
 */
export const RETIRED_VISUAL_ANALYSIS_FIELDS = [
  'temporal',
  'harmony',
  'actors',
  'keywords',
  'replication_guide',
] as const;

/** `path` and `reason` are English, for logs and the UI's detail line. They never carry content. */
export class VisualAnalysisValidationError extends AnalysisContractError {
  constructor(
    readonly path: string,
    readonly reason: string,
  ) {
    super('report_invalid', `${path}: ${reason}`);
    this.name = 'VisualAnalysisValidationError';
  }
}

function fail(path: string, reason: string): never {
  throw new VisualAnalysisValidationError(path, reason);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** A copy of a stored or received `visualAnalysis` without the sections v3 retired. */
export function stripRetiredVisualAnalysisFields(
  visualAnalysis: Record<string, unknown>,
): Record<string, unknown> {
  const next = { ...visualAnalysis };
  for (const field of RETIRED_VISUAL_ANALYSIS_FIELDS) delete next[field];
  return next;
}

/** Reject non-JSON objects before reading fields, including accessors and cycles. */
const assertBoundedJson = (input: unknown): void => {
  let bytes = 0;
  let nodes = 0;
  const ancestors = new Set<object>();
  const visit = (value: unknown, path: string, depth: number): void => {
    if (++nodes > 40_000 || depth > 24) fail(path, 'structure too complex');
    if (typeof value === 'string') bytes += new TextEncoder().encode(value).byteLength;
    else if (typeof value === 'number') {
      if (!Number.isFinite(value)) fail(path, 'number must be finite');
      bytes += 24;
    } else if (value === null || typeof value === 'boolean') bytes += 5;
    else if (typeof value === 'object') {
      if (ancestors.has(value)) fail(path, 'circular reference');
      if (
        !Array.isArray(value) &&
        ![Object.prototype, null].includes(Object.getPrototypeOf(value))
      ) {
        fail(path, 'expected a plain JSON object');
      }
      if (Array.isArray(value)) {
        const keys = Object.keys(value);
        if (
          keys.length !== value.length ||
          keys.some((key) => !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length)
        ) {
          fail(path, 'sparse list or non-JSON list property');
        }
      }
      ancestors.add(value);
      const descriptors = Object.getOwnPropertyDescriptors(value);
      if (Reflect.ownKeys(value).some((key) => typeof key !== 'string')) fail(path, 'non-JSON key');
      for (const [key, descriptor] of Object.entries(descriptors)) {
        if (Array.isArray(value) && key === 'length') continue;
        if (['__proto__', 'prototype', 'constructor'].includes(key)) fail(path, 'forbidden key');
        if (!Object.prototype.hasOwnProperty.call(descriptor, 'value') || !descriptor.enumerable) {
          fail(path, 'non-JSON property');
        }
        bytes += key.length + 4;
        visit(descriptor.value, `${path}.${key}`, depth + 1);
      }
      ancestors.delete(value);
    } else fail(path, 'non-JSON value');
    if (bytes > MAX_ANALYSIS_OUTPUT_BYTES) fail(path, 'answer too large');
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
      if (!isRecord(input)) fail(path, 'expected an object');
      for (const key of schema.required ?? []) {
        if (!Object.prototype.hasOwnProperty.call(input, key))
          fail(`${path}.${key}`, 'required field');
      }
      for (const [key, item] of Object.entries(input)) {
        const property =
          schema.properties && Object.prototype.hasOwnProperty.call(schema.properties, key)
            ? schema.properties[key]
            : undefined;
        if (!property && schema.additionalProperties === false)
          fail(`${path}.${key}`, 'unknown field');
        if (property) validateAnalysisSchema(item, property, `${path}.${key}`);
      }
      return;
    }
    case 'array': {
      if (!Array.isArray(input)) fail(path, 'expected a list');
      if (schema.minItems !== undefined && input.length < schema.minItems)
        fail(path, 'too few items');
      if (schema.maxItems !== undefined && input.length > schema.maxItems)
        fail(path, 'too many items');
      if (schema.items)
        input.forEach((item, index) =>
          validateAnalysisSchema(item, schema.items!, `${path}[${index}]`),
        );
      return;
    }
    case 'string': {
      if (typeof input !== 'string') fail(path, 'expected text');
      if (schema.minLength !== undefined && input.trim().length < schema.minLength)
        fail(path, 'empty text');
      if (schema.maxLength !== undefined && input.length > schema.maxLength)
        fail(path, 'text too long');
      if (schema.pattern && !new RegExp(schema.pattern).test(input))
        fail(path, 'wrong text format');
      break;
    }
    case 'number':
    case 'integer': {
      if (typeof input !== 'number' || !Number.isFinite(input))
        fail(path, 'expected a finite number');
      if (schema.type === 'integer' && !Number.isInteger(input)) fail(path, 'expected an integer');
      if (schema.minimum !== undefined && input < schema.minimum)
        fail(path, 'number below minimum');
      if (schema.maximum !== undefined && input > schema.maximum)
        fail(path, 'number above maximum');
      break;
    }
    case 'boolean':
      if (typeof input !== 'boolean') fail(path, 'expected true or false');
      break;
  }
  if (schema.enum && !schema.enum.some((value) => value === input)) fail(path, 'unknown value');
};

/** Parses and bounds the answer, and returns a copy the caller may change. */
const parseOutput = (raw: unknown): unknown => {
  let input = raw;
  if (typeof raw === 'string') {
    if (new TextEncoder().encode(raw).byteLength > MAX_ANALYSIS_OUTPUT_BYTES) {
      fail('result', 'answer too large');
    }
    const trimmed = raw.trim();
    // Accept one complete fenced JSON document, never salvage a truncated report.
    const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
    try {
      input = JSON.parse(fenced ? fenced[1] : trimmed);
    } catch {
      fail('result', 'expected one complete JSON document');
    }
  }
  assertBoundedJson(input);
  return structuredClone(input);
};

/**
 * What a full report must have to be read. The agent's schema asks for all eight style fields; a
 * report without `transferableStyle` or without the four v3 fields (a v2 report, a manual answer)
 * still reads, and the missing fields stay pending in the style editor.
 */
const readingSchema = (
  options: AnalysisNormalizationOptions,
  videoFamily: VideoPromptSet['family'],
): AnalysisJsonSchema => {
  const schema = createAnalysisOutputSchema({ ...options, videoFamily });
  const visual = schema.properties!.visualAnalysis;
  visual.required = visual.required!.filter((key) => key !== 'transferableStyle');
  visual.properties!.transferableStyle.required = [...TRANSFERABLE_STYLE_V2_FIELDS];
  return schema;
};

/** Drops retired sections and the v3 style fields that are not usable text. Changes `input`. */
const prepareReport = (input: unknown, schema: AnalysisJsonSchema): void => {
  if (!isRecord(input) || !isRecord(input.visualAnalysis)) return;
  const visual = stripRetiredVisualAnalysisFields(input.visualAnalysis);
  const style = visual.transferableStyle;
  if (isRecord(style)) {
    const fields = schema.properties!.visualAnalysis.properties!.transferableStyle.properties!;
    for (const field of TRANSFERABLE_STYLE_V3_FIELDS) {
      if (!(field in style)) continue;
      try {
        validateAnalysisSchema(style[field], fields[field]);
      } catch {
        delete style[field];
      }
    }
  }
  input.visualAnalysis = visual;
};

function assertProviderOutput(
  input: unknown,
  options: AnalysisNormalizationOptions,
  videoFamily: VideoPromptSet['family'],
): asserts input is AnalysisProviderOutput {
  const schema = readingSchema(options, videoFamily);
  prepareReport(input, schema);
  validateAnalysisSchema(input, schema);
}

const assertBox = (box: readonly number[] | undefined, path: string): void => {
  if (!box) return;
  const [top, left, bottom, right] = box;
  if (top >= bottom || left >= right) fail(path, 'bounds are inverted or empty');
};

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
    fail(`result.prompts[${promptIndex}].content_video`, 'each intensity must appear once');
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

/**
 * Validates a full report (v3, or v2 without the retired sections) and turns it into the session's
 * shape with local ids. Throws `VisualAnalysisValidationError` before anything can be stored.
 */
export const normalizeVisualAnalysisOutput = (
  raw: unknown,
  options: AnalysisNormalizationOptions = {},
): AnalysisResult => {
  const output = parseOutput(raw);
  const videoTarget = resolveVideoTarget(options.video);
  assertProviderOutput(output, options, videoTarget.generator.family);
  (output.elements ?? []).forEach((item, index) =>
    assertBox(item.box_2d, `result.elements[${index}].box_2d`),
  );
  (output.visualAnalysis.crops ?? []).forEach((crop, index) =>
    assertBox(crop.box_2d, `result.visualAnalysis.crops[${index}].box_2d`),
  );
  const nodes = output.visualAnalysis.sceneGraph.nodes;
  if (new Set(nodes.map(({ id }) => id)).size !== nodes.length) {
    fail('result.visualAnalysis.sceneGraph.nodes', 'duplicate ids');
  }
  const knownNodes = new Set(nodes.flatMap(({ id, label }) => [id, label]));
  for (const relationship of output.visualAnalysis.sceneGraph.relationships) {
    if (!knownNodes.has(relationship.source) || !knownNodes.has(relationship.target)) {
      fail('result.visualAnalysis.sceneGraph.relationships', 'unknown node');
    }
  }
  const providerId = options.providerId ?? 'claude-code';
  if (!isAnalysisProviderId(providerId)) fail('providerId', 'unknown client');
  const now = options.now ?? Date.now();
  if (!Number.isFinite(now) || now < 0) fail('analyzedAt', 'invalid date');
  const visualAnalysis: VisualAnalysis = {
    aesthetic: { primary_style: '', fusion_technique: '', influences: [], visual_balance: '' },
    surfaces: [],
    ...output.visualAnalysis,
  };
  const prompts = output.prompts ?? [];
  const variants = options.selectedVariants ?? [];
  const firstVariant = prompts.length - variants.length;
  return {
    sessionTitle: output.sessionTitle,
    ...(output.technicalAnalysis !== undefined
      ? { technicalAnalysis: output.technicalAnalysis }
      : {}),
    visualAnalysis,
    results: prompts.map((prompt, index) => ({
      id: createId('prompt', now, index),
      title: prompt.title,
      content: prompt.content_t2i,
      contentT2I: prompt.content_t2i,
      contentI2I: prompt.content_i2i,
      contentVideo: toVideoPromptSet(prompt.content_video, videoTarget, index),
      timestamp: now,
      tags: [...new Set(prompt.tags)],
      trace: {
        templateId: `visual-analysis-v${VISUAL_ANALYSIS_SCHEMA_VERSION}`,
        appliedMethods: ['visual-analysis', 'validated-output'],
        providerId,
        // Variants come after the general prompts, in the order they were asked.
        ...(firstVariant >= 0 && index >= firstVariant
          ? { variant: variants[index - firstVariant] }
          : {}),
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

/** Validates the answer of a bounded scope. It carries no ids: the caller places it. */
export const normalizeScopedAnalysisOutput = (
  raw: unknown,
  scope: BoundedAnalysisScope,
): ScopedAnalysisResult => {
  const output = parseOutput(raw);
  validateAnalysisSchema(output, createRequestOutputSchema(scope));
  switch (scope) {
    case 'element': {
      const { prompt, box_2d, confidence } = output as {
        prompt: string;
        box_2d?: [number, number, number, number];
        confidence?: number;
      };
      assertBox(box_2d, 'result.box_2d');
      return {
        scope,
        element: {
          prompt,
          ...(box_2d ? { box_2d } : {}),
          ...(confidence === undefined ? {} : { confidence }),
        },
      };
    }
    case 'transferable_style':
      return {
        scope,
        transferableStyle: output as Extract<
          ScopedAnalysisResult,
          { scope: 'transferable_style' }
        >['transferableStyle'],
      };
    case 'comparison':
      return {
        scope,
        comparison: output as Extract<ScopedAnalysisResult, { scope: 'comparison' }>['comparison'],
      };
    case 'question':
    case 'compose':
    case 'variations': {
      const reply = output as {
        say: string;
        cards: {
          kind: 'prompt' | 'answer';
          title: string;
          text: string;
          format: string;
          axis: string;
        }[];
      };
      return {
        scope,
        reply: {
          say: reply.say.trim(),
          cards: reply.cards.map((card) => ({
            kind: card.kind,
            title: card.title.trim(),
            text: card.text.trim(),
            // A prompt card always has a format; an answer card never does.
            ...(card.kind === 'prompt'
              ? { format: card.format === 'none' ? 'natural' : (card.format as ChatPromptFormat) }
              : {}),
            ...(card.axis.trim() ? { axis: card.axis.trim() } : {}),
          })),
        },
      };
    }
  }
};

/** One entry for any scope: the route and the manual exchange validate through here. */
export function normalizeAnalysisOutput(
  raw: unknown,
  scope: AnalysisScope,
  options: AnalysisNormalizationOptions = {},
): AnalysisResult | ScopedAnalysisResult {
  return scope === 'full'
    ? normalizeVisualAnalysisOutput(raw, options)
    : normalizeScopedAnalysisOutput(raw, scope);
}
