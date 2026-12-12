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
import { getRecipeReferenceRules } from './recipeModules/composerRules';

function withoutCharacterLabDraft<T extends Partial<ImageGenerationConfig>>(config: T) {
  const { characterLabDraft: _draft, ...request } = config;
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
    return { ok: false, message: 'Enter a valid previous Google interaction ID.' };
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
  const providerMaxReferences = resolveProviderMaxInputImages(providerId, googleImageModel);
  const maxAttachments = Math.min(
    recipe?.maxReferences ?? providerMaxReferences,
    providerMaxReferences,
  );
  const finalAttachments = baseAttachments.slice(0, maxAttachments);
  if (finalAttachments.some((attachment) => attachment.isProcessing)) {
    return { ok: false, message: 'Wait for reference images to finish loading before generating.' };
  }
  const recipeParams = {
    ...(generationConfig.recipeParams ?? {}),
    ...(configOverrides?.recipeParams ?? {}),
  };
  const referenceStrength = recipe?.referenceStrength?.(recipeParams);
  const hasReferenceImage = finalAttachments.length > 0;

  if (googleImageOptions?.operation === 'upscale') {
    if (!hasReferenceImage && !previousInteractionId)
      return { ok: false, message: 'Add images or a previous interaction ID to upscale.' };
    if (hasReferenceImage && previousInteractionId)
      return {
        ok: false,
        message: 'Choose either source images or a previous interaction, not both.',
      };
  }

  if (
    !finalPrompt &&
    !hasReferenceImage &&
    !(googleImageOptions?.operation === 'upscale' && previousInteractionId)
  ) {
    return { ok: false, message: 'Type a prompt before generating' };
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
  const recipeProviderBlock = resolveRecipeProviderBlock(providerId, effectiveRecipeId ?? null);
  if (recipeProviderBlock) {
    return { ok: false, message: recipeProviderBlock.message };
  }

  const requestedOutputMimeType =
    configOverrides?.outputMimeType ?? generationConfig.outputMimeType;
  // A registered map is a lossless PNG.
  const resolvedOutputMimeType =
    getRecipeOutputFidelity(effectiveRecipeId) === 'registered'
      ? 'image/png'
      : requestedOutputMimeType;

  return {
    ok: true,
    finalConfig: {
      ...withoutCharacterLabDraft(generationConfig),
      ...withoutCharacterLabDraft(configOverrides ?? {}),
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
        googleImageModel,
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
