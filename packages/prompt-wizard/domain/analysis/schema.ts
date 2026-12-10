import type { AnalysisJsonSchema, AnalysisScope } from './contracts';
import { TargetFamily } from '../../prompting/dsl/types';
import { MOTION_INTENSITIES, type VideoFamily } from '../../types/ai';
import {
  CAMERA_ANGLES,
  CAMERA_FRAMINGS,
  COMPOSITION_RULES,
  ELEMENT_KINDS,
} from '../../types/session';

const string = (maxLength = 16_000): AnalysisJsonSchema => ({ type: 'string', maxLength });
const number = (minimum = 0, maximum = 100): AnalysisJsonSchema => ({
  type: 'number',
  minimum,
  maximum,
});
const strings = (maxItems = 128): AnalysisJsonSchema => ({
  type: 'array',
  items: string(),
  maxItems,
});
const object = (
  properties: Record<string, AnalysisJsonSchema>,
  required: string[] = Object.keys(properties),
): AnalysisJsonSchema => ({ type: 'object', properties, required, additionalProperties: false });
const array = (items: AnalysisJsonSchema, maxItems = 128): AnalysisJsonSchema => ({
  type: 'array',
  items,
  maxItems,
});
const choice = (values: string[]): AnalysisJsonSchema => ({ type: 'string', enum: values });
const color: AnalysisJsonSchema = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', maxLength: 7 };
const box: AnalysisJsonSchema = {
  type: 'array',
  items: number(0, 1000),
  minItems: 4,
  maxItems: 4,
  description: '[ymin, xmin, ymax, xmax], normalized from 0 to 1000; minima must precede maxima.',
};
const point: AnalysisJsonSchema = {
  type: 'array',
  items: number(0, 1000),
  minItems: 2,
  maxItems: 2,
  description: '[x, y], normalized from 0 to 1000.',
};
const confidence = number();
const filled = (maxLength = 16_000): AnalysisJsonSchema => ({ ...string(maxLength), minLength: 1 });

/** One piece per entry. Local ids, selection and receipts are added after validation. */
const element = object(
  {
    kind: choice([...ELEMENT_KINDS]),
    label: filled(400),
    prompt: filled(24_000),
    box_2d: box,
    confidence,
  },
  ['kind', 'label', 'prompt'],
);

/**
 * Version 3: the eight Cozy style fields, rewritten to transfer to other images. The first
 * four came with v2; a report without the other four still reads (they stay pending in the editor).
 */
export const TRANSFERABLE_STYLE_V2_FIELDS = [
  'color_and_tone',
  'lighting_and_shadow',
  'camera_and_composition',
  'texture_and_material',
] as const;
export const TRANSFERABLE_STYLE_V3_FIELDS = [
  'aesthetic',
  'subject_treatment',
  'atmosphere_and_mood',
  'rendering_and_quality',
] as const;
const transferableStyle = object(
  {
    ...Object.fromEntries(
      [...TRANSFERABLE_STYLE_V2_FIELDS, ...TRANSFERABLE_STYLE_V3_FIELDS].map((field) => [
        field,
        filled(),
      ]),
    ),
    name: string(120),
    tags: strings(12),
  },
  [...TRANSFERABLE_STYLE_V2_FIELDS, ...TRANSFERABLE_STYLE_V3_FIELDS],
);

/** Estimated composition overlay. */
const composition = object(
  {
    rule: choice([...COMPOSITION_RULES]),
    focal_points: array(
      object({ x: number(0, 1000), y: number(0, 1000), label: filled(200), confidence }, [
        'x',
        'y',
        'label',
      ]),
      12,
    ),
    guide_lines: array(
      object({ points: { ...array(point, 8), minItems: 2 }, label: string(200), confidence }, [
        'points',
      ]),
      12,
    ),
    confidence,
  },
  [],
);

/** One take per intensity. Shots are ordered and carry no seconds. */
const videoTake = (maxShots: number): AnalysisJsonSchema =>
  object({
    intensity: choice([...MOTION_INTENSITIES]),
    text: filled(8_000),
    anchor: string(1_000),
    shots: {
      ...array(
        object({ action: filled(2_000), camera: filled(400), energy: number(0, 1) }),
        maxShots,
      ),
      minItems: 1,
    },
  });
export const MAX_VIDEO_SHOTS = 6;
const videoPrompt = (family: VideoFamily): AnalysisJsonSchema => {
  const take = videoTake(family === TargetFamily.VIDEO_SHOTLIST ? MAX_VIDEO_SHOTS : 1);
  // One take per intensity. Validation checks that each intensity appears once.
  return { ...array(take, MOTION_INTENSITIES.length), minItems: MOTION_INTENSITIES.length };
};

/** All report sections are represented, including the existing extraction UI. */
export const FULL_TECHNICAL_SCHEMA: AnalysisJsonSchema = object(
  {
    sessionTitle: { ...string(240), minLength: 1 },
    technicalAnalysis: { ...string(180_000), minLength: 1 },
    visualAnalysis: object(
      {
        palette: {
          ...array(
            object({ hex: color, role: string(200), coverage: number(), name: string(200) }, [
              'hex',
              'role',
              'coverage',
            ]),
            32,
          ),
          minItems: 1,
        },
        extendedPalette: array(
          object({
            hex: color,
            name: string(200),
            role: choice(['primary', 'secondary', 'accent', 'shadow', 'highlight', 'background']),
            weight: number(),
          }),
          32,
        ),
        aesthetic: object(
          {
            primary_style: string(),
            fusion_technique: string(),
            influences: strings(),
            visual_balance: string(),
            score: number(),
          },
          ['primary_style', 'fusion_technique', 'influences', 'visual_balance'],
        ),
        lighting: object(
          {
            direction: string(),
            contrast: string(),
            temperature_k: number(0, 100_000),
            source_type: string(),
            global_illumination: string(),
            falloff: string(),
            confidence: number(),
            shadow_softness: number(0, 1),
            direction_deg: number(0, 360),
            elevation_deg: number(0, 90),
          },
          [
            'direction',
            'contrast',
            'temperature_k',
            'source_type',
            'global_illumination',
            'falloff',
          ],
        ),
        camera: object(
          {
            lens_mm: string(),
            aperture_f: string(),
            focus_type: string(),
            sensor_format: string(),
            film_stock: string(),
            shutter_speed: string(),
            iso: string(),
            depth_of_field: string(),
            confidence: number(),
            lens_mm_eq: number(1, 2_000),
            aperture_num: number(0.5, 128),
            angle: choice([...CAMERA_ANGLES]),
            framing: choice([...CAMERA_FRAMINGS]),
          },
          ['lens_mm', 'aperture_f', 'focus_type', 'sensor_format', 'film_stock', 'depth_of_field'],
        ),
        composition,
        transferableStyle,
        surfaces: array(
          object(
            {
              material: string(),
              finish: string(),
              roughness: number(0, 1),
              metalness: number(0, 1),
              ior: number(0, 10),
              confidence: number(),
            },
            ['material', 'finish', 'roughness', 'metalness'],
          ),
        ),
        crops: array(
          object({ id: string(200), label: string(), box_2d: box, isolated_prompt: string() }),
        ),
        extractedStyle: object(
          {
            visual_dna: object({
              lighting_model: string(),
              color_grading: string(),
              texture_quality: string(),
              artistic_technique: string(),
            }),
            technical_settings: object(
              { camera: string(), render_engine: string(), post_processing: string() },
              [],
            ),
            replication_properties: strings(),
            magic_prompt_suffix: { ...string(), minLength: 1 },
            negative_prompt_addendum: string(),
          },
          ['visual_dna', 'technical_settings', 'magic_prompt_suffix', 'negative_prompt_addendum'],
        ),
        extractedEnvironment: object({
          setting_type: string(),
          spatial_layout: string(),
          architecture_style: string(),
          atmospheric_elements: strings(),
          lighting_setup: string(),
          isolated_prompt: string(),
        }),
        extractedCharacters: array(
          object({
            id: string(200),
            name_label: string(),
            visual_identity: object({
              anatomy: string(),
              face_structure: string(),
              hair: string(),
              distinctive_features: strings(),
            }),
            attire: object({
              clothing_base: string(),
              accessories: strings(),
              materiality: string(),
            }),
            pose_and_expression: string(),
            recreation_prompt: string(),
          }),
        ),
        characterDesigns: array(
          object({
            id: string(200),
            label: string(),
            sheet_prompt: string(),
            portrait_prompt: string(),
            attire_detail: string(),
          }),
        ),
        sceneGraph: object({
          summary: string(),
          context: string(),
          nodes: array(
            object({
              id: string(200),
              label: string(),
              role: choice([
                'background',
                'midground',
                'foreground',
                'subject',
                'prop',
                'atmospheric',
              ]),
              description: string(),
              confidence: number(),
            }),
          ),
          relationships: array(
            object(
              {
                source: string(200),
                target: string(200),
                type: choice([
                  'interacts_with',
                  'looks_at',
                  'holds',
                  'illuminates',
                  'obscures',
                  'supports',
                ]),
                description: string(),
              },
              ['source', 'target', 'type'],
            ),
          ),
        }),
        antiSlop: object({
          detected: { type: 'boolean' },
          score: number(),
          flags: array(
            object({
              issue: string(),
              severity: choice(['low', 'medium', 'high', 'critical']),
              confidence: number(),
              evidence: string(),
              antidote: string(),
            }),
          ),
        }),
        recreatePack: object({
          short_prompt: string(),
          technical_prompt: string(),
          structured_prompt: string(),
          negative_prompt: string(),
        }),
        editRecipe: object({
          steps: array(
            object(
              {
                tool: choice(['Curves', 'Color Balance', 'Lighting', 'Texture', 'Inpaint']),
                action: string(),
                value: string(),
              },
              ['tool', 'action'],
            ),
          ),
          software_suggestions: strings(),
        }),
      },
      [
        'palette',
        'lighting',
        'camera',
        'transferableStyle',
        'extractedStyle',
        'extractedEnvironment',
        'sceneGraph',
      ],
    ),
    prompts: array(
      object({
        title: { ...string(400), minLength: 1 },
        content_t2i: { ...string(24_000), minLength: 1 },
        content_i2i: { ...string(24_000), minLength: 1 },
        content_video: videoPrompt(TargetFamily.VIDEO_PROSE),
        tags: strings(64),
      }),
      48,
    ),
    detectedTags: strings(),
    elements: array(element, 24),
    sceneComposition: object(
      {
        framing: string(),
        perspective: string(),
        focalPoints: strings(),
        geometry: string(),
        vanishing_points: number(0, 128),
        rule_of_thirds_match: { type: 'boolean' },
        visual_weight_distribution: string(),
      },
      ['framing', 'perspective', 'focalPoints', 'geometry', 'vanishing_points'],
    ),
  },
  ['sessionTitle', 'technicalAnalysis', 'visualAnalysis', 'prompts', 'detectedTags'],
);

export interface AnalysisSchemaOptions {
  generateTechnicalReport?: boolean;
  generateGeneralPrompts?: boolean;
  expectedPromptCount?: number;
  /** Shapes `content_video`: one shot per take except for the shot-list family. */
  videoFamily?: VideoFamily;
}

export const createAnalysisOutputSchema = (
  options: AnalysisSchemaOptions = {},
): AnalysisJsonSchema => {
  const schema = structuredClone(FULL_TECHNICAL_SCHEMA);
  if (options.generateTechnicalReport === false) {
    schema.required = schema.required!.filter((key) => key !== 'technicalAnalysis');
  }
  const promptSchema = schema.properties!.prompts;
  promptSchema.items!.properties!.content_video = videoPrompt(
    options.videoFamily ?? TargetFamily.VIDEO_PROSE,
  );
  if (options.expectedPromptCount !== undefined) {
    if (
      !Number.isInteger(options.expectedPromptCount) ||
      options.expectedPromptCount < 0 ||
      options.expectedPromptCount > 48
    ) {
      throw new Error('Invalid prompt count for the report contract.');
    }
    promptSchema.minItems = options.expectedPromptCount;
    promptSchema.maxItems = options.expectedPromptCount;
  } else if (options.generateGeneralPrompts !== false) {
    promptSchema.minItems = 1;
  }
  if (options.generateGeneralPrompts === false && !options.expectedPromptCount) {
    schema.required = schema.required!.filter((key) => key !== 'prompts');
  }
  return schema;
};

/**
 * Bounded analyses (`scope` other than `full`) answer one small object, never a report.
 * - `element`: the prompt of one piece the user named, with its box when visible.
 * - `transferable_style`: the eight style fields.
 * - `comparison`: how a generated result differs from the reference, and a corrected prompt.
 * - `organizer`: tags and a collection for each cell of a Cozy Organizer contact sheet.
 */
/** Cells one Organizer contact sheet holds. */
export const ORGANIZER_BATCH_SIZE = 12;

/**
 * Cozy Organizer: one flat entry per contact-sheet cell. `id` is the cell number; tags are
 * lowercase English hashtags; `collection` is optional. Small on purpose (argv limit).
 */
const organizerScopeSchema = object({
  images: array(
    object(
      {
        id: { type: 'string', pattern: '^[0-9]{1,2}$', maxLength: 2 },
        tags: array(string(40), 5),
        collection: string(60),
      },
      ['id', 'tags'],
    ),
    ORGANIZER_BATCH_SIZE,
  ),
});

const SCOPED_OUTPUT_SCHEMAS = {
  element: object({ prompt: filled(24_000), box_2d: box, confidence }, ['prompt']),
  organizer: organizerScopeSchema,
  transferable_style: transferableStyle,
  comparison: object({
    palette_diff: filled(),
    light_diff: filled(),
    composition_diff: filled(),
    corrected_prompt: filled(24_000),
  }),
} as const satisfies Record<Exclude<AnalysisScope, 'full'>, AnalysisJsonSchema>;

export type BoundedAnalysisScope = keyof typeof SCOPED_OUTPUT_SCHEMAS;

/** The schema a request of this scope must carry. `full` follows its report options. */
export const createRequestOutputSchema = (
  scope: AnalysisScope,
  options: AnalysisSchemaOptions = {},
): AnalysisJsonSchema =>
  scope === 'full'
    ? createAnalysisOutputSchema(options)
    : structuredClone(SCOPED_OUTPUT_SCHEMAS[scope]);
