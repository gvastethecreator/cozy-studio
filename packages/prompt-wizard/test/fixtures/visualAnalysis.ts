import type { AnalysisProviderOutput } from '../../domain/analysis/contracts';

/** Raw provider JSON. Clone before mutating in a test. */
export const validVisualAnalysisOutput: AnalysisProviderOutput = {
  sessionTitle: 'Luz sobre papel',
  technicalAnalysis: 'Una hoja crema recibe luz lateral. La focal no puede verificarse sin metadatos.',
  visualAnalysis: {
    palette: [{ hex: '#EEE8DD', name: 'Papel', role: 'background', coverage: 85 }],
    lighting: {
      direction: 'izquierda', contrast: 'bajo', temperature_k: 0,
      source_type: 'difusa', global_illumination: 'luz ambiente', falloff: 'gradual',
    },
    camera: {
      lens_mm: 'No verificable', aperture_f: 'No verificable', focus_type: 'uniforme',
      sensor_format: 'No verificable', film_stock: 'No verificable', depth_of_field: 'amplia',
    },
    surfaces: [{ material: 'papel', finish: 'mate', roughness: 0.8, metalness: 0 }],
    extractedStyle: {
      visual_dna: {
        lighting_model: 'luz lateral difusa', color_grading: 'cálido neutro',
        texture_quality: 'fibra fina', artistic_technique: 'fotografía de producto',
      },
      technical_settings: {},
      magic_prompt_suffix: 'Luz lateral difusa sobre una superficie mate, contraste suave.',
      negative_prompt_addendum: 'Sin reflejos especulares.',
    },
    extractedEnvironment: {
      setting_type: 'estudio', spatial_layout: 'superficie plana', architecture_style: 'no visible',
      atmospheric_elements: [], lighting_setup: 'luz difusa lateral',
      isolated_prompt: 'Una superficie crema mate con luz difusa desde la izquierda.',
    },
    sceneGraph: {
      summary: 'Papel sobre una mesa', context: 'interior',
      nodes: [{ id: 'paper', label: 'Papel', role: 'subject', description: 'Hoja crema mate', confidence: 90 }],
      relationships: [],
    },
  },
  prompts: [{
    title: 'Papel con luz lateral',
    content_t2i: 'Una hoja crema sobre una mesa recibe luz lateral difusa.',
    content_i2i: 'Conserva la posición de la hoja y suaviza la luz lateral.',
    content_video: 'Cámara fija; una sombra suave avanza sobre el papel durante tres segundos.',
    tags: ['papel', 'luz lateral'],
  }],
  detectedTags: ['papel', 'estudio'],
  spatialData: [{
    label: 'Papel', box_2d: [100, 150, 900, 850],
    technical_specs: { material: 'papel', isolated_prompt: 'Una hoja crema aislada sobre fondo blanco.' },
  }],
};
