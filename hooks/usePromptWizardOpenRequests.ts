import { useEffect, useRef, useState } from 'react';
import type { ToastUiActionsValue } from '../contexts/ToastUiContext';
import { t } from '../lib/i18n';
import { materializeCatalogEntryImageWithConfig } from '../lib/studioCatalogImageAdapter';
import { toStudioAssetUrl } from '../services/studio-api/assetUrls';
import { getCatalogImageDetail } from '../services/studio-api/catalog';
import type { GeneratedImageWithConfig, ImageGenerationConfig } from '../types';
import {
  readSelectedStyleDraft,
  projectStyleCompositionDraft,
} from '../components/recipes/styleCompositionDraft';
import {
  createSelectedStyleSlot,
  DEFAULT_SELECTED_STYLE_STRENGTH,
} from '../components/recipes/styleLayerComposer';
import { loadStyleRuntimePack } from '../components/recipes/stylesData';
import { buildGeneratedImageContextAttachment } from './useGenerationConfig';
import { useStudioOpenRequest } from './useStudioOpenRequest';

/** The style mix holds this many slots (`MAX_SELECTED_STYLE_SLOTS` in StylesBrowser). */
const MAX_STYLE_MIX_SLOTS = 5;

interface PromptWizardOpenRequestsOptions {
  isModalOpen: boolean;
  openModal: (image: GeneratedImageWithConfig) => void;
  addToast: ToastUiActionsValue['addToast'];
  setGenerationConfig: React.Dispatch<React.SetStateAction<ImageGenerationConfig>>;
  generationConfigRef: React.RefObject<ImageGenerationConfig>;
  maxAttachments: number;
  openCreate: () => void;
  openStyles?: () => void;
  /** Settings' default style intensity, the strength a new style slot starts with. */
  defaultStyleIntensity?: number;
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
  generationConfigRef,
  maxAttachments,
  openCreate,
  openStyles,
  defaultStyleIntensity = DEFAULT_SELECTED_STYLE_STRENGTH,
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

  useStudioOpenRequest('create', ({ prompt, referenceIds, referenceUrls, mode = 'replace' }) => {
    void Promise.allSettled(referenceIds.map((id) => getCatalogImageDetail(id))).then((results) => {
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
        return {
          ...current,
          prompt: nextPrompt,
          attachments: nextAttachments,
        };
      });
      openCreate();
    });
  });

  // One installed preset joins Create's style mix through the composer's own draft, the
  // way picking it in Styles does. The prompt and the references stay as they are.
  useStudioOpenRequest('style', ({ packId, presetId }) => {
    void loadStyleRuntimePack(packId)
      .then((pack) => {
        const preset = pack?.presets.find((entry) => entry.id === presetId);
        if (!pack || !preset) {
          addToast(t('promptWizard.report.catalog.gone'), 'warning');
          return;
        }
        const present = readSelectedStyleDraft(generationConfigRef.current?.recipeParams);
        if (
          !present.some((slot) => slot.preset.id === preset.id) &&
          present.length >= MAX_STYLE_MIX_SLOTS
        ) {
          addToast(t('promptWizard.report.closest.full', { max: MAX_STYLE_MIX_SLOTS }), 'warning');
          return;
        }
        setGenerationConfig((current) => {
          const slots = readSelectedStyleDraft(current.recipeParams);
          if (
            slots.some((slot) => slot.preset.id === preset.id) ||
            slots.length >= MAX_STYLE_MIX_SLOTS
          )
            return current;
          const params = current.recipeParams ?? {};
          return projectStyleCompositionDraft({
            ...current,
            recipeId: 'styles',
            recipeParams: {
              ...(params.intentionalMode ? { intentionalMode: params.intentionalMode } : {}),
              ...(params.styleReferenceMode
                ? { styleReferenceMode: params.styleReferenceMode }
                : {}),
              selectedStyleDraft: [
                ...slots,
                createSelectedStyleSlot(preset, pack.id, pack.name, defaultStyleIntensity),
              ],
            },
          });
        });
        addToast(
          t('promptWizard.report.closest.added', { name: preset.displayName || preset.name }),
          'success',
        );
        openCreate();
      })
      .catch(() => addToast(t('promptWizard.report.catalog.failed'), 'error'));
  });

  return requestedImages;
}

/**
 * A Wizard variation opens in Create as the original image's settings (style, size, recipe
 * and its own references) with only the prompt swapped, through the shell's "Load settings".
 */
export function usePromptWizardVariationRequests(
  loadSettings: (
    config: ImageGenerationConfig,
    options?: { restoreOriginalReferences?: boolean },
  ) => Promise<boolean>,
  addToast: ToastUiActionsValue['addToast'],
) {
  useStudioOpenRequest('variation', ({ sourceImageId, prompt }) => {
    void getCatalogImageDetail(sourceImageId).then(
      (detail) => {
        const original = materializeCatalogEntryImageWithConfig(detail).config;
        void loadSettings(
          { ...original, prompt },
          { restoreOriginalReferences: original.attachments.length > 0 },
        );
      },
      () => addToast(t('promptWizard.generate.imageMissing'), 'warning'),
    );
  });
}
