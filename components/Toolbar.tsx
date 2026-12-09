import { FileUploadInput } from '@/components/ui/file-upload';
import { InputNumberField } from '@/components/ui/number-field';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { useLatestRef } from '../hooks/useLatestRef';
import { RECIPE_PROMPT_PLACEHOLDERS } from '../lib/recipeShellMetadata';
import {
  RecipeWorkbenchContext,
  useWorkflowPromptState,
} from './recipes/recipeWorkbenchContextState';
import { CATALOG_IMAGE_DRAG_TYPE } from '../lib/catalogImageDrag';
import { providerBrandChipLabel } from '../lib/providerBrand';
import { PROVIDER_NOT_READY, type ProviderReadiness } from '../lib/providerReadiness';
import { getCatalogImageDetail } from '../services/studio-api/catalog';
import { materializeCatalogEntryImage } from '../lib/studioCatalogImageAdapter';
import { buildGeneratedImageContextAttachment } from '../hooks/useGenerationConfig';
import {
  getGenerationRequirement,
  getGenerationOutputSummary,
} from '../packages/shared/src/generationRequirements';
import { useGenerationDraft } from '../contexts/GenerationContext';
import {
  Prohibition as Ban,
  Brain as BrainCircuit,
  NavArrowDown as ChevronDown,
  MultiplePages as Layers,
  PlusCircle,
  Minus,
  Plus,
  Square as RectangleHorizontal,
  ControlSlider as SlidersHorizontal,
  Square,
  Sparks as Sparkles,
  MagicWand as Wand2,
  Xmark as X,
  Flash as Zap,
} from 'iconoir-react';
import React, { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  formatCodexModelLabel,
  formatCodexSpeedLabel,
  normalizeCodexReasoningEffort,
  normalizeCodexSpeed,
} from '../lib/codexExecution';
import { ANTIGRAVITY_REASONING_EFFORTS } from '../packages/shared/src/antigravityUsage';
import {
  buildComposerProviderProjection,
  resolveProviderAspectRatio,
  resolveProviderImageSize,
  resolveProviderSupportsTransparentBackground,
} from '../lib/composerProviderProjection';
import { resolveGenerationBackground } from '../lib/generationBackground';
import { supportsDirectGifGeneration } from '../packages/shared/src/openaiImageContract';
import { getActiveRecipeIndicator } from '../lib/activeRecipeIndicator';
import type {
  AntigravityModelOption,
  CodexModel,
  CodexModelCatalogResponse,
  CodexServiceTier,
  GenerationProviderId,
} from '../packages/shared/src';
import { useT } from '../lib/i18n';
import type {
  CodexExecutionTransport,
  CodexHttpImageModelOption,
  CodexHttpImageSizeTier,
} from '../packages/shared/src/codexExecutionContract';
import { resolveCodexHttpImageModel } from '../packages/shared/src/codexExecutionContract';
import {
  GOOGLE_NANO_BANANA_3_MODEL,
  resolveGoogleImageModel,
  type GoogleImageModelOption,
  type GoogleImageSize,
} from '../packages/shared/src/googleImageContract';
import type { AspectRatio, Attachment, ImageGenerationConfig } from '../types';
import { OutputBackgroundControl } from './create/OutputBackgroundControl';
import {
  getRatioOrientation,
  getRatioShapeStyle,
  RATIO_ORIENTATION_LABELS,
} from '../utils/imageGenSizing';
import Tooltip from './StudioTooltip';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import type { StudioCommandCenterProjection } from '../lib/commandCenterProjection';
import { ProviderQuickSwitch } from './header/ProviderQuickSwitch';

import { GenerationElapsedStatus, LivePromptTextarea } from './ToolbarLiveStatus';

const loadToolbarDeferred = () => import('./ToolbarExecutionOptions');
const ToolbarExecutionOptions = React.lazy(loadToolbarDeferred);
const ToolbarNanoBananaAdvanced = React.lazy(() =>
  loadToolbarDeferred().then((m) => ({ default: m.ToolbarNanoBananaAdvanced })),
);
const ToolbarMobileSheet = React.lazy(() =>
  loadToolbarDeferred().then((m) => ({ default: m.ToolbarMobileSheet })),
);
const ToolbarActiveGoogleChipsLazy = React.lazy(() =>
  loadToolbarDeferred().then((m) => ({ default: m.ToolbarActiveGoogleChips })),
);
const ToolbarRailSizeFieldLazy = React.lazy(() =>
  loadToolbarDeferred().then((m) => ({ default: m.ToolbarSizeField })),
);
const KeyPopover = React.lazy(() => import('./KeyPopover'));
const ReferenceTray = React.lazy(() =>
  import('./ReferenceTray').then(({ ReferenceTray }) => ({ default: ReferenceTray })),
);

export interface ToolbarProps {
  generationConfig: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  updateAttachment: (id: string, newProps: Partial<Attachment>) => void;
  onGenerate: (
    prompt?: string,
    configOverrides?: Partial<ImageGenerationConfig>,
    options?: { preventModal?: boolean; useCurrentAttachments?: boolean },
  ) => void;
  isGenerating: boolean;
  generationStartTime: number | null;
  onFileSelect: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onFilesDrop: (files: File[], replaceId?: string) => void;
  onRemoveAttachment: (id: string) => void;
  setPreviewRatio: (ratio: AspectRatio | null) => void;
  setIsInteracting: (isInteracting: boolean) => void;
  onOpenEditor: (attachment: Attachment) => void;
  isKeyPopoverOpen: boolean;
  onOpenKeySelector: () => void;
  onSelectKey: () => Promise<void>;
  maxAttachments: number;
  interactionScope?: string;
  codexModelCatalog: CodexModelCatalogResponse | null;
  isLoadingCodexModelCatalog: boolean;
  codexModelCatalogError: string | null;
  activeProviderId: GenerationProviderId;
  providerDefaultImageModel?: string | null;
  antigravityModels?: readonly AntigravityModelOption[];
  antigravityDefaultModel?: string | null;
  codexTransport?: CodexExecutionTransport;
  codexAvailableTransports?: readonly CodexExecutionTransport[];
  /** Readiness of `activeProviderId`; omitted means not ready. */
  activeProviderReadiness?: ProviderReadiness;
  commandCenter?: StudioCommandCenterProjection;
  onSelectProvider?: (providerId: GenerationProviderId) => Promise<void> | void;
  isProviderSaving?: boolean;
  onOpenSettings?: () => void;
  activeRecipe?: ImageGenerationConfig['recipeId'];
  mode?: 'full' | 'context-only';
  railTools?: React.ReactNode;
  railAction?: React.ReactNode;
  layout?: 'dock' | 'rail';
}

const ICON_SIZE = 14;

const AspectRatioIcon: React.FC<{ ratio: AspectRatio }> = ({ ratio }) => {
  const [width = 1, height = 1] = ratio.split(':').map(Number);
  if (width === height) return <Square width={ICON_SIZE} height={ICON_SIZE} />;
  if (width > height)
    return <RectangleHorizontal width={ICON_SIZE} height={ICON_SIZE} className="scale-y-75" />;
  return <RectangleHorizontal width={ICON_SIZE} height={ICON_SIZE} className="scale-x-75" />;
};

const BATCH_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

import { useToastUi, useWorkspaceState } from '../contexts/GlobalContext';

export const Toolbar: React.FC<ToolbarProps> = React.memo((props) => {
  const model = useToolbarController(props);
  return <ToolbarLayout model={model} />;
});

function useToolbarController(props: ToolbarProps) {
  const draftPersistence = useGenerationDraft();
  const workbench = React.useContext(RecipeWorkbenchContext);
  const {
    generationConfig,
    updateConfig,
    onGenerate,
    isGenerating,
    generationStartTime,
    onFileSelect,
    onFilesDrop,
    onRemoveAttachment,
    setPreviewRatio,
    setIsInteracting,
    onOpenEditor,
    isKeyPopoverOpen,
    onOpenKeySelector,
    onSelectKey,
    maxAttachments,
    interactionScope,
    codexModelCatalog,
    isLoadingCodexModelCatalog,
    codexModelCatalogError,
    activeProviderId,
    codexTransport,
    codexAvailableTransports,
    commandCenter,
    onSelectProvider,
    isProviderSaving = false,
    onOpenSettings,
    activeRecipe = null,
    mode = 'full',
    railTools,
    railAction,
    layout = 'dock',
  } = props;
  const { addToast } = useToastUi();
  const { activeWorkspaceId } = useWorkspaceState();
  const containerRef = useRef<HTMLDivElement>(null);
  const toolScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (toolScrollRef.current) toolScrollRef.current.scrollTop = 0;
  }, [interactionScope, layout]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const aspectRatioButtonRef = useRef<HTMLButtonElement>(null);
  const sizeButtonRef = useRef<HTMLButtonElement>(null);
  const batchButtonRef = useRef<HTMLButtonElement>(null);
  const negativeInputRef = useRef<HTMLInputElement>(null);
  const executionButtonRef = useRef<HTMLButtonElement>(null);

  const { localPrompt, setLocalPrompt, commitPrompt } = useToolbarPrompt(
    generationConfig.prompt,
    updateConfig,
  );
  const [quickStartError, setQuickStartError] = useState(false);
  const [quickStartErrorScope, setQuickStartErrorScope] = useState<string | undefined>();
  const [isPromptFocused, setIsPromptFocused] = useState(false);

  // Menu States
  const [isAspectRatioOpen, setIsAspectRatioOpen] = useState(false);
  const [isExecutionOpen, setIsExecutionOpen] = useState(false);
  const [isSizeOpen, setIsSizeOpen] = useState(false);
  const [isBatchOpen, setIsBatchOpen] = useState(false);
  const [isMobileControlsOpen, setIsMobileControlsOpen] = useState(false);

  // Logic AI Popover States
  const [isNegativeOpen, setIsNegativeOpen] = useState(false);
  const [composerDragDepth, setComposerDragDepth] = useState(0);

  const {
    generateBlock,
    selectedCodexTransport,
    maxOutputCount,
    executionImageSizeOptions,
    showCodexPromptTools,
    isScrambling,
    showSizeControl: providerShowSizeControl,
    currentRatios,
    selectedExecutionImageSize,
    handleSelectExecutionImageSize,
    showCodexModelChrome,
    showGoogleModelChrome,
    showAntigravityModelChrome,
    googleImageModels,
    selectedGoogleImageModel,
    googleImageSizes,
    selectedGoogleImageSize,
    handleSelectGoogleImageModel,
    handleSelectGoogleImageSize,
    antigravityModels,
    selectedAntigravityModel,
    antigravityDefaultModel,
    antigravityReasoningEffort,
    handleSelectAntigravityModel,
    handleSelectAntigravityEffort,
    executionSummary,
    executionChipLabel,
    selectedExecutionModel,
    codexModels,
    handleSelectExecutionModel,
    executionImageModels,
    selectedExecutionImageModel,
    handleSelectExecutionImageModel,
    executionReasoningOptions,
    executionSpeedOptions,
    handleSelectExecutionSpeed,
    executionSourceMessage,
  } = useToolbarProvider(props);
  const outputImageModel = props.providerDefaultImageModel;
  const gifModelAvailable = supportsDirectGifGeneration(activeProviderId, outputImageModel);
  const canGenerateGif =
    gifModelAvailable &&
    (!activeRecipe || activeRecipe === 'styles') &&
    (!generationConfig.recipeParams?.task ||
      generationConfig.recipeParams.task === 'image_generate') &&
    generationConfig.attachments.length === 0 &&
    resolveGenerationBackground({ ...generationConfig, recipeId: activeRecipe }) !== 'transparent';
  const outputFormatContext = JSON.stringify([
    activeWorkspaceId,
    interactionScope,
    activeProviderId,
    outputImageModel,
    activeRecipe,
    generationConfig.recipeParams?.task,
    resolveGenerationBackground({ ...generationConfig, recipeId: activeRecipe }),
    generationConfig.attachments.map((attachment) => attachment.id),
  ]);
  const [outputFormatSelection, setOutputFormatSelection] = useState<{
    context: string;
    mimeType: NonNullable<ImageGenerationConfig['outputMimeType']>;
  }>({ context: outputFormatContext, mimeType: 'image/png' });
  if (outputFormatSelection.context !== outputFormatContext) {
    setOutputFormatSelection({ context: outputFormatContext, mimeType: 'image/png' });
  }
  const outputMimeType =
    canGenerateGif && outputFormatSelection.context === outputFormatContext
      ? outputFormatSelection.mimeType
      : 'image/png';
  const selectOutputMimeType = (mimeType: NonNullable<ImageGenerationConfig['outputMimeType']>) =>
    setOutputFormatSelection({ context: outputFormatContext, mimeType });
  const showSizeControl = outputMimeType !== 'image/gif' && providerShowSizeControl;
  const closeAllMenus = useCallback(() => {
    setIsAspectRatioOpen(false);
    setIsExecutionOpen(false);
    setIsSizeOpen(false);
    setIsBatchOpen(false);
    setIsInteracting(false);
    setPreviewRatio(null);
  }, [setIsInteracting, setPreviewRatio]);

  const handleToolbarMouseEnter = useCallback(() => {
    setIsInteracting(true);
  }, [setIsInteracting]);

  const handleToolbarMouseLeave = useCallback(() => {
    setIsInteracting(false);
    setPreviewRatio(null);
  }, [setIsInteracting, setPreviewRatio]);

  // Click outside
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-toolbar-popup]')) return;
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        closeAllMenus();
        setIsNegativeOpen(false);
        setIsMobileControlsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [closeAllMenus]);

  const removesBackground =
    resolveGenerationBackground({ ...generationConfig, recipeId: activeRecipe }) === 'transparent';
  const isGoogleUpscale =
    selectedGoogleImageModel?.id === GOOGLE_NANO_BANANA_3_MODEL &&
    generationConfig.googleImageOptions?.operation === 'upscale';
  const canRemoveBackground =
    resolveProviderSupportsTransparentBackground(activeProviderId, selectedGoogleImageModel?.id) &&
    !isGoogleUpscale;
  useEffect(() => {
    if (canRemoveBackground || !removesBackground) return;
    updateConfig('outputBackground', 'workflow');
    addToast(
      isGoogleUpscale
        ? 'Upscaling preserves the source background.'
        : 'Remove background needs ChatGPT or Nano Banana 3. Background set to Maintain background.',
      'info',
    );
  }, [addToast, canRemoveBackground, isGoogleUpscale, removesBackground, updateConfig]);
  useEffect(() => {
    const ratio = resolveProviderAspectRatio(
      activeProviderId,
      generationConfig.aspectRatio,
      selectedGoogleImageModel?.id,
    );
    if (ratio !== generationConfig.aspectRatio) updateConfig('aspectRatio', ratio);
  }, [activeProviderId, generationConfig.aspectRatio, selectedGoogleImageModel?.id, updateConfig]);

  const requirement =
    isGoogleUpscale && generationConfig.googleImageOptions?.previousInteractionId?.trim()
      ? null
      : getGenerationRequirement({
          ...generationConfig,
          recipeId: activeRecipe,
          prompt: localPrompt,
          referenceCount: generationConfig.attachments.length,
        });
  const sourceFirst =
    activeRecipe === 'remaster' || activeRecipe === 'camera' || activeRecipe === 'character-lab';

  const handleTriggerGenerate = useCallback(() => {
    if (generateBlock) return;
    if (requirement) {
      setQuickStartErrorScope(interactionScope);
      setQuickStartError(requirement.field === 'prompt');
      const target =
        requirement.field === 'source'
          ? '[aria-label="Add image reference"]'
          : requirement.field === 'styles'
            ? '[aria-label="Add a style"]'
            : 'textarea';
      containerRef.current?.querySelector<HTMLElement>(target)?.focus();
      return;
    }
    const trimmedPrompt =
      localPrompt.trim() ||
      (activeRecipe === 'styles'
        ? 'Create a balanced composition using the selected styles.'
        : activeRecipe === 'character-lab' &&
            typeof generationConfig.recipeParams?.subject === 'string'
          ? generationConfig.recipeParams.subject
          : '');
    // Force sync immediately before generating
    commitPrompt();
    onGenerate(
      trimmedPrompt,
      {
        recipeId: activeRecipe,
        codexTransport: selectedCodexTransport,
        imageSize:
          activeProviderId === 'google'
            ? (selectedGoogleImageSize ?? '1K')
            : resolveProviderImageSize(activeProviderId, generationConfig.imageSize),
        batchCount: Math.min(generationConfig.batchCount || 1, maxOutputCount),
        outputMimeType,
        ...(activeProviderId === 'chatgpt'
          ? {
              codexImageModel: resolveCodexHttpImageModel(
                generationConfig.codexImageModel ?? props.providerDefaultImageModel,
              ),
            }
          : {}),
        ...(activeProviderId === 'google'
          ? {
              googleImageModel: resolveGoogleImageModel(
                generationConfig.googleImageModel ?? props.providerDefaultImageModel,
              ),
              googleImageOptions: generationConfig.googleImageOptions,
            }
          : {}),
        ...(activeProviderId === 'antigravity'
          ? {
              antigravityModel: generationConfig.antigravityModel,
              antigravityReasoningEffort: generationConfig.antigravityReasoningEffort,
            }
          : {}),
      },
      { preventModal: true },
    );

    closeAllMenus();
    setIsNegativeOpen(false);
    setIsMobileControlsOpen(false);
  }, [
    localPrompt,
    commitPrompt,
    requirement,
    activeRecipe,
    activeProviderId,
    generationConfig.imageSize,
    generationConfig.batchCount,
    outputMimeType,
    generationConfig.codexImageModel,
    generationConfig.googleImageModel,
    generationConfig.googleImageOptions,
    generationConfig.antigravityModel,
    generationConfig.antigravityReasoningEffort,
    selectedGoogleImageSize,
    props.providerDefaultImageModel,
    maxOutputCount,
    generationConfig.recipeParams,
    onGenerate,
    selectedCodexTransport,
    closeAllMenus,
    interactionScope,
    generateBlock,
  ]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (layout === 'rail') return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleTriggerGenerate();
    }
  };

  const generateFromShortcut = useEffectEvent(() => {
    if (mode === 'context-only') {
      if (workbench.primaryAction && !workbench.primaryAction.disabled)
        workbench.primaryAction.execute();
    } else {
      handleTriggerGenerate();
    }
  });

  useEffect(() => {
    if (layout !== 'rail') return;
    const handleGlobalGenerate = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"], dialog[open]:not([aria-modal="false"])'))
        return;
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        generateFromShortcut();
      }
    };
    document.addEventListener('keydown', handleGlobalGenerate);
    return () => document.removeEventListener('keydown', handleGlobalGenerate);
  }, [layout]);

  const currentSizes = executionImageSizeOptions;

  // Context-only workflows render their own Generate button; hand them the provider block.
  const generateBlockMessage = mode === 'context-only' ? (generateBlock?.message ?? null) : null;
  const { setGenerateBlock } = workbench;
  useEffect(() => {
    if (!setGenerateBlock) return;
    setGenerateBlock(generateBlockMessage);
    return () => setGenerateBlock(null);
  }, [setGenerateBlock, generateBlockMessage]);

  const btnClass =
    'studio-ghost-control h-10 min-h-10 w-full touch-manipulation sm:w-auto flex items-center justify-center gap-2 px-3 text-[length:var(--wbp-label)] font-semibold leading-none tracking-normal transition-[color,background-color,border-color,opacity,scale] hover:text-[color:var(--wb-ink)] disabled:opacity-30 group whitespace-nowrap cursor-pointer';
  const iconBtnClass =
    'studio-ghost-control size-10 min-w-10 flex-shrink-0 touch-manipulation flex items-center justify-center transition-[color,background-color,border-color,opacity,scale] hover:text-[color:var(--wb-ink)] relative cursor-pointer disabled:cursor-not-allowed';

  const hasAttachments = generationConfig.attachments.length > 0;
  const isContextOnly = mode === 'context-only';
  const isNearLimit = generationConfig.attachments.length >= maxAttachments;
  const hasQuickStartInput = localPrompt.trim().length > 0 || hasAttachments;
  const activeRecipeIndicator = getActiveRecipeIndicator(activeRecipe);

  if (quickStartError && (quickStartErrorScope !== interactionScope || hasQuickStartInput)) {
    setQuickStartError(false);
  }

  const shouldShowQuickStartError =
    quickStartError && quickStartErrorScope === interactionScope && !hasQuickStartInput;
  const showQuickStartErrorText = shouldShowQuickStartError && isPromptFocused;
  const isRail = layout === 'rail';
  const currentBatch = Math.min(generationConfig.batchCount || 1, maxOutputCount);
  const batchCounts = BATCH_COUNTS.filter((count) => count <= maxOutputCount);
  const outputSummary = isGoogleUpscale
    ? generationConfig.googleImageOptions?.previousInteractionId?.trim()
      ? 'upscaled previous outputs'
      : `${generationConfig.attachments.length} upscaled image${generationConfig.attachments.length === 1 ? '' : 's'}`
    : selectedGoogleImageModel?.id === GOOGLE_NANO_BANANA_3_MODEL &&
        generationConfig.googleImageOptions?.operation === 'svg_layering'
      ? 'layered SVG · with PNG preview'
      : outputMimeType === 'image/gif'
        ? `${currentBatch} animated GIF${currentBatch === 1 ? '' : 's'}`
        : getGenerationOutputSummary(activeRecipe, generationConfig.recipeParams, currentBatch);
  const formatOrientation =
    RATIO_ORIENTATION_LABELS[getRatioOrientation(generationConfig.aspectRatio)];
  const shortcutHint =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.userAgent)
      ? '⌘ ↵'
      : 'Ctrl ↵';
  // A used-up ChatGPT window that spends credits warns here; a stopped state is a generate block.
  const providerUsage =
    activeProviderId === 'chatgpt' ? props.activeProviderReadiness?.usage : null;
  const usageNotice =
    providerUsage?.state === 'credits' && !providerUsage.blocksGeneration
      ? providerUsage.line
      : null;
  const dropInFlight = useRef(false);
  const attachmentsRef = useLatestRef(generationConfig.attachments);
  const dropScope = useMemo(
    () => ({ activeWorkspaceId, interactionScope }),
    [activeWorkspaceId, interactionScope],
  );
  const dropScopeRef = useLatestRef<typeof dropScope | null>(dropScope);
  useEffect(
    () => () => {
      dropScopeRef.current = null;
    },
    [dropScopeRef],
  );
  const acceptRailImageDrop = useCallback(
    async (event: React.DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const imageId = event.dataTransfer.getData(CATALOG_IMAGE_DRAG_TYPE).trim();
      if (imageId) {
        if (
          imageId.length > 512 ||
          dropInFlight.current ||
          generationConfig.attachments.length >= maxAttachments
        )
          return;
        dropInFlight.current = true;
        const pendingScope = dropScopeRef.current;
        try {
          const entry = await getCatalogImageDetail(imageId);
          if (dropScopeRef.current !== pendingScope) return;
          if (entry.sourceExists === false) throw new Error('The original image is unavailable.');
          const attachment = buildGeneratedImageContextAttachment(
            materializeCatalogEntryImage(entry),
          );
          updateConfig(
            'attachments',
            [...attachmentsRef.current, attachment].slice(0, maxAttachments),
          );
        } catch (error) {
          if (dropScopeRef.current !== pendingScope) return;
          addToast(
            error instanceof Error ? error.message : 'Could not add this image as a source.',
            'error',
          );
        } finally {
          dropInFlight.current = false;
        }
        return;
      }
      const files = Array.from(event.dataTransfer.files).filter((file) =>
        file.type.startsWith('image/'),
      );
      if (files.length) onFilesDrop(files);
    },
    [
      onFilesDrop,
      generationConfig.attachments,
      maxAttachments,
      updateConfig,
      addToast,
      attachmentsRef,
      dropScopeRef,
    ],
  );

  return {
    isGoogleUpscale,
    draftPersistence,
    showCodexPromptTools,
    isNegativeOpen,
    generationConfig,
    canGenerateGif,
    gifModelAvailable,
    outputMimeType,
    selectOutputMimeType,
    setIsNegativeOpen,
    negativeInputRef,
    updateConfig,
    fileInputRef,
    onFileSelect,
    textareaRef,
    isRail,
    localPrompt,
    setLocalPrompt,
    commitPrompt,
    isScrambling,
    isContextOnly,
    setIsInteracting,
    setIsPromptFocused,
    closeAllMenus,
    handleKeyDown,
    onFilesDrop,
    acceptRailImageDrop,
    sourceFirst,
    maxAttachments,
    hasAttachments,
    onOpenEditor,
    onRemoveAttachment,
    isNearLimit,
    containerRef,
    mode,
    layout,
    handleToolbarMouseEnter,
    handleToolbarMouseLeave,
    toolScrollRef,
    railTools,
    composerDragDepth,
    setComposerDragDepth,
    activeRecipe,
    activeProviderId,
    selectedCodexTransport,
    shouldShowQuickStartError,
    showQuickStartErrorText,
    requirement,
    showSizeControl,
    aspectRatioButtonRef,
    isAspectRatioOpen,
    formatOrientation,
    setIsAspectRatioOpen,
    setIsExecutionOpen,
    setIsSizeOpen,
    setIsBatchOpen,
    currentRatios,
    setPreviewRatio,
    sizeButtonRef,
    isSizeOpen,
    selectedExecutionImageSize,
    executionImageSizeOptions,
    handleSelectExecutionImageSize,
    currentBatch,
    maxOutputCount,
    iconBtnClass,
    activeRecipeIndicator,
    setIsMobileControlsOpen,
    isMobileControlsOpen,
    btnClass,
    currentSizes,
    batchButtonRef,
    isBatchOpen,
    batchCounts,
    commandCenter,
    onSelectProvider,
    isProviderSaving,
    onOpenSettings,
    showCodexModelChrome,
    showGoogleModelChrome,
    showAntigravityModelChrome,
    googleImageModels,
    selectedGoogleImageModel,
    googleImageSizes,
    selectedGoogleImageSize,
    handleSelectGoogleImageModel,
    handleSelectGoogleImageSize,
    antigravityModels,
    selectedAntigravityModel,
    antigravityDefaultModel,
    antigravityReasoningEffort,
    handleSelectAntigravityModel,
    handleSelectAntigravityEffort,
    executionButtonRef,
    isExecutionOpen,
    executionSummary,
    executionChipLabel,
    isLoadingCodexModelCatalog,
    selectedExecutionModel,
    codexModels,
    handleSelectExecutionModel,
    executionImageModels,
    selectedExecutionImageModel,
    handleSelectExecutionImageModel,
    executionReasoningOptions,
    executionSpeedOptions,
    handleSelectExecutionSpeed,
    executionSourceMessage,
    railAction,
    generateBlock,
    handleTriggerGenerate,
    isGenerating,
    generationStartTime,
    outputSummary,
    shortcutHint,
    usageNotice,
    isKeyPopoverOpen,
    onOpenKeySelector,
    onSelectKey,
  };
}
export type ToolbarModel = ReturnType<typeof useToolbarController>;
function ToolbarLayout({ model }: { model: ToolbarModel }) {
  const {
    containerRef,
    mode,
    layout,
    handleToolbarMouseEnter,
    handleToolbarMouseLeave,
    isRail,
    generateBlock,
    isKeyPopoverOpen,
    onOpenKeySelector,
    onSelectKey,
  } = model;
  const [hasOpenedKeyPopover, setHasOpenedKeyPopover] = useState(isKeyPopoverOpen);
  if (isKeyPopoverOpen && !hasOpenedKeyPopover) setHasOpenedKeyPopover(true);

  return (
    <div
      ref={containerRef}
      data-toolbar-mode={mode}
      data-toolbar-layout={layout}
      onMouseEnter={handleToolbarMouseEnter}
      onMouseMove={handleToolbarMouseEnter}
      onMouseLeave={handleToolbarMouseLeave}
      className={
        isRail
          ? 'create-tool-composer relative z-50 flex h-full min-h-0 w-full flex-col'
          : 'w-full flex flex-col justify-end z-50 transition-colors duration-200 ease-out relative'
      }
    >
      {isRail ? null : (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[106px] bg-[color:color-mix(in_srgb,var(--wb-bar)_88%,transparent)] sm:h-[56px]" />
      )}
      <ToolbarDraftPersistence model={model} />

      <div
        className={
          isRail
            ? 'relative z-10 flex min-h-0 w-full flex-1 flex-col'
            : 'relative z-10 flex w-full flex-col items-stretch gap-1 px-2 py-1.5 sm:flex-row sm:items-end sm:gap-1.5'
        }
      >
        <ToolbarUploadInput model={model} />

        {isRail ? <ToolbarRail model={model} /> : <ToolbarDockPrompt model={model} />}

        {/* CONTROLS ROW */}
        <ToolbarControls model={model} />
        {generateBlock && !isRail ? (
          <p
            id="grok-generate-block"
            role="status"
            className="order-first mt-0 max-w-xl text-[11px] font-medium leading-relaxed text-[color:var(--wb-warning)] sm:order-none sm:mt-2"
          >
            {generateBlock.message}
          </p>
        ) : null}
      </div>

      {/* Key Selector Popover (External) */}
      {hasOpenedKeyPopover && (
        <React.Suspense
          fallback={
            <span role="status" className="sr-only">
              Loading local session…
            </span>
          }
        >
          <KeyPopover
            isOpen={isKeyPopoverOpen}
            anchor={containerRef.current}
            onClose={onOpenKeySelector}
            onSelectKey={onSelectKey}
          />
        </React.Suspense>
      )}
    </div>
  );
}

function ToolbarDraftPersistence({ model }: { model: ToolbarModel }) {
  const { promptStore } = React.useContext(RecipeWorkbenchContext);
  const { draftPersistenceError, retryDraftPersistence, downloadDraftCopy } =
    model.draftPersistence;
  if (!draftPersistenceError) return null;
  return (
    <div
      role="alert"
      className="relative z-10 shrink-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-danger)] bg-[color:var(--wb-panel)] p-3 text-xs text-[color:var(--wb-danger)]"
    >
      <p>{draftPersistenceError}</p>
      <div className="mt-2 flex gap-3">
        <Button variant="ghost" type="button" onClick={() => void retryDraftPersistence()}>
          Retry saving draft
        </Button>
        <Button
          variant="ghost"
          type="button"
          onClick={() => downloadDraftCopy(promptStore.get()?.value ?? model.localPrompt)}
        >
          Save draft copy
        </Button>
      </div>
    </div>
  );
}

const NANO_BANANA_3_OPERATIONS = [
  { value: 'prompt', label: 'Generate / edit' },
  { value: 'upscale', label: 'Upscale sources' },
  { value: 'svg_layering', label: 'Layered SVG' },
] as const;

const NANO_BANANA_3_THINKING = [
  { value: 'default', label: 'Provider default' },
  { value: 'minimal', label: 'Minimal' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
] as const;

function RailSelectField({
  label,
  ariaLabel,
  value,
  options,
  onValueChange,
  itemDataAttr,
}: {
  label: string;
  ariaLabel: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onValueChange: (value: string) => void;
  itemDataAttr?: (value: string) => Record<string, string>;
}) {
  return (
    <div className="create-field">
      <span className="create-field-label">{label}</span>
      <Select<string>
        modal={false}
        value={value}
        onValueChange={(next: string | null) => {
          if (next) onValueChange(next);
        }}
        items={options.map((item) => ({ value: item.value, label: item.label }))}
      >
        <SelectTrigger className="create-select-field min-w-0" aria-label={ariaLabel}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="start">
          {options.map((item) => (
            <SelectItem key={item.value} value={item.value} {...itemDataAttr?.(item.value)}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function ToolbarRailProviderOptions({ model }: { model: ToolbarModel }) {
  const {
    activeProviderId,
    selectedCodexTransport,
    selectedGoogleImageModel,
    googleImageSizes,
    selectedGoogleImageSize,
    handleSelectGoogleImageSize,
    generationConfig,
    updateConfig,
    executionReasoningOptions,
    executionSpeedOptions,
    handleSelectExecutionSpeed,
    handleSelectAntigravityEffort,
  } = model;
  const [nb3AdvancedOpen, setNb3AdvancedOpen] = useState(false);

  if (activeProviderId === 'google') {
    const nanoBanana3 = selectedGoogleImageModel?.id === GOOGLE_NANO_BANANA_3_MODEL;
    const options = generationConfig.googleImageOptions ?? {};
    const operation = options.operation ?? 'prompt';
    const currentSize = selectedGoogleImageSize ?? googleImageSizes[0] ?? '1K';

    return (
      <div className="create-provider-options">
        <div className="create-output-grid">
          <RailSelectField
            label="Size"
            ariaLabel={`Google image size: ${currentSize}`}
            value={currentSize}
            options={googleImageSizes.map((size) => ({ value: size, label: size }))}
            onValueChange={(value) => handleSelectGoogleImageSize(value as GoogleImageSize)}
            itemDataAttr={(size) => ({ 'data-google-image-size': size })}
          />
          {nanoBanana3 && (
            <RailSelectField
              label="Operation"
              ariaLabel="Nano Banana 3 operation"
              value={operation}
              options={NANO_BANANA_3_OPERATIONS}
              onValueChange={(value) => {
                const next = value as 'prompt' | 'upscale' | 'svg_layering';
                updateConfig('googleImageOptions', {
                  ...options,
                  operation: next === 'prompt' ? undefined : next,
                  ...(next === 'svg_layering' ? { previousInteractionId: undefined } : {}),
                });
                if (
                  next === 'upscale' &&
                  (selectedGoogleImageSize === '1K' || !selectedGoogleImageSize)
                ) {
                  updateConfig('imageSize', '2K');
                }
              }}
            />
          )}
        </div>
        {nanoBanana3 && operation !== 'upscale' && (
          <RailSelectField
            label="Thinking level"
            ariaLabel="Thinking level"
            value={options.thinkingLevel ?? 'default'}
            options={NANO_BANANA_3_THINKING}
            onValueChange={(value) => {
              const next = value as 'default' | 'minimal' | 'medium' | 'high';
              updateConfig('googleImageOptions', {
                ...options,
                thinkingLevel: next === 'default' ? undefined : next,
              });
            }}
          />
        )}
        {nanoBanana3 && operation !== 'svg_layering' && (
          <details
            className="create-provider-advanced"
            open={nb3AdvancedOpen}
            onToggle={(event) => setNb3AdvancedOpen(event.currentTarget.open)}
          >
            <summary>Nano Banana 3 options</summary>
            {nb3AdvancedOpen && (
              <React.Suspense fallback={null}>
                <ToolbarNanoBananaAdvanced
                  options={options}
                  operation={operation}
                  localPrompt={model.localPrompt}
                  setLocalPrompt={model.setLocalPrompt}
                  updateGoogleOptions={(next) => updateConfig('googleImageOptions', next)}
                />
              </React.Suspense>
            )}
          </details>
        )}
      </div>
    );
  }

  if (activeProviderId === 'codex' && selectedCodexTransport !== 'subscription_http') {
    return (
      <div className="create-provider-options">
        <div className="create-output-grid">
          <RailSelectField
            label="Reasoning"
            ariaLabel="Reasoning"
            value={generationConfig.executionReasoningEffort ?? 'provider_default'}
            options={executionReasoningOptions.map((effort) => ({
              value: effort,
              label:
                effort === 'provider_default'
                  ? 'Auto'
                  : effort.charAt(0).toUpperCase() + effort.slice(1),
            }))}
            onValueChange={(value) => {
              if (value !== 'provider_default') {
                updateConfig(
                  'executionReasoningEffort',
                  value as ImageGenerationConfig['executionReasoningEffort'],
                );
              }
            }}
          />
          <RailSelectField
            label="Speed"
            ariaLabel="Speed"
            value={generationConfig.executionSpeed ?? 'standard'}
            options={executionSpeedOptions.map((speed) => ({
              value: speed,
              label: formatCodexSpeedLabel(speed),
            }))}
            onValueChange={(value) => handleSelectExecutionSpeed(value as CodexServiceTier)}
          />
        </div>
      </div>
    );
  }

  if (activeProviderId === 'antigravity') {
    return (
      <div className="create-provider-options">
        <RailSelectField
          label="Reasoning effort"
          ariaLabel="Antigravity reasoning effort"
          value={generationConfig.antigravityReasoningEffort?.trim() || 'auto'}
          options={[
            { value: 'auto', label: 'Auto' },
            ...ANTIGRAVITY_REASONING_EFFORTS.map((effort) => ({
              value: effort,
              label:
                effort === 'xhigh' ? 'XHigh' : effort.charAt(0).toUpperCase() + effort.slice(1),
            })),
          ]}
          onValueChange={(value) =>
            handleSelectAntigravityEffort(
              value === 'auto'
                ? undefined
                : (value as ImageGenerationConfig['antigravityReasoningEffort']),
            )
          }
        />
      </div>
    );
  }

  if (activeProviderId === 'openai') {
    return (
      <div className="create-provider-options">
        <ToolbarOutputFormat model={model} />
      </div>
    );
  }

  return null;
}

function ToolbarRailOutput({ model }: { model: ToolbarModel }) {
  const { showSizeControl, activeProviderId } = model;
  const showChatgptSize = showSizeControl && activeProviderId !== 'google';
  return (
    <>
      <div className="create-output-grid" data-has-size={showChatgptSize ? 'true' : undefined}>
        <ToolbarRailRatioField model={model} />
        {showChatgptSize ? (
          <React.Suspense fallback={null}>
            <ToolbarRailSizeFieldLazy model={model} />
          </React.Suspense>
        ) : null}
        <ToolbarRailCountField model={model} />
      </div>
      <ToolbarRailProviderOptions model={model} />
    </>
  );
}

function ToolbarOutputFormat({ model }: { model: ToolbarModel }) {
  const {
    activeProviderId,
    canGenerateGif,
    gifModelAvailable,
    outputMimeType,
    selectOutputMimeType,
  } = model;
  if (activeProviderId !== 'openai') return null;
  return (
    <div className="create-field">
      <Select<string>
        modal={false}
        value={String(outputMimeType)}
        onValueChange={(nextValue: string | null) =>
          selectOutputMimeType(
            (nextValue ?? '') as NonNullable<ImageGenerationConfig['outputMimeType']>,
          )
        }
        items={[
          { value: String('image/png'), label: 'Static image' },
          {
            value: String('image/gif'),
            label: String(
              gifModelAvailable ? 'Animated GIF' : 'Animated GIF · select GPT Image 2.6',
            ),
            disabled: !canGenerateGif,
          },
        ]}
      >
        <SelectTrigger
          aria-label="Output format"
          className=""
          title={
            canGenerateGif
              ? 'Generate a static image or an animated GIF.'
              : 'Animated GIF needs GPT Image 2.6 Flare or Sunburst through the OpenAI API, a normal generation without references, and Maintain background.'
          }
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={String('image/png')}>Static image</SelectItem>
          <SelectItem value={String('image/gif')} disabled={!canGenerateGif}>
            {gifModelAvailable ? 'Animated GIF' : 'Animated GIF · select GPT Image 2.6'}
          </SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

function ToolbarRail({ model }: { model: ToolbarModel }) {
  const {
    toolScrollRef,
    isContextOnly,
    railTools,
    generationConfig,
    activeRecipe,
    activeProviderId,
    selectedCodexTransport,
    updateConfig,
  } = model;
  if (isContextOnly) {
    return (
      <div ref={toolScrollRef} className="create-tool-scroll min-h-0 flex-1">
        {railTools}
        <ToolbarRailContext model={model} />
      </div>
    );
  }
  return (
    <div className="create-tool-body min-h-0 flex-1">
      <div className="create-tool-primary">
        <ToolbarRailPrompt model={model} />
        <OutputBackgroundControl
          config={{ ...generationConfig, recipeId: activeRecipe }}
          providerId={activeProviderId}
          googleImageModel={model.selectedGoogleImageModel?.id}
          transport={selectedCodexTransport}
          onChange={(value) => updateConfig('outputBackground', value)}
        />
      </div>
      <div ref={toolScrollRef} className="create-tool-scroll min-h-0 flex-1">
        {railTools}
      </div>
    </div>
  );
}

function ToolbarDockPrompt({ model }: { model: ToolbarModel }) {
  const {
    shouldShowQuickStartError,
    showQuickStartErrorText,
    requirement,
    fileInputRef,
    isNearLimit,
    iconBtnClass,
    hasAttachments,
    generationConfig,
    onOpenEditor,
    onRemoveAttachment,
    onFilesDrop,
    activeRecipeIndicator,
    isContextOnly,
    showCodexPromptTools,
  } = model;
  return (
    <div className="flex-1 relative min-w-0">
      {/* Input Container */}
      <div
        data-composer-input
        className={`studio-field flex min-h-9 items-end gap-1.5 p-1 px-2 transition-colors duration-300 ${shouldShowQuickStartError ? 'quick-start-error-frame' : ''}`}
      >
        {showQuickStartErrorText && (
          <div className="quick-start-error-float pointer-events-none absolute -top-5 left-4 z-[120] text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-danger)]">
            {requirement?.message ?? 'Add a prompt or image.'}
          </div>
        )}
        <Button
          variant="ghost"
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isNearLimit}
          aria-label="Add image reference"
          data-tooltip="Add Image"
          className={iconBtnClass}
        >
          <PlusCircle width={17} height={17} />
        </Button>

        {hasAttachments && (
          <DeferredReferenceTray
            attachments={generationConfig.attachments}
            persistenceErrors={model.draftPersistence.referencePersistenceErrors}
            onRetryPersistence={model.draftPersistence.retryReferencePersistence}
            onEdit={onOpenEditor}
            onRemove={onRemoveAttachment}
            onFiles={onFilesDrop}
          />
        )}

        {activeRecipeIndicator && (
          <div
            data-active-recipe-card={activeRecipeIndicator.id}
            aria-label={`Active workflow: ${activeRecipeIndicator.title}. ${activeRecipeIndicator.summary}.`}
            data-tooltip={`${activeRecipeIndicator.title}: ${activeRecipeIndicator.summary}`}
            className={`group flex h-10 min-h-10 min-w-[6rem] max-w-[10.75rem] flex-[0_1_10.75rem] items-center gap-1.5 overflow-hidden rounded-[var(--wb-radius)] border px-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-[border-color,background-color,box-shadow] hover:shadow-[0_0_18px_rgba(255,255,255,0.05)] sm:flex-[0_0_10.75rem] ${activeRecipeIndicator.toneClassName}`}
          >
            <span
              className={`h-5 w-1 shrink-0 rounded-[var(--wb-radius)] shadow-[0_0_12px_currentColor] ${activeRecipeIndicator.dotClassName}`}
            />
            <span className="min-w-0">
              <span className="block text-[length:var(--wbp-label)] font-semibold leading-none tracking-[0.12em] opacity-60">
                Workflow
              </span>
              <span className="block truncate text-[11px] font-semibold leading-tight tracking-[0.06em] text-[color:var(--wb-ink)]">
                {activeRecipeIndicator.title}
              </span>
              <span className="block truncate text-[length:var(--wbp-label)] font-medium leading-none opacity-70">
                {activeRecipeIndicator.summary}
              </span>
            </span>
          </div>
        )}

        {isContextOnly ? (
          <div
            data-task-context
            className="studio-muted hidden min-w-0 flex-1 px-1.5 py-1 text-[11px] leading-relaxed sm:block"
          >
            Add references here. Use the selected task action above to continue.
          </div>
        ) : null}

        <ToolbarPromptInput model={model} />

        {/* LOGIC AI TOOLS */}
        <div
          className={`${
            showCodexPromptTools
              ? isContextOnly
                ? 'flex shrink-0 items-center gap-1.5'
                : 'hidden shrink-0 items-center gap-1.5 sm:flex sm:gap-2'
              : 'hidden'
          }`}
        >
          <ToolbarNegativePromptButton model={model} />
        </div>
      </div>
      <ToolbarNegativePromptInput model={model} />
      <ToolbarActiveGoogleChips model={model} />
    </div>
  );
}

function ToolbarProviderControls({ model }: { model: ToolbarModel }) {
  const {
    isRail,
    commandCenter,
    onSelectProvider,
    isProviderSaving,
    onOpenSettings,
    btnClass,
    showCodexModelChrome,
    showGoogleModelChrome,
    showAntigravityModelChrome,
    activeProviderId,
  } = model;
  return (
    <div className={isRail ? 'create-tool-provider-row' : 'contents'}>
      {commandCenter && onSelectProvider ? (
        <ProviderQuickSwitch
          provider={commandCenter.provider}
          providerOptions={commandCenter.providerOptions}
          compactMode={commandCenter.compactMode}
          isProviderSaving={isProviderSaving}
          onSelectProvider={onSelectProvider}
          onOpenSettings={onOpenSettings}
          placement="top-left"
          showLabel
          variant={isRail ? 'rail' : 'toolbar'}
          className={isRail ? 'min-w-0' : undefined}
          triggerClassName={isRail ? 'create-tool-chip' : btnClass}
        />
      ) : null}

      {showCodexModelChrome || showGoogleModelChrome || showAntigravityModelChrome ? (
        <ToolbarExecutionPicker model={model} />
      ) : commandCenter && onSelectProvider ? null : (
        <div
          role="status"
          aria-label={`Generation provider: ${providerBrandChipLabel(activeProviderId)}`}
          data-tooltip="Generation provider"
          className={`${btnClass} cursor-default`}
        >
          <Zap width={14} height={14} />
          <span className="text-[length:var(--wbp-label)] font-semibold tracking-normal">
            {providerBrandChipLabel(activeProviderId)}
          </span>
        </div>
      )}
    </div>
  );
}

function ToolbarGenerateAction({ model }: { model: ToolbarModel }) {
  const { generateBlock, isRail } = model;
  return (
    <Tooltip
      content={generateBlock?.message || 'Generate images'}
      position="top"
      className={isRail ? 'w-full' : undefined}
      hidden={isRail && !generateBlock}
    >
      <ToolbarGenerateButton model={model} />
    </Tooltip>
  );
}

function ToolbarFooterStatus({ model }: { model: ToolbarModel }) {
  const {
    generateBlock,
    requirement,
    shouldShowQuickStartError,
    isGenerating,
    shortcutHint,
    usageNotice,
  } = model;
  const showsUsageNotice = Boolean(
    usageNotice && !generateBlock && !isGenerating && !requirement && !shouldShowQuickStartError,
  );
  return (
    <div className="create-footer-meta">
      <span
        className={`create-local-status${showsUsageNotice || generateBlock ? ' is-warning' : ''}`}
      >
        <span className="create-status-dot" aria-hidden="true" />
        <span
          id={
            generateBlock
              ? 'grok-generate-block'
              : requirement && !shouldShowQuickStartError
                ? 'generation-requirement'
                : undefined
          }
          role={
            generateBlock || (requirement && !shouldShowQuickStartError) || showsUsageNotice
              ? 'status'
              : undefined
          }
        >
          {generateBlock?.message ??
            (isGenerating
              ? 'Generating'
              : shouldShowQuickStartError
                ? ''
                : (requirement?.message ?? usageNotice ?? 'Ready to generate'))}
        </span>
      </span>
      {isGenerating ? null : <kbd className="create-shortcut-hint">{shortcutHint}</kbd>}
    </div>
  );
}

function ToolbarDockOutputOptions({ model }: { model: ToolbarModel }) {
  const {
    isRail,
    generationConfig,
    activeRecipe,
    activeProviderId,
    selectedCodexTransport,
    updateConfig,
    isContextOnly,
    aspectRatioButtonRef,
    setIsAspectRatioOpen,
    isAspectRatioOpen,
    setIsExecutionOpen,
    setIsBatchOpen,
    btnClass,
    currentRatios,
    setPreviewRatio,
    showSizeControl,
    setIsSizeOpen,
    batchButtonRef,
    isBatchOpen,
    batchCounts,
  } = model;
  return (
    <div className="grid grid-cols-2 gap-2 sm:contents">
      {!isRail && (
        <OutputBackgroundControl
          config={{ ...generationConfig, recipeId: activeRecipe }}
          providerId={activeProviderId}
          googleImageModel={model.selectedGoogleImageModel?.id}
          transport={selectedCodexTransport}
          onChange={(value) => updateConfig('outputBackground', value)}
        />
      )}
      {!isRail && !isContextOnly ? <ToolbarOutputFormat model={model} /> : null}
      {isRail || isContextOnly ? null : (
        <Select<string>
          modal={false}
          disabled={model.isGoogleUpscale}
          value={generationConfig.aspectRatio}
          open={isAspectRatioOpen}
          onOpenChange={(open) => {
            setIsAspectRatioOpen(open);
            if (open) {
              setIsExecutionOpen(false);
              setIsBatchOpen(false);
              setIsSizeOpen(false);
            } else setPreviewRatio(null);
          }}
          items={currentRatios.map((option) => ({
            value: option.ratio,
            label: `${option.ratio} · ${option.label}`,
          }))}
          onValueChange={(value: string | null) => {
            const option = currentRatios.find((candidate) => candidate.ratio === value);
            if (option) {
              updateConfig('aspectRatio', option.ratio);
              setPreviewRatio(null);
            }
          }}
        >
          <SelectTrigger
            ref={aspectRatioButtonRef}
            aria-label={
              model.isGoogleUpscale
                ? 'Aspect ratio: match source'
                : `Aspect ratio: ${generationConfig.aspectRatio}`
            }
            className={`${btnClass} min-w-0`}
          >
            <AspectRatioIcon ratio={generationConfig.aspectRatio} />
            <span>{model.isGoogleUpscale ? 'Match source' : generationConfig.aspectRatio}</span>
          </SelectTrigger>
          <SelectContent side="top" align="start" className="min-w-56">
            {currentRatios.map((option) => (
              <SelectItem
                key={option.ratio}
                value={option.ratio}
                onPointerEnter={() => setPreviewRatio(option.ratio)}
                onPointerLeave={() => setPreviewRatio(null)}
                data-tooltip={`${option.label}: ${option.size}`}
              >
                <span className="flex items-center gap-2">
                  <AspectRatioIcon ratio={option.ratio} />
                  <strong>{option.ratio}</strong>
                  <small className="text-muted-foreground">{option.size}</small>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {showSizeControl && !isRail ? (
        <React.Suspense fallback={null}>
          <ToolbarRailSizeFieldLazy model={model} variant="dock" />
        </React.Suspense>
      ) : null}
      {isRail || isContextOnly ? null : (
        <Select<string>
          modal={false}
          value={String(generationConfig.batchCount || 1)}
          open={isBatchOpen}
          onOpenChange={(open) => {
            setIsBatchOpen(open);
            if (open) setIsExecutionOpen(false);
          }}
          items={batchCounts.map((count) => ({ value: String(count), label: String(count) }))}
          onValueChange={(value: string | null) => {
            const count = batchCounts.find((candidate) => String(candidate) === value);
            if (count !== undefined) updateConfig('batchCount', count);
          }}
        >
          <SelectTrigger
            ref={batchButtonRef}
            aria-label={`Batch count: ${generationConfig.batchCount || 1}`}
            className={`${btnClass} min-w-0`}
          >
            <Layers width={14} height={14} />
            <span>{generationConfig.batchCount || 1}x</span>
          </SelectTrigger>
          <SelectContent side="top" align="start">
            {batchCounts.map((count) => (
              <SelectItem key={count} value={String(count)}>
                {count}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      <ToolbarProviderControls model={model} />
    </div>
  );
}

function ToolbarControls({ model }: { model: ToolbarModel }) {
  const {
    isRail,
    closeAllMenus,
    setIsNegativeOpen,
    setIsMobileControlsOpen,
    isContextOnly,
    isMobileControlsOpen,
    btnClass,
    requirement,
    railAction,
  } = model;
  return (
    <div
      className={
        isRail
          ? 'create-tool-footer'
          : 'studio-field pointer-events-auto flex w-full min-w-0 items-end justify-between gap-1 p-1 transition-colors duration-300 sm:w-auto sm:justify-start'
      }
    >
      {isRail ? null : (
        <Button
          variant="ghost"
          type="button"
          onClick={() => {
            closeAllMenus();
            setIsNegativeOpen(false);
            setIsMobileControlsOpen(true);
          }}
          aria-label={isContextOnly ? 'Open frame context controls' : 'Open generation controls'}
          aria-expanded={isMobileControlsOpen}
          className={`${btnClass} min-w-0 flex-1 sm:hidden`}
        >
          <SlidersHorizontal width={14} height={14} />
          <span>{isContextOnly ? 'Context' : 'Controls'}</span>
        </Button>
      )}

      {isRail && !isContextOnly ? <ToolbarRailOutput model={model} /> : null}
      <ToolbarMobileControls model={model} />

      {!isRail && requirement ? (
        <p id="generation-requirement" className="create-style-empty" role="status">
          {requirement.message}
        </p>
      ) : null}
      {isRail ? railAction : null}
      {isRail && !isContextOnly && model.outputSummary.includes(' · ') ? (
        <p className="create-output-summary studio-muted text-center text-sm">
          {model.outputSummary}
        </p>
      ) : null}
      {!isContextOnly ? <ToolbarGenerateAction model={model} /> : null}
      {isRail && !isContextOnly ? <ToolbarFooterStatus model={model} /> : null}
    </div>
  );
}

function ToolbarRailRatioField({ model }: { model: ToolbarModel }) {
  const {
    aspectRatioButtonRef,
    isAspectRatioOpen,
    generationConfig,
    formatOrientation,
    setIsAspectRatioOpen,
    setIsExecutionOpen,
    setIsSizeOpen,
    setIsBatchOpen,
    currentRatios,
    updateConfig,
    setPreviewRatio,
    showSizeControl,
  } = model;
  return (
    <div className="create-field">
      <span className="create-field-label" id="create-format-label">
        Format
      </span>
      <Select<string>
        modal={false}
        disabled={model.isGoogleUpscale}
        value={generationConfig.aspectRatio}
        open={isAspectRatioOpen}
        onOpenChange={(open) => {
          setIsAspectRatioOpen(open);
          if (open) {
            setIsExecutionOpen(false);
            setIsSizeOpen(false);
            setIsBatchOpen(false);
          } else setPreviewRatio(null);
        }}
        items={currentRatios.map((option) => ({
          value: option.ratio,
          label: `${option.ratio} · ${RATIO_ORIENTATION_LABELS[getRatioOrientation(option.ratio)]}`,
        }))}
        onValueChange={(value: string | null) => {
          const option = currentRatios.find((candidate) => candidate.ratio === value);
          if (!option) return;
          updateConfig('aspectRatio', option.ratio);
          setPreviewRatio(null);
        }}
      >
        <SelectTrigger
          ref={aspectRatioButtonRef}
          className="create-select-field min-w-0"
          aria-label={
            model.isGoogleUpscale
              ? 'Format: Match source'
              : `Format: ${generationConfig.aspectRatio}, ${formatOrientation}`
          }
        >
          <span className="create-ratio-symbol" aria-hidden="true">
            <span
              className="create-ratio-shape"
              style={getRatioShapeStyle(generationConfig.aspectRatio)}
            />
          </span>
          <span className="create-select-value">
            <strong id="create-format-value">
              {model.isGoogleUpscale ? 'Match source' : generationConfig.aspectRatio}
            </strong>
            <small id="create-format-orientation">
              {model.isGoogleUpscale ? 'Original format' : formatOrientation}
            </small>
          </span>
        </SelectTrigger>
        <SelectContent align="start" className="min-w-56" aria-label="Output format">
          {currentRatios.map((option) => (
            <SelectItem
              key={option.ratio}
              value={option.ratio}
              aria-label={`${option.ratio} · ${RATIO_ORIENTATION_LABELS[getRatioOrientation(option.ratio)]}`}
              onPointerEnter={() => setPreviewRatio(option.ratio)}
              onPointerLeave={() => setPreviewRatio(null)}
            >
              <span className="flex items-center gap-3">
                <span className="create-ratio-symbol" aria-hidden="true">
                  <span
                    className="create-ratio-shape"
                    style={getRatioShapeStyle(option.ratio, 31, 27)}
                  />
                </span>
                <span>
                  <strong>{option.ratio}</strong>
                  <small className="ml-2 text-muted-foreground">
                    {RATIO_ORIENTATION_LABELS[getRatioOrientation(option.ratio)]}
                  </small>
                </span>
              </span>
            </SelectItem>
          ))}
          <p className="px-2 py-1 text-xs text-muted-foreground">
            {showSizeControl
              ? 'Aspect ratio. Choose 1K, 2K, or 4K next to it.'
              : 'Aspect ratio, not resolution.'}
          </p>
        </SelectContent>
      </Select>
    </div>
  );
}

function ToolbarRailCountField({ model }: { model: ToolbarModel }) {
  const { currentBatch, updateConfig, maxOutputCount } = model;
  return (
    <div className="create-field">
      <label className="create-field-label" htmlFor="create-quantity-input">
        Images
      </label>
      <InputNumberField
        id="create-quantity-input"
        aria-label="Image count"
        decrementAriaLabel="Decrease image count"
        incrementAriaLabel="Increase image count"
        value={currentBatch}
        min={1}
        max={maxOutputCount}
        step={1}
        onValueChange={(value: number) => updateConfig('batchCount', value)}
        autoComplete="off"
      />
    </div>
  );
}

function ToolbarNegativePromptButton({ model }: { model: ToolbarModel }) {
  const {
    showCodexPromptTools,
    isNegativeOpen,
    generationConfig,
    setIsNegativeOpen,
    negativeInputRef,
  } = model;
  return showCodexPromptTools ? (
    <Tooltip content="Negative prompt">
      <Button
        variant="ghost"
        type="button"
        aria-label="Toggle negative prompt"
        aria-expanded={isNegativeOpen}
        aria-controls="create-negative-input"
        onClick={() => {
          setIsNegativeOpen(!isNegativeOpen);
          if (!isNegativeOpen) requestAnimationFrame(() => negativeInputRef.current?.focus());
        }}
        className={`create-icon-button ${isNegativeOpen || generationConfig.negativePrompt ? 'is-active' : ''}`}
      >
        <Ban width={15} height={15} aria-hidden="true" />
      </Button>
    </Tooltip>
  ) : null;
}

function ToolbarNegativePromptInput({ model }: { model: ToolbarModel }) {
  const {
    showCodexPromptTools,
    isNegativeOpen,
    negativeInputRef,
    generationConfig,
    updateConfig,
    setIsNegativeOpen,
  } = model;
  return showCodexPromptTools && isNegativeOpen ? (
    <Input
      ref={negativeInputRef}
      id="create-negative-input"
      aria-label="Negative prompt"
      type="text"
      className=" mt-1 w-full"
      style={{ height: 30, minHeight: 30 }}
      value={generationConfig.negativePrompt || ''}
      onChange={(event) => updateConfig('negativePrompt', event.target.value)}
      placeholder="Exclude: blurry, low quality, distortion…"
      onKeyDown={(event) => {
        if (event.key === 'Escape') setIsNegativeOpen(false);
      }}
    />
  ) : null;
}

function ToolbarUploadInput({ model }: { model: ToolbarModel }) {
  const { fileInputRef, onFileSelect } = model;
  return (
    <FileUploadInput
      ref={fileInputRef}
      onChange={onFileSelect}
      aria-label="Upload images"
      className="hidden"
      accept="image/*"
      multiple
    />
  );
}

function ToolbarPromptInput({ model }: { model: ToolbarModel }) {
  const {
    textareaRef,
    isRail,
    localPrompt,
    isScrambling,
    setIsInteracting,
    setIsPromptFocused,
    commitPrompt,
    closeAllMenus,
    setLocalPrompt,
    handleKeyDown,
    onFilesDrop,
    acceptRailImageDrop,
  } = model;
  const prompt = useWorkflowPromptState();
  const { promptStore } = React.useContext(RecipeWorkbenchContext);
  return (
    <LivePromptTextarea
      textareaRef={textareaRef}
      id={isRail ? 'create-prompt-input' : undefined}
      variant={isRail ? 'rail' : 'dock'}
      prompt={prompt?.value ?? localPrompt}
      isScrambling={isScrambling}
      isHidden={false}
      label={prompt?.label}
      placeholder={
        prompt?.placeholder ??
        (model.activeRecipe ? RECIPE_PROMPT_PLACEHOLDERS[model.activeRecipe] : undefined)
      }
      onFocus={() => {
        setIsInteracting(true);
        setIsPromptFocused(true);
      }}
      onBlur={() => {
        setIsPromptFocused(false);
        if (prompt) prompt.onChange(prompt.value);
        else commitPrompt();
        closeAllMenus();
      }}
      onChange={(e) => {
        const next = e.target.value;
        if (prompt) {
          promptStore.change(next);
          return;
        }
        setLocalPrompt(next);
        setIsInteracting(true);
      }}
      onKeyDown={handleKeyDown}
      onPaste={(e) => {
        const items = e.clipboardData?.items;
        if (!items) return;
        const files = Array.from(items as any as Iterable<DataTransferItem>).reduce<File[]>(
          (acc, item) => {
            if (!item.type.startsWith('image/')) return acc;
            const file = item.getAsFile();
            if (file !== null) acc.push(file);
            return acc;
          },
          [],
        );
        if (files.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          onFilesDrop(files);
        }
      }}
      onDrop={acceptRailImageDrop}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    />
  );
}

function ToolbarReferences({ model }: { model: ToolbarModel }) {
  const { sourceFirst, generationConfig, maxAttachments } = model;
  return (
    <div className="create-reference-area" aria-label="Reference images">
      <div className="create-reference-heading">
        <Tooltip content="Drop an image or paste it into the prompt.">
          <Button variant="ghost" type="button" className="cursor-help text-inherit">
            {sourceFirst ? 'Source image' : 'References'}
          </Button>
        </Tooltip>
        <span className="create-reference-count">
          {generationConfig.attachments.length} / {maxAttachments}
        </span>
      </div>
      <ToolbarReferenceList model={model} />
    </div>
  );
}

function useToolbarPrompt(prompt: string | undefined, updateConfig: ToolbarProps['updateConfig']) {
  const source = prompt || '';
  const [draft, setDraft] = useState({ source, value: source });
  const lastPushedPromptRef = useRef<string | null>(source);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  if (draft.source !== source) {
    setDraft({ source, value: source === lastPushedPromptRef.current ? draft.value : source });
  }
  useEffect(() => {
    if (source === lastPushedPromptRef.current) return;
    // Once another writer replaced the prompt, a later return to the last typed text (Undo) is
    // also theirs, not an echo of this composer's write.
    lastPushedPromptRef.current = null;
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, [source]);
  useEffect(
    () => () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    },
    [],
  );
  const pushPrompt = (value: string) => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = null;
    lastPushedPromptRef.current = value;
    updateConfig('prompt', value);
  };
  const setLocalPrompt = (value: string) => {
    setDraft({ source, value });
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => pushPrompt(value), 300);
  };
  return { localPrompt: draft.value, setLocalPrompt, commitPrompt: () => pushPrompt(draft.value) };
}

function useToolbarProvider(props: ToolbarProps) {
  const {
    activeProviderId,
    activeRecipe = null,
    generationConfig,
    activeProviderReadiness = PROVIDER_NOT_READY,
    codexModelCatalog,
    codexAvailableTransports,
    codexModelCatalogError,
    providerDefaultImageModel,
    antigravityModels: propAntigravityModels,
    antigravityDefaultModel: propAntigravityDefaultModel,
    updateConfig,
  } = props;
  const selectedCodexTransport: CodexExecutionTransport =
    activeProviderId === 'chatgpt' ? 'subscription_http' : 'codex_app_server';

  const providerChrome = useMemo(
    () =>
      buildComposerProviderProjection({
        providerId: activeProviderId,
        recipeId: activeRecipe,
        aspectRatio: generationConfig.aspectRatio,
        attachments: generationConfig.attachments,
        providerReadiness: activeProviderReadiness,
        codexModelCatalog,
        codexTransport: selectedCodexTransport,
        codexAvailableTransports,
        codexImageModel: resolveCodexHttpImageModel(
          generationConfig.codexImageModel ?? providerDefaultImageModel,
        ),
        googleImageModel: resolveGoogleImageModel(
          generationConfig.googleImageModel ?? providerDefaultImageModel,
        ),
        googleImageOptions: generationConfig.googleImageOptions,
        antigravityModels: propAntigravityModels,
        antigravityDefaultModel: propAntigravityDefaultModel ?? providerDefaultImageModel,
        antigravityModel: generationConfig.antigravityModel,
        antigravityReasoningEffort: generationConfig.antigravityReasoningEffort,
        executionModel: generationConfig.executionModel,
        executionReasoningEffort: generationConfig.executionReasoningEffort,
        executionSpeed: generationConfig.executionSpeed,
        imageSize: generationConfig.imageSize,
        catalogError: codexModelCatalogError,
      }),
    [
      activeProviderId,
      activeRecipe,
      codexModelCatalog,
      codexModelCatalogError,
      codexAvailableTransports,
      generationConfig.codexImageModel,
      generationConfig.googleImageModel,
      generationConfig.googleImageOptions,
      generationConfig.antigravityModel,
      generationConfig.antigravityReasoningEffort,
      providerDefaultImageModel,
      propAntigravityModels,
      propAntigravityDefaultModel,
      selectedCodexTransport,
      generationConfig.aspectRatio,
      generationConfig.attachments,
      generationConfig.executionModel,
      generationConfig.executionReasoningEffort,
      generationConfig.executionSpeed,
      generationConfig.imageSize,
      activeProviderReadiness,
    ],
  );
  const {
    generateBlock,
    ratios: currentRatios,
    showCodexPromptTools,
    showCodexModelChrome,
    showGoogleModelChrome,
    showAntigravityModelChrome,
    maxOutputCount,
    execution,
  } = providerChrome;
  const codexModels = execution.models;
  const selectedExecutionModel = execution.selectedModel;
  const executionReasoningOptions = execution.reasoningOptions;
  const executionSpeedOptions = execution.speedOptions;
  const executionImageModels = execution.imageModels;
  const selectedExecutionImageModel = execution.selectedImageModel;
  const googleImageModels = execution.googleImageModels;
  const selectedGoogleImageModel = execution.selectedGoogleImageModel;
  const googleImageSizes = execution.googleImageSizes;
  const selectedGoogleImageSize = execution.selectedGoogleImageSize;
  const antigravityModels = execution.antigravityModels;
  const selectedAntigravityModel = execution.selectedAntigravityModel;
  const antigravityDefaultModel = execution.antigravityDefaultModel;
  const antigravityReasoningEffort = execution.antigravityReasoningEffort;
  const executionImageSizeOptions = execution.imageSizeOptions;
  const selectedExecutionImageSize = execution.selectedImageSize;
  const showSizeControl = execution.showImageSizeControl;
  const executionSourceMessage = execution.sourceMessage;
  const executionSummary = execution.summary;
  const googleModeTag =
    selectedGoogleImageModel?.id === GOOGLE_NANO_BANANA_3_MODEL
      ? generationConfig.googleImageOptions?.operation === 'upscale'
        ? 'Upscale'
        : generationConfig.googleImageOptions?.operation === 'svg_layering'
          ? 'SVG'
          : generationConfig.googleImageOptions?.previousInteractionId?.trim()
            ? 'Chain'
            : null
      : null;
  const executionChipLabel = selectedGoogleImageModel
    ? [selectedGoogleImageModel.shortName, googleModeTag, selectedGoogleImageSize]
        .filter(Boolean)
        .join(' · ')
    : showAntigravityModelChrome
      ? [
          selectedAntigravityModel?.label.replace(/^Gemini\s+/i, '') ?? 'CLI default',
          antigravityReasoningEffort ? antigravityReasoningEffort.toUpperCase() : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : selectedExecutionImageModel
        ? selectedExecutionImageModel.shortName
        : formatCodexModelLabel(
            selectedExecutionModel?.id ?? generationConfig.executionModel,
            selectedExecutionModel?.displayName,
          );

  const isScrambling = false;

  const handleSelectExecutionModel = useCallback(
    (model: CodexModel) => {
      if (selectedCodexTransport === 'subscription_http') return;
      updateConfig('executionModel', model.id);
      updateConfig(
        'executionReasoningEffort',
        normalizeCodexReasoningEffort(model, generationConfig.executionReasoningEffort),
      );
      updateConfig('executionSpeed', normalizeCodexSpeed(model, generationConfig.executionSpeed));
    },
    [
      generationConfig.executionReasoningEffort,
      generationConfig.executionSpeed,
      selectedCodexTransport,
      updateConfig,
    ],
  );

  const handleSelectExecutionImageModel = useCallback(
    (model: CodexHttpImageModelOption) => {
      if (selectedCodexTransport !== 'subscription_http') return;
      updateConfig('codexImageModel', model.id);
    },
    [selectedCodexTransport, updateConfig],
  );

  const handleSelectExecutionImageSize = useCallback(
    (size: CodexHttpImageSizeTier) => {
      if (selectedCodexTransport !== 'subscription_http') return;
      updateConfig('imageSize', size);
    },
    [selectedCodexTransport, updateConfig],
  );

  const handleSelectGoogleImageModel = useCallback(
    (model: GoogleImageModelOption) => {
      updateConfig('googleImageModel', model.id);
      if (selectedGoogleImageSize && !model.sizes.includes(selectedGoogleImageSize)) {
        updateConfig('imageSize', model.sizes.includes('1K') ? '1K' : model.sizes[0]);
      }
    },
    [selectedGoogleImageSize, updateConfig],
  );

  const handleSelectGoogleImageSize = useCallback(
    (size: GoogleImageSize) => {
      updateConfig('imageSize', size);
    },
    [updateConfig],
  );

  const handleSelectAntigravityModel = useCallback(
    (modelId: string | undefined) => {
      updateConfig('antigravityModel', modelId);
    },
    [updateConfig],
  );

  const handleSelectAntigravityEffort = useCallback(
    (effort: string | undefined) => {
      updateConfig('antigravityReasoningEffort', effort);
    },
    [updateConfig],
  );

  const handleSelectExecutionSpeed = useCallback(
    (speed: CodexServiceTier) => {
      if (selectedCodexTransport === 'subscription_http') return;
      updateConfig('executionSpeed', normalizeCodexSpeed(selectedExecutionModel, speed));
    },
    [selectedCodexTransport, selectedExecutionModel, updateConfig],
  );

  return {
    generateBlock,
    selectedCodexTransport,
    maxOutputCount,
    executionImageSizeOptions,
    showCodexPromptTools,
    isScrambling,
    showSizeControl,
    currentRatios,
    selectedExecutionImageSize,
    handleSelectExecutionImageSize,
    showCodexModelChrome,
    showGoogleModelChrome,
    showAntigravityModelChrome,
    googleImageModels,
    selectedGoogleImageModel,
    googleImageSizes,
    selectedGoogleImageSize,
    handleSelectGoogleImageModel,
    handleSelectGoogleImageSize,
    antigravityModels,
    selectedAntigravityModel,
    antigravityDefaultModel,
    antigravityReasoningEffort,
    handleSelectAntigravityModel,
    handleSelectAntigravityEffort,
    executionSummary,
    executionChipLabel,
    selectedExecutionModel,
    codexModels,
    handleSelectExecutionModel,
    executionImageModels,
    selectedExecutionImageModel,
    handleSelectExecutionImageModel,
    executionReasoningOptions,
    executionSpeedOptions,
    handleSelectExecutionSpeed,
    executionSourceMessage,
  };
}

function ToolbarRailContext({ model }: { model: ToolbarModel }) {
  const prompt = useWorkflowPromptState();
  const {
    generationConfig,
    maxAttachments,
    composerDragDepth,
    setComposerDragDepth,
    acceptRailImageDrop,
    activeRecipe,
    activeProviderId,
    selectedCodexTransport,
    updateConfig,
  } = model;
  return (
    <>
      <section className="create-prompt-section" aria-label={prompt?.label ?? 'Prompt'}>
        <div className="create-section-header">
          <label htmlFor="create-prompt-input">{prompt?.label ?? 'Prompt'}</label>
        </div>
        <div data-composer-input className="create-composer">
          <ToolbarPromptInput model={model} />
        </div>
      </section>
      <section className="create-tool-block" aria-label="Attachments">
        <div className="create-section-header">
          <Tooltip content="Drop an image or paste it into the prompt.">
            <Button variant="ghost" type="button" className="cursor-help text-inherit">
              References
            </Button>
          </Tooltip>
          <span className="create-reference-count">
            {generationConfig.attachments.length} / {maxAttachments}
          </span>
        </div>
        <div
          className={`create-composer ${composerDragDepth > 0 ? 'is-dragover' : ''}`}
          onDragEnter={(event) => {
            if (
              !event.dataTransfer?.types.some(
                (type) => type === 'Files' || type === CATALOG_IMAGE_DRAG_TYPE,
              )
            )
              return;
            event.preventDefault();
            setComposerDragDepth((depth) => depth + 1);
          }}
          onDragOver={(event) => {
            if (
              !event.dataTransfer?.types.some(
                (type) => type === 'Files' || type === CATALOG_IMAGE_DRAG_TYPE,
              )
            )
              return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
          }}
          onDragLeave={() => setComposerDragDepth((depth) => Math.max(0, depth - 1))}
          onDrop={(event) => {
            setComposerDragDepth(0);
            void acceptRailImageDrop(event);
          }}
        >
          <div className="create-reference-area">
            <ToolbarReferenceList model={model} />
          </div>
        </div>
      </section>
      <OutputBackgroundControl
        config={{ ...generationConfig, recipeId: activeRecipe }}
        providerId={activeProviderId}
        googleImageModel={model.selectedGoogleImageModel?.id}
        transport={selectedCodexTransport}
        onChange={(value) => updateConfig('outputBackground', value)}
      />
    </>
  );
}

function ToolbarRailPrompt({ model }: { model: ToolbarModel }) {
  const prompt = useWorkflowPromptState();
  const {
    composerDragDepth,
    shouldShowQuickStartError,
    setComposerDragDepth,
    acceptRailImageDrop,
    showQuickStartErrorText,
    requirement,
  } = model;
  return (
    <section className="create-prompt-section" aria-label="Prompt">
      <div className="create-section-header">
        <label htmlFor="create-prompt-input">{prompt?.label ?? 'Prompt'}</label>
        <div className="create-prompt-tools">
          <ToolbarNegativePromptButton model={model} />
        </div>
      </div>
      <div
        data-composer-input
        className={`create-composer ${composerDragDepth > 0 ? 'is-dragover' : ''} ${shouldShowQuickStartError ? 'quick-start-error-frame' : ''}`}
        onDragEnter={(event) => {
          if (
            !event.dataTransfer?.types.some(
              (type) => type === 'Files' || type === CATALOG_IMAGE_DRAG_TYPE,
            )
          )
            return;
          event.preventDefault();
          setComposerDragDepth((depth) => depth + 1);
        }}
        onDragOver={(event) => {
          if (
            !event.dataTransfer?.types.some(
              (type) => type === 'Files' || type === CATALOG_IMAGE_DRAG_TYPE,
            )
          )
            return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        }}
        onDragLeave={() => setComposerDragDepth((depth) => Math.max(0, depth - 1))}
        onDrop={(event) => {
          setComposerDragDepth(0);
          void acceptRailImageDrop(event);
        }}
      >
        {showQuickStartErrorText ? (
          <div className="quick-start-error-float pointer-events-none absolute -top-5 left-4 z-[120] text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-danger)]">
            {requirement?.message ?? 'Add a prompt or image.'}
          </div>
        ) : null}
        <ToolbarPromptInput model={model} />
        <ToolbarActiveGoogleChips model={model} />
        <ToolbarReferences model={model} />
      </div>
      <ToolbarNegativePromptInput model={model} />
      {shouldShowQuickStartError ? (
        <p id="generation-requirement" className="create-prompt-error" role="status">
          {requirement?.message ?? 'Add a prompt or image.'}
        </p>
      ) : null}
    </section>
  );
}

function ToolbarExecutionPicker({ model }: { model: ToolbarModel }) {
  const {
    executionButtonRef,
    setIsExecutionOpen,
    isExecutionOpen,
    setIsAspectRatioOpen,
    setIsSizeOpen,
    setIsBatchOpen,
    activeProviderId,
    executionSummary,
    isRail,
    btnClass,
    executionChipLabel,
  } = model;
  const [hasOpened, setHasOpened] = useState(isExecutionOpen);
  if (isExecutionOpen && !hasOpened) setHasOpened(true);
  return (
    <div className="relative min-w-0">
      <Popover
        open={isExecutionOpen}
        onOpenChange={(open) => {
          setIsExecutionOpen(open);
          if (open) {
            setIsAspectRatioOpen(false);
            setIsSizeOpen(false);
            setIsBatchOpen(false);
          }
        }}
      >
        <PopoverTrigger
          render={<Button variant="ghost" />}
          ref={executionButtonRef}
          type="button"
          aria-label={`${
            activeProviderId === 'chatgpt'
              ? 'ChatGPT'
              : activeProviderId === 'google'
                ? 'Google'
                : activeProviderId === 'antigravity'
                  ? 'Antigravity'
                  : 'Codex'
          } task execution: ${executionSummary}`}
          aria-haspopup="dialog"
          aria-expanded={isExecutionOpen}
          className={isRail ? 'create-tool-chip' : btnClass}
        >
          {isRail ? null : <BrainCircuit width={14} height={14} />}
          {isRail ? (
            <span className="create-engine-copy">
              {activeProviderId !== 'chatgpt' &&
                activeProviderId !== 'google' &&
                activeProviderId !== 'antigravity' && (
                  <span className="create-engine-kicker">Model</span>
                )}
              <span className="create-engine-name">{executionChipLabel}</span>
            </span>
          ) : (
            <span className="min-w-0 truncate text-[length:var(--wbp-label)]">
              {executionSummary}
            </span>
          )}
          {isRail ? <ChevronDown width={12} height={12} aria-hidden="true" /> : null}
        </PopoverTrigger>
        <PopoverContent
          data-toolbar-popup
          side="top"
          align="end"
          aria-label="Image generation settings"
          className="create-execution-menu"
        >
          {hasOpened && (
            <React.Suspense
              fallback={
                <div className="create-execution-body" role="status">
                  Loading generation settings…
                </div>
              }
            >
              <ToolbarExecutionOptions model={model} />
            </React.Suspense>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function ToolbarMobileControls({ model }: { model: ToolbarModel }) {
  const { isRail, isMobileControlsOpen, isContextOnly, closeAllMenus, setIsMobileControlsOpen } =
    model;
  const [present, setPresent] = React.useState(isMobileControlsOpen);
  if (isMobileControlsOpen && !present) setPresent(true);
  const close = () => {
    closeAllMenus();
    setIsMobileControlsOpen(false);
  };
  useEffect(() => {
    if (!isMobileControlsOpen) return;
    const desktop = window.matchMedia('(min-width: 640px)');
    const handleChange = () => {
      if (desktop.matches) setIsMobileControlsOpen(false);
    };
    desktop.addEventListener('change', handleChange);
    return () => desktop.removeEventListener('change', handleChange);
  }, [isMobileControlsOpen, setIsMobileControlsOpen]);
  if (isRail)
    return (
      <div className="create-tool-execution">
        <ToolbarProviderControls model={model} />
      </div>
    );
  return (
    <>
      {!present && (
        <div className="hidden sm:flex sm:flex-row sm:items-end sm:gap-1">
          <ToolbarDockOutputOptions model={model} />
        </div>
      )}
      {present && (
        <React.Suspense fallback={null}>
          <ToolbarMobileSheet
            open={isMobileControlsOpen}
            isContextOnly={isContextOnly}
            onClose={close}
            onClosed={() => setPresent(false)}
          >
            <ToolbarDockOutputOptions model={model} />
          </ToolbarMobileSheet>
        </React.Suspense>
      )}
    </>
  );
}

function DeferredReferenceTray(props: React.ComponentProps<typeof ReferenceTray>) {
  const thumbs = props.density === 'thumbs';
  return (
    <React.Suspense
      fallback={
        <div className="reference-tray" role="status">
          <span className="sr-only">Loading image references…</span>
          {props.attachments.map((attachment) => (
            <div
              className={`reference-item${thumbs ? ' is-thumb' : ''}`}
              key={attachment.id}
              aria-hidden="true"
            >
              <span className="reference-item-preview" />
              {!thumbs && <span>{attachment.name}</span>}
            </div>
          ))}
        </div>
      }
    >
      <ReferenceTray {...props} />
    </React.Suspense>
  );
}

function ToolbarReferenceList({ model }: { model: ToolbarModel }) {
  const {
    hasAttachments,
    generationConfig,
    onOpenEditor,
    onRemoveAttachment,
    onFilesDrop,
    isNearLimit,
    fileInputRef,
  } = model;
  return (
    <div className="create-reference-list">
      {hasAttachments ? (
        <DeferredReferenceTray
          attachments={generationConfig.attachments}
          persistenceErrors={model.draftPersistence.referencePersistenceErrors}
          onRetryPersistence={model.draftPersistence.retryReferencePersistence}
          onEdit={onOpenEditor}
          onRemove={onRemoveAttachment}
          onFiles={onFilesDrop}
          density="thumbs"
        />
      ) : null}
      {isNearLimit ? null : (
        <Button
          variant="ghost"
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Add image reference"
          className="create-add-reference"
        >
          <Plus width={16} height={16} aria-hidden="true" />
          <span>Add</span>
        </Button>
      )}
    </div>
  );
}

function ToolbarActiveGoogleChips({ model }: { model: ToolbarModel }) {
  const { activeProviderId, selectedGoogleImageModel, generationConfig, updateConfig } = model;
  if (
    activeProviderId !== 'google' ||
    selectedGoogleImageModel?.id !== GOOGLE_NANO_BANANA_3_MODEL
  ) {
    return null;
  }
  const options = generationConfig.googleImageOptions;
  if (
    !options ||
    (!options.operation && !options.previousInteractionId?.trim() && !options.thinkingLevel)
  ) {
    return null;
  }
  return (
    <React.Suspense fallback={null}>
      <ToolbarActiveGoogleChipsLazy
        options={options}
        updateGoogleOptions={(next) => updateConfig('googleImageOptions', next)}
      />
    </React.Suspense>
  );
}

function ToolbarGenerateButton({ model }: { model: ToolbarModel }) {
  const {
    handleTriggerGenerate,
    generateBlock,
    requirement,
    isGenerating,
    isRail,
    generationStartTime,
    outputSummary,
  } = model;
  return (
    <Button
      variant="default"
      size="icon"
      type="button"
      onClick={handleTriggerGenerate}
      disabled={Boolean(generateBlock)}
      data-tooltip={generateBlock?.message ?? requirement?.message}
      aria-describedby={
        requirement ? 'generation-requirement' : generateBlock ? 'grok-generate-block' : undefined
      }
      data-studio-generate-button
      aria-label={isGenerating ? `Add to queue ${outputSummary}` : undefined}
      data-generate-active={isGenerating ? 'true' : 'false'}
      className={
        isRail
          ? `create-generate-button ${isGenerating ? 'is-busy' : ''}`
          : ' h-10 min-w-[8.75rem] cursor-pointer disabled:cursor-not-allowed  sm:ml-1'
      }
    >
      {isGenerating ? (
        <GenerationElapsedStatus startTime={generationStartTime} outputSummary={outputSummary} />
      ) : isRail ? (
        <>
          <Sparkles width={17} height={17} aria-hidden="true" />
          <span>{`Generate ${outputSummary.split(' · ')[0]}`}</span>
        </>
      ) : (
        <>
          <Wand2 width={14} height={14} aria-hidden="true" />
          <span>Generate</span>
        </>
      )}
    </Button>
  );
}
