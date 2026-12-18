export const GOOGLE_NANO_BANANA_3_MODEL = 'gemini-nano-banana-3' as const;
export const GOOGLE_EXTENDED_IMAGE_RATIOS = ['4:1', '8:1', '1:4', '1:8'] as const;
export type GoogleExtendedImageRatio = (typeof GOOGLE_EXTENDED_IMAGE_RATIOS)[number];
export const GOOGLE_MAX_REFERENCE_IMAGES = 14;
export const GOOGLE_INTERACTION_ID_PATTERN = /^[A-Za-z0-9._~=-]{1,512}$/;

export const GOOGLE_IMAGE_MODELS = [
  GOOGLE_NANO_BANANA_3_MODEL,
  'gemini-nano-banana-2.1',
  'gemini-3.1-flash-lite-image',
  'gemini-3.1-flash-image',
  'gemini-3-pro-image',
] as const;

export type GoogleImageModel = (typeof GOOGLE_IMAGE_MODELS)[number];

export type GoogleImageSize = '512px' | '1K' | '2K' | '4K' | '8K';

export const DEFAULT_GOOGLE_IMAGE_MODEL: GoogleImageModel = 'gemini-nano-banana-2.1';

export const GOOGLE_IMAGE_SIZES_BY_MODEL = {
  [GOOGLE_NANO_BANANA_3_MODEL]: ['1K', '2K', '4K', '8K'],
  'gemini-nano-banana-2.1': ['1K', '2K', '4K'],
  'gemini-3.1-flash-lite-image': ['1K'],
  'gemini-3.1-flash-image': ['512px', '1K', '2K', '4K'],
  'gemini-3-pro-image': ['1K', '2K', '4K'],
} as const satisfies Record<GoogleImageModel, readonly GoogleImageSize[]>;

export interface GoogleImageModelOption {
  id: GoogleImageModel;
  displayName: string;
  shortName: string;
  sizes: readonly GoogleImageSize[];
}

export const GOOGLE_IMAGE_MODEL_OPTIONS: readonly GoogleImageModelOption[] = [
  {
    id: GOOGLE_NANO_BANANA_3_MODEL,
    displayName: 'Nano Banana 3',
    shortName: 'NB 3',
    sizes: GOOGLE_IMAGE_SIZES_BY_MODEL[GOOGLE_NANO_BANANA_3_MODEL],
  },
  {
    id: 'gemini-nano-banana-2.1',
    displayName: 'Nano Banana 2.1',
    shortName: 'NB 2.1',
    sizes: GOOGLE_IMAGE_SIZES_BY_MODEL['gemini-nano-banana-2.1'],
  },
  {
    id: 'gemini-3.1-flash-image',
    displayName: 'Gemini 3.1 Flash Image',
    shortName: '3.1 Flash',
    sizes: GOOGLE_IMAGE_SIZES_BY_MODEL['gemini-3.1-flash-image'],
  },
  {
    id: 'gemini-3.1-flash-lite-image',
    displayName: 'Gemini 3.1 Flash Lite',
    shortName: '3.1 Lite',
    sizes: GOOGLE_IMAGE_SIZES_BY_MODEL['gemini-3.1-flash-lite-image'],
  },
  {
    id: 'gemini-3-pro-image',
    displayName: 'Gemini 3 Pro Image',
    shortName: '3 Pro',
    sizes: GOOGLE_IMAGE_SIZES_BY_MODEL['gemini-3-pro-image'],
  },
];

export function isGoogleImageModel(value: unknown): value is GoogleImageModel {
  return typeof value === 'string' && (GOOGLE_IMAGE_MODELS as readonly string[]).includes(value);
}

export function resolveGoogleImageModel(value?: string | null): GoogleImageModel {
  return isGoogleImageModel(value) ? value : DEFAULT_GOOGLE_IMAGE_MODEL;
}

export function getGoogleImageModelOption(value?: string | null): GoogleImageModelOption {
  const model = resolveGoogleImageModel(value);
  return (
    GOOGLE_IMAGE_MODEL_OPTIONS.find((option) => option.id === model) ??
    GOOGLE_IMAGE_MODEL_OPTIONS[0]!
  );
}

export function normalizeGoogleImageSizeTier(
  value: string | null | undefined,
): GoogleImageSize | null {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) return null;
  const upper = trimmed.toUpperCase();
  if (upper === '512' || upper === '512PX' || upper === '0.5K') return '512px';
  if (upper === '1K' || upper === '2K' || upper === '4K' || upper === '8K') return upper;
  return null;
}

export function isGoogleImageSizeSupported(model: GoogleImageModel, size: string) {
  const normalized = normalizeGoogleImageSizeTier(size) ?? size;
  return (GOOGLE_IMAGE_SIZES_BY_MODEL[model] as readonly string[]).includes(normalized);
}

export function supportsGoogleTransparentBackground(model?: string | null): boolean {
  return model === GOOGLE_NANO_BANANA_3_MODEL;
}

export function supportsGoogleExtendedImageRatios(model?: string | null): boolean {
  const resolved = resolveGoogleImageModel(model);
  return (
    resolved === GOOGLE_NANO_BANANA_3_MODEL ||
    resolved === 'gemini-nano-banana-2.1' ||
    resolved === 'gemini-3.1-flash-image'
  );
}

export function resolveGoogleMaxReferenceImages(model?: string | null): number {
  const resolved = resolveGoogleImageModel(model);
  // The Flash Lite model does not share the 14-image reference contract.
  return resolved === 'gemini-3.1-flash-lite-image' ? 10 : GOOGLE_MAX_REFERENCE_IMAGES;
}

export interface GoogleImageModelCapabilities {
  id: GoogleImageModel;
  displayName: string;
  shortName: string;
  sizes: readonly GoogleImageSize[];
  usesInteractions: boolean;
  supportsTransparentBackground: boolean;
  supportsExtendedRatios: boolean;
  supportsHardMask: boolean;
  supportsPerceptionMaps: boolean;
  supportsUpscale: boolean;
  supportsSvgLayering: boolean;
  supportsPreviousInteraction: boolean;
  supportsThinkingLevel: boolean;
  maxReferenceImages: number;
}

export function describeGoogleImageModelCapabilities(
  model?: string | null,
): GoogleImageModelCapabilities {
  const option = getGoogleImageModelOption(model);
  const isNb3 = option.id === GOOGLE_NANO_BANANA_3_MODEL;
  return {
    id: option.id,
    displayName: option.displayName,
    shortName: option.shortName,
    sizes: option.sizes,
    usesInteractions: isNb3,
    supportsTransparentBackground: supportsGoogleTransparentBackground(option.id),
    supportsExtendedRatios: supportsGoogleExtendedImageRatios(option.id),
    supportsHardMask: isNb3,
    supportsPerceptionMaps: isNb3,
    supportsUpscale: isNb3,
    supportsSvgLayering: isNb3,
    supportsPreviousInteraction: isNb3,
    supportsThinkingLevel: isNb3,
    maxReferenceImages: resolveGoogleMaxReferenceImages(option.id),
  };
}

export function listGoogleImageModelCapabilities(): GoogleImageModelCapabilities[] {
  return GOOGLE_IMAGE_MODEL_OPTIONS.map((option) =>
    describeGoogleImageModelCapabilities(option.id),
  );
}
