import { useEffect, useRef, useState } from 'react';
import type { ToastUiActionsValue } from '../contexts/ToastUiContext';
import { t } from '../lib/i18n';
import { materializeCatalogEntryImageWithConfig } from '../lib/studioCatalogImageAdapter';
import { toStudioAssetUrl } from '../services/studio-api/assetUrls';
import { getCatalogImageDetail } from '../services/studio-api/catalog';
import type { GeneratedImageWithConfig, ImageGenerationConfig } from '../types';
import { buildGeneratedImageContextAttachment } from './useGenerationConfig';
import { useStudioOpenRequest } from './useStudioOpenRequest';

interface PromptWizardOpenRequestsOptions {
  isModalOpen: boolean;
  openModal: (image: GeneratedImageWithConfig) => void;
  addToast: ToastUiActionsValue['addToast'];
  setGenerationConfig: React.Dispatch<React.SetStateAction<ImageGenerationConfig>>;
  maxAttachments: number;
  openCreate: () => void;
  openStyles?: () => void;
}

/**
 * The shell's side of Prompt Wizard's open requests: its Cozy results open in the Library viewer,
 * and "Open in Create" replaces the Create draft. Returns the images the viewer browses instead of
 * the Library's workspace, until the viewer closes; null otherwise.
 */
export function usePromptWizardOpenRequests({
  isModalOpen,
  openModal,
  addToast,
  setGenerationConfig,
  maxAttachments,
  openCreate,
  openStyles,
}: PromptWizardOpenRequestsOptions): GeneratedImageWithConfig[] | null {
  const [requestedImages, setRequestedImages] = useState<GeneratedImageWithConfig[] | null>(null);
  useStudioOpenRequest('image', ({ imageId, imageIds = [imageId] }) => {
    void Promise.allSettled(imageIds.map((id) => getCatalogImageDetail(id))).then((results) => {
      const images = results.flatMap((result) =>
        result.status === 'fulfilled' ? [materializeCatalogEntryImageWithConfig(result.value)] : [],
      );
      const active = images.find((image) => image.id === imageId);
      if (!active) {
        addToast(t('promptWizard.generate.imageMissing'), 'warning');
        return;
      }
      setRequestedImages(images);
      openModal(active);
    });
  });
  const wasModalOpen = useRef(false);
  useEffect(() => {
    if (wasModalOpen.current && !isModalOpen) setRequestedImages(null);
    wasModalOpen.current = isModalOpen;
  }, [isModalOpen]);

  useStudioOpenRequest('styles', ({ query }) => {
    if (query) {
      window.dispatchEvent(new CustomEvent('cozy:styles-search-request', { detail: query }));
    }
    openStyles?.();
  });

  useStudioOpenRequest(
    'create',
    ({ prompt, referenceIds, referenceUrls, mode = 'replace', selectedStyle }) => {
      void Promise.allSettled(referenceIds.map((id) => getCatalogImageDetail(id))).then(
        (results) => {
          const fromCatalog = results.flatMap((result) =>
            result.status === 'fulfilled'
              ? [
                  buildGeneratedImageContextAttachment(
                    materializeCatalogEntryImageWithConfig(result.value),
                  ),
                ]
              : [],
          );
          const fromLibrary = referenceUrls.map((url, index) => ({
            id: `prompt-wizard-${Date.now()}-${index}`,
            name: 'Reference',
            dataUrl: toStudioAssetUrl(url),
            sourceUrl: toStudioAssetUrl(url),
            strength: 1,
          }));
          const incomingAttachments = [...fromLibrary, ...fromCatalog];
          setGenerationConfig((current) => {
            const nextPrompt =
              mode === 'append' && current.prompt?.trim() && prompt.trim()
                ? `${current.prompt.trim()}, ${prompt.trim()}`
                : prompt || current.prompt || '';
            const nextAttachments =
              mode === 'append'
                ? [
                    ...current.attachments,
                    ...incomingAttachments.filter(
                      (inc) => !current.attachments.some((ext) => ext.dataUrl === inc.dataUrl),
                    ),
                  ].slice(0, maxAttachments)
                : incomingAttachments.slice(0, maxAttachments);
            const currentParams = (current.recipeParams ?? {}) as Record<string, unknown>;
            const currentStyles = Array.isArray(currentParams.selectedStyles)
              ? (currentParams.selectedStyles as Array<Record<string, unknown>>)
              : [];
            const nextStyles = selectedStyle
              ? [
                  ...currentStyles.filter((item) => item?.presetId !== selectedStyle.id),
                  {
                    presetId: selectedStyle.id,
                    presetName: selectedStyle.name,
                    ...(selectedStyle.packId ? { packId: selectedStyle.packId } : {}),
                    strength: 0.75,
                    ...(selectedStyle.directions ? { notes: selectedStyle.directions } : {}),
                  },
                ]
              : currentStyles;
            return {
              ...current,
              prompt: nextPrompt,
              attachments: nextAttachments,
              ...(selectedStyle
                ? {
                    recipeParams: {
                      ...currentParams,
                      selectedStyles: nextStyles,
                    },
                  }
                : {}),
            };
          });
          openCreate();
        },
      );
    },
  );

  return requestedImages;
}
