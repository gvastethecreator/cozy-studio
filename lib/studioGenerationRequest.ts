import type { GenerationProviderId } from '../packages/shared/src/generationContracts';
import type { CodexExecutionTransport } from '../packages/shared/src/codexExecutionContract';
import type { ImageGenerationConfig } from '../types';
import {
  GOOGLE_NANO_BANANA_3_MODEL,
  GOOGLE_INTERACTION_ID_PATTERN,
  resolveGoogleImageModel,
} from '../packages/shared/src/googleImageContract';
import {
  resolveComposerProviderKind,
  resolveProviderAspectRatio,
  resolveProviderImageSize,
  resolveProviderMaxInputImages,
  resolveRecipeProviderBlock,
} from './composerProviderProjection';
import { getProviderManifest } from '../packages/shared/src/providers/registry';
import { resolveGrokImagineGenerateBlock } from './grokImagineUiPolicy';
import { resolveExtensionProviderBlock, type ProviderReadiness } from './providerReadiness';
import { getRecipeOutputFidelity } from './recipeModules';
import { resolveGenerationBackground } from './generationBackground';
import { getRecipeReferenceRules } from './recipeModules/composerRules';
import { t } from './i18n';

function withoutComposerDrafts<T extends Partial<ImageGenerationConfig>>(config: T) {
  const {
    draftProviderId: _provider,
    characterLabDraft: _draft,
    workflowViews: _views,
    ...request
  } = config;
  return request;
}

export type StudioGenerationRequest =
  | {
      ok: true;
      finalConfig: ImageGenerationConfig;
      shouldClearComposerAttachments: boolean;
    }
  | {
      ok: false;
      message: string;
    };

/**
 * The saved Create values of a custom ComfyUI workflow provider, limited to the inputs it shows
 * now; a value for an input the user removed in Settings is dropped.
 */
function activeWorkflowControls(
  providerId: string,
  values: ImageGenerationConfig['workflowControlValues'],
): ImageGenerationConfig['workflowControls'] {
  const controls = getProviderManifest(providerId)?.workflowControls ?? [];
  const saved = values?.[providerId] ?? {};
  const active = Object.fromEntries(
    controls.flatMap((control) =>
      saved[control.key] !== undefined ? [[control.key, saved[control.key]!]] : [],
    ),
  );
  return Object.keys(active).length ? active : undefined;
}

export function resolveStudioGenerateRecipeId(
  configOverrides: Partial<ImageGenerationConfig> | undefined,
  fallbackRecipeId: ImageGenerationConfig['recipeId'],
): ImageGenerationConfig['recipeId'] {
  if (configOverrides && Object.hasOwn(configOverrides, 'recipeId')) {
    return configOverrides.recipeId ?? null;
  }
  return fallbackRecipeId ?? null;
}

export function prepareStudioGenerationRequest({
  generationConfig,
  promptOverride,
  configOverrides,
  providerId = 'codex',
  defaultCodexTransport,
  defaultGoogleImageModel,
  providerReadiness = { canExecute: true },
}: {
  generationConfig: ImageGenerationConfig;
  promptOverride?: string;
  configOverrides?: Partial<ImageGenerationConfig>;
  providerId?: GenerationProviderId;
  defaultCodexTransport?: CodexExecutionTransport;
  defaultGoogleImageModel?: string | null;
  /** Readiness of `providerId`; omitted means ready. */
  providerReadiness?: ProviderReadiness;
}): StudioGenerationRequest {
  const promptSource =
    promptOverride !== undefined
      ? promptOverride
      : typeof configOverrides?.prompt === 'string'
        ? configOverrides.prompt
        : generationConfig.prompt;
  const finalPrompt = promptSource?.trim() ?? '';
  const baseAttachments = configOverrides?.attachments ?? generationConfig.attachments;
  const effectiveRecipeId = resolveStudioGenerateRecipeId(
    configOverrides,
    generationConfig.recipeId,
  );
  const recipe = getRecipeReferenceRules(effectiveRecipeId);
  // The composer kind from the manifest decides which provider fields the job carries.
  const composerKind = resolveComposerProviderKind(providerId);
  const googleImageModel =
    composerKind === 'google'
      ? resolveGoogleImageModel(
          configOverrides?.googleImageModel ??
            generationConfig.googleImageModel ??
            defaultGoogleImageModel,
        )
      : undefined;
  const requestedGoogleImageOptions =
    googleImageModel === GOOGLE_NANO_BANANA_3_MODEL
      ? (configOverrides?.googleImageOptions ?? generationConfig.googleImageOptions)
      : undefined;
  const previousInteractionId = requestedGoogleImageOptions?.previousInteractionId?.trim();
  if (previousInteractionId && !GOOGLE_INTERACTION_ID_PATTERN.test(previousInteractionId)) {
    return { ok: false, message: t('genRequest.googleInteractionId') };
  }
  const googleImageOptions =
    requestedGoogleImageOptions?.operation === 'upscale'
      ? {
          operation: 'upscale' as const,
          ...(previousInteractionId ? { previousInteractionId } : {}),
        }
      : requestedGoogleImageOptions
        ? {
            ...requestedGoogleImageOptions,
            previousInteractionId:
              requestedGoogleImageOptions.operation === 'svg_layering'
                ? undefined
                : previousInteractionId || undefined,
          }
        : undefined;
  const imageModel =
    providerId === 'neon'
      ? (configOverrides?.neonModel ?? generationConfig.neonModel)
      : googleImageModel;
  const providerMaxReferences = resolveProviderMaxInputImages(providerId, imageModel);
  if (baseAttachments.length && providerId === 'neon' && !providerMaxReferences)
    return { ok: false, message: t('server.neon.edit') };
  const maxAttachments = Math.min(
    recipe?.maxReferences ?? providerMaxReferences,
    providerMaxReferences,
  );
  const finalAttachments = baseAttachments.slice(0, maxAttachments);
  if (finalAttachments.some((attachment) => attachment.isProcessing)) {
    return { ok: false, message: t('genRequest.referencesLoading') };
  }
  const recipeParams = {
    ...(generationConfig.recipeParams ?? {}),
    ...(configOverrides?.recipeParams ?? {}),
  };
  const referenceStrength = recipe?.referenceStrength?.(recipeParams);
  const hasReferenceImage = finalAttachments.length > 0;

  if (googleImageOptions?.operation === 'upscale' && !effectiveRecipeId) {
    if (!hasReferenceImage && !previousInteractionId)
      return { ok: false, message: t('genRequest.upscaleSource') };
    if (hasReferenceImage && previousInteractionId)
      return {
        ok: false,
        message: t('genRequest.upscaleEither'),
      };
  }

  if (
    !finalPrompt &&
    !hasReferenceImage &&
    !(googleImageOptions?.operation === 'upscale' && previousInteractionId)
  ) {
    return { ok: false, message: t('genRequest.promptRequired') };
  }

  const extensionBlock = resolveExtensionProviderBlock(
    providerId,
    providerReadiness,
    baseAttachments.length,
    configOverrides?.imageSize ?? generationConfig.imageSize,
  );
  if (extensionBlock) return { ok: false, message: extensionBlock.message };
  const grokBlock = resolveGrokImagineGenerateBlock({
    providerId,
    recipeId: effectiveRecipeId,
    aspectRatio: configOverrides?.aspectRatio ?? generationConfig.aspectRatio,
    attachments: finalAttachments,
    ...providerReadiness,
  });
  if (grokBlock) {
    return { ok: false, message: grokBlock.message };
  }
  const recipeProviderBlock = resolveRecipeProviderBlock(
    providerId,
    effectiveRecipeId ?? null,
    imageModel,
    googleImageOptions,
  );
  if (recipeProviderBlock) {
    return { ok: false, message: recipeProviderBlock.message };
  }

  const transparent =
    resolveGenerationBackground({
      ...generationConfig,
      ...configOverrides,
      recipeId: effectiveRecipeId,
    }) === 'transparent';
  if (googleImageModel && transparent && googleImageModel !== GOOGLE_NANO_BANANA_3_MODEL)
    return { ok: false, message: t('composer.notice.googleAlpha') };
  const requestedOutputMimeType =
    configOverrides?.outputMimeType ?? generationConfig.outputMimeType;
  // A registered map is a lossless PNG.
  const resolvedOutputMimeType =
    getRecipeOutputFidelity(effectiveRecipeId) === 'registered' || (googleImageModel && transparent)
      ? 'image/png'
      : requestedOutputMimeType;

  return {
    ok: true,
    finalConfig: {
      ...withoutComposerDrafts(generationConfig),
      ...withoutComposerDrafts(configOverrides ?? {}),
      ...(resolvedOutputMimeType ? { outputMimeType: resolvedOutputMimeType } : {}),
      codexTransport:
        configOverrides?.codexTransport ?? generationConfig.codexTransport ?? defaultCodexTransport,
      attachments: finalAttachments.map((attachment) => ({
        ...attachment,
        strength: referenceStrength ?? attachment.strength,
      })),
      prompt:
        finalPrompt || (googleImageOptions?.operation === 'upscale' ? 'Upscale sources.' : ''),
      aspectRatio: resolveProviderAspectRatio(
        providerId,
        configOverrides?.aspectRatio ?? generationConfig.aspectRatio,
        imageModel,
      ),
      googleImageModel,
      googleImageOptions,
      workflowControls: activeWorkflowControls(
        providerId,
        configOverrides?.workflowControlValues ?? generationConfig.workflowControlValues,
      ),
      ...(composerKind === 'antigravity'
        ? {
            antigravityModel:
              configOverrides?.antigravityModel ?? generationConfig.antigravityModel,
            antigravityReasoningEffort:
              configOverrides?.antigravityReasoningEffort ??
              generationConfig.antigravityReasoningEffort,
          }
        : {}),
      imageSize: resolveProviderImageSize(
        providerId,
        googleImageOptions?.operation === 'upscale' &&
          !['2K', '4K', '8K'].includes(
            configOverrides?.imageSize ?? generationConfig.imageSize ?? '',
          )
          ? '2K'
          : (configOverrides?.imageSize ?? generationConfig.imageSize),
        googleImageModel,
      ),
    },
    shouldClearComposerAttachments: false,
  };
}
