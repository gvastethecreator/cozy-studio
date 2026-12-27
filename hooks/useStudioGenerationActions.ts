import { useCallback, useRef, useState } from 'react';
import { DEFAULT_GENERATION_CONFIG } from '../constants';
import { resolveGrokImagineGenerateBlock } from '../lib/grokImagineUiPolicy';
import { resolveExtensionProviderBlock, type ProviderReadiness } from '../lib/providerReadiness';
import type { GenerationOptions, GenerationProviderSelection } from './useGenerationPipeline';
import {
  prepareStudioGenerationRequest,
  resolveStudioGenerateRecipeId,
} from '../lib/studioGenerationRequest';
import type { Attachment, ImageGenerationConfig, RecipeId } from '../types';
import { currentCodeExtensions } from '../lib/codeExtensionState';
import { findExtensionWorkflow } from '../lib/workflowExtensions';
import { fetchImageBlob, readAsDataUrl } from '../utils/fileUtils';
import { isInlineImageDataUrl } from '../lib/browserPersistenceBudget';
import { toStudioAssetUrl } from '../services/studio-api/assetUrls';
import { useLatestRef } from './useLatestRef';
import type {
  CodexExecutionTransport,
  GenerationProviderId,
  Job as StudioJob,
} from '../packages/shared/src';
import { t } from '../lib/i18n';

type GenerateOptions = {
  preventModal?: boolean;
  suppressSuccessToast?: boolean;
  useCurrentAttachments?: boolean;
  workflowPanel?: string;
  onJobCreated?: (job: StudioJob) => void;
};

function cloneGenerationAttachments(attachments: Attachment[]): Attachment[] {
  return attachments.map((attachment) => ({ ...attachment }));
}

export function buildGenerateOverridesWithCurrentAttachments(
  configOverrides: Partial<ImageGenerationConfig> | undefined,
  currentAttachments: Attachment[],
): Partial<ImageGenerationConfig> | undefined {
  if (!configOverrides) {
    return undefined;
  }

  return {
    ...configOverrides,
    attachments: cloneGenerationAttachments(currentAttachments),
  };
}

export function buildRecipeRestoreConfig(
  nextConfig: ImageGenerationConfig,
  currentAttachments: Attachment[],
  restoreOriginalReferences = false,
): ImageGenerationConfig {
  return {
    ...nextConfig,
    // Style layers add their own exclusions again when the draft is projected.
    ...(nextConfig.recipeId === 'styles' &&
    typeof nextConfig.recipeParams?.baseNegativePrompt === 'string'
      ? { negativePrompt: nextConfig.recipeParams.baseNegativePrompt }
      : {}),
    attachments: cloneGenerationAttachments(
      restoreOriginalReferences ? nextConfig.attachments : currentAttachments,
    ),
  };
}

interface UseStudioGenerationActionsProps {
  generationConfigRef: React.RefObject<ImageGenerationConfig>;
  activeWorkspaceId: string;
  setGenerationConfig: React.Dispatch<React.SetStateAction<ImageGenerationConfig>>;
  setRecipeDraft: (recipeId: RecipeId, config: ImageGenerationConfig) => void;
  updateGenerationConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  executeEdit: (
    original: Attachment,
    mask: string,
    prompt: string,
    provider: GenerationProviderSelection,
  ) => Promise<unknown>;
  executeGeneration: (
    config: Partial<ImageGenerationConfig>,
    options: GenerationOptions,
  ) => Promise<import('../types').GenerationExecutionOutcome | void>;
  addToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  closeModal: () => void;
  closeOverlay: () => void;
  isModalOpen: boolean;
  onRecipeSelection: (id: RecipeId) => void;
  onViewChange: (view: 'studio' | 'recipes') => void;
  onEditSettled?: () => void;
  activeProviderId: GenerationProviderId;
  defaultCodexTransport?: CodexExecutionTransport;
  defaultGoogleImageModel?: string | null;
  activeProviderReadiness: ProviderReadiness;
  activeRecipe: RecipeId;
}

/**
 * Own the Studio's generation-facing actions: enqueue,
 * image editing and recipe restore.
 */
export function useStudioGenerationActions({
  generationConfigRef,
  activeWorkspaceId,
  setGenerationConfig,
  setRecipeDraft,
  executeEdit,
  executeGeneration,
  addToast,
  closeModal,
  closeOverlay,
  isModalOpen,
  onRecipeSelection,
  onViewChange,
  onEditSettled,
  activeProviderId,
  defaultCodexTransport,
  defaultGoogleImageModel,
  activeProviderReadiness,
  activeRecipe,
}: UseStudioGenerationActionsProps) {
  const [isEditingImage, setIsEditingImage] = useState(false);
  const editInFlightRef = useRef(false);
  const restoreRequest = useRef(0);
  const scope = `${activeWorkspaceId}:${activeRecipe ?? 'studio'}`;
  const currentScope = useLatestRef(scope);
  const handleGenerate = useCallback(
    (
      promptOverride?: string,
      configOverrides?: Partial<ImageGenerationConfig>,
      options?: GenerateOptions,
    ) => {
      if (activeProviderReadiness.selectionBlock) {
        addToast(activeProviderReadiness.selectionBlock.message, 'info');
        return;
      }
      if (isModalOpen && !options?.preventModal) {
        closeModal();
      }

      const requestConfigOverrides = {
        ...(options?.useCurrentAttachments
          ? buildGenerateOverridesWithCurrentAttachments(
              configOverrides,
              generationConfigRef.current.attachments,
            )
          : configOverrides),
        recipeId: resolveStudioGenerateRecipeId(configOverrides, activeRecipe),
      };

      const request = prepareStudioGenerationRequest({
        generationConfig: generationConfigRef.current,
        promptOverride,
        configOverrides: requestConfigOverrides,
        providerId: activeProviderId,
        defaultCodexTransport,
        defaultGoogleImageModel,
        providerReadiness: activeProviderReadiness,
      });

      if (!request.ok) {
        addToast(request.message, 'info');
        return;
      }

      const execution = executeGeneration(request.finalConfig, {
        providerId: activeProviderId,
        expectedProviderApprovalId: activeProviderReadiness.approvalId,
        preventModal: options?.preventModal,
        suppressSuccessToast: options?.suppressSuccessToast,
        workspaceId: activeWorkspaceId,
        onJobCreated: options?.onJobCreated,
        workflowPanel: options?.workflowPanel,
      });

      if (request.shouldClearComposerAttachments) {
        setGenerationConfig((previous) => ({
          ...previous,
          attachments: [],
        }));
      }
      return execution;
    },
    [
      activeWorkspaceId,
      addToast,
      closeModal,
      executeGeneration,
      generationConfigRef,
      isModalOpen,
      setGenerationConfig,
      activeProviderId,
      defaultCodexTransport,
      defaultGoogleImageModel,
      activeProviderReadiness,
      activeRecipe,
    ],
  );

  const handleExecuteEdit = useCallback(
    async (original: Attachment, mask: string, prompt: string) => {
      const block =
        activeProviderReadiness.selectionBlock ??
        resolveExtensionProviderBlock(
          activeProviderId,
          activeProviderReadiness,
          1,
          generationConfigRef.current.imageSize,
        ) ??
        resolveGrokImagineGenerateBlock({
          providerId: activeProviderId,
          recipeId: activeRecipe,
          aspectRatio: generationConfigRef.current.aspectRatio,
          attachments: [original],
          ...activeProviderReadiness,
        });
      if (block) {
        addToast(block.message, 'info');
        return;
      }
      // One edit at a time: a second one would close the editor for the first.
      if (editInFlightRef.current) return;
      editInFlightRef.current = true;

      setIsEditingImage(true);
      try {
        await executeEdit(original, mask, prompt, {
          providerId: activeProviderId,
          expectedProviderApprovalId: activeProviderReadiness.approvalId,
        });
        closeOverlay();
      } catch {
        // The generation pipeline already reports failures.
      } finally {
        editInFlightRef.current = false;
        setIsEditingImage(false);
        onEditSettled?.();
      }
    },
    [
      activeProviderId,
      activeRecipe,
      addToast,
      closeOverlay,
      executeEdit,
      generationConfigRef,
      activeProviderReadiness,
      onEditSettled,
    ],
  );

  const handleLoadRecipe = useCallback(
    async (
      nextConfig: ImageGenerationConfig,
      /** quiet: the caller reports the outcome in one toast of its own. */
      options?: { restoreOriginalReferences?: boolean; quiet?: boolean },
    ) => {
      const request = ++restoreRequest.current;
      const notify: typeof addToast = (...args) => {
        if (!options?.quiet) addToast(...args);
      };
      let restoredInput: string | undefined;
      if (options?.restoreOriginalReferences) {
        if (!nextConfig.attachments.length) {
          notify(t('genActions.refsGone'), 'warning');
          return false;
        }
        try {
          for (const attachment of nextConfig.attachments) {
            const url = attachment.dataUrl || attachment.sourceUrl;
            if (
              !url ||
              (!isInlineImageDataUrl(url) && !/^https?:\/\//i.test(url) && !/^\/(?!\/)/.test(url))
            ) {
              throw new Error('Original reference has no readable image URL.');
            }
            // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Validate one full-size reference at a time to bound memory and stop on the first unreadable image.
            const blob = await fetchImageBlob(url.startsWith('/') ? toStudioAssetUrl(url) : url);
            if (!blob.type.startsWith('image/'))
              throw new Error('Original reference is not an image.');
            // A stored original can predate its Catalog Entry. Pixel editors need
            // the selected input itself, never permission to read an arbitrary URL.
            if (
              attachment === nextConfig.attachments[0] &&
              !attachment.catalogImageId &&
              nextConfig.recipeId &&
              url.startsWith(toStudioAssetUrl('/library/')) &&
              findExtensionWorkflow(await currentCodeExtensions(), nextConfig.recipeId)?.workflow
                .sourcePixels
            ) {
              restoredInput = await readAsDataUrl(blob);
            }
          }
        } catch {
          notify(t('genActions.refsUnreadable'), 'warning');
          return false;
        }
      }
      if (request !== restoreRequest.current || currentScope.current !== scope) return false;

      const detectedRecipe = nextConfig.recipeId ?? null;
      const draft = buildRecipeRestoreConfig(
        nextConfig,
        generationConfigRef.current.attachments,
        options?.restoreOriginalReferences,
      );
      if (restoredInput) draft.attachments[0].dataUrl = restoredInput;
      setRecipeDraft(detectedRecipe, draft);
      if (detectedRecipe) {
        onRecipeSelection(detectedRecipe);
      } else {
        onViewChange('recipes');
      }
      notify(
        options?.restoreOriginalReferences
          ? t('genActions.restoredAll')
          : t('genActions.restoredSettings'),
        'success',
      );
      return true;
    },
    [
      addToast,
      onRecipeSelection,
      onViewChange,
      setRecipeDraft,
      generationConfigRef,
      currentScope,
      scope,
    ],
  );

  const resetGenerationUi = useCallback(() => {
    setGenerationConfig({
      ...DEFAULT_GENERATION_CONFIG,
      attachments: [],
      recipeParams: null,
    });
    setIsEditingImage(false);
  }, [setGenerationConfig]);

  return {
    isEditingImage,
    handleGenerate,
    handleExecuteEdit,
    handleLoadRecipe,
    resetGenerationUi,
  };
}
