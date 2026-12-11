import type { AspectRatio } from '../types';
import {
  describeCodexHttpImageSize,
  isCodexHttpImageSizeTier,
} from '../packages/shared/src/codexExecutionContract';
import { GOOGLE_EXTENDED_IMAGE_RATIOS } from '../packages/shared/src/googleImageContract';

export type ImageGenSize =
  | '1792x768'
  | '1536x864'
  | '1536x1152'
  | '1536x1024'
  | '1280x1024'
  | '1024x1024'
  | '1024x1280'
  | '1024x1536'
  | '1152x1536'
  | '864x1536'
  | '2048x512'
  | '4096x512'
  | '512x2048'
  | '512x4096';

export const IMAGE_GEN_RATIO_OPTIONS: {
  ratio: AspectRatio;
  label: string;
  size: ImageGenSize;
  width: number;
  height: number;
}[] = [
  { ratio: '21:9', label: 'Ultrawide', size: '1792x768', width: 1792, height: 768 },
  { ratio: '16:9', label: 'Wide', size: '1536x864', width: 1536, height: 864 },
  { ratio: '4:3', label: 'Classic', size: '1536x1152', width: 1536, height: 1152 },
  { ratio: '3:2', label: 'Landscape', size: '1536x1024', width: 1536, height: 1024 },
  { ratio: '5:4', label: 'Frame', size: '1280x1024', width: 1280, height: 1024 },
  { ratio: '1:1', label: 'Square', size: '1024x1024', width: 1024, height: 1024 },
  { ratio: '4:5', label: 'Portrait Frame', size: '1024x1280', width: 1024, height: 1280 },
  { ratio: '2:3', label: 'Portrait', size: '1024x1536', width: 1024, height: 1536 },
  { ratio: '3:4', label: 'Classic Portrait', size: '1152x1536', width: 1152, height: 1536 },
  { ratio: '9:16', label: 'Vertical', size: '864x1536', width: 864, height: 1536 },
];

export const GOOGLE_EXTENDED_RATIO_OPTIONS: typeof IMAGE_GEN_RATIO_OPTIONS = [
  { ratio: '4:1', label: 'Panorama', size: '2048x512', width: 2048, height: 512 },
  { ratio: '8:1', label: 'Ultra panorama', size: '4096x512', width: 4096, height: 512 },
  { ratio: '1:4', label: 'Tall', size: '512x2048', width: 512, height: 2048 },
  { ratio: '1:8', label: 'Ultra tall', size: '512x4096', width: 512, height: 4096 },
];

const RATIO_OPTION_BY_RATIO = new Map<string, (typeof IMAGE_GEN_RATIO_OPTIONS)[number]>(
  [...IMAGE_GEN_RATIO_OPTIONS, ...GOOGLE_EXTENDED_RATIO_OPTIONS].map((option) => [
    option.ratio,
    option,
  ]),
);

export interface RatioOption {
  ratio: string;
  label?: string;
  size?: string;
}

/** Attaches human names (and pixel sizes when available) to aspect ratio strings for RatioPicker. */
export function ratioOptions(
  ratios: readonly string[],
  options?: { includeSize?: boolean },
): RatioOption[] {
  const includeSize = options?.includeSize ?? true;
  return ratios.map((ratio) => {
    const known = RATIO_OPTION_BY_RATIO.get(ratio);
    if (!known) return { ratio };
    return includeSize
      ? { ratio: known.ratio, label: known.label, size: known.size }
      : { ratio: known.ratio, label: known.label };
  });
}

/** Formats a size tier with its pixel dimensions for a ratio when known (e.g. "1K · 1024×1024"). */
export function formatImageSizeTierLabel(tier: string, aspectRatio: string): string {
  if (isCodexHttpImageSizeTier(tier)) {
    try {
      const { width, height } = describeCodexHttpImageSize(aspectRatio, tier);
      return `${tier} · ${width}×${height}`;
    } catch {
      const known = RATIO_OPTION_BY_RATIO.get(aspectRatio);
      if (tier === '1K' && known) return `${tier} · ${known.width}×${known.height}`;
    }
  }
  return tier;
}

export type RatioOrientation = 'landscape' | 'square' | 'portrait';

export const RATIO_ORIENTATION_LABELS: Record<RatioOrientation, string> = {
  landscape: 'Landscape',
  square: 'Square',
  portrait: 'Portrait',
};

export function getRatioOrientation(ratio: string): RatioOrientation {
  const [width = 1, height = 1] = ratio.split(':').map(Number);
  if (width === height) return 'square';
  return width > height ? 'landscape' : 'portrait';
}

export function getRatioShapeStyle(ratio: string, maxWidth = 27, maxHeight = 24) {
  const [width = 1, height = 1] = ratio.split(':').map(Number);
  const safeWidth = Math.max(width, 1);
  const safeHeight = Math.max(height, 1);
  const scale = Math.min(maxWidth / safeWidth, maxHeight / safeHeight);
  return {
    width: `${Math.max(6, safeWidth * scale)}px`,
    height: `${Math.max(6, safeHeight * scale)}px`,
  };
}

export function getImageGenSizeForRatio(ratio: AspectRatio | null | undefined) {
  return (
    IMAGE_GEN_RATIO_OPTIONS.find((option) => option.ratio === ratio) ||
    GOOGLE_EXTENDED_RATIO_OPTIONS.find((option) => option.ratio === ratio) ||
    IMAGE_GEN_RATIO_OPTIONS[0]
  );
}

export function normalizeImageGenRatio(
  ratio: string | null | undefined,
  allowExtended = false,
): AspectRatio {
  if (allowExtended && GOOGLE_EXTENDED_IMAGE_RATIOS.some((candidate) => candidate === ratio)) {
    return ratio as AspectRatio;
  }
  if (
    ratio === '21:9' ||
    ratio === '16:9' ||
    ratio === '4:3' ||
    ratio === '3:2' ||
    ratio === '5:4' ||
    ratio === '1:1' ||
    ratio === '4:5' ||
    ratio === '2:3' ||
    ratio === '3:4' ||
    ratio === '9:16'
  )
    return ratio;
  if (ratio === '4:1' || ratio === '8:1') return '21:9';
  if (ratio === '1:4' || ratio === '1:8') return '9:16';
  return '1:1';
}
