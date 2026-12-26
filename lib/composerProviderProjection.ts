import { neonImageFacts } from '../packages/shared/src/providers/neon';
import { providerImageInputs } from '../packages/shared/src/providerImageInputs';
import { t } from './i18n';
import { effortLabel } from './composerOptionLabels';
import { getRecipeShellTitle } from './recipeShellMetadata';
import {
  formatCodexModelLabel,
  formatCodexSpeedLabel,
  getCodexReasoningOptions,
  getCodexSpeedOptions,
  pickPreferredCodexModel,
} from './codexExecution';
import {
  listGrokImagineRatioOptions,
  resolveGrokImagineGenerateBlock,
  type GrokImagineGenerateBlock,
} from './grokImagineUiPolicy';
import type {
  CodexModel,
  CodexModelCatalogResponse,
  GenerationProviderId,
} from '../packages/shared/src';
import type { AspectRatio, Attachment, ImageGenerationConfig, ImageSize, RecipeId } from '../types';
import {
  GOOGLE_EXTENDED_RATIO_OPTIONS,
  IMAGE_GEN_RATIO_OPTIONS,
  normalizeImageGenRatio,
} from '../utils/imageGenSizing';
import { providerBrandChipLabel } from './providerBrand';
import {
  getRecipeModule,
  getRecipeOutputFidelity,
  isRecipeProviderSupported,
} from './recipeModules';
import { enabledExtensionWorkflow } from './recipeIds';
import { providerMeetsRequirements } from '../packages/shared/src/providers/manifest';
import {
  CODEX_HTTP_IMAGE_MODELS,
  CODEX_HTTP_MODEL,
  CODEX_HTTP_REASONING,
  getCodexHttpImageModelOption,
  listCodexHttpImageSizeOptions,
  resolveCodexExecutionPolicy,
  resolveCodexHttpImageSizeTier,
  type CodexExecutionTransport,
  type CodexHttpImageModelOption,
  type CodexHttpImageSizeOption,
} from '../packages/shared/src/codexExecutionContract';
import {
  GOOGLE_IMAGE_MODEL_OPTIONS,
  GOOGLE_INTERACTION_ID_PATTERN,
  GOOGLE_NANO_BANANA_3_MODEL,
  getGoogleImageModelOption,
  normalizeGoogleImageSizeTier,
  supportsGoogleExtendedImageRatios,
  supportsGoogleTransparentBackground,
  type GoogleImageModelOption,
  type GoogleImageSize,
} from '../packages/shared/src/googleImageContract';
import {
  formatAntigravityModelLabel,
  type AntigravityModelOption,
} from '../packages/shared/src/antigravityUsage';
import {
  getProviderFacts,
  PROVIDER_FACTS,
  resolveProviderComposerControls,
  resolveProviderTuningControls,
  type ComposerControlId,
} from '../packages/shared/src/providerCapabilities';
import { resolveExtensionProviderBlock, type ProviderReadiness } from './providerReadiness';
import type { ProviderComposerKind } from '../packages/shared/src/providers/manifest';
import {
  getProviderManifest,
  workflowProvidersFor,
} from '../packages/shared/src/providers/registry';
import { localizedDiagnostics } from './serverText';

const EMPTY_CODEX_MODELS: CodexModel[] = [];
const NO_MODELS: readonly string[] = [];

export type ComposerProviderKind = ProviderComposerKind;

const FALLBACK_FACTS = PROVIDER_FACTS.dry_run;

function factsFor(providerId: GenerationProviderId | null | undefined) {
  return getProviderFacts(providerId) ?? FALLBACK_FACTS;
}

/** The models a custom provider lets the user pick from; empty when there is no choice to make. */
export function customProviderModels(providerId: GenerationProviderId): readonly string[] {
  const manifest = getProviderManifest(providerId);
  if (manifest?.origin !== 'custom' || manifest.runtimeKind === 'local_workflow') return NO_MODELS;
  const { settings } = manifest.ui;
  const models =
    settings.kind === 'fields' && settings.fields.model && 'suggestions' in settings.fields.model
      ? settings.fields.model.suggestions
      : undefined;
  return models && models.length > 1 ? models : NO_MODELS;
}

export function resolveProviderMaxOutputCount(providerId: GenerationProviderId): number {
  const manifest = getProviderManifest(providerId);
  if (manifest?.origin === 'extension' && !manifest.facts.controls.includes('count')) return 1;
  return factsFor(providerId).maxOutputCount;
}

export function resolveProviderMaxInputImages(
  providerId: GenerationProviderId,
  model?: string | null,
): number {
  return (
    providerImageInputs(providerId, model)?.maxInputImages ?? factsFor(providerId).maxInputImages
  );
}

export function resolveProviderSupportsTransparentBackground(
  providerId?: string | null,
  googleModel?: string | null,
) {
  if (providerId === 'google') return supportsGoogleTransparentBackground(googleModel);
  const manifest = getProviderManifest(providerId);
  if (manifest?.origin === 'extension' && !manifest.facts.controls.includes('background'))
    return false;
  return manifest?.facts.supportsTransparentBackground ?? false;
}

/** An extension must not silently replace a size from a draft or another provider. */
export function resolveProviderImageSize(
  providerId: GenerationProviderId,
  imageSize: ImageSize | undefined,
  googleModel?: string | null,
): ImageSize | undefined {
  if (providerId === 'google' && googleModel) {
    return !imageSize || getGoogleImageModelOption(googleModel).sizes.includes(imageSize)
      ? imageSize
      : '1K';
  }
  const manifest = getProviderManifest(providerId);
  if (manifest?.origin === 'extension') {
    const { imageSizes, controls } = manifest.facts;
    if (!controls.includes('size')) return undefined;
    if (!imageSize) return imageSizes[0];
    return imageSizes.includes(imageSize) ? imageSize : undefined;
  }
  if (!imageSize || factsFor(providerId).imageSizes.includes(imageSize)) return imageSize;
  return '1K';
}

export function resolveProviderAspectRatio(
  providerId: GenerationProviderId,
  ratio: AspectRatio,
  modelId?: string | null,
): AspectRatio {
  if (providerId === 'neon' && modelId)
    return neonImageFacts(modelId).ratios.includes(ratio) ? ratio : '1:1';
  return normalizeImageGenRatio(
    ratio,
    providerId === 'google' && supportsGoogleExtendedImageRatios(modelId),
  );
}

export function recipeRequirements(recipeId: RecipeId) {
  return recipeId === 'styles'
    ? getRecipeModule(recipeId)?.requires
    : enabledExtensionWorkflow(recipeId)?.requires;
}
export function resolveRecipeProviderBlock(
  providerId: GenerationProviderId,
  recipeId: RecipeId,
  modelId?: string | null,
  googleOptions?: ImageGenerationConfig['googleImageOptions'],
): GrokImagineGenerateBlock | null {
  if (providerId === 'google' && recipeId) {
    const native = modelId === GOOGLE_NANO_BANANA_3_MODEL;
    const maps = getRecipeOutputFidelity(recipeId) === 'registered';
    if (maps && !native)
      return {
        code: 'google_map_model',
        message: t('composer.notice.googleMapModel'),
        short: t('composer.notice.googleMapShort'),
      };
    if (native && (googleOptions?.operation === 'upscale' || (maps && googleOptions?.operation)))
      return {
        code: 'google_workflow_operation',
        message: t('composer.notice.googleOperation'),
        short: t('composer.notice.googleOperationShort'),
      };
  }
  if (!recipeId) return null;
  const requires = recipeRequirements(recipeId);
  if (!requires) return null;
  const manifest = getProviderManifest(providerId);
  const styles = recipeId === 'styles' ? getRecipeModule(recipeId) : null;
  if (
    styles
      ? isRecipeProviderSupported(styles, providerId)
      : manifest && providerMeetsRequirements(manifest, requires, modelId)
  )
    return null;
  const choices = (styles?.supportedProviders ?? workflowProvidersFor(requires))
    .filter((id) => id !== 'dry_run')
    .map(providerBrandChipLabel);
  if (!choices.length)
    return {
      code: 'unsupported_recipe_provider',
      message: t('composer.notice.noProvider', { recipe: getRecipeShellTitle(recipeId) }),
    };
  const choiceList =
    choices.length > 1
      ? t('composer.notice.options', {
          choices: choices.slice(0, -1).join(', '),
          last: choices.at(-1)!,
        })
      : choices[0];
  return {
    code: 'unsupported_recipe_provider',
    message: t('composer.notice.unsupported', {
      recipe: getRecipeShellTitle(recipeId),
      provider: providerBrandChipLabel(providerId),
      choices: choiceList,
    }),
  };
}

export interface ComposerProviderProjection {
  kind: ComposerProviderKind;
  controls: readonly ComposerControlId[];
  tuningControls: readonly ComposerControlId[];
  ratios: typeof IMAGE_GEN_RATIO_OPTIONS;
  showCodexPromptTools: boolean;
  showCodexModelChrome: boolean;
  showGoogleModelChrome: boolean;
  showAntigravityModelChrome: boolean;
  maxOutputCount: number;
  generateBlock: GrokImagineGenerateBlock | null;
  execution: {
    models: CodexModel[];
    selectedModel: CodexModel | null;
    preferredModelId: string | null;
    availableTransports: CodexExecutionTransport[];
    selectedTransport: CodexExecutionTransport | null;
    imageModels: CodexHttpImageModelOption[];
    selectedImageModel: CodexHttpImageModelOption | null;
    googleImageModels: readonly GoogleImageModelOption[];
    selectedGoogleImageModel: GoogleImageModelOption | null;
    googleImageSizes: readonly GoogleImageSize[];
    selectedGoogleImageSize: GoogleImageSize | null;
    antigravityModels: readonly AntigravityModelOption[];
    selectedAntigravityModel: AntigravityModelOption | null;
    antigravityDefaultModel: string | null;
    antigravityReasoningEffort: string | null;
    imageSizeOptions: CodexHttpImageSizeOption[];
    selectedImageSize: CodexHttpImageSizeOption | null;
    showImageSizeControl: boolean;
    reasoningOptions: ReturnType<typeof getCodexReasoningOptions>;
    speedOptions: ReturnType<typeof getCodexSpeedOptions>;
    summary: string;
    sourceMessage: string | null;
  };
}

export function resolveComposerProviderKind(
  providerId: GenerationProviderId,
): ComposerProviderKind {
  return getProviderManifest(providerId)?.ui.composer ?? 'other';
}

function buildCodexFallbackCatalogErrorMessage(catalog: CodexModelCatalogResponse | null) {
  if (!catalog || catalog.source !== 'fallback' || !catalog.error) {
    return null;
  }

  return t('composer.notice.fallbackCatalog');
}

export function buildComposerProviderProjection({
  providerId,
  recipeId,
  aspectRatio,
  attachments,
  providerReadiness,
  codexModelCatalog,
  codexTransport,
  codexAvailableTransports,
  executionModel,
  executionReasoningEffort,
  executionSpeed,
  codexImageModel,
  googleImageModel,
  googleImageOptions,
  antigravityModels: inputAntigravityModels,
  antigravityDefaultModel,
  antigravityModel,
  antigravityReasoningEffort,
  imageSize,
  canGenerateGif,
  providerModel,
  catalogError,
}: {
  providerId: GenerationProviderId;
  recipeId: RecipeId;
  aspectRatio: AspectRatio;
  attachments: Attachment[];
  providerReadiness: ProviderReadiness;
  codexModelCatalog: CodexModelCatalogResponse | null;
  codexTransport?: CodexExecutionTransport | null;
  codexAvailableTransports?: readonly CodexExecutionTransport[];
  executionModel: ImageGenerationConfig['executionModel'];
  executionReasoningEffort: ImageGenerationConfig['executionReasoningEffort'];
  executionSpeed: ImageGenerationConfig['executionSpeed'];
  codexImageModel?: ImageGenerationConfig['codexImageModel'];
  googleImageModel?: ImageGenerationConfig['googleImageModel'];
  googleImageOptions?: ImageGenerationConfig['googleImageOptions'];
  antigravityModels?: readonly AntigravityModelOption[];
  antigravityDefaultModel?: string | null;
  antigravityModel?: ImageGenerationConfig['antigravityModel'];
  antigravityReasoningEffort?: ImageGenerationConfig['antigravityReasoningEffort'];
  imageSize?: ImageGenerationConfig['imageSize'];
  providerModel?: string | null;
  canGenerateGif?: boolean;
  catalogError: string | null;
}): ComposerProviderProjection {
  const kind = resolveComposerProviderKind(providerId);
  if (kind === 'chatgpt') codexTransport = 'subscription_http';
  else if (kind === 'codex') codexTransport = 'codex_app_server';
  const isCodexFamily = kind === 'codex' || kind === 'chatgpt';
  const availableTransports = isCodexFamily
    ? codexAvailableTransports
      ? [...new Set(codexAvailableTransports)]
      : codexTransport
        ? [codexTransport]
        : []
    : [];
  const selectedTransport = isCodexFamily ? (codexTransport ?? null) : null;
  const transportAvailabilityKnown = codexAvailableTransports !== undefined;
  const selectedTransportAvailable =
    !isCodexFamily ||
    !selectedTransport ||
    !transportAvailabilityKnown ||
    availableTransports.includes(selectedTransport);
  const isHttp = kind === 'chatgpt';
  const isGoogle = kind === 'google';
  const isAntigravity = kind === 'antigravity';
  const models = isHttp
    ? [CODEX_HTTP_MODEL]
    : kind === 'codex'
      ? (codexModelCatalog?.models ?? EMPTY_CODEX_MODELS)
      : EMPTY_CODEX_MODELS;
  const preferredModelId = isCodexFamily ? pickPreferredCodexModel(models, executionModel) : null;
  const selectedModel = isHttp
    ? CODEX_HTTP_MODEL
    : kind === 'codex'
      ? (models.find((model) => model.id === executionModel) ?? null)
      : null;
  const imageModels = isHttp ? [...CODEX_HTTP_IMAGE_MODELS] : [];
  const selectedImageModel = isHttp ? getCodexHttpImageModelOption(codexImageModel) : null;
  const googleImageModels = isGoogle ? GOOGLE_IMAGE_MODEL_OPTIONS : [];
  const selectedGoogleImageModel = isGoogle ? getGoogleImageModelOption(googleImageModel) : null;
  const antigravityModels = isAntigravity ? (inputAntigravityModels ?? []) : [];
  const resolvedAntigravityModelId = isAntigravity
    ? antigravityModel?.trim() || antigravityDefaultModel?.trim() || null
    : null;
  const selectedAntigravityModel: AntigravityModelOption | null = resolvedAntigravityModelId
    ? (antigravityModels.find((option) => option.id === resolvedAntigravityModelId) ?? {
        id: resolvedAntigravityModelId,
        label: formatAntigravityModelLabel(resolvedAntigravityModelId),
      })
    : null;
  const effectiveAntigravityEffort = isAntigravity
    ? antigravityReasoningEffort?.trim() || null
    : null;
  const isGoogleUpscale =
    selectedGoogleImageModel?.id === GOOGLE_NANO_BANANA_3_MODEL &&
    googleImageOptions?.operation === 'upscale';
  const googleImageSizes = isGoogleUpscale
    ? selectedGoogleImageModel.sizes.filter((size) => size !== '1K')
    : (selectedGoogleImageModel?.sizes ?? []);
  const normalizedGoogleSize = normalizeGoogleImageSizeTier(imageSize);
  const selectedGoogleImageSize: GoogleImageSize | null = selectedGoogleImageModel
    ? normalizedGoogleSize && googleImageSizes.includes(normalizedGoogleSize)
      ? normalizedGoogleSize
      : isGoogleUpscale
        ? '2K'
        : googleImageSizes.includes('1K')
          ? '1K'
          : (googleImageSizes[0] ?? '1K')
    : null;
  const imageSizeOptions = isHttp ? listCodexHttpImageSizeOptions(aspectRatio) : [];
  const selectedImageSizeTier = resolveCodexHttpImageSizeTier(imageSize);
  const selectedImageSize =
    imageSizeOptions.find((option) => option.tier === selectedImageSizeTier) ?? null;
  const effectiveModelId = selectedModel?.id ?? executionModel;
  const effectiveReasoningEffort = isHttp ? CODEX_HTTP_REASONING : executionReasoningEffort;
  const effectiveSpeed = isHttp ? 'standard' : executionSpeed;
  const modelLabel = isHttp
    ? (selectedModel?.displayName ?? CODEX_HTTP_MODEL.displayName)
    : formatCodexModelLabel(effectiveModelId, selectedModel?.displayName);
  const sourceMessage = buildCodexFallbackCatalogErrorMessage(codexModelCatalog) || catalogError;
  let codexBlock: GrokImagineGenerateBlock | null = null;
  let transportSummary = isCodexFamily
    ? selectedTransport === 'codex_app_server'
      ? 'Codex app'
      : selectedTransport === 'subscription_http'
        ? 'ChatGPT'
        : ''
    : '';
  if (kind === 'codex' || kind === 'chatgpt') {
    if (!codexTransport)
      codexBlock = {
        code: 'codex_execution_checking',
        message: t('composer.notice.codexChecking'),
      };
    else if (!selectedTransportAvailable) {
      codexBlock = {
        code: 'codex_transport_unavailable',
        message:
          codexTransport === 'subscription_http'
            ? t('composer.notice.chatgptLogin')
            : t('composer.notice.codexStart'),
        short:
          codexTransport === 'subscription_http'
            ? t('create.block.signedOut', { provider: providerBrandChipLabel(providerId) })
            : t('create.block.notRunning', { provider: providerBrandChipLabel(providerId) }),
        action: codexTransport === 'subscription_http' ? 'signIn' : 'setUp',
      };
      transportSummary =
        codexTransport === 'subscription_http'
          ? t('composer.notice.chatgptUnavailable')
          : t('composer.notice.codexUnavailable');
    } else if (isHttp) {
      try {
        resolveCodexExecutionPolicy(
          {
            model: effectiveModelId,
            reasoningEffort: effectiveReasoningEffort,
            serviceTier: effectiveSpeed === 'standard' ? null : effectiveSpeed,
            providerOptions: {
              codex: {
                transport: 'subscription_http',
                imageModel: selectedImageModel?.id,
              },
            },
          },
          {
            output: { aspectRatio, imageSize: selectedImageSizeTier },
            assets: attachments,
          },
          codexTransport,
        );
      } catch (error) {
        codexBlock = {
          code: 'codex_execution_unsupported',
          message: error instanceof Error ? error.message : t('composer.notice.reviewHttp'),
        };
        transportSummary = t('composer.notice.chatgptReview');
      }
    } else if (
      !selectedModel ||
      !getCodexReasoningOptions(selectedModel).includes(executionReasoningEffort) ||
      !getCodexSpeedOptions(selectedModel).includes(executionSpeed)
    ) {
      codexBlock = {
        code: 'codex_execution_unsupported',
        message: t('composer.notice.codexChoose'),
      };
    }
  }

  const googleBlock: GrokImagineGenerateBlock | null =
    isGoogle && !providerReadiness.canExecute
      ? {
          code: 'google_not_ready',
          message: t('composer.notice.geminiKey'),
          short: t('create.block.noKey', { provider: providerBrandChipLabel(providerId) }),
          action: 'addKey',
        }
      : selectedGoogleImageModel?.id === GOOGLE_NANO_BANANA_3_MODEL &&
          googleImageOptions?.previousInteractionId &&
          !GOOGLE_INTERACTION_ID_PATTERN.test(googleImageOptions.previousInteractionId.trim())
        ? {
            code: 'google_invalid_interaction',
            message: t('composer.notice.interactionId'),
          }
        : isGoogleUpscale &&
            !recipeId &&
            attachments.length === 0 &&
            !googleImageOptions?.previousInteractionId?.trim()
          ? {
              code: 'google_upscale_source_required',
              message: t('composer.notice.upscaleInput'),
            }
          : isGoogleUpscale &&
              !recipeId &&
              attachments.length > 0 &&
              googleImageOptions?.previousInteractionId?.trim()
            ? {
                code: 'google_upscale_source_conflict',
                message: t('composer.notice.upscaleConflict'),
              }
            : null;

  const antigravityBlock: GrokImagineGenerateBlock | null =
    isAntigravity && !providerReadiness.canExecute
      ? {
          code: 'antigravity_not_ready',
          message:
            localizedDiagnostics({
              diagnostics: providerReadiness.diagnostics ?? [],
              diagnosticTexts: providerReadiness.diagnosticTexts,
            })[0] || t('composer.notice.antigravityLogin'),
          short: t('create.block.notReady', { provider: providerBrandChipLabel(providerId) }),
          action: 'setUp',
        }
      : isAntigravity && providerReadiness.antigravityExhausted
        ? {
            code: 'antigravity_quota_exhausted',
            message: t('composer.notice.antigravityQuota'),
          }
        : null;

  // Built-in providers without a composer of their own (API keys, ComfyUI) still name what they
  // miss, with its fix. ComfyUI that is off keeps its own Start line (`useComfyModelBlock`).
  const manifest = getProviderManifest(providerId);
  const setupBlock: GrokImagineGenerateBlock | null =
    kind === 'other' &&
    providerId !== 'dry_run' &&
    manifest?.origin === 'built_in' &&
    !providerReadiness.canExecute &&
    providerReadiness.status !== undefined &&
    providerReadiness.status !== 'off'
      ? providerId === 'neon'
        ? {
            code: 'provider_key_missing',
            message:
              localizedDiagnostics({
                diagnostics: providerReadiness.diagnostics ?? [],
                diagnosticTexts: providerReadiness.diagnosticTexts,
              })[0] ?? t('server.detail.neon.missing'),
            short: t('neon.missing'),
            action: 'addKey',
          }
        : manifest.requiresSecret
          ? {
              code: 'provider_key_missing',
              message: t('composer.notice.providerKey', { provider: manifest.shortLabel }),
              short: t('create.block.noKey', { provider: providerBrandChipLabel(providerId) }),
              action: 'addKey',
            }
          : {
              code: 'provider_not_ready',
              message:
                localizedDiagnostics({
                  diagnostics: providerReadiness.diagnostics ?? [],
                  diagnosticTexts: providerReadiness.diagnosticTexts,
                })[0] || t('composer.notice.providerSetUp', { provider: manifest.shortLabel }),
              short: t('create.block.notReady', { provider: providerBrandChipLabel(providerId) }),
              action: 'setUp',
            }
      : null;

  const googleModeTag =
    selectedGoogleImageModel?.id === GOOGLE_NANO_BANANA_3_MODEL
      ? googleImageOptions?.operation === 'upscale'
        ? t('composer.options.operation.upscale')
        : googleImageOptions?.operation === 'svg_layering'
          ? t('composer.options.operation.svg')
          : googleImageOptions?.previousInteractionId?.trim()
            ? t('composer.notice.chain')
            : null
      : null;

  const controls = resolveProviderComposerControls(providerId, {
    imageModel: selectedGoogleImageModel?.id,
    operation: googleImageOptions?.operation,
    imageSizesCount: googleImageSizes.length,
    canGenerateGif,
  });
  const maxImages = resolveProviderMaxInputImages(
    providerId,
    isGoogle ? googleImageModel : providerModel,
  );
  const inputBlock =
    attachments.length > maxImages
      ? {
          code: 'provider_image_limit',
          short: t(maxImages ? 'create.block.imageLimit' : 'create.block.textOnly', {
            max: maxImages,
          }),
          action: 'setUp' as const,
          message: t(maxImages ? 'extensions.provider.tooMany' : 'extensions.provider.noImages', {
            max: maxImages,
          }),
        }
      : null;
  const gateway =
    providerId === 'neon' && providerModel ? neonImageFacts(providerModel) : undefined;
  const hideSize =
    gateway?.sizes.length === 1 ||
    (providerId === 'openai' && providerModel && !providerModel.startsWith('gpt-image-2'));
  const tuningControls = resolveProviderTuningControls(controls).filter(
    (control) => control !== 'size' || !hideSize,
  );

  return {
    kind,
    controls,
    tuningControls,
    ratios: gateway
      ? [...IMAGE_GEN_RATIO_OPTIONS, ...GOOGLE_EXTENDED_RATIO_OPTIONS].filter((option) =>
          gateway.ratios.includes(option.ratio),
        )
      : kind === 'grok'
        ? listGrokImagineRatioOptions()
        : isGoogle && supportsGoogleExtendedImageRatios(selectedGoogleImageModel?.id)
          ? [...IMAGE_GEN_RATIO_OPTIONS, ...GOOGLE_EXTENDED_RATIO_OPTIONS]
          : IMAGE_GEN_RATIO_OPTIONS,
    showCodexPromptTools: controls.includes('negative'),
    showCodexModelChrome: (kind === 'codex' || kind === 'chatgpt') && controls.includes('model'),
    showGoogleModelChrome: isGoogle && controls.includes('model'),
    showAntigravityModelChrome: isAntigravity && controls.includes('model'),
    maxOutputCount: resolveProviderMaxOutputCount(providerId),
    generateBlock:
      providerReadiness.selectionBlock ??
      resolveExtensionProviderBlock(providerId, providerReadiness, attachments.length, imageSize) ??
      inputBlock ??
      codexBlock ??
      googleBlock ??
      antigravityBlock ??
      setupBlock ??
      (kind === 'chatgpt' &&
      providerReadiness.usage?.blocksGeneration &&
      providerReadiness.usage.line
        ? {
            code: `chatgpt_usage_${providerReadiness.usage.state}`,
            message: providerReadiness.usage.line,
            short: providerReadiness.usage.block ?? undefined,
          }
        : null) ??
      resolveGrokImagineGenerateBlock({
        providerId,
        recipeId,
        aspectRatio,
        attachments,
        ...providerReadiness,
      }) ??
      resolveRecipeProviderBlock(
        providerId,
        recipeId,
        selectedGoogleImageModel?.id ?? providerModel,
        googleImageOptions,
      ),
    execution: {
      models,
      selectedModel,
      preferredModelId,
      availableTransports,
      selectedTransport,
      imageModels,
      selectedImageModel,
      googleImageModels,
      selectedGoogleImageModel,
      googleImageSizes,
      selectedGoogleImageSize,
      antigravityModels,
      selectedAntigravityModel,
      antigravityDefaultModel: antigravityDefaultModel ?? null,
      antigravityReasoningEffort: effectiveAntigravityEffort,
      imageSizeOptions,
      selectedImageSize,
      // Subscription output dimensions are not reliably honored by the provider.
      showImageSizeControl: false,
      reasoningOptions: isHttp
        ? [CODEX_HTTP_REASONING]
        : kind === 'codex'
          ? getCodexReasoningOptions(selectedModel)
          : [],
      speedOptions: isHttp
        ? ['standard']
        : kind === 'codex'
          ? getCodexSpeedOptions(selectedModel)
          : [],
      summary: isGoogle
        ? [selectedGoogleImageModel?.displayName, googleModeTag, selectedGoogleImageSize]
            .filter(Boolean)
            .join(' · ')
        : isAntigravity
          ? [
              selectedAntigravityModel?.label ?? t('composer.notice.antigravityDefault'),
              effectiveAntigravityEffort
                ? effortLabel(effectiveAntigravityEffort).toUpperCase()
                : null,
            ]
              .filter(Boolean)
              .join(' · ')
          : isCodexFamily
            ? [
                modelLabel,
                transportSummary,
                isHttp ? selectedImageModel?.shortName : null,
                isHttp
                  ? 'AUTO'
                  : executionReasoningEffort
                    ? effortLabel(executionReasoningEffort).toUpperCase()
                    : null,
                !isHttp && executionSpeed !== 'standard'
                  ? executionSpeed === 'fast'
                    ? t('composer.options.fast')
                    : formatCodexSpeedLabel(executionSpeed)
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')
            : providerBrandChipLabel(providerId),
      sourceMessage: kind === 'codex' ? sourceMessage : null,
    },
  };
}
