import type { AnalysisProviderOutput } from '../../domain/analysis/contracts';

/** Raw provider JSON. Clone before mutating in a test. */
export const validVisualAnalysisOutput: AnalysisProviderOutput = {
  sessionTitle: 'Luz sobre papel',
  technicalAnalysis:
    'Una hoja crema recibe luz lateral. La focal no puede verificarse sin metadatos.',
  visualAnalysis: {
    palette: [{ hex: '#EEE8DD', name: 'Papel', role: 'background', coverage: 85 }],
    lighting: {
      direction: 'izquierda',
      contrast: 'bajo',
      temperature_k: 0,
      source_type: 'difusa',
      global_illumination: 'luz ambiente',
      falloff: 'gradual',
    },
    camera: {
      lens_mm: 'No verificable',
      aperture_f: 'No verificable',
      focus_type: 'uniforme',
      sensor_format: 'No verificable',
      film_stock: 'No verificable',
      depth_of_field: 'amplia',
    },
    surfaces: [{ material: 'papel', finish: 'mate', roughness: 0.8, metalness: 0 }],
    extractedStyle: {
      visual_dna: {
        lighting_model: 'luz lateral difusa',
        color_grading: 'cálido neutro',
        texture_quality: 'fibra fina',
        artistic_technique: 'fotografía de producto',
      },
      technical_settings: {},
      magic_prompt_suffix: 'Luz lateral difusa sobre una superficie mate, contraste suave.',
      negative_prompt_addendum: 'Sin reflejos especulares.',
    },
    extractedEnvironment: {
      setting_type: 'estudio',
      spatial_layout: 'superficie plana',
      architecture_style: 'no visible',
      atmospheric_elements: [],
      lighting_setup: 'luz difusa lateral',
      isolated_prompt: 'Una superficie crema mate con luz difusa desde la izquierda.',
    },
    sceneGraph: {
      summary: 'Papel sobre una mesa',
      context: 'interior',
      nodes: [
        {
          id: 'paper',
          label: 'Papel',
          role: 'subject',
          description: 'Hoja crema mate',
          confidence: 90,
        },
      ],
      relationships: [],
    },
  },
  prompts: [
    {
      title: 'Papel con luz lateral',
      content_t2i: 'Una hoja crema sobre una mesa recibe luz lateral difusa.',
      content_i2i: 'Conserva la posición de la hoja y suaviza la luz lateral.',
      content_video: [
        {
          intensity: 'low',
          text: 'A cream sheet on a table. A soft shadow drifts across the paper. Static camera. Calm, even pace.',
          anchor: 'A cream sheet on a table.',
          shots: [
            {
              action: 'A soft shadow drifts across the paper.',
              camera: 'Static camera.',
              energy: 0.2,
            },
          ],
        },
        {
          intensity: 'medium',
          text: 'A cream sheet on a table. The shadow slides over the paper and the edge lifts slightly. Slow push in. Steady pace.',
          anchor: 'A cream sheet on a table.',
          shots: [
            {
              action: 'The shadow slides over the paper and the edge lifts slightly.',
              camera: 'Slow push in.',
              energy: 0.5,
            },
          ],
        },
        {
          intensity: 'high',
          text: 'A cream sheet on a table. A gust lifts the sheet and the shadow sweeps past. Fast orbit. Quick pace.',
          anchor: 'A cream sheet on a table.',
          shots: [
            {
              action: 'A gust lifts the sheet and the shadow sweeps past.',
              camera: 'Fast orbit.',
              energy: 0.9,
            },
          ],
        },
      ],
      tags: ['papel', 'luz lateral'],
    },
  ],
  detectedTags: ['papel', 'estudio'],
  elements: [
    {
      kind: 'object',
      label: 'Papel',
      box_2d: [100, 150, 900, 850],
      confidence: 90,
      prompt: 'Una hoja crema aislada sobre fondo blanco.',
    },
  ],
};
