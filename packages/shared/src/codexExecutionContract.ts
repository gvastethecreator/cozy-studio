import type { GenerationTaskSpec } from './generationContracts';
import { GOOGLE_NANO_BANANA_3_MODEL, isGoogleImageModel } from './googleImageContract';
import type {
  CodexModel,
  CodexReasoningEffort,
  CodexServiceTier,
  GoogleImageExecutionOptions,
  JobExecutionOptions,
} from './types';

export type CodexExecutionTransport = 'codex_app_server' | 'subscription_http';
export type CodexHttpImageModel =
  | 'gpt-image-2.6-flare'
  | 'gpt-image-2.6-sunburst'
  | 'gpt-image-2.5-flare'
  | 'gpt-image-2.5-sunburst'
  | 'gpt-image-2';

export interface CodexHttpImageModelOption {
  id: CodexHttpImageModel;
  displayName: string;
  shortName: string;
  lifecycle: 'current' | 'previous';
}

export interface CodexExecutionPolicy {
  transport: CodexExecutionTransport;
  /** Request-time image choice; the captured policy also records it in image.model. */
  imageModel?: CodexHttpImageModel;
  image?: {
    model: CodexHttpImageModel;
    size: string;
    quality: 'medium';
    background?: GenerationTaskSpec['output']['background'];
  };
}

// Studio's subscription adapter has one chat model contract. Public API model
// support does not establish entitlement on the ChatGPT subscription endpoint.
export const CODEX_HTTP_CHAT_MODEL = 'gpt-6-sol';
// OpenAI's current default GPT Image model for everyday generation. Keep this
// separate from the mainline chat model sent to the Responses endpoint.
export const CODEX_HTTP_IMAGE_MODEL: CodexHttpImageModel = 'gpt-image-2.5-flare';
export const CODEX_HTTP_IMAGE_DISPLAY_NAME = 'GPT Image 2.5 Flare';
export const CODEX_HTTP_IMAGE_QUALITY = 'medium' as const;
export const CODEX_HTTP_IMAGE_MODELS: readonly CodexHttpImageModelOption[] = [
  {
    id: 'gpt-image-2.6-flare',
    displayName: 'GPT Image 2.6 Flare',
    shortName: '2.6 Flare',
    lifecycle: 'current',
  },
  {
    id: 'gpt-image-2.6-sunburst',
    displayName: 'GPT Image 2.6 Sunburst',
    shortName: '2.6 Sunburst',
    lifecycle: 'current',
  },
  {
    id: 'gpt-image-2.5-flare',
    displayName: 'GPT Image 2.5 Flare',
    shortName: 'Flare',
    lifecycle: 'current',
  },
  {
    id: 'gpt-image-2.5-sunburst',
    displayName: 'GPT Image 2.5 Sunburst',
    shortName: 'Sunburst',
    lifecycle: 'current',
  },
  {
    id: 'gpt-image-2',
    displayName: 'GPT Image 2',
    shortName: 'GPT Image 2',
    lifecycle: 'previous',
  },
];
export const CODEX_HTTP_REASONING = 'provider_default';
export const CODEX_HTTP_MAX_INPUT_IMAGES = 16;
export const CODEX_HTTP_IMAGE_SIZE_TIERS = ['1K', '2K', '4K'] as const;
export type CodexHttpImageSizeTier = (typeof CODEX_HTTP_IMAGE_SIZE_TIERS)[number];
export const CODEX_HTTP_IMAGE_SIZE_TIER_TARGETS: Record<CodexHttpImageSizeTier, number> = {
  '1K': 1536,
  '2K': 2048,
  '4K': 3840,
};
export const CODEX_HTTP_EXPERIMENTAL_PIXELS = 3_686_400;
export const CODEX_HTTP_RATIO_SIZES: Record<string, string> = {
  '21:9': '1792x768',
  '16:9': '1536x864',
  '4:3': '1536x1152',
  '3:2': '1536x1024',
  '5:4': '1280x1024',
  '1:1': '1024x1024',
  '4:5': '1024x1280',
  '2:3': '1024x1536',
  '3:4': '1152x1536',
  '9:16': '864x1536',
};
export const CODEX_HTTP_MODEL: CodexModel = {
  id: CODEX_HTTP_CHAT_MODEL,
  model: CODEX_HTTP_CHAT_MODEL,
  displayName: 'GPT-6-Sol',
  description: 'ChatGPT HTTP image generation.',
  hidden: false,
  defaultReasoningEffort: CODEX_HTTP_REASONING,
  supportedReasoningEfforts: [
    { reasoningEffort: CODEX_HTTP_REASONING, description: 'Managed by provider' },
  ],
  additionalSpeedTiers: [],
  inputModalities: ['text', 'image'],
  supportsPersonality: false,
  isDefault: true,
};
export const CODEX_HTTP_EXECUTION_DEFAULTS: JobExecutionOptions = {
  model: CODEX_HTTP_CHAT_MODEL,
  reasoningEffort: CODEX_HTTP_REASONING,
  serviceTier: null,
};

export function isCodexHttpImageModel(value: unknown): value is CodexHttpImageModel {
  return CODEX_HTTP_IMAGE_MODELS.some((option) => option.id === value);
}

export function resolveCodexHttpImageModel(value?: string | null): CodexHttpImageModel {
  return isCodexHttpImageModel(value) ? value : CODEX_HTTP_IMAGE_MODEL;
}

/** The model, reasoning and speed a run picks for the active provider. */
export interface GenerationExecutionChoice {
  executionModel: string;
  executionReasoningEffort: CodexReasoningEffort;
  executionSpeed: CodexServiceTier;
  codexImageModel?: string | null;
  neonModel?: string;
  /** One of the models a custom provider declares. */
  customModel?: string;
  googleImageModel?: string | null;
  googleImageOptions?: GoogleImageExecutionOptions;
  antigravityModel?: string | null;
  antigravityReasoningEffort?: string | null;
  /** Create values for a custom `comfy-workflow` provider, keyed by control key. */
  workflowControls?: Record<string, string | number | boolean>;
}

/**
 * Execution options a job sends from the Composer. Intake fills omitted fields from Studio
 * Settings, then from the provider bootstrap.
 */
export function resolveGenerationExecutionOverride(
  providerId: string,
  choice: GenerationExecutionChoice,
): JobExecutionOptions | undefined;
export function resolveGenerationExecutionOverride(
  providerId: string,
  choice: Partial<GenerationExecutionChoice>,
): Partial<JobExecutionOptions> | undefined;
export function resolveGenerationExecutionOverride(
  providerId: string,
  choice: Partial<GenerationExecutionChoice>,
): Partial<JobExecutionOptions> | undefined {
  if (providerId === 'chatgpt') {
    return {
      ...CODEX_HTTP_EXECUTION_DEFAULTS,
      providerOptions: {
        chatgpt: choice.codexImageModel
          ? { imageModel: resolveCodexHttpImageModel(choice.codexImageModel) }
          : {},
      },
    };
  }
  if (providerId === 'neon' && choice.neonModel) return { model: choice.neonModel };
  if (providerId === 'google') {
    const model = choice.googleImageModel?.trim();
    const options =
      !model || model === GOOGLE_NANO_BANANA_3_MODEL ? choice.googleImageOptions : undefined;
    return (model && isGoogleImageModel(model)) || options
      ? {
          ...(model && isGoogleImageModel(model) ? { model } : {}),
          ...(options ? { providerOptions: { google: options } } : {}),
        }
      : undefined;
  }
  if (providerId === 'antigravity') {
    const model = choice.antigravityModel?.trim();
    const reasoningEffort = choice.antigravityReasoningEffort?.trim();
    return model || reasoningEffort
      ? {
          ...(model ? { model } : {}),
          ...(reasoningEffort ? { reasoningEffort } : {}),
        }
      : undefined;
  }
  if (providerId.startsWith('custom.')) {
    const values = choice.workflowControls;
    const providerOptions =
      values && Object.keys(values).length > 0 ? { workflowControls: values } : null;
    return choice.customModel || providerOptions
      ? {
          ...(choice.customModel ? { model: choice.customModel } : {}),
          ...(providerOptions ? { providerOptions } : {}),
        }
      : undefined;
  }
  if (providerId !== 'codex') return undefined;
  return {
    model: choice.executionModel,
    reasoningEffort: choice.executionReasoningEffort,
    serviceTier: choice.executionSpeed === 'standard' ? null : choice.executionSpeed,
    providerOptions: { codex: { transport: 'codex_app_server' } },
  };
}

export function getCodexHttpImageModelOption(value?: string | null): CodexHttpImageModelOption {
  const model = resolveCodexHttpImageModel(value);
  return (
    CODEX_HTTP_IMAGE_MODELS.find((option) => option.id === model) ?? CODEX_HTTP_IMAGE_MODELS[0]
  );
}

export function isCodexHttpImageSizeTier(value: unknown): value is CodexHttpImageSizeTier {
  return CODEX_HTTP_IMAGE_SIZE_TIERS.some((tier) => tier === value);
}

export function resolveCodexHttpImageSizeTier(value?: string | null): CodexHttpImageSizeTier {
  return isCodexHttpImageSizeTier(value) ? value : '1K';
}

function gcd(a: number, b: number) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const next = x % y;
    x = y;
    y = next;
  }
  return x || 1;
}

function fitCodexHttpPixelSize(aspect: string, targetLongEdge: number): string | null {
  const [ratioWidth, ratioHeight] = aspect.split(':').map(Number);
  if (!ratioWidth || !ratioHeight) return null;
  const divisor = gcd(ratioWidth, ratioHeight);
  const stepWidth = 16 * (ratioWidth / divisor);
  const stepHeight = 16 * (ratioHeight / divisor);
  const maxEdge = Math.min(targetLongEdge, 3840);
  let best: string | null = null;
  for (let scale = 1; ; scale += 1) {
    const width = stepWidth * scale;
    const height = stepHeight * scale;
    if (Math.max(width, height) > maxEdge) break;
    const pixels = width * height;
    if (
      pixels < 655_360 ||
      pixels > 8_294_400 ||
      Math.max(width, height) > Math.min(width, height) * 3
    ) {
      continue;
    }
    best = `${width}x${height}`;
  }
  return best;
}

export interface CodexHttpImageSizeOption {
  tier: CodexHttpImageSizeTier;
  size: string;
  width: number;
  height: number;
  experimental: boolean;
}

export function describeCodexHttpImageSize(
  aspectRatio: string,
  tier: CodexHttpImageSizeTier,
): CodexHttpImageSizeOption {
  const size = resolveCodexHttpImageSize({ aspectRatio, imageSize: tier });
  const [width, height] = size.split('x').map(Number);
  return {
    tier,
    size,
    width,
    height,
    experimental: width * height > CODEX_HTTP_EXPERIMENTAL_PIXELS,
  };
}

export function listCodexHttpImageSizeOptions(aspectRatio: string): CodexHttpImageSizeOption[] {
  return CODEX_HTTP_IMAGE_SIZE_TIERS.map((tier) => describeCodexHttpImageSize(aspectRatio, tier));
}

type CodexImageOutput = Partial<
  Pick<GenerationTaskSpec['output'], 'imageSize' | 'aspectRatio' | 'background'>
>;
export function resolveCodexHttpImageSize(output?: CodexImageOutput | null): string {
  const aspect = output?.aspectRatio?.trim() || '1:1';
  const requested = output?.imageSize?.trim();
  const size =
    !requested || requested === '1K' || requested === '512px'
      ? (CODEX_HTTP_RATIO_SIZES[aspect] ?? fitCodexHttpPixelSize(aspect, 1536))
      : requested === '2K'
        ? fitCodexHttpPixelSize(aspect, CODEX_HTTP_IMAGE_SIZE_TIER_TARGETS['2K'])
        : requested === '4K'
          ? fitCodexHttpPixelSize(aspect, CODEX_HTTP_IMAGE_SIZE_TIER_TARGETS['4K'])
          : requested;
  const dimensions = size?.match(/^(\d+)x(\d+)$/);
  const width = Number(dimensions?.[1]);
  const height = Number(dimensions?.[2]);
  const [ratioWidth, ratioHeight] = aspect.split(':').map(Number);
  if (
    !dimensions ||
    width % 16 ||
    height % 16 ||
    Math.max(width, height) > 3840 ||
    Math.max(width, height) > Math.min(width, height) * 3 ||
    width * height < 655_360 ||
    width * height > 8_294_400
  ) {
    throw new Error(
      'ChatGPT HTTP needs an exact supported pixel size. Choose a listed aspect ratio or valid dimensions.',
    );
  }
  if (
    output?.aspectRatio &&
    (!ratioWidth || !ratioHeight || width * ratioHeight !== height * ratioWidth)
  ) {
    throw new Error('ChatGPT HTTP image size must match the requested aspect ratio.');
  }
  return `${width}x${height}`;
}

export function resolveCodexExecutionPolicy(
  execution: JobExecutionOptions,
  sourceSpec: { output: CodexImageOutput; assets: readonly unknown[] } | null | undefined,
  transport: CodexExecutionTransport,
): CodexExecutionPolicy {
  if (transport === 'codex_app_server') {
    if (execution.reasoningEffort === CODEX_HTTP_REASONING)
      throw new Error('Select a reasoning effort supported by the Codex app-server model.');
    return { transport };
  }
  const requestedImageModel =
    execution.providerOptions?.chatgpt?.imageModel ??
    execution.providerOptions?.chatgpt?.image?.model ??
    execution.providerOptions?.codex?.imageModel ??
    execution.providerOptions?.codex?.image?.model;
  if (requestedImageModel !== undefined && !isCodexHttpImageModel(requestedImageModel)) {
    throw new Error('ChatGPT HTTP image model is not available in the current contract.');
  }
  if (
    execution.model !== CODEX_HTTP_CHAT_MODEL ||
    execution.reasoningEffort !== CODEX_HTTP_REASONING ||
    execution.serviceTier
  ) {
    throw new Error(
      `ChatGPT HTTP uses ${CODEX_HTTP_MODEL.displayName} with provider-managed reasoning and speed. Apply the HTTP settings before generating.`,
    );
  }
  if ((sourceSpec?.assets.length ?? 0) > CODEX_HTTP_MAX_INPUT_IMAGES) {
    throw new Error(
      `ChatGPT HTTP accepts at most ${CODEX_HTTP_MAX_INPUT_IMAGES} input images. Remove extra images before generating.`,
    );
  }
  return {
    transport,
    image: {
      model: requestedImageModel ?? CODEX_HTTP_IMAGE_MODEL,
      size: resolveCodexHttpImageSize(sourceSpec?.output),
      quality: CODEX_HTTP_IMAGE_QUALITY,
      background: sourceSpec?.output.background ?? 'opaque',
    },
  };
}

export function describeCodexExecution(policy?: CodexExecutionPolicy | null) {
  if (!policy) return 'Execution policy was not captured';
  if (policy.transport === 'codex_app_server') return 'Codex app-server';
  return `ChatGPT HTTP · ${policy.image?.model} · ${policy.image?.size} · medium image quality`;
}

/** Captures the direct HTTP contract without exposing a route selector. */
export function resolveChatgptExecutionPolicy(
  execution: JobExecutionOptions,
  sourceSpec: { output: CodexImageOutput; assets: readonly unknown[] } | null | undefined,
): NonNullable<NonNullable<JobExecutionOptions['providerOptions']>['chatgpt']> {
  const { image } = resolveCodexExecutionPolicy(execution, sourceSpec, 'subscription_http');
  return { image };
}
