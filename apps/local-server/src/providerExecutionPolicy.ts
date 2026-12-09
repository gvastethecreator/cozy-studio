import type {
  EditableStudioSettings,
  GenerationProviderId,
  GoogleImageExecutionOptions,
  JobExecutionOptions,
} from '../../../packages/shared/src';
import { GOOGLE_NANO_BANANA_3_MODEL } from '../../../packages/shared/src/googleImageContract';

function cleanString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function cleanServiceTier(value: unknown): JobExecutionOptions['serviceTier'] | undefined {
  if (value === null) return null;
  return value === 'fast' || value === 'flex' ? value : undefined;
}

function cleanGoogleThinkingLevel(
  value: unknown,
): GoogleImageExecutionOptions['thinkingLevel'] | undefined {
  return value === 'minimal' || value === 'medium' || value === 'high' ? value : undefined;
}

export function resolveEffectiveJobExecutionOptions({
  providerId,
  explicit,
  settings,
  bootstrap,
}: {
  providerId: GenerationProviderId;
  explicit?: JobExecutionOptions | null;
  settings: EditableStudioSettings;
  bootstrap: JobExecutionOptions;
}): JobExecutionOptions {
  const providerDefault = settings.providerDefaults[providerId];
  const explicitServiceTier =
    explicit && Object.hasOwn(explicit, 'serviceTier')
      ? cleanServiceTier(explicit.serviceTier)
      : undefined;
  const explicitImageModel =
    explicit?.providerOptions?.chatgpt?.imageModel ??
    explicit?.providerOptions?.chatgpt?.image?.model ??
    explicit?.providerOptions?.codex?.imageModel ??
    explicit?.providerOptions?.codex?.image?.model;
  const imageModel = explicitImageModel ?? providerDefault?.imageModel;
  const resolvedModel =
    cleanString(explicit?.model) ?? cleanString(providerDefault?.model) ?? bootstrap.model;

  const googleProviderOptions = (() => {
    if (providerId !== 'google') return undefined;
    const explicitGoogle = explicit?.providerOptions?.google;
    const defaultThinking =
      resolvedModel === GOOGLE_NANO_BANANA_3_MODEL && explicitGoogle?.operation !== 'upscale'
        ? cleanGoogleThinkingLevel(providerDefault?.reasoningEffort)
        : undefined;
    if (explicitGoogle !== undefined) {
      if (explicitGoogle.thinkingLevel !== undefined || !defaultThinking) {
        return explicitGoogle;
      }
      return { ...explicitGoogle, thinkingLevel: defaultThinking };
    }
    return defaultThinking ? { thinkingLevel: defaultThinking } : undefined;
  })();

  return {
    model: resolvedModel,
    reasoningEffort:
      cleanString(explicit?.reasoningEffort) ??
      cleanString(providerDefault?.reasoningEffort) ??
      bootstrap.reasoningEffort,
    serviceTier:
      explicitServiceTier !== undefined
        ? explicitServiceTier
        : (providerDefault?.serviceTier ?? bootstrap.serviceTier ?? null),
    ...(providerId === 'chatgpt'
      ? {
          providerOptions: {
            ...explicit?.providerOptions,
            chatgpt: {
              ...explicit?.providerOptions?.chatgpt,
              ...(imageModel ? { imageModel } : {}),
            },
          },
        }
      : providerId === 'google' && googleProviderOptions !== undefined
        ? { providerOptions: { google: googleProviderOptions } }
        : {}),
  };
}
