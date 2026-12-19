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
import { providerBrandChipLabel } from './providerBrand';

export interface GrokImagineGenerateBlock {
  code: string;
  /** The whole sentence, with how to fix it: toasts, tooltips and workflows. */
  message: string;
  /** What is wrong in a few words, for Create's line, which has the fix beside it. */
  short?: string;
  /** The fix in Settings that Create puts beside the reason. */
  action?: 'signIn' | 'addKey' | 'setUp';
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
    return t('imageEdit.notice.grok');
  }
  if (providerId === 'antigravity') {
    return t('imageEdit.notice.antigravity');
  }
  if (providerId === 'google') {
    return resolveGoogleImageModel(googleModel) === GOOGLE_NANO_BANANA_3_MODEL
      ? t('imageEdit.notice.hardMask')
      : t('imageEdit.notice.noMask');
  }
  return null;
}

export function describeGrokImagineEditNotice(
  providerId: GenerationProviderId,
  googleModel?: string | null,
) {
  return describeImageEditNotice(providerId, googleModel);
}

type GrokStatus =
  | 'ready'
  | 'checking'
  | 'signIn'
  | 'cliLogin'
  | 'install'
  | 'update'
  | 'model'
  | 'setup';

interface GrokStatusInput {
  canExecute: boolean;
  status: string;
  diagnostics: string[];
  subscriptionAuthState?: string;
}

/** Reads the server's (English) diagnostics; only the answer is translated. */
function grokStatus({
  canExecute,
  status,
  diagnostics,
  subscriptionAuthState,
}: GrokStatusInput): GrokStatus {
  if (canExecute) return 'ready';
  if (status === 'unknown') return 'checking';
  const text = diagnostics.join(' ');
  if (/Sign in with xAI/i.test(text)) return 'signIn';
  if (/login/i.test(text)) return subscriptionAuthState === 'logged_in' ? 'cliLogin' : 'signIn';
  if (/Install Grok Build|grok_cli_unavailable/i.test(text)) return 'install';
  if (/Update Grok Build|Imagine|outdated|headless/i.test(text)) return 'update';
  if (/available model|current Grok model|grok_model_unavailable/i.test(text)) return 'model';
  return 'setup';
}

export function summarizeGrokProviderStatusLine(input: GrokStatusInput) {
  return t(`grok.status.${grokStatus(input)}`);
}

/** Whether a sign-in is the step that gets Grok ready. */
export function isGrokSignedOut(input: GrokStatusInput) {
  return ['signIn', 'cliLogin'].includes(grokStatus(input));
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
  const state = grokStatus({ canExecute: false, status, diagnostics, subscriptionAuthState });
  if (state === 'signIn') return t('grok.blocked.signIn');
  if (state === 'cliLogin') return t('grok.blocked.cliLogin');
  return t('grok.blocked.other', { action: t(`grok.status.${state}`) });
}

export function resolveImageEditorRequiresMask(
  providerId?: GenerationProviderId | null,
  googleModel?: string | null,
) {
  if (
    providerId === 'replicate' ||
    providerId === 'comfy' ||
    providerId === 'grok' ||
    providerId === 'antigravity' ||
    isExtensionProviderId(providerId)
  )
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
    const input = {
      canExecute,
      status: status ?? 'not_configured',
      diagnostics: diagnostics ?? [],
      subscriptionAuthState,
    };
    const step = grokStatus(input);
    const signedOut = step === 'signIn';
    const provider = providerBrandChipLabel(providerId);
    return {
      code: 'grok_not_ready',
      message: formatGrokImagineNotReadyMessage({ status, diagnostics, subscriptionAuthState }),
      short: signedOut
        ? t('create.block.signedOut', { provider })
        : step === 'setup'
          ? t('create.block.notReady', { provider })
          : summarizeGrokProviderStatusLine(input),
      action: signedOut ? 'signIn' : 'setUp',
    };
  }

  if (recipeId && !isGrokImagineRecipeId(recipeId)) {
    return {
      code: 'unsupported_grok_recipe',
      message: t('grok.block.recipe'),
    };
  }

  if (aspectRatio && !isGrokImagineAspectRatio(aspectRatio)) {
    return {
      code: 'invalid_grok_aspect_ratio',
      message: t('grok.block.ratio', {
        ratios: GROK_IMAGINE_ASPECT_RATIO_VALUES.filter((value) => value !== 'auto').join(', '),
      }),
    };
  }

  const refs = attachments ?? [];
  if (refs.length > MAX_GROK_IMAGINE_SOURCE_IMAGES) {
    return {
      code: 'invalid_grok_source_count',
      message: t('grok.block.sources', { max: MAX_GROK_IMAGINE_SOURCE_IMAGES }),
    };
  }

  if (refs.some((attachment) => attachment.sourceUrl && !attachment.localPath)) {
    return {
      code: 'unresolved_grok_source',
      message: t('grok.block.import'),
    };
  }

  return null;
}
