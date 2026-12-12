import {
  GROK_IMAGINE_ASPECT_RATIO_VALUES,
  isGrokImagineAspectRatio,
  isGrokImagineRecipeId,
  MAX_GROK_IMAGINE_SOURCE_IMAGES,
} from '../packages/shared/src/grokImagineContract';
import type { GenerationProviderId } from '../packages/shared/src/generationContracts';
import {
  GOOGLE_NANO_BANANA_3_MODEL,
  resolveGoogleImageModel,
} from '../packages/shared/src/googleImageContract';
import { IMAGE_GEN_RATIO_OPTIONS } from '../utils/imageGenSizing';
import type { Attachment, RecipeId } from '../types';
import {
  isExtensionProviderId,
  getProviderManifest,
} from '../packages/shared/src/providers/registry';
import { t } from './i18n';

export interface GrokImagineGenerateBlock {
  code: string;
  message: string;
}

export function listGrokImagineRatioOptions() {
  return IMAGE_GEN_RATIO_OPTIONS.filter((option) => isGrokImagineAspectRatio(option.ratio));
}

export function describeImageEditNotice(
  providerId: GenerationProviderId,
  googleModel?: string | null,
) {
  if (isExtensionProviderId(providerId)) {
    const manifest = getProviderManifest(providerId);
    return t(
      !manifest
        ? 'extensions.provider.notReady'
        : manifest.facts.maxInputImages
          ? 'extensions.provider.noMask'
          : 'extensions.provider.noImages',
    );
  }
  if (providerId === 'grok') {
    return 'Grok Imagine edits the library image from your prompt. It does not use the painted mask.';
  }
  if (providerId === 'antigravity') {
    return 'Antigravity edits the image from your prompt via agy. Painted masks are not used.';
  }
  if (providerId === 'google') {
    return resolveGoogleImageModel(googleModel) === GOOGLE_NANO_BANANA_3_MODEL
      ? 'Nano Banana 3 hard-mask edit: painted areas change while untouched pixels stay locked (lossless PNG).'
      : 'This Google model edits from your prompt without a mask. Switch to Nano Banana 3 for pixel-exact hard-mask editing.';
  }
  return null;
}

export function describeGrokImagineEditNotice(
  providerId: GenerationProviderId,
  googleModel?: string | null,
) {
  return describeImageEditNotice(providerId, googleModel);
}

export function summarizeGrokProviderStatusLine({
  canExecute,
  status,
  diagnostics,
  subscriptionAuthState,
}: {
  canExecute: boolean;
  status: string;
  diagnostics: string[];
  subscriptionAuthState?: string;
}) {
  if (canExecute) return 'Ready';
  if (status === 'unknown') return 'Checking runtime';
  const text = diagnostics.join(' ');
  if (/Sign in with xAI/i.test(text)) return 'Sign in with xAI';
  if (/login/i.test(text)) {
    return subscriptionAuthState === 'logged_in' ? 'Run grok login' : 'Sign in with xAI';
  }
  if (/Install Grok Build|grok_cli_unavailable/i.test(text)) return 'Install Grok Build';
  if (/Update Grok Build|Imagine|outdated|headless/i.test(text)) return 'Update Grok Build';
  if (/available model|current Grok model|grok_model_unavailable/i.test(text)) {
    return 'Choose a current Grok model';
  }
  return 'Needs setup';
}

export function formatGrokImagineNotReadyMessage({
  status = 'not_configured',
  diagnostics = [],
  subscriptionAuthState,
}: {
  status?: string;
  diagnostics?: string[];
  subscriptionAuthState?: string;
} = {}) {
  const action = summarizeGrokProviderStatusLine({
    canExecute: false,
    status,
    diagnostics,
    subscriptionAuthState,
  });
  if (action === 'Sign in with xAI') {
    return 'Grok Imagine is blocked. Sign in with xAI in Studio Settings, then retry.';
  }
  if (action === 'Run grok login') {
    return 'Grok Imagine is blocked. Run `grok login`, then retry.';
  }
  return `Grok Imagine is blocked. ${action}.`;
}

export function resolveImageEditorRequiresMask(
  providerId?: GenerationProviderId | null,
  googleModel?: string | null,
) {
  if (providerId === 'grok' || providerId === 'antigravity' || isExtensionProviderId(providerId))
    return false;
  if (providerId === 'google') {
    return resolveGoogleImageModel(googleModel) === GOOGLE_NANO_BANANA_3_MODEL;
  }
  return true;
}

export function isImageEditorApplyDisabled({
  isGenerating,
  editPrompt,
  historyIndex,
  requireMask = true,
}: {
  isGenerating: boolean;
  editPrompt: string;
  historyIndex: number;
  requireMask?: boolean;
}) {
  if (isGenerating || !editPrompt.trim()) return true;
  return requireMask && historyIndex < 0;
}

export function resolveGrokImagineGenerateBlock({
  providerId,
  recipeId,
  aspectRatio,
  attachments,
  canExecute = true,
  status,
  diagnostics,
  subscriptionAuthState,
}: {
  providerId: GenerationProviderId;
  recipeId?: RecipeId | null;
  aspectRatio?: string | null;
  attachments?: Attachment[];
  canExecute?: boolean;
  status?: string;
  diagnostics?: string[];
  subscriptionAuthState?: string;
}): GrokImagineGenerateBlock | null {
  if (providerId !== 'grok') return null;

  if (!canExecute) {
    return {
      code: 'grok_not_ready',
      message: formatGrokImagineNotReadyMessage({ status, diagnostics, subscriptionAuthState }),
    };
  }

  if (recipeId && !isGrokImagineRecipeId(recipeId)) {
    return {
      code: 'unsupported_grok_recipe',
      message: 'This workflow uses Codex. Switch provider or open a Grok workflow.',
    };
  }

  if (aspectRatio && !isGrokImagineAspectRatio(aspectRatio)) {
    return {
      code: 'invalid_grok_aspect_ratio',
      message: `Grok Imagine accepts ${GROK_IMAGINE_ASPECT_RATIO_VALUES.filter((value) => value !== 'auto').join(', ')}, or Auto.`,
    };
  }

  const refs = attachments ?? [];
  if (refs.length > MAX_GROK_IMAGINE_SOURCE_IMAGES) {
    return {
      code: 'invalid_grok_source_count',
      message: `Grok Imagine accepts up to ${MAX_GROK_IMAGINE_SOURCE_IMAGES} library images.`,
    };
  }

  if (refs.some((attachment) => attachment.sourceUrl && !attachment.localPath)) {
    return {
      code: 'unresolved_grok_source',
      message: 'Import the image into Studio first.',
    };
  }

  return null;
}
