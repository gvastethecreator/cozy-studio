import { providerImageInputs } from '../../packages/shared/src/providerImageInputs';
import { useGenerationDraft } from '../../contexts/GenerationContext';
import { useComfyServer } from '../../hooks/useComfyServer';
import { useToastUi } from '../../contexts/GlobalContext';
import {
  addToastToStore,
  getToastsSnapshot,
  removeToastFromStore,
  subscribeToasts,
} from '../../contexts/toastStore';
import type { ChatgptUsageCopy } from '../../packages/shared/src/chatgptUsage';
import type {
  GenerationProviderCapabilitiesResponse,
  GenerationProviderRuntimePreflightResponse,
} from '../../packages/shared/src';
import { GOOGLE_NANO_BANANA_3_MODEL } from '../../packages/shared/src/googleImageContract';
import {
  describeImageEditNotice,
  resolveImageEditorRequiresMask,
} from '../../lib/grokImagineUiPolicy';
import { providerBrandChipLabel } from '../../lib/providerBrand';
import { t } from '../../lib/i18n';
import type { GeneratedImageWithConfig, ImageGenerationConfig } from '../../types';
import { OutputBackgroundControl } from '../create/OutputBackgroundControl';
import type { Attachment } from '../../types';
import { getCatalogRegenerateIssue } from '../../utils/catalogImageGenerationConfig';
import { AnimatePresence } from '../../lib/gsapMotion';
import React, { Suspense, useCallback } from 'react';
import { useLatestRef } from '../../hooks/useLatestRef';

import { ErrorBoundary } from '../ErrorBoundary';
import ImageCarousel, { type VariationPlan } from '../ImageCarousel';
import { LazySurfaceFallback } from '../ui/LazySurfaceFallback';
import type { StudioImageOverlaysProps } from './types';

const ImageEditorModal = React.lazy(() =>
  import('../ImageEditorModal').then((m) => ({ default: m.ImageEditorModal })),
);

function EditorBackground({
  image,
  providerId,
  googleImageModel,
}: {
  image: Attachment;
  providerId: string;
  googleImageModel?: string;
}) {
  const { generationConfig, updateGenerationConfig } = useGenerationDraft();
  return (
    <OutputBackgroundControl
      config={{ ...generationConfig, recipeId: null, recipeParams: null, attachments: [image] }}
      providerId={providerId}
      googleImageModel={googleImageModel}
      onChange={(value) => updateGenerationConfig('outputBackground', value)}
    />
  );
}

/** A variation waits this long before it is sent, so Cancel always stops it before it runs. */
const VARIATION_HOLD_MS = 5000;

interface ProviderDomain {
  capabilities: GenerationProviderCapabilitiesResponse | null;
  runtimePreflight: GenerationProviderRuntimePreflightResponse | null;
}

/** Why the provider cannot run a variation now, in the user's words; null when it can. */
function variationBlock(
  providerId: string,
  providerDomain: ProviderDomain | null,
  chatgptUsage: ChatgptUsageCopy | null,
) {
  const capability = providerDomain?.capabilities?.providers.find(
    (provider) => provider.providerId === providerId,
  );
  const preflight = providerDomain?.runtimePreflight?.providers.find(
    (provider) => provider.providerId === providerId,
  );
  // Until the status loads, the job itself reports a provider that cannot run.
  if (capability && (!capability.canExecute || preflight?.canAttemptExecution === false)) {
    if (providerId === 'chatgpt')
      return t(
        capability.subscriptionAuthState === 'refresh_failed'
          ? 'onboarding.status.expired'
          : 'onboarding.status.notSignedIn',
      );
    if (capability.status === 'off') return t('create.comfyOff');
    return capability.status === 'not_configured'
      ? t('settings.providers.notConfigured')
      : t('viewer.providerNotReady');
  }
  if (providerId === 'chatgpt' && chatgptUsage?.blocksGeneration) return chatgptUsage.short;
  return null;
}

/** "1 variation · ChatGPT · uses credits": what the variation runs on and what it spends. */
function describeVariation(
  config: Pick<ImageGenerationConfig, 'batchCount'>,
  providerId: string,
  chatgptUsage: ChatgptUsageCopy | null,
) {
  const count = Math.max(1, config.batchCount || 1);
  const usage =
    providerId !== 'chatgpt' || !chatgptUsage
      ? null
      : chatgptUsage.blocksGeneration
        ? chatgptUsage.short
        : chatgptUsage.state === 'credits'
          ? t('viewer.usesCredits')
          : null;
  return [
    t('viewer.variationCount', { count: String(count) }),
    providerBrandChipLabel(providerId),
    usage,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Runs an action after a pause that a notice announces. Closing the notice, by its button or any
 * other way, stops the action.
 */
function holdWithNotice(
  message: string,
  cancelLabel: string,
  run: () => void,
  cancelled: () => void,
) {
  // Hold the job in the browser first: once queued, a free worker can start it at once.
  const timer = window.setTimeout(() => {
    unsubscribe();
    removeToastFromStore(toastId);
    run();
  }, VARIATION_HOLD_MS);
  const toastId = addToastToStore(message, 'info', VARIATION_HOLD_MS, {
    label: cancelLabel,
    run: () => removeToastFromStore(toastId),
  });
  const unsubscribe = subscribeToasts(() => {
    if (getToastsSnapshot().some((toast) => toast.id === toastId)) return;
    unsubscribe();
    window.clearTimeout(timer);
    cancelled();
  });
}

export const StudioImageOverlays: React.FC<
  StudioImageOverlaysProps & {
    providerId: string;
    chatgptUsage?: ChatgptUsageCopy | null;
    providerDomain?: ProviderDomain | null;
    onOpenSettings?: () => void;
  }
> = ({
  providerId,
  chatgptUsage = null,
  providerDomain = null,
  onOpenSettings,
  modalImage,
  imagesWithConfig,
  imageList,
  viewerKey,
  activeGenerationConfig,
  closeModal,
  handleDelete,
  handleRestore,
  handlePurge,
  handleGenerate,
  handleAddToContext,
  handleEditImage,
  handleContinueGoogleInteraction,
  handleUpscaleWithGoogle,
  handleLoadRecipe,
  handleLoadRecipeFromImage,
  handleToggleFavorite,
  setActiveCarouselId,
  isEditorOpen,
  closeEditor,
  imageToEdit,
  editorDrafts,
  handleExecuteEdit,
  isEditingImage,
  imageEditNotice,
  requireMask,
  defaultGoogleImageModel,
  providerDefaultImageModel,
}) => {
  const { addToast } = useToastUi();
  const comfyStarting = useComfyServer()?.launcher?.starting;
  const { draftScopeKey, generationConfig, updateGenerationConfig } = useGenerationDraft();
  const effectiveGoogleImageModel =
    generationConfig?.googleImageModel ?? defaultGoogleImageModel ?? undefined;
  const resolvedImageEditNotice =
    imageEditNotice !== undefined
      ? imageEditNotice
      : describeImageEditNotice(providerId, effectiveGoogleImageModel);
  const editsUnavailable =
    providerImageInputs(providerId, providerDefaultImageModel)?.maxInputImages === 0;
  const resolvedRequireMask =
    requireMask !== undefined
      ? requireMask
      : resolveImageEditorRequiresMask(providerId, effectiveGoogleImageModel);
  const handleSwitchToNanoBanana3 =
    providerId === 'google' &&
    effectiveGoogleImageModel !== GOOGLE_NANO_BANANA_3_MODEL &&
    typeof updateGenerationConfig === 'function'
      ? () => updateGenerationConfig('googleImageModel', GOOGLE_NANO_BANANA_3_MODEL)
      : undefined;
  const editorKey = `${draftScopeKey}:${imageToEdit?.localPath || imageToEdit?.sourceUrl || imageToEdit?.dataUrl || ''}`;
  // The viewer is memoized: this stays the same while a job runs, until the answer can change.
  const planVariation = useCallback(
    (config: ImageGenerationConfig): VariationPlan => {
      const reason = variationBlock(providerId, providerDomain, chatgptUsage);
      const comfyOff = providerDomain?.capabilities?.providers.some(
        (provider) => provider.providerId === providerId && provider.status === 'off',
      );
      return {
        summary: describeVariation(config, providerId, chatgptUsage),
        provider: providerBrandChipLabel(providerId),
        blocked:
          getCatalogRegenerateIssue(config) ??
          (comfyOff
            ? {
                field: 'comfy',
                message: t(comfyStarting ? 'create.comfyStartingLine' : 'create.comfyOff'),
              }
            : reason
              ? { field: 'provider', message: t('viewer.variationBlocked', { reason }) }
              : null),
      };
    },
    [providerId, providerDomain, chatgptUsage, comfyStarting],
  );
  const latest = useLatestRef({
    closeModal,
    onOpenSettings,
    handleDelete,
    handleRestore,
    handlePurge,
    handleAddToContext,
    handleEditImage,
    handleContinueGoogleInteraction,
    handleUpscaleWithGoogle,
    handleLoadRecipe,
    handleLoadRecipeFromImage,
    handleToggleFavorite,
    handleGenerate,
    regenerate: (config: ImageGenerationConfig) => {
      const issue = getCatalogRegenerateIssue(config);
      if (issue) {
        addToast(issue.message, 'info');
        return;
      }
      const blocked = variationBlock(providerId, providerDomain, chatgptUsage);
      if (blocked) {
        addToast(t('viewer.variationBlocked', { reason: blocked }), 'info');
        return;
      }
      holdWithNotice(
        t('viewer.variationPending', { what: describeVariation(config, providerId, chatgptUsage) }),
        t('viewer.variationCancel'),
        () => latest.current.handleGenerate(config.prompt, config, { preventModal: true }),
        () => addToast(t('viewer.variationCancelled'), 'info'),
      );
    },
  });
  // One identity for the life of the overlays; each call runs the newest handler.
  const [viewerActions] = React.useState(() => ({
    onDelete: (id: string) => latest.current.handleDelete(id),
    onRestore: async (id: string) => (await latest.current.handleRestore?.(id)) ?? null,
    onPurge: async (id: string) => (await latest.current.handlePurge?.(id)) ?? false,
    onRegenerate: (config: ImageGenerationConfig) => latest.current.regenerate(config),
    onOpenSettings: () => {
      latest.current.closeModal();
      latest.current.onOpenSettings?.();
    },
    onAddToContext: (image: GeneratedImageWithConfig) => {
      latest.current.handleAddToContext(image);
      latest.current.closeModal();
    },
    onEditImage: (image: GeneratedImageWithConfig) => latest.current.handleEditImage?.(image),
    onContinueGoogleInteraction: (image: GeneratedImageWithConfig) =>
      latest.current.handleContinueGoogleInteraction?.(image),
    onUpscaleWithGoogle: (image: GeneratedImageWithConfig) =>
      latest.current.handleUpscaleWithGoogle?.(image),
    onLoadConfig: async (
      config: ImageGenerationConfig,
      options?: { imageId?: string; restoreOriginalReferences?: boolean },
    ) => {
      if (await latest.current.handleLoadRecipe(config, options)) latest.current.closeModal();
    },
    onLoadFromImage: async (id: string) => {
      if (await latest.current.handleLoadRecipeFromImage?.(id)) latest.current.closeModal();
    },
    onToggleFavorite: (id: string) => latest.current.handleToggleFavorite(id),
  }));
  const closeViewer = useCallback(() => latest.current.closeModal(viewerKey), [latest, viewerKey]);
  return (
    <>
      {modalImage && (
        <ImageCarousel
          key={viewerKey}
          {...viewerActions}
          onClose={closeViewer}
          activeImage={modalImage}
          allImages={imagesWithConfig}
          list={imageList}
          activeGenerationConfig={activeGenerationConfig}
          planVariation={planVariation}
          onRestore={handleRestore && viewerActions.onRestore}
          onPurge={handlePurge && viewerActions.onPurge}
          onOpenSettings={onOpenSettings && viewerActions.onOpenSettings}
          onEditImage={handleEditImage && viewerActions.onEditImage}
          onContinueGoogleInteraction={
            handleContinueGoogleInteraction && viewerActions.onContinueGoogleInteraction
          }
          onUpscaleWithGoogle={handleUpscaleWithGoogle && viewerActions.onUpscaleWithGoogle}
          onLoadFromImage={handleLoadRecipeFromImage && viewerActions.onLoadFromImage}
          onActiveImageChange={setActiveCarouselId}
        />
      )}
      <AnimatePresence>
        {isEditorOpen && (
          <ErrorBoundary fallbackMessage={t('viewer.editorLoadFailed')}>
            <Suspense
              fallback={
                <LazySurfaceFallback
                  label={t('viewer.editorLoading')}
                  className="fixed inset-0 z-50 grid place-items-center studio-scrim"
                />
              }
            >
              <ImageEditorModal
                key={editorKey}
                isOpen={isEditorOpen}
                onClose={closeEditor}
                image={imageToEdit}
                onGenerate={handleExecuteEdit}
                isGenerating={isEditingImage}
                notice={editsUnavailable ? undefined : resolvedImageEditNotice}
                editsUnavailable={editsUnavailable}
                requireMask={!editsUnavailable && resolvedRequireMask}
                onSwitchToNanoBanana3={handleSwitchToNanoBanana3}
                draft={editorDrafts.get(editorKey)}
                onDraftChange={(draft) => {
                  if (draft) editorDrafts.set(editorKey, draft);
                  else editorDrafts.delete(editorKey);
                }}
                backgroundControl={
                  imageToEdit ? (
                    <EditorBackground
                      image={imageToEdit}
                      providerId={providerId}
                      googleImageModel={effectiveGoogleImageModel}
                    />
                  ) : null
                }
              />
            </Suspense>
          </ErrorBoundary>
        )}
      </AnimatePresence>
    </>
  );
};
