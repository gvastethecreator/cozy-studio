/**
 * Promptable Visual Perception contract for Nano Banana 3 (`gemini-nano-banana-3`)
 * and compatible multimodal image providers (such as Antigravity CLI).
 *
 * Encodes pixel-aligned dense visual perception tasks through a unified RGB visual
 * interface (lossless PNG output, camera-space XYZ->RGB normals, metric depth,
 * flat solid-color 2D segmentation, and normalized [0, 1000] geometric prompts).
 */

export type VisualPerceptionMode = 'segmentation' | 'depth' | 'normals' | 'shader_sheet';

export type VisualPerceptionSegmentationVariant =
  | 'semantic'
  | 'instance'
  | 'referring'
  | 'typography'
  | 'world_knowledge'
  | 'face_orientation'
  | 'geometric';

export type VisualPerceptionTransparentRule = 'through_glass' | 'first_surface';
export type VisualPerceptionDepictedRule = 'flat_surface' | 'depicted_scene';
export type VisualPerceptionDepthRange = 'auto' | 'macro' | 'indoor' | 'outdoor';

export type VisualPerceptionOcclusionRule = 'preserve' | 'remove_occluder';
export type VisualPerceptionMirrorRule = 'flat_plane' | 'reflected_scene';
export type VisualPerceptionMediumRule = 'physical_medium' | 'depicted_3d';

export type VisualPerceptionShaderSheetPreset =
  | 'gbuffer_relighting'
  | 'character_parts'
  | 'shader_25d';

export interface VisualPerceptionBoxAnnotation {
  id: string;
  kind: 'box_2d';
  /** Normalized [ymin, xmin, ymax, xmax] integers in [0, 1000]. */
  box_2d: [number, number, number, number];
  mask_hex_color: string;
  label?: string;
}

export interface VisualPerceptionPointAnnotation {
  id: string;
  kind: 'point';
  /** Normalized [y, x] integers in [0, 1000]. */
  point: [number, number];
  mask_hex_color: string;
  label?: string;
}

export type VisualPerceptionAnnotation =
  | VisualPerceptionBoxAnnotation
  | VisualPerceptionPointAnnotation;

export interface VisualPerceptionParams {
  mode: VisualPerceptionMode;
  segmentationVariant: VisualPerceptionSegmentationVariant;
  transparentRule: VisualPerceptionTransparentRule;
  depictedRule: VisualPerceptionDepictedRule;
  depthRange: VisualPerceptionDepthRange;
  occlusionRule: VisualPerceptionOcclusionRule;
  mirrorRule: VisualPerceptionMirrorRule;
  mediumRule: VisualPerceptionMediumRule;
  shaderPreset: VisualPerceptionShaderSheetPreset;
  /** Optional target / referring phrase (e.g. "only the ceramic mugs", "foreground rider"). */
  targetFocus?: string;
  /** Normalized [0, 1000] geometric prompts serialized as JSON array. */
  annotations?: VisualPerceptionAnnotation[];
}

export const VISUAL_PERCEPTION_MODES: readonly VisualPerceptionMode[] = [
  'segmentation',
  'depth',
  'normals',
  'shader_sheet',
];

export const VISUAL_PERCEPTION_SEGMENTATION_VARIANTS: readonly VisualPerceptionSegmentationVariant[] =
  [
    'semantic',
    'instance',
    'referring',
    'typography',
    'world_knowledge',
    'face_orientation',
    'geometric',
  ];

export const VISUAL_PERCEPTION_TRANSPARENT_RULES: readonly VisualPerceptionTransparentRule[] = [
  'through_glass',
  'first_surface',
];

export const VISUAL_PERCEPTION_DEPICTED_RULES: readonly VisualPerceptionDepictedRule[] = [
  'flat_surface',
  'depicted_scene',
];

export const VISUAL_PERCEPTION_DEPTH_RANGES: readonly VisualPerceptionDepthRange[] = [
  'auto',
  'macro',
  'indoor',
  'outdoor',
];

export const VISUAL_PERCEPTION_OCCLUSION_RULES: readonly VisualPerceptionOcclusionRule[] = [
  'preserve',
  'remove_occluder',
];

export const VISUAL_PERCEPTION_MIRROR_RULES: readonly VisualPerceptionMirrorRule[] = [
  'flat_plane',
  'reflected_scene',
];

export const VISUAL_PERCEPTION_MEDIUM_RULES: readonly VisualPerceptionMediumRule[] = [
  'physical_medium',
  'depicted_3d',
];

export const VISUAL_PERCEPTION_SHADER_PRESETS: readonly VisualPerceptionShaderSheetPreset[] = [
  'gbuffer_relighting',
  'character_parts',
  'shader_25d',
];

export const VISUAL_PERCEPTION_DEFAULTS: VisualPerceptionParams = {
  mode: 'normals',
  segmentationVariant: 'instance',
  transparentRule: 'through_glass',
  depictedRule: 'flat_surface',
  depthRange: 'auto',
  occlusionRule: 'preserve',
  mirrorRule: 'flat_plane',
  mediumRule: 'physical_medium',
  shaderPreset: 'gbuffer_relighting',
  targetFocus: '',
  annotations: [],
};

/** Benchmark defaults recommended by the Nano Banana 3 Visual Perception guide. */
export const VISUAL_PERCEPTION_RECOMMENDED_EXECUTION = {
  outputMimeType: 'image/png' as const,
  imageSize: '2K' as const,
  googleThinkingLevel: 'high' as const,
  antigravityReasoningEffort: 'high' as const,
} as const;

/** High-contrast mask colors avoiding #000000 (reserved for unmasked background). */
export const VISUAL_PERCEPTION_MASK_PALETTE = [
  '#FF3B30',
  '#00E5FF',
  '#34C759',
  '#FFD60A',
  '#BF5AF2',
  '#FF9F0A',
  '#FF2D55',
  '#5E5CE6',
] as const;

export const CAMERA_SPACE_NORMAL_LEGEND = [
  { axis: '+Z', direction: 'Toward viewer', rgb: [128, 128, 255] as const, hex: '#8080FF' },
  { axis: '-X', direction: 'Facing left', rgb: [255, 128, 128] as const, hex: '#FF8080' },
  { axis: '+X', direction: 'Facing right', rgb: [0, 128, 128] as const, hex: '#008080' },
  { axis: '+Y', direction: 'Facing up', rgb: [128, 255, 128] as const, hex: '#80FF80' },
  { axis: '-Y', direction: 'Facing down', rgb: [128, 0, 128] as const, hex: '#800080' },
] as const;

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

function clampCoord(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(1000, Math.round(value)));
}

export function normalizePerceptionHexColor(value: unknown, fallbackIndex = 0): string {
  if (typeof value === 'string') {
    const trimmed = value.trim().toUpperCase();
    if (HEX_COLOR_PATTERN.test(trimmed) && trimmed !== '#000000') {
      return trimmed;
    }
  }
  return VISUAL_PERCEPTION_MASK_PALETTE[fallbackIndex % VISUAL_PERCEPTION_MASK_PALETTE.length]!;
}

export function normalizePerceptionAnnotations(raw: unknown): VisualPerceptionAnnotation[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      list = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];

  const result: VisualPerceptionAnnotation[] = [];
  for (let index = 0; index < list.length && result.length < 32; index += 1) {
    const entry = list[index];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const id =
      typeof record.id === 'string' && record.id.trim() ? record.id.trim() : `ann-${index + 1}`;
    const mask_hex_color = normalizePerceptionHexColor(record.mask_hex_color, result.length);
    const label =
      typeof record.label === 'string' && record.label.trim()
        ? record.label.trim().slice(0, 80)
        : undefined;

    if (Array.isArray(record.box_2d) && record.box_2d.length === 4) {
      const y1 = clampCoord(record.box_2d[0]);
      const x1 = clampCoord(record.box_2d[1]);
      const y2 = clampCoord(record.box_2d[2]);
      const x2 = clampCoord(record.box_2d[3]);
      if (y1 !== null && x1 !== null && y2 !== null && x2 !== null) {
        const ymin = Math.min(y1, y2);
        const ymax = Math.max(y1, y2);
        const xmin = Math.min(x1, x2);
        const xmax = Math.max(x1, x2);
        if (ymax > ymin && xmax > xmin) {
          result.push({
            id,
            kind: 'box_2d',
            box_2d: [ymin, xmin, ymax, xmax],
            mask_hex_color,
            ...(label ? { label } : {}),
          });
          continue;
        }
      }
    }

    if (Array.isArray(record.point) && record.point.length === 2) {
      const y = clampCoord(record.point[0]);
      const x = clampCoord(record.point[1]);
      if (y !== null && x !== null) {
        result.push({
          id,
          kind: 'point',
          point: [y, x],
          mask_hex_color,
          ...(label ? { label } : {}),
        });
      }
    }
  }
  return result;
}

export function serializeGeometricAnnotationsJson(
  annotations: readonly VisualPerceptionAnnotation[],
): string {
  const wire = annotations.map((item) =>
    item.kind === 'box_2d'
      ? {
          box_2d: item.box_2d,
          mask_hex_color: item.mask_hex_color,
          ...(item.label ? { label: item.label } : {}),
        }
      : {
          point: item.point,
          mask_hex_color: item.mask_hex_color,
          ...(item.label ? { label: item.label } : {}),
        },
  );
  return JSON.stringify(wire, null, 2);
}

/**
 * Decodes an RGB triplet produced with the Nano Banana 3 camera-space normal
 * contract into a unit surface normal vector (nx, ny, nz):
 *   R = (1 - nx) / 2 * 255  =>  nx = 1 - 2*R/255
 *   G = (1 + ny) / 2 * 255  =>  ny = 2*G/255 - 1
 *   B = (1 + nz) / 2 * 255  =>  nz = 2*B/255 - 1
 */
export function decodeCameraSpaceNormalRgb(
  r: number,
  g: number,
  b: number,
): [number, number, number] {
  const nx = 1 - (2 * r) / 255;
  const ny = (2 * g) / 255 - 1;
  const nz = (2 * b) / 255 - 1;
  const length = Math.hypot(nx, ny, nz);
  if (length < 1e-5) return [0, 0, 1];
  return [nx / length, ny / length, nz / length];
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

export function normalizeVisualPerceptionParams(
  raw: Record<string, unknown> | null | undefined,
): VisualPerceptionParams {
  const input = raw ?? {};
  return {
    mode: pickEnum(input.mode, VISUAL_PERCEPTION_MODES, VISUAL_PERCEPTION_DEFAULTS.mode),
    segmentationVariant: pickEnum(
      input.segmentationVariant,
      VISUAL_PERCEPTION_SEGMENTATION_VARIANTS,
      VISUAL_PERCEPTION_DEFAULTS.segmentationVariant,
    ),
    transparentRule: pickEnum(
      input.transparentRule,
      VISUAL_PERCEPTION_TRANSPARENT_RULES,
      VISUAL_PERCEPTION_DEFAULTS.transparentRule,
    ),
    depictedRule: pickEnum(
      input.depictedRule,
      VISUAL_PERCEPTION_DEPICTED_RULES,
      VISUAL_PERCEPTION_DEFAULTS.depictedRule,
    ),
    depthRange: pickEnum(
      input.depthRange,
      VISUAL_PERCEPTION_DEPTH_RANGES,
      VISUAL_PERCEPTION_DEFAULTS.depthRange,
    ),
    occlusionRule: pickEnum(
      input.occlusionRule,
      VISUAL_PERCEPTION_OCCLUSION_RULES,
      VISUAL_PERCEPTION_DEFAULTS.occlusionRule,
    ),
    mirrorRule: pickEnum(
      input.mirrorRule,
      VISUAL_PERCEPTION_MIRROR_RULES,
      VISUAL_PERCEPTION_DEFAULTS.mirrorRule,
    ),
    mediumRule: pickEnum(
      input.mediumRule,
      VISUAL_PERCEPTION_MEDIUM_RULES,
      VISUAL_PERCEPTION_DEFAULTS.mediumRule,
    ),
    shaderPreset: pickEnum(
      input.shaderPreset,
      VISUAL_PERCEPTION_SHADER_PRESETS,
      VISUAL_PERCEPTION_DEFAULTS.shaderPreset,
    ),
    targetFocus: typeof input.targetFocus === 'string' ? input.targetFocus.trim() : '',
    annotations: normalizePerceptionAnnotations(input.annotations),
  };
}

export function buildCameraSpaceNormalsContract(params: VisualPerceptionParams): string {
  const lines = [
    'Generate a pixel-aligned camera-space 3D surface normal map of the input image in lossless PNG format.',
    'Coordinate and RGB encoding contract (camera space: +X right, +Y up, +Z toward viewer):',
    '- Encode unit surface normal (nx, ny, nz) as R = round((1 - nx) / 2 * 255), G = round((1 + ny) / 2 * 255), B = round((1 + nz) / 2 * 255).',
    '- Reference anchors: +Z toward camera = light blue RGB(128, 128, 255), -X left = pinkish red RGB(255, 128, 128), +X right = teal RGB(0, 128, 128), +Y up = light green RGB(128, 255, 128), -Y down = purple RGB(128, 0, 128).',
    '- Output pure geometric surface orientation with exact pixel registration to the input; remove all albedo texture, lighting, shadows, and stylistic effects.',
  ];

  if (params.occlusionRule === 'remove_occluder') {
    lines.push(
      'Steerable occlusion rule: remove foreground occluders (such as bars, fences, wires, or foreground obstructions) and reconstruct the smooth underlying background surface normals behind them.',
    );
  }
  if (params.mirrorRule === 'reflected_scene') {
    lines.push(
      'Steerable reflection rule: inside mirrors or specular reflective surfaces, predict the 3D surface normals of the reflected virtual geometry rather than a flat mirror plane.',
    );
  } else {
    lines.push(
      'Steerable reflection rule: treat mirrors, glass panes, and glossy reflective planes as flat physical surfaces following their planar orientation.',
    );
  }
  if (params.mediumRule === 'depicted_3d') {
    lines.push(
      'Steerable depicted-scene rule: when the input contains a photograph, painting, poster, or screen showing a 3D scene, predict the 3D surface normals of the depicted subject rather than the flat physical paper or canvas.',
    );
  } else {
    lines.push(
      'Steerable physical-medium rule: predict the normals of the physical surface medium itself (e.g. flat or wrinkled paper, canvas, or display plane) rather than the scene depicted inside it.',
    );
  }
  if (params.targetFocus) {
    lines.push(`Additional perception focus: ${params.targetFocus}`);
  }
  return lines.join('\n');
}

export function buildMetricDepthContract(params: VisualPerceptionParams): string {
  const rangeNote =
    params.depthRange === 'macro'
      ? 'Use a tight macro metric scale (approximately 0.05 m to 2.0 m).'
      : params.depthRange === 'indoor'
        ? 'Use an indoor room metric scale (approximately 0.1 m to 10.0 m).'
        : params.depthRange === 'outdoor'
          ? 'Use an outdoor scene metric scale (approximately 0.5 m to 80.0 m).'
          : 'Calibrate the metric depth range tightly to the nearest foreground and farthest visible scene geometry.';

  const lines = [
    'Generate a pixel-aligned monocular metric depth map of the input image in lossless PNG format.',
    'RGB depth encoding contract:',
    '- Represent smooth, continuous physical distance from the camera using a perceptually ordered Turbo-style RGB depth colormap (nearest surfaces in warm red/orange/yellow, mid-distance in green/cyan, farthest background in deep blue/indigo).',
    `- ${rangeNote}`,
    '- Preserve exact pixel alignment, sharp object silhouettes, and smooth intra-object distance gradients; do not copy scene colors, shadows, or painted textures.',
  ];

  if (params.transparentRule === 'first_surface') {
    lines.push(
      'Steerable transparency rule: treat transparent glass, windows, and clear containers as opaque first-surface planes at the distance of the glass itself.',
    );
  } else {
    lines.push(
      'Steerable transparency rule: look through transparent glass, windows, and clear water to estimate the metric depth of the surfaces behind them.',
    );
  }

  if (params.depictedRule === 'depicted_scene') {
    lines.push(
      'Steerable depicted-artwork rule: for paintings, framed photographs, murals, or screens inside the image, estimate the 3D metric depth of the scene depicted inside the artwork.',
    );
  } else {
    lines.push(
      'Steerable depicted-artwork rule: treat paintings, posters, murals, and screens as flat physical planes at their actual wall or frame distance.',
    );
  }

  if (params.targetFocus) {
    lines.push(`Additional depth focus: ${params.targetFocus}`);
  }
  return lines.join('\n');
}

export function buildSegmentationContract(params: VisualPerceptionParams): string {
  const annotations = params.annotations ?? [];
  const lines = [
    'Generate a pixel-aligned 2D segmentation mask map of the input image in lossless PNG format.',
    'RGB mask contract:',
    '- Render every unmasked background pixel as pure solid black #000000.',
    '- Fill each segmented region with a single flat, uniform solid RGB hex color with crisp pixel-accurate edges, zero gradients, zero lighting/shading, and zero anti-aliasing halo.',
    '- Maintain exact 1:1 spatial registration with the input image.',
  ];

  switch (params.segmentationVariant) {
    case 'semantic':
      lines.push(
        'Segmentation mode (Semantic): assign one consistent distinct flat color per semantic class across the entire scene.',
      );
      break;
    case 'instance':
      lines.push(
        'Segmentation mode (Dense Instance): separate every individual object instance—even densely packed or repeating micro-instances—into its own distinct, high-contrast flat solid color.',
      );
      break;
    case 'referring':
      lines.push(
        'Segmentation mode (Referring): segment only the exact object(s) matching the requested description in distinct flat solid color(s) and keep everything else pure #000000.',
      );
      break;
    case 'typography':
      lines.push(
        'Segmentation mode (Character / Typography): segment each individual glyph, character, or lettering element cleanly with distinct flat solid colors on #000000.',
      );
      break;
    case 'world_knowledge':
      lines.push(
        'Segmentation mode (World-Knowledge Conditioned): segment objects conditioned on real-world attributes, function, material, or spatial/logical ordering described by the prompt.',
      );
      break;
    case 'face_orientation':
      lines.push(
        'Segmentation mode (3D Face-Orientation Semantics): segment surfaces by their dominant 3D facing direction (top, bottom, front, left, right) using one distinct flat color per orientation class.',
      );
      break;
    case 'geometric':
      lines.push(
        'Segmentation mode (Pure Geometric Prompts): segment ONLY the objects indicated by the normalized [0, 1000] geometric annotations below (`box_2d: [ymin, xmin, ymax, xmax]` or `point: [y, x]`), filling each object mask with its exact assigned `mask_hex_color` and keeping all other pixels pure #000000.',
      );
      break;
  }

  if (annotations.length > 0) {
    lines.push('Normalized [0, 1000] geometric prompt annotations (JSON):');
    lines.push(serializeGeometricAnnotationsJson(annotations));
  }

  if (params.targetFocus) {
    lines.push(`Target specification: ${params.targetFocus}`);
  }
  return lines.join('\n');
}

export function buildShaderSheetContract(params: VisualPerceptionParams): string {
  if (params.shaderPreset === 'character_parts') {
    const lines = [
      'Generate a pixel-aligned character part-ID decomposition map in lossless PNG format.',
      'Contract:',
      '- Keep pure solid black #000000 background.',
      '- Assign each logical rig/material part (head, hair, torso, sleeves, gloves, trousers, boots, props) a unique flat solid RGB color that stays 100% identical across every turnaround view or angle in the input.',
      '- Maintain crisp pixel boundaries with no shading, outlines, or gradients.',
    ];
    if (params.targetFocus) lines.push(`Part decomposition focus: ${params.targetFocus}`);
    return lines.join('\n');
  }

  if (params.shaderPreset === 'shader_25d') {
    const lines = [
      'Generate a registered 2.5D single-pass shader sheet from the input image in lossless PNG format.',
      'Layout contract (2x2 pixel-registered panels of the exact same subject framing):',
      '- Top-left: clean isolated albedo cutout on solid black #000000.',
      '- Top-right: camera-space 3D surface normal map (+X right, +Y up, +Z toward viewer; R=(1-nx)/2*255, G=(1+ny)/2*255, B=(1+nz)/2*255).',
      '- Bottom-left: pixel-aligned monocular metric depth map (warm near to deep blue far).',
      '- Bottom-right: grayscale material roughness / displacement mask (bright = rough/high, dark = smooth/recessed).',
    ];
    if (params.targetFocus) lines.push(`Shader sheet focus: ${params.targetFocus}`);
    return lines.join('\n');
  }

  const lines = [
    'Generate a pixel-aligned 2-panel G-buffer relighting sheet from the input image in lossless PNG format.',
    'Layout contract (side-by-side registered panels matching the exact framing of the input):',
    '- Left panel: camera-space 3D surface normal map (+X right, +Y up, +Z toward viewer; R=(1-nx)/2*255, G=(1+ny)/2*255, B=(1+nz)/2*255; +Z light blue RGB(128,128,255)).',
    '- Right panel: pixel-aligned monocular metric depth map (smooth Turbo-style colormap from warm near to deep blue far).',
    '- Remove all scene albedo, shadows, and stylistic rendering so both maps decode cleanly for real-time 2D relighting.',
  ];
  if (params.targetFocus) lines.push(`Relighting G-buffer focus: ${params.targetFocus}`);
  return lines.join('\n');
}

export function buildVisualPerceptionPrompt(
  rawParams: Partial<VisualPerceptionParams> | Record<string, unknown> | null | undefined,
): string {
  const params = normalizeVisualPerceptionParams(rawParams as Record<string, unknown>);
  switch (params.mode) {
    case 'segmentation':
      return buildSegmentationContract(params);
    case 'depth':
      return buildMetricDepthContract(params);
    case 'normals':
      return buildCameraSpaceNormalsContract(params);
    case 'shader_sheet':
      return buildShaderSheetContract(params);
  }
}

export interface VisualPerceptionQuickPreset {
  id: string;
  label: string;
  description: string;
  mode: VisualPerceptionMode;
  prompt: string;
  requiresLosslessPng: boolean;
}

export const VISUAL_PERCEPTION_QUICK_PRESETS: readonly VisualPerceptionQuickPreset[] = [
  {
    id: 'normals',
    label: '3D Normals (XYZ→RGB)',
    description: 'Camera-space 3D surface normals with calibrated RGB contract (2K · PNG · High).',
    mode: 'normals',
    prompt: buildVisualPerceptionPrompt({ mode: 'normals' }),
    requiresLosslessPng: true,
  },
  {
    id: 'depth',
    label: 'Metric Depth',
    description: 'Pixel-aligned monocular metric depth map (2K · PNG · High).',
    mode: 'depth',
    prompt: buildVisualPerceptionPrompt({ mode: 'depth' }),
    requiresLosslessPng: true,
  },
  {
    id: 'segmentation',
    label: '2D Segmentation',
    description: 'Flat solid-color dense instance masks on #000000 (2K · PNG · High).',
    mode: 'segmentation',
    prompt: buildVisualPerceptionPrompt({
      mode: 'segmentation',
      segmentationVariant: 'instance',
    }),
    requiresLosslessPng: true,
  },
  {
    id: 'gbuffer',
    label: 'G-Buffer Relight',
    description: 'Side-by-side camera-space normals + metric depth for relighting.',
    mode: 'shader_sheet',
    prompt: buildVisualPerceptionPrompt({
      mode: 'shader_sheet',
      shaderPreset: 'gbuffer_relighting',
    }),
    requiresLosslessPng: true,
  },
] as const;
