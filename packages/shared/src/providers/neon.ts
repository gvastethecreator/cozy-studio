import { defineProviderManifest } from './manifest';
import type { StudioImageSize } from '../providerCapabilities';

const standard = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
const wide = [...standard, '1:4', '4:1', '1:8', '8:1'];
export interface NeonModel {
  id: string;
  label: string;
  short: string;
  sizes: StudioImageSize[];
  ratios: string[];
  maxInputImages: number;
  usd: Partial<Record<StudioImageSize, number>>;
}

// Image output only. Prompt and thinking tokens are metered separately.
// https://neon.com/docs/ai-gateway/models#image-output-pricing
export const neonModels: readonly NeonModel[] = [
  {
    id: 'gemini-nano-banana-2-1',
    label: 'Gemini Nano Banana 2.1',
    short: 'Banana 2.1',
    sizes: ['1K', '2K', '4K'],
    ratios: wide,
    maxInputImages: 1,
    usd: { '1K': 0.034, '2K': 0.05, '4K': 0.113 },
  },
  {
    id: 'gemini-3-1-flash-image',
    label: 'Gemini 3.1 Flash Image',
    short: 'Flash 3.1',
    sizes: ['512px', '1K', '2K', '4K'],
    ratios: wide,
    maxInputImages: 1,
    usd: { '512px': 0.045, '1K': 0.067, '2K': 0.101, '4K': 0.151 },
  },
  {
    id: 'gemini-3-pro-image',
    label: 'Gemini 3 Pro Image',
    short: 'Pro 3',
    sizes: ['1K', '2K', '4K'],
    ratios: standard,
    maxInputImages: 1,
    usd: { '1K': 0.134, '2K': 0.134, '4K': 0.24 },
  },
  {
    id: 'gpt-image-2',
    label: 'GPT Image 2',
    short: 'GPT Image 2',
    sizes: ['1K'],
    ratios: ['1:1'],
    maxInputImages: 0,
    usd: {},
  },
];
export const findNeonModel = (id?: string | null) => neonModels.find((model) => model.id === id);
export function neonCost(modelId: string | null | undefined, size: StudioImageSize, count: number) {
  const perImage = findNeonModel(modelId)?.usd[size];
  return perImage === undefined
    ? {
        costEstimate: null,
        costNote: 'Variable image price plus GPT-6 Luna input and output tokens.',
      }
    : {
        costEstimate: {
          source: 'published',
          perImage,
          currency: 'USD',
          imageSize: size,
          total: Math.round(perImage * count * 1000) / 1000,
        },
        costNote: 'Image output only. Prompt, text and thinking tokens cost extra.',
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
    maxInputImages: 1,
    maxOutputCount: 1,
    imageSizes: ['512px', '1K', '2K', '4K'],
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
