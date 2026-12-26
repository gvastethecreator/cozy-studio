import type { CatalogImage, Job } from '../packages/shared/src/types';
import { isCustomProviderId } from '../packages/shared/src/customProviders';
import { toStudioAssetUrl } from '../services/studio-api/assetUrls';
import { parsePromptTransport } from '../packages/shared/src/promptTransport';
import { getGenerationRequirement } from '../packages/shared/src/generationRequirements';
import { isCodexHttpImageModel } from '../packages/shared/src/codexExecutionContract';
import {
  GOOGLE_NANO_BANANA_3_MODEL,
  GOOGLE_INTERACTION_ID_PATTERN,
  isGoogleImageModel,
  supportsGoogleExtendedImageRatios,
} from '../packages/shared/src/googleImageContract';
import { DEFAULT_GENERATION_CONFIG, MODELS } from '../constants';
import type { Attachment, ImageGenerationConfig, ImageSize, RecipeId } from '../types';
import { normalizeImageGenRatio } from './imageGenSizing';
import { parseRecipeIdFromContext } from '../lib/recipeShellMetadata';
import { isStoredRecipeId } from '../lib/recipeIds';
import { t } from '../lib/i18n';
import { isRecord } from '../packages/shared/src/types';

type RecordLike = Record<string, unknown>;

const VALID_IMAGE_SIZES = new Set<ImageSize>(['512px', '1K', '2K', '4K', '8K']);

function readString(record: RecordLike | null, key: string) {
  const value = record?.[key];
  return typeof value === 'string' ? value : '';
}

function readBoolean(record: RecordLike | null, key: string) {
  const value = record?.[key];
  return typeof value === 'boolean' ? value : null;
}

function readNumber(record: RecordLike | null, key: string) {
  const value = record?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readRecipeParams(record: RecordLike | null) {
  const value = record?.recipeParams;
  return isRecord(value) ? value : null;
}

function normalizeImageSize(value: unknown): ImageSize {
  if (typeof value === 'string' && VALID_IMAGE_SIZES.has(value as ImageSize)) {
    return value as ImageSize;
  }

  return DEFAULT_GENERATION_CONFIG.imageSize;
}

function normalizeExecutionSpeed(value: unknown): ImageGenerationConfig['executionSpeed'] {
  return value === 'fast' || value === 'flex' || value === 'standard'
    ? value
    : DEFAULT_GENERATION_CONFIG.executionSpeed;
}

function readGoogleImageOptions(value: unknown): ImageGenerationConfig['googleImageOptions'] {
  if (!isRecord(value)) return undefined;
  const { thinkingLevel, operation, previousInteractionId } = value;
  return {
    ...(thinkingLevel === 'minimal' || thinkingLevel === 'medium' || thinkingLevel === 'high'
      ? { thinkingLevel }
      : {}),
    ...(operation === 'upscale' || operation === 'svg_layering' ? { operation } : {}),
    ...(typeof previousInteractionId === 'string' &&
    GOOGLE_INTERACTION_ID_PATTERN.test(previousInteractionId)
      ? { previousInteractionId }
      : {}),
  };
}

/** Old entries carry the recipe id only inside a stored or prompt-embedded recipe context. */
function normalizeRecipeId(candidate: unknown, legacyRecipeContext: string): RecipeId {
  if (isStoredRecipeId(candidate)) return candidate;

  return parseRecipeIdFromContext(legacyRecipeContext);
}

/** Source and reference assets saved with the job, so Regenerate replays the same inputs. */
function readSourceAttachments(record: RecordLike | null, catalogId: string): Attachment[] {
  const assets = Array.isArray(record?.attachments) ? record.attachments : [];
  return assets.flatMap((asset, index) => {
    if (!isRecord(asset) || (asset.role !== 'input' && asset.role !== 'reference')) return [];
    const localPath = readString(asset, 'localPath').trim();
    const sourceUrl = readString(asset, 'sourceUrl').trim();
    const dataUrl = readString(asset, 'dataUrl').trim() || sourceUrl;
    if (!localPath && !dataUrl) return [];
    return [
      {
        id: `source-${catalogId}-${index}`,
        name: readString(asset, 'name') || `source-${index + 1}`,
        dataUrl: dataUrl.startsWith('/library/') ? toStudioAssetUrl(dataUrl) : dataUrl,
        ...(localPath ? { localPath } : {}),
        ...(sourceUrl ? { sourceUrl } : {}),
        strength: readNumber(asset, 'strength') ?? 0.5,
      },
    ];
  });
}

/** Enabled styles saved with the job, as stored, for display. */
export function readAppliedStyles(config: ImageGenerationConfig) {
  const styles = config.recipeParams?.selectedStyles;
  return Array.isArray(styles)
    ? styles.filter(
        (style): style is RecordLike & { presetName: string } =>
          isRecord(style) &&
          style.enabled !== false &&
          typeof style.presetName === 'string' &&
          style.presetName.trim() !== '',
      )
    : [];
}

/** Regenerate never borrows composer references; a missing prompt or required source stops it. */
export function getCatalogRegenerateIssue(config: ImageGenerationConfig) {
  const requirement = getGenerationRequirement({
    ...config,
    referenceCount: config.attachments.length,
  });
  if (requirement?.field === 'source')
    return { field: requirement.field, message: t('viewer.sourceMissing') };
  return requirement?.field === 'prompt'
    ? { field: requirement.field, message: t('viewer.noPrompt') }
    : null;
}

type GenerationSource = Pick<CatalogImage, 'id' | 'jobId' | 'prompt'> &
  Partial<
    Pick<
      CatalogImage,
      | 'generationConfig'
      | 'recipeId'
      | 'origin'
      | 'negativePrompt'
      | 'providerId'
      | 'aspectRatio'
      | 'imageSize'
      | 'mimeType'
    >
  >;

export function buildGenerationConfigFromCatalogImage(
  asset: GenerationSource,
): ImageGenerationConfig {
  const storedConfig = isRecord(asset.generationConfig) ? asset.generationConfig : null;
  const parsedPrompt = parsePromptTransport(asset.prompt);
  const recipeIdCandidate =
    readString(storedConfig, 'recipeId') || asset.recipeId || parsedPrompt.recipeId;
  const recipeId = normalizeRecipeId(
    recipeIdCandidate,
    readString(storedConfig, 'recipeContext') || parsedPrompt.recipeContext,
  );
  const savedPrompt =
    readString(storedConfig, 'prompt') || parsedPrompt.prompt || asset.prompt || '';
  // An import without generation metadata stores a title in place of a prompt; never send it.
  const prompt =
    asset.origin === 'imported' &&
    !readString(storedConfig, 'prompt') &&
    /^Imported from .+: /.test(savedPrompt)
      ? ''
      : savedPrompt;
  const negativePrompt =
    readString(storedConfig, 'negativePrompt') ||
    asset.negativePrompt ||
    parsedPrompt.negativePrompt ||
    '';
  const googleImageModel = isGoogleImageModel(storedConfig?.googleImageModel)
    ? storedConfig.googleImageModel
    : undefined;
  const antigravityModel = readString(storedConfig, 'antigravityModel').trim() || undefined;
  const antigravityReasoningEffort =
    readString(storedConfig, 'antigravityReasoningEffort').trim() || undefined;
  const aspectRatio = normalizeImageGenRatio(
    readString(storedConfig, 'aspectRatio') || asset.aspectRatio || parsedPrompt.aspectRatio,
    asset.providerId === 'google' && supportsGoogleExtendedImageRatios(googleImageModel),
  );
  const batchCount = Math.max(1, readNumber(storedConfig, 'batchCount') || 1);
  const temperature =
    readNumber(storedConfig, 'temperature') ?? DEFAULT_GENERATION_CONFIG.temperature;
  const useThinkingAndSearch =
    readBoolean(storedConfig, 'useThinkingAndSearch') ??
    DEFAULT_GENERATION_CONFIG.useThinkingAndSearch;
  const savedModel = readString(storedConfig, 'executionModel');
  const executionModel = savedModel || DEFAULT_GENERATION_CONFIG.executionModel;
  const provider = asset.providerId;
  const controls = storedConfig?.workflowControls;
  const executionReasoningEffort =
    readString(storedConfig, 'executionReasoningEffort') ||
    DEFAULT_GENERATION_CONFIG.executionReasoningEffort;
  const executionSpeed = normalizeExecutionSpeed(storedConfig?.executionSpeed);

  return {
    ...DEFAULT_GENERATION_CONFIG,
    ...(provider && isCustomProviderId(provider)
      ? {
          draftProviderId: provider,
          ...(savedModel && { customModel: savedModel }),
          ...(isRecord(controls) && {
            workflowControlValues: {
              [provider]: Object.fromEntries(
                Object.entries(controls).filter(
                  (entry): entry is [string, string | number | boolean] =>
                    ['string', 'number', 'boolean'].includes(typeof entry[1]),
                ),
              ),
            },
          }),
        }
      : {}),
    ...(provider === 'neon' && savedModel ? { neonModel: savedModel } : {}),
    ...(isCodexHttpImageModel(storedConfig?.codexImageModel)
      ? { codexImageModel: storedConfig.codexImageModel }
      : {}),
    ...(googleImageModel ? { googleImageModel } : {}),
    ...(googleImageModel === GOOGLE_NANO_BANANA_3_MODEL
      ? { googleImageOptions: readGoogleImageOptions(storedConfig?.googleImageOptions) }
      : {}),
    ...(antigravityModel ? { antigravityModel } : {}),
    ...(antigravityReasoningEffort ? { antigravityReasoningEffort } : {}),
    outputMimeType:
      storedConfig?.outputMimeType === 'image/gif' ||
      (asset.jobId && asset.mimeType === 'image/gif')
        ? 'image/gif'
        : 'image/png',
    outputBackground: storedConfig?.outputBackground === 'transparent' ? 'transparent' : 'workflow',
    prompt,
    recipeId,
    recipeParams: readRecipeParams(storedConfig),
    attachments: readSourceAttachments(storedConfig, asset.id),
    aspectRatio,
    imageSize: normalizeImageSize(
      readString(storedConfig, 'imageSize') || asset.imageSize || parsedPrompt.imageSize,
    ),
    negativePrompt,
    temperature,
    model: MODELS.CODEX_IMAGEGEN,
    executionModel,
    executionReasoningEffort,
    executionSpeed,
    batchCount,
    useThinkingAndSearch,
  };
}

/** What a job asked for, as Create settings. A job from before saved specs has only its prompt. */
export function buildGenerationConfigFromJob(job: Job): ImageGenerationConfig {
  const spec = job.sourceSpec;
  const provider = job.providerId ?? spec?.providerId;
  const model = job.execution?.model;
  const options = job.execution?.providerOptions;
  const image = options?.chatgpt ?? options?.codex;
  const config = buildGenerationConfigFromCatalogImage({
    id: job.id,
    jobId: job.id,
    providerId: job.providerId,
    recipeId: job.recipeId,
    aspectRatio: job.aspectRatio,
    prompt: job.finalPromptUsed || job.originalPrompt,
    generationConfig: spec && {
      prompt: spec.prompt,
      negativePrompt: spec.negativePrompt,
      recipeId: spec.recipeId,
      recipeParams: spec.recipeParams,
      attachments: spec.assets,
      aspectRatio: spec.output.aspectRatio,
      imageSize: spec.output.imageSize,
      outputMimeType: spec.output.mimeType,
      outputBackground: spec.output.background,
      executionModel: model,
      codexImageModel: image?.imageModel ?? image?.image?.model,
      googleImageModel: provider === 'google' ? model : undefined,
      googleImageOptions: options?.google,
      antigravityModel: provider === 'antigravity' ? model : undefined,
      antigravityReasoningEffort:
        provider === 'antigravity' ? job.execution?.reasoningEffort : undefined,
      executionReasoningEffort: job.execution?.reasoningEffort,
      executionSpeed: job.execution?.serviceTier ?? 'standard',
    },
  });
  if (provider) {
    config.draftProviderId = provider;
    if (provider === 'neon') config.neonModel = model;
    if (isCustomProviderId(provider)) {
      config.customModel = model;
      if (options?.workflowControls)
        config.workflowControlValues = { [provider]: options.workflowControls };
    }
  }
  return config;
}
