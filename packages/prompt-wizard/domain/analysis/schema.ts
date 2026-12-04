import type { AnalysisJsonSchema } from './contracts';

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
const spatial = object(
  {
    label: { ...string(400), minLength: 1 },
    box_2d: box,
    technical_specs: object(
      {
        material: string(),
        lighting: string(),
        narrative_signal: string(),
        isolated_prompt: string(),
      },
      [],
    ),
  },
  ['label', 'box_2d'],
);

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
        harmony: object({
          scheme: string(),
          description: string(),
          psychological_impact: string(),
        }),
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
          },
          ['lens_mm', 'aperture_f', 'focus_type', 'sensor_format', 'film_stock', 'depth_of_field'],
        ),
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
        textures: array(
          object(
            {
              id: string(200),
              label: string(),
              physical_properties: string(),
              macro_prompt: string(),
              tiling_logic: string(),
            },
            ['id', 'label', 'physical_properties', 'macro_prompt'],
          ),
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
        temporal: object(
          {
            camera_movement: string(),
            pacing: string(),
            motion_intensity: string(),
            pre_event_inference: string(),
            post_event_prediction: string(),
            kinetic_energy: string(),
            segments: array(
              object(
                {
                  timestamp_range: string(),
                  action: string(),
                  camera_behavior: string(),
                  technical_note: string(),
                  recreation_prompt: string(),
                },
                ['timestamp_range', 'action', 'camera_behavior', 'technical_note'],
              ),
            ),
          },
          [
            'camera_movement',
            'pacing',
            'motion_intensity',
            'pre_event_inference',
            'post_event_prediction',
            'kinetic_energy',
          ],
        ),
        actors: array(
          object({
            identity: string(),
            expression: string(),
            pose_technical: string(),
            attire_deconstruction: string(),
          }),
        ),
        keywords: strings(),
        replication_guide: string(),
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
      ['palette', 'lighting', 'camera', 'extractedStyle', 'extractedEnvironment', 'sceneGraph'],
    ),
    prompts: array(
      object({
        title: { ...string(400), minLength: 1 },
        content_t2i: { ...string(24_000), minLength: 1 },
        content_i2i: { ...string(24_000), minLength: 1 },
        content_video: { ...string(24_000), minLength: 1 },
        tags: strings(64),
      }),
      48,
    ),
    detectedTags: strings(),
    spatialData: array(spatial),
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
  ['sessionTitle', 'technicalAnalysis', 'visualAnalysis', 'prompts', 'detectedTags', 'spatialData'],
);

export const SPATIAL_ROBOTICS_SCHEMA: AnalysisJsonSchema = object({
  spatialData: array(
    object(
      {
        ...spatial.properties,
        confidence: number(),
      },
      ['label', 'box_2d'],
    ),
  ),
});

export interface AnalysisSchemaOptions {
  generateTechnicalReport?: boolean;
  generateGeneralPrompts?: boolean;
  expectedPromptCount?: number;
}

export const createAnalysisOutputSchema = (
  options: AnalysisSchemaOptions = {},
): AnalysisJsonSchema => {
  const schema = structuredClone(FULL_TECHNICAL_SCHEMA);
  if (options.generateTechnicalReport === false) {
    schema.required = schema.required!.filter((key) => key !== 'technicalAnalysis');
  }
  const promptSchema = schema.properties!.prompts;
  if (options.expectedPromptCount !== undefined) {
    if (
      !Number.isInteger(options.expectedPromptCount) ||
      options.expectedPromptCount < 0 ||
      options.expectedPromptCount > 48
    ) {
      throw new Error('La cantidad de prompts del contrato es inválida.');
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
