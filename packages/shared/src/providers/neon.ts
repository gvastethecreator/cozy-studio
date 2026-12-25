import {
  CODEX_HTTP_IMAGE_SIZE_TIERS,
  CODEX_HTTP_MAX_INPUT_IMAGES,
  CODEX_HTTP_RATIO_SIZES,
  resolveCodexHttpImageSize,
} from '../codexExecutionContract';
import { parseUrl } from '../parseUrl';
import { defineProviderManifest, type ProviderFeature } from './manifest';
import type { StudioImageSize } from '../providerCapabilities';

const standard = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
const wide = [...standard, '1:4', '4:1', '1:8', '8:1'];
export interface NeonAccess {
  id: string;
  locked?: import('../serverMessages').ServerText;
}
export interface NeonCatalog {
  images: readonly NeonModel[];
  vision: readonly NeonAccess[];
  source: 'branch' | 'built-in';
}
export interface NeonModel extends NeonAccess {
  makerId?: string;
  features: readonly ProviderFeature[];
  conservative?: boolean;
  host?: string;
  label: string;
  short: string;
  sizes: StudioImageSize[];
  ratios: string[];
  maxInputImages: number;
  usdPerToken?: number;
  outputTokens?: Partial<Record<StudioImageSize, number>>;
  usd: Partial<Record<StudioImageSize, number>>;
}

const editFeatures = ['multi_reference', 'precise_edit', 'exact_layout'] as const;
// Image output only. Prompt and thinking tokens are metered separately.
// https://neon.com/models.json (cost.output_image)
export const neonModels: readonly NeonModel[] = [
  {
    id: 'gemini-nano-banana-2-1',
    makerId: 'google',
    usdPerToken: 30 / 1e6,
    outputTokens: { '1K': 1120, '2K': 1680, '4K': 3780 },
    label: 'Gemini Nano Banana 2.1',
    short: 'Banana 2.1',
    sizes: ['1K', '2K', '4K'],
    features: editFeatures,
    ratios: wide,
    maxInputImages: 14,
    usd: { '1K': 0.034, '2K': 0.05, '4K': 0.113 },
  },
  {
    id: 'gemini-nano-banana-3',
    makerId: 'google',
    usdPerToken: 30 / 1e6,
    outputTokens: { '1K': 1120, '2K': 1680, '4K': 3780, '8K': 11340 },
    label: 'Gemini Nano Banana 3',
    short: 'Banana 3',
    sizes: ['1K', '2K', '4K', '8K'],
    features: editFeatures,
    ratios: wide,
    maxInputImages: 14,
    usd: { '1K': 0.034, '2K': 0.05, '4K': 0.113, '8K': 0.34 },
  },
  {
    id: 'gemini-3-1-flash-image',
    makerId: 'google',
    usdPerToken: 60 / 1e6,
    outputTokens: { '512px': 747, '1K': 1120, '2K': 1680, '4K': 2520 },
    label: 'Gemini 3.1 Flash Image',
    short: 'Flash 3.1',
    sizes: ['512px', '1K', '2K', '4K'],
    features: editFeatures,
    ratios: wide,
    maxInputImages: 14,
    usd: { '512px': 0.045, '1K': 0.067, '2K': 0.101, '4K': 0.151 },
  },
  {
    id: 'gemini-3-pro-image',
    makerId: 'google',
    usdPerToken: 120 / 1e6,
    outputTokens: { '1K': 1120, '2K': 1120, '4K': 2000 },
    label: 'Gemini 3 Pro Image',
    short: 'Pro 3',
    sizes: ['1K', '2K', '4K'],
    features: editFeatures,
    ratios: standard,
    maxInputImages: 14,
    usd: { '1K': 0.134, '2K': 0.134, '4K': 0.24 },
  },
  {
    id: 'gpt-image-2',
    makerId: 'openai',
    label: 'GPT Image 2',
    short: 'GPT Image 2',
    features: editFeatures,
    // GPT Image 2 takes exact pixels, the same sizes as over ChatGPT:
    // https://developers.openai.com/api/docs/guides/image-generation#earlier-gpt-image-models
    sizes: [...CODEX_HTTP_IMAGE_SIZE_TIERS],
    ratios: Object.keys(CODEX_HTTP_RATIO_SIZES),
    maxInputImages: CODEX_HTTP_MAX_INPUT_IMAGES,
    // Neon charges the provider's token rate. Tokens per image vary, so no size has a price.
    // https://developers.openai.com/api/docs/pricing#image-generation
    usdPerToken: 30 / 1e6,
    usd: {},
  },
];
export const findNeonModel = (id?: string | null) => neonModels.find((model) => model.id === id);
// Unknown ids have no privileges. Only a positive branch listing authorizes a request.
export function neonImageFacts(id: string): NeonModel {
  return (
    findNeonModel(id) ?? {
      id,
      label: id,
      short: id,
      sizes: ['1K'],
      ratios: ['1:1'],
      maxInputImages: 0,
      usd: {},
      conservative: true,
      features: [],
    }
  );
}
/** The exact size sent for GPT Image 2. The other models take the size name and the ratio. */
export function neonPixelSize(
  id: string | null | undefined,
  imageSize: string,
  aspectRatio: string,
) {
  const model = id === 'gpt-image-2' ? findNeonModel(id) : undefined;
  return model?.sizes.some((size) => size === imageSize) && model.ratios.includes(aspectRatio)
    ? resolveCodexHttpImageSize({ imageSize, aspectRatio })
    : undefined;
}
export function selectedNeonModel(models: readonly NeonModel[], id?: string | null) {
  return models.find((m) => m.id === id) ?? models.find((m) => !m.locked) ?? models[0];
}
export function neonCost(
  modelId: string | null | undefined,
  size: StudioImageSize,
  count: number,
  models: readonly NeonModel[] = neonModels,
) {
  const perImage = models.find((m) => m.id === modelId)?.usd[size];
  return perImage === undefined
    ? {
        costEstimate: null,
        costNote:
          modelId === 'gpt-image-2'
            ? 'Variable image price plus the host model’s tokens.'
            : 'No published price. Conservative defaults of 1K and 1:1.',
      }
    : {
        costEstimate: {
          source: 'published',
          perImage,
          currency: 'USD',
          imageSize: size,
          total: Math.round(perImage * count * 1000) / 1000,
        },
        costNote:
          perImage === 0
            ? 'Currently free. Neon still requires credits.'
            : 'Image output only. Prompt, text and thinking tokens cost extra.',
      };
}
export const neonProviderManifest = defineProviderManifest({
  id: 'neon',
  label: 'Neon AI Gateway',
  shortLabel: 'Neon',
  runtimeKind: 'hosted_api',
  auth: { apiKey: true },
  requiresSecret: true,
  facts: {
    features: editFeatures,
    workflowModels: neonModels,
    editInput: true,
    maxInputImages: CODEX_HTTP_MAX_INPUT_IMAGES,
    maxOutputCount: 1,
    imageSizes: ['512px', '1K', '2K', '4K', '8K'],
    controls: ['model', 'ratio', 'size', 'negative'],
  },
  readiness: {
    activeDetail: 'Neon AI Gateway is configured.',
    plannedDetail: 'Neon AI Gateway uses prepaid credits.',
    missingDetail: 'Add a Neon token and branch address in Settings.',
  },
  ui: {
    composer: 'other',
    settings: {
      kind: 'fields',
      fields: {
        model: { source: 'runtime', defaultFrom: 'provider' },
        reasoning: false,
        serviceTier: null,
      },
    },
  },
  tested: false,
  order: 9,
});

export function neonOrigin(raw?: string) {
  if (!raw) return null;
  try {
    const url = parseUrl(raw);
    if (url.username || url.password || raw.includes('\\')) return null;
    if (
      ['localhost', '[::1]', '127.0.0.1'].includes(url.hostname) &&
      ['http:', 'https:'].includes(url.protocol)
    )
      return url.origin;
    if (
      url.protocol !== 'https:' ||
      url.port ||
      !/^br-[a-z0-9-]+-api\.ai\.(?:[a-z0-9-]+\.)+neon\.tech$/.test(url.hostname)
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}
