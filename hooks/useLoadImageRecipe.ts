import { useCallback } from 'react';
import {
  COZY_RECIPE_INSPECT_MAX_BYTES,
  type ImageRecipeInspection,
} from '../packages/shared/src/cozyRecipe';
import type { StudioImageSize } from '../packages/shared/src';
import type { ToastUiActionsValue } from '../contexts/ToastUiContext';
import { t } from '../lib/i18n';
import { isRegisteredRecipeId } from '../lib/recipeIds';
import { isRecipeEnabled } from '../lib/workflowModuleState';
import { materializeCatalogEntryImage } from '../lib/studioCatalogImageAdapter';
import {
  getCatalogImageRecipe,
  inspectDroppedImageRecipe,
} from '../services/studio-api/imageRecipe';
import type { AspectRatio, Attachment, ImageGenerationConfig, ImageSize, RecipeId } from '../types';
import {
  GOOGLE_EXTENDED_RATIO_OPTIONS,
  IMAGE_GEN_RATIO_OPTIONS,
  normalizeImageGenRatio,
} from '../utils/imageGenSizing';
import { projectStyleCompositionDraft } from '../components/recipes/styleCompositionDraft';
import {
  createSelectedStyleSlot,
  DEFAULT_SELECTED_STYLE_STRENGTH,
  normalizeStyleLayerFieldControls,
  type SelectedStyleSlot,
  type StyleLayerAvoidRulesMode,
} from '../components/recipes/styleLayerComposer';
import {
  loadStyleRuntimePack,
  loadStyleRuntimePacks,
  type StyleRuntimePack,
} from '../components/recipes/stylesData';
import { buildGeneratedImageContextAttachment } from './useGenerationConfig';

const MAX_STYLE_MIX_SLOTS = 5;
const VALID_IMAGE_SIZES = new Set<StudioImageSize>(['512px', '1K', '2K', '4K', '8K']);
const ALL_RATIO_OPTIONS = [...IMAGE_GEN_RATIO_OPTIONS, ...GOOGLE_EXTENDED_RATIO_OPTIONS];
const KNOWN_RATIOS = new Set<string>(ALL_RATIO_OPTIONS.map((option) => option.ratio));
const INSPECTABLE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const INSPECTABLE_EXTENSIONS = /\.(png|jpe?g|webp)$/i;

export interface ImageRecipeRestoreWarnings {
  missingWorkflow: string | null;
  /** A known workflow whose module is turned off; the setup opens in Create instead. */
  disabledWorkflow: string | null;
  missingStylePacks: string[];
  missingStylePresets: string[];
  unmatchedReferences: number;
}

export interface ImageRecipeRestorePlan {
  config: ImageGenerationConfig;
  restoreOriginalReferences: boolean;
  warnings: ImageRecipeRestoreWarnings;
}

export interface BuildImageRecipeRestorePlanDeps {
  loadPack?: (packId: string) => Promise<StyleRuntimePack | null>;
  loadPacks?: () => Promise<StyleRuntimePack[]>;
  maxAttachments?: number;
  defaultStyleIntensity?: number;
}

function isAvoidRulesMode(value: string | null): value is StyleLayerAvoidRulesMode {
  return value === 'merge' || value === 'ignore' || value === 'strict';
}

function resolveRestoredAspectRatio(
  aspectRatio: string | null,
  imageSize: string | null,
  fallback: AspectRatio,
): AspectRatio {
  if (aspectRatio && KNOWN_RATIOS.has(aspectRatio)) {
    return normalizeImageGenRatio(aspectRatio, true);
  }
  if (imageSize) {
    const bySize = ALL_RATIO_OPTIONS.find((option) => option.size === imageSize);
    if (bySize) return bySize.ratio;
  }
  return fallback;
}

function resolveRestoredImageSize(
  imageSize: string | null,
  fallback: ImageSize | undefined,
): ImageSize | undefined {
  if (imageSize && VALID_IMAGE_SIZES.has(imageSize as StudioImageSize)) {
    return imageSize as ImageSize;
  }
  return fallback;
}

function isInspectableImageFile(file: File) {
  if (file.size <= 0 || file.size > COZY_RECIPE_INSPECT_MAX_BYTES) return false;
  const mime = file.type.toLowerCase();
  if (INSPECTABLE_MIME_TYPES.has(mime)) return true;
  return !mime && INSPECTABLE_EXTENSIONS.test(file.name);
}

/**
 * Convert a server `ImageRecipeInspection` into a Create `ImageGenerationConfig` while preserving
 * the active provider and model and collecting warnings for missing workflows, styles, or refs.
 */
export async function buildImageRecipeRestorePlan(
  inspection: ImageRecipeInspection,
  currentConfig: ImageGenerationConfig,
  deps: BuildImageRecipeRestorePlanDeps = {},
): Promise<ImageRecipeRestorePlan | null> {
  const { recipe } = inspection;
  if (!recipe) return null;

  const loadPack = deps.loadPack ?? loadStyleRuntimePack;
  const loadPacks = deps.loadPacks ?? loadStyleRuntimePacks;
  const maxAttachments = deps.maxAttachments ?? 8;
  const defaultStyleIntensity = deps.defaultStyleIntensity ?? DEFAULT_SELECTED_STYLE_STRENGTH;

  let resolvedRecipeId: RecipeId = null;
  let missingWorkflow: string | null = null;
  let disabledWorkflow: string | null = null;
  if (recipe.recipeId) {
    if (!isRegisteredRecipeId(recipe.recipeId)) {
      missingWorkflow = recipe.recipeId;
    } else if (!isRecipeEnabled(recipe.recipeId)) {
      disabledWorkflow = recipe.recipeId;
    } else {
      resolvedRecipeId = recipe.recipeId;
    }
  }

  const missingStylePacks = new Set<string>();
  const missingStylePresets = new Set<string>();
  const packCache = new Map<string, StyleRuntimePack | null>();
  let allPacksCache: StyleRuntimePack[] | null = null;
  const restoredSlots: SelectedStyleSlot[] = [];

  for (const style of recipe.styles) {
    if (restoredSlots.length >= MAX_STYLE_MIX_SLOTS) break;
    let pack: StyleRuntimePack | null = null;
    let preset: StyleRuntimePack['presets'][number] | undefined;

    if (style.packId) {
      if (!packCache.has(style.packId)) {
        try {
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Packs are cached per id and usually number 1-2.
          packCache.set(style.packId, await loadPack(style.packId));
        } catch {
          packCache.set(style.packId, null);
        }
      }
      pack = packCache.get(style.packId) ?? null;
      if (!pack) {
        missingStylePacks.add(style.packId);
        continue;
      }
      preset = pack.presets.find((entry) => entry.id === style.presetId);
      if (!preset) {
        missingStylePresets.add(style.presetName || style.presetId);
        continue;
      }
    } else {
      if (allPacksCache === null) {
        try {
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Lazy-loaded once when a legacy style omits packId.
          allPacksCache = await loadPacks();
        } catch {
          allPacksCache = [];
        }
      }
      for (const candidate of allPacksCache) {
        const match = candidate.presets.find((entry) => entry.id === style.presetId);
        if (match) {
          pack = candidate;
          preset = match;
          break;
        }
      }
      if (!pack || !preset) {
        missingStylePresets.add(style.presetName || style.presetId);
        continue;
      }
    }

    if (restoredSlots.some((slot) => slot.preset.id === preset.id)) continue;
    const baseSlot = createSelectedStyleSlot(
      preset,
      pack.id,
      pack.name,
      style.strength ?? defaultStyleIntensity,
    );
    restoredSlots.push({
      ...baseSlot,
      enabled: style.enabled,
      ...(isAvoidRulesMode(style.avoidRulesMode) ? { avoidRulesMode: style.avoidRulesMode } : {}),
      ...(style.fieldControls
        ? {
            fieldControls: normalizeStyleLayerFieldControls(
              style.fieldControls as SelectedStyleSlot['fieldControls'],
            ),
          }
        : {}),
    });
  }

  const matchedAttachments: Attachment[] = [];
  let unmatchedReferences = 0;
  for (const reference of inspection.references) {
    if (reference.catalogImage && reference.catalogImage.sourceExists !== false) {
      if (matchedAttachments.length < maxAttachments) {
        matchedAttachments.push(
          buildGeneratedImageContextAttachment(
            materializeCatalogEntryImage(reference.catalogImage),
          ),
        );
      }
    } else {
      unmatchedReferences += 1;
    }
  }

  if (resolvedRecipeId === 'styles' && restoredSlots.length === 0) {
    resolvedRecipeId = null;
  }

  const baseControls = Object.keys(recipe.controls).length > 0 ? { ...recipe.controls } : null;
  const outputBackground =
    recipe.background === 'transparent' || recipe.background === 'workflow'
      ? recipe.background
      : currentConfig.outputBackground;

  let nextConfig: ImageGenerationConfig = {
    ...currentConfig,
    prompt: recipe.prompt,
    negativePrompt: recipe.negativePrompt ?? '',
    aspectRatio: resolveRestoredAspectRatio(
      recipe.aspectRatio,
      recipe.imageSize,
      currentConfig.aspectRatio,
    ),
    imageSize: resolveRestoredImageSize(recipe.imageSize, currentConfig.imageSize),
    ...(outputBackground !== undefined ? { outputBackground } : {}),
    recipeId: resolvedRecipeId,
    recipeParams:
      restoredSlots.length > 0
        ? { ...(baseControls ?? {}), selectedStyleDraft: restoredSlots }
        : resolvedRecipeId
          ? baseControls
          : null,
    attachments: matchedAttachments,
  };

  if (restoredSlots.length > 0 && (resolvedRecipeId === null || resolvedRecipeId === 'styles')) {
    nextConfig = projectStyleCompositionDraft(nextConfig);
  }

  return {
    config: nextConfig,
    restoreOriginalReferences: matchedAttachments.length > 0,
    warnings: {
      missingWorkflow,
      disabledWorkflow,
      missingStylePacks: Array.from(missingStylePacks),
      missingStylePresets: Array.from(missingStylePresets),
      unmatchedReferences,
    },
  };
}

export function formatImageRecipeRestoreWarning(
  warnings: ImageRecipeRestoreWarnings,
): string | null {
  const parts: string[] = [];
  if (warnings.missingWorkflow) {
    parts.push(t('imageRecipe.missingWorkflow', { id: warnings.missingWorkflow }));
  }
  if (warnings.disabledWorkflow) {
    parts.push(t('imageRecipe.disabledWorkflow', { id: warnings.disabledWorkflow }));
  }
  if (warnings.missingStylePacks.length > 0) {
    parts.push(
      t('imageRecipe.missingStylePacks', { packs: warnings.missingStylePacks.join(', ') }),
    );
  }
  if (warnings.missingStylePresets.length > 0) {
    parts.push(
      t('imageRecipe.missingStylePresets', { presets: warnings.missingStylePresets.join(', ') }),
    );
  }
  if (warnings.unmatchedReferences > 0) {
    parts.push(t('imageRecipe.unmatchedReferences', { count: warnings.unmatchedReferences }));
  }
  if (parts.length === 0) return null;
  return t('imageRecipe.partialRestore', { details: parts.join('; ') });
}

interface UseLoadImageRecipeProps {
  activeWorkspaceId: string;
  generationConfigRef: React.RefObject<ImageGenerationConfig>;
  maxAttachments: number;
  defaultStyleIntensity?: number;
  handleLoadRecipe: (
    nextConfig: ImageGenerationConfig,
    options?: { restoreOriginalReferences?: boolean; quiet?: boolean },
  ) => Promise<boolean>;
  addToast: ToastUiActionsValue['addToast'];
}

/**
 * Load an embedded image recipe (ADR 0015) from a Library entry or a dropped file into Create.
 * Always keeps the current provider and model and never triggers generation.
 */
export function useLoadImageRecipe({
  activeWorkspaceId,
  generationConfigRef,
  maxAttachments,
  defaultStyleIntensity,
  handleLoadRecipe,
  addToast,
}: UseLoadImageRecipeProps) {
  const applyInspection = useCallback(
    async (inspection: ImageRecipeInspection) => {
      const plan = await buildImageRecipeRestorePlan(inspection, generationConfigRef.current, {
        maxAttachments,
        defaultStyleIntensity,
      });
      if (!plan) return false;

      // One toast per restore: the steps stay quiet and the result speaks once below.
      let restored = await handleLoadRecipe(plan.config, {
        restoreOriginalReferences: plan.restoreOriginalReferences,
        quiet: true,
      });
      const warnings: ImageRecipeRestoreWarnings = {
        ...plan.warnings,
        missingStylePacks: [...plan.warnings.missingStylePacks],
        missingStylePresets: [...plan.warnings.missingStylePresets],
      };

      if (!restored && plan.restoreOriginalReferences) {
        warnings.unmatchedReferences += plan.config.attachments.length;
        restored = await handleLoadRecipe(plan.config, {
          restoreOriginalReferences: false,
          quiet: true,
        });
      }
      if (!restored) return false;

      const warning = formatImageRecipeRestoreWarning(warnings);
      addToast(warning ?? t('imageRecipe.restored'), warning ? 'warning' : 'success');
      return true;
    },
    [addToast, defaultStyleIntensity, generationConfigRef, handleLoadRecipe, maxAttachments],
  );

  const loadRecipeFromCatalogImage = useCallback(
    async (imageId: string) => {
      try {
        const inspection = await getCatalogImageRecipe(imageId, {
          workspaceId: activeWorkspaceId,
        });
        if (!inspection.recipe) {
          addToast(t('imageRecipe.noMetadata'), 'info');
          return false;
        }
        return await applyInspection(inspection);
      } catch (error) {
        addToast(error instanceof Error ? error.message : t('imageRecipe.loadFailed'), 'error');
        return false;
      }
    },
    [activeWorkspaceId, addToast, applyInspection],
  );

  const tryLoadRecipeFromDroppedFiles = useCallback(
    async (files: File[]) => {
      if (files.length !== 1) return false;
      const [file] = files;
      if (!file || !isInspectableImageFile(file)) return false;
      try {
        const inspection = await inspectDroppedImageRecipe(file, {
          workspaceId: activeWorkspaceId,
        });
        if (!inspection.recipe) return false;
        return await applyInspection(inspection);
      } catch {
        return false;
      }
    },
    [activeWorkspaceId, applyInspection],
  );

  return {
    loadRecipeFromCatalogImage,
    tryLoadRecipeFromDroppedFiles,
  };
}
