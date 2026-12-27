import { draftInstructions } from '../lib/workflowControls';
import { providerMeetsRequirements } from '../packages/shared/src/providers/manifest';
import { neonProviderManifest } from '../packages/shared/src/providers/neon';
import { localizedServerText } from '../lib/serverText';
import {
  selectedNeonModel,
  neonModels,
  type NeonCatalog,
} from '../packages/shared/src/providers/neon';
import { ExtensionActionButtons } from './extensions/ViewActions';
import { FileUploadInput } from '@/components/ui/file-upload';
import { Button } from '@/components/ui/button';
import { createPortal } from 'react-dom';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { filterImageFiles } from '../hooks/useImageInputSurface';
import { useLatestRef } from '../hooks/useLatestRef';
import { useHelperSuggestions } from '../hooks/useHelpers';
import { HelperButton } from './prompt/HelperPopover';
import { enabledExtensionWorkflow, getExtensionRecipe } from '../lib/recipeIds';
import { useCodeExtensions } from '../lib/codeExtensionState';
import { canUseRecipe } from '../lib/recipeIdentity';
import { storedWorkflowTitle } from '../lib/libraryCardTitle';
import { getRecipePromptPlaceholder } from '../lib/recipeShellMetadata';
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
  getGenerationOutputSummary,
  resolveEffectivePrompt,
} from '../packages/shared/src/generationRequirements';
import { useGenerationDraft } from '../contexts/GenerationContext';
import {
  IconBan as Ban,
  IconBrain as BrainCircuit,
  IconChevronDown as ChevronDown,
  IconFolderFilled as FolderOpen,
  IconPhotoFilled as Photo,
  IconStack2Filled as Layers,
  IconCirclePlusFilled as PlusCircle,
  IconPlus as Plus,
  IconAdjustmentsHorizontalFilled as SlidersHorizontal,
  IconSparklesFilled as Sparkles,
  IconWandFilled as Wand2,
  IconX as X,
  IconBoltFilled as Zap,
} from '@tabler/icons-react';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import React from 'react';
import {
  formatCodexModelLabel,
  normalizeCodexReasoningEffort,
  normalizeCodexSpeed,
} from '../lib/codexExecution';
import { formatAntigravityModelShortLabel } from '../packages/shared/src/antigravityUsage';
import {
  buildComposerProviderProjection,
  customProviderModels,
  resolveComposerProviderKind,
  resolveProviderAspectRatio,
  resolveProviderImageSize,
  resolveProviderSupportsTransparentBackground,
  resolveRecipeProviderBlock,
  recipeRequirements,
} from '../lib/composerProviderProjection';
import { openStudioSettings } from '../lib/studioSettingsDomains';
import { resolveGenerationBackground } from '../lib/generationBackground';
import { getProviderManifest } from '../packages/shared/src/providers/registry';
import { supportsDirectGifGeneration } from '../packages/shared/src/openaiImageContract';
import { getActiveRecipeIndicator } from '../lib/activeRecipeIndicator';
import type {
  AntigravityModelOption,
  CodexModel,
  CodexModelCatalogResponse,
  CodexServiceTier,
  GenerationProviderId,
  Job,
} from '../packages/shared/src';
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
import { getRatioOrientation } from '../utils/imageGenSizing';
import Tooltip from './StudioTooltip';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { composerRequirement, effortLabel, outputFormatLabel } from '../lib/composerOptionLabels';
import { formatNumber, t as translate, useT } from '../lib/i18n';
import {
  unknownWildcardLists,
  useWildcardLists,
  useWildcardSettings,
  wildcardRankContext,
} from '../hooks/useWildcardLists';
import { useWildcardCombinations } from '../hooks/useWildcardCombinations';
import { mayHaveWildcards } from '../packages/shared/src/wildcards/fields';
import type { CatalogImage } from '../packages/shared/src';
import { takeReferenceMenuRequest } from '../lib/referenceMenuRequest';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/menu';
import type { WildcardMode } from '../packages/shared/src/wildcards/types';
import { PromptEditor } from './prompt/PromptEditor';
import { readSelectedStyleDraft } from './recipes/styleCompositionDraft';
import type { StudioCommandCenterProjection } from '../lib/commandCenterProjection';
import { ProviderQuickSwitch } from './header/ProviderQuickSwitch';

import { getRecipeComposerLayout, getRecipeOutputFidelity } from '../lib/recipeModules';
import { getRecipeReferenceRules } from '../lib/recipeModules/composerRules';
import { RatioGlyph } from './RatioGlyph';
import { RatioPicker } from './RatioPicker';
import { GenerationElapsedStatus, LivePromptTextarea } from './ToolbarLiveStatus';

const loadToolbarDeferred = () => import('./ToolbarExecutionOptions');
const ToolbarExecutionOptions = React.lazy(loadToolbarDeferred);
const ToolbarTuningOptions = React.lazy(() =>
  loadToolbarDeferred().then((m) => ({ default: m.ToolbarTuningOptions })),
);
const LibraryImagePicker = React.lazy(() => import('./LibraryImagePicker'));
const ToolbarMobileSheet = React.lazy(() =>
  loadToolbarDeferred().then((m) => ({ default: m.ToolbarMobileSheet })),
);
const ToolbarActiveGoogleChipsLazy = React.lazy(() =>
  loadToolbarDeferred().then((m) => ({ default: m.ToolbarActiveGoogleChips })),
);
const ToolbarRailSizeFieldLazy = React.lazy(() =>
  loadToolbarDeferred().then((m) => ({ default: m.ToolbarSizeField })),
);
const InputNumberField = React.lazy(() =>
  import('@/components/ui/number-field').then((m) => ({ default: m.InputNumberField })),
);
// Only prompts with wildcard tokens need the picks and the dice preview.
const WildcardPicksSelect = React.lazy(() =>
  import('./prompt/WildcardPicksSelect').then((m) => ({ default: m.WildcardPicksSelect })),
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
    options?: {
      preventModal?: boolean;
      useCurrentAttachments?: boolean;
      onJobCreated?: (job: Job) => void;
    },
  ) => void;
  isGenerating: boolean;
  generationStartTime: number | null;
  /** Why the last run failed, until the draft changes. */
  generationFailure?: GenerationFailure | null;
  /** How far the newest run is, one status for each image. */
  runProgress?: RunProgress | null;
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
  neonCatalog?: NeonCatalog;
  providerDefaultImageModel?: string | null;
  antigravityModels?: readonly AntigravityModelOption[];
  antigravityDefaultModel?: string | null;
  codexTransport?: CodexExecutionTransport;
  codexAvailableTransports?: readonly CodexExecutionTransport[];
  /** Readiness of `activeProviderId`; omitted means not ready. */
  activeProviderReadiness?: ProviderReadiness;
  commandCenter?: StudioCommandCenterProjection;
  onSelectProvider?: (providerId: GenerationProviderId) => Promise<void> | void;
  onOpenSettings?: () => void;
  activeRecipe?: ImageGenerationConfig['recipeId'];
  mode?: 'full' | 'context-only';
  railTools?: React.ReactNode;
  railAction?: React.ReactNode;
  layout?: 'dock' | 'rail';
}

const BATCH_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

import { useToastUi, useWorkspaceState } from '../contexts/GlobalContext';
import { useComfyModelBlock } from '../hooks/useComfyModelBlock';
import type { GenerationFailure } from '../hooks/useGenerationPipeline';
import { runProgressText, type RunProgress } from '../hooks/useRunProgress';
import { useStudioServerLost } from '../hooks/useStudioServerLost';
import { ComfySetupDialogSlot } from './ComfySetUpButton';

const ComposerBlockAction = React.lazy(() => import('./ComposerBlockAction'));
const ToolbarFailedRun = React.lazy(() => import('./ToolbarFailedRun'));

export const Toolbar: React.FC<ToolbarProps> = React.memo((props) => {
  const model = useToolbarController(props);
  return <ToolbarLayout model={model} />;
});

function useToolbarController(props: ToolbarProps) {
  const { t, language } = useT();
  useCodeExtensions();
  const draftPersistence = useGenerationDraft();
  const workbench = React.useContext(RecipeWorkbenchContext);
  const {
    generationConfig,
    updateConfig,
    onGenerate,
    isGenerating,
    generationStartTime,
    generationFailure,
    runProgress,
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
  const editorRef = useRef<HTMLDivElement>(null);
  const aspectRatioButtonRef = useRef<HTMLButtonElement>(null);
  const sizeButtonRef = useRef<HTMLButtonElement>(null);
  const batchButtonRef = useRef<HTMLButtonElement>(null);
  const negativeInputRef = useRef<HTMLDivElement>(null);
  const executionButtonRef = useRef<HTMLButtonElement>(null);
  const [footerEl, setFooterEl] = useState<HTMLDivElement | null>(null);

  const { localPrompt, setLocalPrompt, commitPrompt } = useToolbarPrompt(
    generationConfig.prompt,
    updateConfig,
  );
  const wildcardLists = useWildcardLists();
  const styleContext = useMemo(
    () => wildcardRankContext(readSelectedStyleDraft(generationConfig.recipeParams)),
    [generationConfig.recipeParams],
  );
  // Helpers that fit the styles, the workflow and the prompt's lists; the lists they recommend
  // join "For your styles" in the @ menu.
  const activeHelpers = useHelperSuggestions(
    styleContext,
    activeRecipe ?? generationConfig.recipeId ?? null,
    localPrompt,
  );
  const wildcardContext = useMemo(
    () =>
      activeHelpers.lists.length ? { ...styleContext, lists: activeHelpers.lists } : styleContext,
    [activeHelpers.lists, styleContext],
  );
  // How wildcard tokens pick for this run; null follows the Settings batch mode.
  const [wildcardMode, setWildcardMode] = useState<WildcardMode | null>(null);
  const wildcardDefaultMode = useWildcardSettings().batchMode;
  const instructions = draftInstructions(
    enabledExtensionWorkflow(activeRecipe ?? generationConfig.recipeId),
    {
      recipeId: activeRecipe ?? generationConfig.recipeId,
      recipeParams: generationConfig.recipeParams,
      negativePrompt: generationConfig.negativePrompt,
      prompt: localPrompt,
    },
  );
  const hasWildcardTokens = [localPrompt, ...instructions].some(mayHaveWildcards);
  const unknownWildcards = unknownWildcardLists(localPrompt, wildcardLists);
  // Every combination sets the number of images itself; the count field does not.
  const combinations = useWildcardCombinations(
    localPrompt,
    generationConfig.recipeParams,
    hasWildcardTokens && wildcardMode === 'everyCombination' && mode === 'full',
    instructions,
  );
  const [quickStartError, setQuickStartError] = useState(false);
  // The requirement Generate stopped on while the prompt has text, shown until it changes.
  const [requirementNotice, setRequirementNotice] = useState<string | null>(null);
  const [quickStartErrorScope, setQuickStartErrorScope] = useState<string | undefined>();
  const [isPromptFocused, setIsPromptFocused] = useState(false);

  // Menu States
  const [isAspectRatioOpen, setIsAspectRatioOpen] = useState(false);
  const [isExecutionOpen, setIsExecutionOpen] = useState(false);
  const [isTuningOpen, setIsTuningOpen] = useState(false);
  const [isSizeOpen, setIsSizeOpen] = useState(false);
  const [isBatchOpen, setIsBatchOpen] = useState(false);
  const [isMobileControlsOpen, setIsMobileControlsOpen] = useState(false);
  const [isNegativeOpen, setIsNegativeOpen] = useState(false);
  const [menuProviderId, setMenuProviderId] = useState(activeProviderId);
  if (menuProviderId !== activeProviderId) {
    setMenuProviderId(activeProviderId);
    setIsExecutionOpen(false);
    setIsTuningOpen(false);
    setIsAspectRatioOpen(false);
    setIsSizeOpen(false);
    setIsBatchOpen(false);
    setIsNegativeOpen(false);
  }

  // Logic AI Popover States
  const [composerDragDepth, setComposerDragDepth] = useState(0);

  const gatewayModels = props.neonCatalog?.images ?? neonModels;
  const gateway =
    activeProviderId === 'neon'
      ? (selectedNeonModel(
          gatewayModels,
          generationConfig.neonModel ?? props.providerDefaultImageModel,
        ) ?? neonModels[0])
      : undefined;
  const gatewaySize =
    gateway && generationConfig.imageSize && gateway.sizes.includes(generationConfig.imageSize)
      ? generationConfig.imageSize
      : '1K';
  const customModels = customProviderModels(activeProviderId);
  const customModel = customModels.length
    ? ([generationConfig.customModel, props.providerDefaultImageModel].find(
        (model) => model && customModels.includes(model),
      ) ?? customModels[0])
    : undefined;
  const outputImageModel = props.providerDefaultImageModel;
  const gifModelAvailable = supportsDirectGifGeneration(activeProviderId, outputImageModel);
  const canGenerateGif =
    gifModelAvailable &&
    (!activeRecipe || activeRecipe === 'styles') &&
    (!generationConfig.recipeParams?.task ||
      generationConfig.recipeParams.task === 'image_generate') &&
    generationConfig.attachments.length === 0 &&
    resolveGenerationBackground({ ...generationConfig, recipeId: activeRecipe }) !== 'transparent';

  const {
    controls,
    tuningControls,
    generateBlock: providerGenerateBlock,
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
  } = useToolbarProvider(props, canGenerateGif);
  // A ComfyUI provider whose server lacks model files or nodes cannot run yet.
  const {
    block: comfyModelBlock,
    choices: workflowChoices,
    onComfyStarted,
  } = useComfyModelBlock(
    activeProviderId,
    generationConfig.workflowControlValues?.[activeProviderId],
    props.activeProviderReadiness?.status === 'off',
  );
  // Nothing runs without the local server, so its loss comes before what the provider needs.
  const serverLost = useStudioServerLost() || commandCenter?.provider.status === 'offline';
  const {
    sourceFirst = false,
    ownsRail = false,
    ownsReferences,
    trackedAction,
  } = getRecipeComposerLayout(activeRecipe);
  const unavailable = activeRecipe && !canUseRecipe(activeRecipe);
  // Setting up an incompatible provider would still leave this workflow blocked.
  const providerMismatch =
    !serverLost &&
    layout === 'rail' &&
    mode === 'full' &&
    providerGenerateBlock &&
    providerGenerateBlock.code !== 'provider_settings_unknown' &&
    activeRecipe &&
    !unavailable &&
    !ownsRail
      ? resolveRecipeProviderBlock(activeProviderId, activeRecipe)
      : null;
  const requires = recipeRequirements(activeRecipe);
  const modelRequirements = {
    ...requires,
    minInputImages: Math.max(requires?.minInputImages ?? 0, generationConfig.attachments.length),
  };
  const compatibleModels = gateway
    ? gatewayModels.filter(
        (m) =>
          !m.locked && providerMeetsRequirements(neonProviderManifest, modelRequirements, m.id),
      )
    : [];
  const modelConflict =
    gateway &&
    !gateway.locked &&
    compatibleModels.length > 0 &&
    !compatibleModels.includes(gateway);
  const gatewayBlock: typeof providerGenerateBlock = modelConflict
    ? {
        code: 'workflow_model',
        short: t(
          generationConfig.attachments.length ? 'create.block.textOnly' : 'neon.incompatible',
        ),
        message: t('neon.choose', { models: compatibleModels.map((m) => m.short).join(', ') }),
      }
    : gateway && (gateway.locked || !gatewayModels.length)
      ? {
          code: 'neon_locked',
          action: 'setUp',
          short: t('neon.locked'),
          message: localizedServerText(gateway.locked, t('server.neon.absent')),
        }
      : null;
  const workflowBlock: typeof providerGenerateBlock = workbench.workflowIssue
    ? { code: 'workflow_input', message: workbench.workflowIssue }
    : null;
  const wildcardBlock: typeof providerGenerateBlock = combinations?.issue
    ? {
        code: 'wildcard_invalid',
        message: combinations.issue,
        short: t('composer.require.checkPrompt'),
      }
    : null;
  const generateBlock = serverLost
    ? {
        code: 'studio_offline',
        message: t('statusBar.serverOfflineTooltip'),
        short: t('statusBar.serverOffline'),
      }
    : unavailable
      ? {
          code: 'workflow_unavailable',
          message:
            getExtensionRecipe(activeRecipe)?.enabled === false
              ? t('extensions.view.workflowPaused')
              : t('extensions.view.workflowMissing', {
                  name: storedWorkflowTitle(activeRecipe) ?? activeRecipe,
                }),
        }
      : (gatewayBlock ??
        (providerMismatch
          ? { ...providerMismatch, short: t('create.block.incompatible') }
          : (providerGenerateBlock ??
            comfyModelBlock ??
            workflowBlock ??
            wildcardBlock ??
            (combinations?.tooMany && combinations.count !== null
              ? {
                  code: 'wildcard_limit',
                  message: t('wildcards.combinations.tooMany', {
                    count: combinations.count,
                    limit: combinations.limit,
                  }),
                  short: t('create.block.imageLimit', { max: combinations.limit }),
                }
              : null))));
  // The ComfyUI provider whose model download dialog is open.
  const [comfySetupFor, setComfySetupFor] = useState<string | null>(null);
  // The composer kind from the manifest decides which provider fields a job carries.
  const composerKind = resolveComposerProviderKind(activeProviderId);
  const canSelectGoogleOutputFormat =
    composerKind === 'google' &&
    selectedGoogleImageModel?.id === 'gemini-nano-banana-3' &&
    generationConfig.googleImageOptions?.operation !== 'svg_layering';
  const requiresLosslessPng =
    getRecipeOutputFidelity(activeRecipe) === 'registered' ||
    resolveGenerationBackground({ ...generationConfig, recipeId: activeRecipe }) === 'transparent';
  const outputFormatContext = JSON.stringify([
    activeWorkspaceId,
    interactionScope,
    activeProviderId,
    outputImageModel,
    activeRecipe,
    generationConfig.recipeParams?.task,
    generationConfig.googleImageOptions?.operation,
    resolveGenerationBackground({ ...generationConfig, recipeId: activeRecipe }),
    generationConfig.attachments.map((attachment) => attachment.id),
  ]);
  const [outputFormatSelection, setOutputFormatSelection] = useState<{
    context: string;
    mimeType: NonNullable<ImageGenerationConfig['outputMimeType']>;
  }>({ context: outputFormatContext, mimeType: 'image/png' });
  useEffect(() => {
    setOutputFormatSelection((current) =>
      current.context === outputFormatContext
        ? current
        : { context: outputFormatContext, mimeType: 'image/png' },
    );
  }, [outputFormatContext]);
  const selectedOutputMimeType =
    outputFormatSelection.context === outputFormatContext
      ? outputFormatSelection.mimeType
      : 'image/png';
  const outputMimeType: NonNullable<ImageGenerationConfig['outputMimeType']> = requiresLosslessPng
    ? 'image/png'
    : canGenerateGif
      ? selectedOutputMimeType
      : canSelectGoogleOutputFormat &&
          (selectedOutputMimeType === 'image/png' || selectedOutputMimeType === 'image/jpeg')
        ? selectedOutputMimeType
        : 'image/png';
  const selectOutputMimeType = (mimeType: NonNullable<ImageGenerationConfig['outputMimeType']>) =>
    setOutputFormatSelection({ context: outputFormatContext, mimeType });
  const showSizeControl = outputMimeType !== 'image/gif' && providerShowSizeControl;
  const closeAllMenus = useCallback(() => {
    setIsAspectRatioOpen(false);
    setIsExecutionOpen(false);
    setIsTuningOpen(false);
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
        ? translate('composer.ui.preservesBackground')
        : translate('composer.ui.needsTransparency'),
      'info',
    );
  }, [addToast, canRemoveBackground, isGoogleUpscale, removesBackground, updateConfig]);
  useEffect(() => {
    const ratio = gateway
      ? gateway.ratios.includes(generationConfig.aspectRatio)
        ? generationConfig.aspectRatio
        : '1:1'
      : resolveProviderAspectRatio(
          activeProviderId,
          generationConfig.aspectRatio,
          selectedGoogleImageModel?.id,
        );
    if (ratio !== generationConfig.aspectRatio) updateConfig('aspectRatio', ratio);
  }, [
    gateway,
    activeProviderId,
    generationConfig.aspectRatio,
    selectedGoogleImageModel?.id,
    updateConfig,
  ]);

  const requirement =
    isGoogleUpscale && generationConfig.googleImageOptions?.previousInteractionId?.trim()
      ? null
      : composerRequirement({
          ...generationConfig,
          recipeId: activeRecipe,
          prompt: localPrompt,
          referenceCount: generationConfig.attachments.length,
          unknownWildcards,
        });
  // A workflow (Camera View) or a provider that takes no images shows no reference area. Images
  // added for another provider stay in view, so the user can remove them.
  const takesReferences =
    (maxAttachments > 0 || generationConfig.attachments.length > 0) &&
    (!activeRecipe || getRecipeReferenceRules(activeRecipe)?.maxReferences !== 0);

  const batchAction = layout === 'rail' && !ownsRail ? trackedAction : undefined;
  const generateBatch = useCallback(
    (run?: { count: number; onJobCreated: (job: Job) => void }) => {
      if (generateBlock) return;
      if (requirement) {
        setQuickStartErrorScope(interactionScope);
        setQuickStartError(requirement.field === 'prompt');
        setRequirementNotice(requirement.message);
        const target =
          requirement.field === 'source'
            ? '[data-add-reference]'
            : requirement.field === 'styles'
              ? '[data-open-style-catalog]:not([hidden])'
              : '[data-prompt-editor]';
        containerRef.current?.querySelector<HTMLElement>(target)?.focus();
        return;
      }
      const trimmedPrompt = resolveEffectivePrompt({
        ...generationConfig,
        recipeId: activeRecipe,
        prompt: localPrompt,
        referenceCount: generationConfig.attachments.length,
      });
      // Force sync immediately before generating
      commitPrompt();
      onGenerate(
        trimmedPrompt,
        {
          recipeId: activeRecipe,
          codexTransport: selectedCodexTransport,
          ...(gateway && { neonModel: gateway.id }),
          customModel,
          imageSize: gateway
            ? gatewaySize
            : composerKind === 'google'
              ? (selectedGoogleImageSize ?? '1K')
              : resolveProviderImageSize(activeProviderId, generationConfig.imageSize),
          batchCount: Math.min(run?.count ?? (generationConfig.batchCount || 1), maxOutputCount),
          ...(hasWildcardTokens && wildcardMode && { wildcardMode }),
          outputMimeType,
          ...(composerKind === 'chatgpt'
            ? {
                codexImageModel: resolveCodexHttpImageModel(
                  generationConfig.codexImageModel ?? props.providerDefaultImageModel,
                ),
              }
            : {}),
          ...(composerKind === 'google'
            ? {
                googleImageModel: resolveGoogleImageModel(
                  generationConfig.googleImageModel ?? props.providerDefaultImageModel,
                ),
                ...(selectedGoogleImageModel?.id === GOOGLE_NANO_BANANA_3_MODEL
                  ? { googleImageOptions: generationConfig.googleImageOptions }
                  : {}),
              }
            : {}),
          ...(composerKind === 'antigravity'
            ? {
                antigravityModel: generationConfig.antigravityModel,
                antigravityReasoningEffort: generationConfig.antigravityReasoningEffort,
              }
            : {}),
        },
        { preventModal: true, ...(run && { onJobCreated: run.onJobCreated }) },
      );

      closeAllMenus();
      setIsNegativeOpen(false);
      setIsMobileControlsOpen(false);
    },
    [
      gateway,
      gatewaySize,
      customModel,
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
      selectedGoogleImageModel?.id,
      selectedGoogleImageSize,
      props.providerDefaultImageModel,
      maxOutputCount,
      generationConfig.recipeParams,
      onGenerate,
      selectedCodexTransport,
      closeAllMenus,
      interactionScope,
      generateBlock,
    ],
  );

  const handleTriggerGenerate = () => generateBatch();
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (layout === 'rail') return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleTriggerGenerate();
    }
  };

  const generateFromShortcut = useEffectEvent(() => {
    if (mode === 'context-only' || batchAction) {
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
  const generateBlockMessage =
    mode === 'context-only' || batchAction ? (generateBlock?.message ?? null) : null;
  const generateBlockShort = generateBlock?.short ?? generateBlockMessage;
  const generateBlockAction = generateBlock?.action ?? null;
  const { setGenerateBlock } = workbench;
  useEffect(() => {
    if (!setGenerateBlock) return;
    setGenerateBlock(
      generateBlockMessage,
      generateBlockShort ? { short: generateBlockShort, action: generateBlockAction } : null,
    );
    return () => setGenerateBlock(null);
  }, [setGenerateBlock, generateBlockMessage, generateBlockShort, generateBlockAction]);

  const btnClass =
    'studio-ghost-control min-h-(--control-height-lg) w-full touch-manipulation sm:w-auto flex items-center justify-center gap-2 px-3 text-[length:var(--wbp-label)] font-semibold leading-none tracking-normal transition-[color,background-color,border-color,opacity,scale] hover:text-[color:var(--wb-ink)] disabled:opacity-30 group whitespace-nowrap cursor-pointer';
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
  if (requirementNotice && requirement?.message !== requirementNotice) setRequirementNotice(null);
  const showRequirementNotice = Boolean(
    requirementNotice && !shouldShowQuickStartError && hasQuickStartInput,
  );
  const isRail = layout === 'rail';
  const currentBatch = Math.min(generationConfig.batchCount || 1, maxOutputCount);
  const outputCount = combinations ? combinations.count : currentBatch;
  const batchCounts = BATCH_COUNTS.filter((count) => count <= maxOutputCount);
  const makesModel = enabledExtensionWorkflow(activeRecipe)?.tasks.default === 'model_generate';
  let outputLabel: string;
  const outputDetails: string[] = [];
  if (makesModel) {
    outputLabel = t('jobs.task.model_generate');
  } else if (outputCount === null || combinations?.tooMany || wildcardBlock) {
    outputLabel = t('create.output.everyCombination');
  } else if (isGoogleUpscale && !activeRecipe) {
    outputLabel = generationConfig.googleImageOptions?.previousInteractionId?.trim()
      ? t('create.output.upscaledPrevious')
      : t('create.output.upscaled', { count: generationConfig.attachments.length });
  } else if (
    selectedGoogleImageModel?.id === GOOGLE_NANO_BANANA_3_MODEL &&
    generationConfig.googleImageOptions?.operation === 'svg_layering'
  ) {
    outputLabel = t('create.output.layeredSvg');
    outputDetails.push(t('create.output.pngPreview'));
  } else if (outputMimeType === 'image/gif') {
    outputLabel = t('create.output.animatedGif', { count: outputCount });
  } else {
    const { kind, count, cells } = getGenerationOutputSummary(
      activeRecipe,
      generationConfig.recipeParams,
      outputCount,
    );
    const names = enabledExtensionWorkflow(activeRecipe)?.output?.names;
    const form = (language === 'es' ? names?.es : undefined) ?? names?.en;
    outputLabel = form
      ? count + ' ' + (count === 1 ? form.one : form.many)
      : t(`create.output.${kind}`, { count });
    if (cells)
      outputDetails.push(
        t(kind === 'storyboards' ? 'create.output.scenes' : 'create.output.cells', {
          count: cells,
        }),
      );
    if (form || kind !== 'images') outputDetails.push(t('create.output.files', { count }));
  }
  const outputSummary = [outputLabel, ...outputDetails].join(' · ');
  const formatOrientation = t(`ratio.group.${getRatioOrientation(generationConfig.aspectRatio)}`);
  const shortcutHint =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.userAgent)
      ? '⌘ ↵'
      : 'Ctrl ↵';
  // A used-up ChatGPT window that spends credits warns here; a stopped state is a generate block.
  const providerUsage = composerKind === 'chatgpt' ? props.activeProviderReadiness?.usage : null;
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
  const addLibraryReferences = useCallback(
    (entries: CatalogImage[]) =>
      updateConfig(
        'attachments',
        [
          ...attachmentsRef.current,
          ...entries.map((entry) =>
            buildGeneratedImageContextAttachment(materializeCatalogEntryImage(entry)),
          ),
        ].slice(0, maxAttachments),
      ),
    [maxAttachments, updateConfig],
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
          if (entry.sourceExists === false)
            throw new Error(translate('composer.ui.missingOriginal'));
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
            error instanceof Error ? error.message : translate('composer.ui.sourceError'),
            'error',
          );
        } finally {
          dropInFlight.current = false;
        }
        return;
      }
      const files = filterImageFiles(event.dataTransfer.files, () =>
        addToast(translate('create.dropZone.unsupported'), 'warning'),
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

  const outputFormats = getProviderManifest(activeProviderId)?.ui.outputFormats;
  const tuningNotes: string[] = [];
  if (gateway && gatewaySize !== '1K') tuningNotes.push(gatewaySize);
  if (tuningControls.includes('background') && removesBackground) {
    tuningNotes.push(translate('composer.ui.transparent'));
  }
  if (composerKind === 'codex' && selectedCodexTransport !== 'subscription_http') {
    const defaultReasoning = selectedExecutionModel?.defaultReasoningEffort ?? 'medium';
    if (
      generationConfig.executionReasoningEffort &&
      generationConfig.executionReasoningEffort !== 'provider_default' &&
      generationConfig.executionReasoningEffort !== defaultReasoning
    ) {
      tuningNotes.push(
        translate('composer.ui.reasoningValue', {
          level: effortLabel(generationConfig.executionReasoningEffort),
        }),
      );
    }
    if (generationConfig.executionSpeed && generationConfig.executionSpeed !== 'standard') {
      tuningNotes.push(t('composer.options.fast'));
    }
  }
  if (composerKind === 'google') {
    const defaultSize = isGoogleUpscale ? '2K' : '1K';
    if (
      tuningControls.includes('size') &&
      selectedGoogleImageSize &&
      selectedGoogleImageSize !== defaultSize
    ) {
      tuningNotes.push(selectedGoogleImageSize);
    }
    if (tuningControls.includes('operation') && generationConfig.googleImageOptions?.operation) {
      tuningNotes.push(
        generationConfig.googleImageOptions.operation === 'upscale'
          ? t('composer.options.operation.upscale')
          : t('composer.options.operation.svg'),
      );
    }
    if (
      tuningControls.includes('thinking') &&
      generationConfig.googleImageOptions?.thinkingLevel &&
      !isGoogleUpscale
    ) {
      tuningNotes.push(
        translate('composer.ui.thinkingValue', {
          level: effortLabel(generationConfig.googleImageOptions.thinkingLevel),
        }),
      );
    }
    if (
      tuningControls.includes('interaction') &&
      generationConfig.googleImageOptions?.previousInteractionId?.trim()
    ) {
      tuningNotes.push(translate('composer.ui.chain'));
    }
    if (tuningControls.includes('outputFormat') && outputMimeType === 'image/jpeg') {
      tuningNotes.push('JPEG');
    }
  }
  if (composerKind === 'antigravity' && antigravityReasoningEffort) {
    tuningNotes.push(
      translate('composer.ui.reasoningValue', { level: effortLabel(antigravityReasoningEffort) }),
    );
  }
  // The first output format is the provider default; another choice shows its label.
  const outputFormat = outputFormats?.find((format) => format.value === outputMimeType);
  if (outputFormats && outputFormat && outputFormat !== outputFormats[0]) {
    tuningNotes.push(outputFormatLabel(activeProviderId, outputFormat));
  }
  const hasActiveTuning = tuningNotes.length > 0;
  const tuningTooltip = hasActiveTuning
    ? translate('composer.ui.providerDetail', { notes: tuningNotes.join(' · ') })
    : translate('composer.ui.providerOptions');

  return {
    gateway,
    gatewayModels,
    compatibleModels,
    modelConflict,
    catalogSource: props.neonCatalog?.source,
    gatewaySize,
    controls,
    tuningControls,
    hasActiveTuning,
    tuningTooltip,
    footerEl,
    workflowFooterHost: workbench.workflowFooterHost,
    setFooterEl,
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
    editorRef,
    addToast,
    isRail,
    localPrompt,
    setLocalPrompt,
    commitPrompt,
    isScrambling,
    isContextOnly,
    ownsRail,
    setIsInteracting,
    setIsPromptFocused,
    closeAllMenus,
    handleKeyDown,
    onFilesDrop,
    acceptRailImageDrop,
    sourceFirst,
    takesReferences,
    activeWorkspaceId,
    addLibraryReferences,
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
    showRequirementNotice,
    wildcardContext,
    wildcardMode,
    setWildcardMode,
    wildcardDefaultMode,
    hasWildcardTokens,
    unknownWildcards,
    activeHelpers,
    requirement,
    showSizeControl,
    aspectRatioButtonRef,
    isAspectRatioOpen,
    formatOrientation,
    setIsAspectRatioOpen,
    setIsExecutionOpen,
    setIsTuningOpen,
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
    combinations,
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
    isTuningOpen,
    customModels,
    customModel,
    executionSummary: gateway
      ? `${gateway.label} · ${gatewaySize}`
      : (customModel ?? executionSummary),
    executionChipLabel:
      gateway && !gatewayModels.length
        ? t('neon.empty')
        : (gateway?.short ?? customModel ?? executionChipLabel),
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
    providerMismatch,
    onComfyStarted,
    workflowChoices,
    comfySetupFor,
    setComfySetupFor,
    handleTriggerGenerate,
    generateBatch,
    batchAction,
    ownsReferences,
    isGenerating,
    generationStartTime,
    generationFailure,
    runProgress,
    makesModel,
    outputLabel,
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
          ? 'create-tool-composer relative z-50 flex h-full min-h-0 min-w-0 w-full flex-col'
          : 'w-full flex flex-col justify-end z-50 transition-colors duration-200 ease-out relative'
      }
    >
      {isRail ? null : (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[106px] bg-[color:var(--wb-panel)] sm:h-[56px]" />
      )}
      <ToolbarDraftPersistence model={model} />
      <ComfySetupDialogSlot
        providerId={model.comfySetupFor}
        onClose={() => model.setComfySetupFor(null)}
      />

      <div
        className={
          isRail
            ? 'relative z-10 flex min-h-0 min-w-0 w-full flex-1 flex-col'
            : 'relative z-10 flex w-full flex-col items-stretch gap-1 px-2 py-1.5 sm:flex-row sm:items-end sm:gap-1.5'
        }
      >
        <ToolbarUploadInput model={model} />

        {isRail ? <ToolbarRail model={model} /> : <ToolbarDockPrompt model={model} />}

        {isRail && model.workflowFooterHost ? (
          createPortal(<ToolbarControls model={model} />, model.workflowFooterHost)
        ) : (
          <ToolbarControls model={model} />
        )}
        {generateBlock && !isRail ? (
          <p
            id="grok-generate-block"
            role="status"
            className="order-first mt-0 flex max-w-xl flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-medium leading-relaxed text-[color:var(--wb-warning)] sm:order-none sm:mt-2"
          >
            {generateBlock.short ?? generateBlock.message}
            <ToolbarBlockAction model={model} />
          </p>
        ) : null}
      </div>

      {/* Key Selector Popover (External) */}
      {hasOpenedKeyPopover && (
        <React.Suspense
          fallback={
            <span role="status" className="sr-only">
              {translate('composer.ui.loadingSession')}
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
          {translate('composer.ui.retryDraft')}
        </Button>
        <Button
          variant="ghost"
          type="button"
          onClick={() => downloadDraftCopy(promptStore.get()?.value ?? model.localPrompt)}
        >
          {translate('composer.ui.saveDraftCopy')}
        </Button>
      </div>
    </div>
  );
}

/** The notice under the prompt: lists that do not exist, and variables used before their definition. */
function unknownWildcardNotice(names: readonly string[], separator = ' ') {
  const variables = names.filter((name) => name.startsWith('$'));
  const lists = names.filter((name) => !name.startsWith('$'));
  return [
    lists.length && translate('wildcards.unknownLists', { lists: lists.join(', ') }),
    variables.length && translate('wildcards.unknownVariables', { names: variables.join(', ') }),
  ]
    .filter(Boolean)
    .join(separator);
}

function ToolbarWildcardPicks({ model }: { model: ToolbarModel }) {
  return (
    <React.Suspense
      fallback={
        // The row keeps its height while its code loads.
        <div className="create-wildcard-picks" aria-hidden="true">
          <span className="create-wildcard-picks-trigger" />
        </div>
      }
    >
      <WildcardPicksSelect
        mode={model.wildcardMode}
        defaultMode={model.wildcardDefaultMode}
        onChange={model.setWildcardMode}
        prompt={model.localPrompt}
        context={model.wildcardContext}
        problem={unknownWildcardNotice(model.unknownWildcards) || null}
      />
    </React.Suspense>
  );
}

function ToolbarRailOutput({ model }: { model: ToolbarModel }) {
  const { controls } = model;
  return (
    <div className="create-output-grid">
      {controls.includes('ratio') ? <ToolbarRailRatioField model={model} /> : null}
      {controls.includes('count') ? <ToolbarRailCountField model={model} /> : null}
      {model.hasWildcardTokens ? <ToolbarWildcardPicks model={model} /> : null}
    </div>
  );
}

function ToolbarRail({ model }: { model: ToolbarModel }) {
  const { toolScrollRef, isContextOnly, railTools } = model;
  if (isContextOnly) {
    return (
      <div key="context" ref={toolScrollRef} className="create-tool-scroll min-h-0 min-w-0 flex-1">
        {railTools}
        {!model.ownsRail && <ToolbarRailContext model={model} />}
      </div>
    );
  }
  return (
    <div key="full" className="create-tool-body min-h-0 min-w-0 flex-1">
      <div className="create-tool-primary min-w-0">
        <ToolbarRailPrompt model={model} />
      </div>
      <div ref={toolScrollRef} className="create-tool-scroll min-h-0 min-w-0 flex-1">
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
            {requirement?.message ?? translate('composer.ui.addPrompt')}
          </div>
        )}
        <AddReferenceMenu
          model={model}
          disabled={isNearLimit}
          tooltip={translate('composer.ui.addImage')}
          className={iconBtnClass}
        >
          <PlusCircle width={17} height={17} />
        </AddReferenceMenu>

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
            aria-label={translate('composer.ui.activeWorkflow', {
              title: activeRecipeIndicator.title,
              summary: activeRecipeIndicator.summary,
            })}
            data-tooltip-title={activeRecipeIndicator.title}
            data-tooltip={activeRecipeIndicator.summary}
            className={`group flex h-10 min-h-10 min-w-[6rem] max-w-[10.75rem] flex-[0_1_10.75rem] items-center gap-1.5 overflow-hidden rounded-[var(--wb-radius)] border px-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] transition-[border-color,background-color,box-shadow] hover:shadow-[0_0_18px_rgba(255,255,255,0.05)] sm:flex-[0_0_10.75rem] ${activeRecipeIndicator.toneClassName}`}
          >
            <span
              className={`h-5 w-1 shrink-0 rounded-[var(--wb-radius)] shadow-[0_0_12px_currentColor] ${activeRecipeIndicator.dotClassName}`}
            />
            <span className="min-w-0">
              <span className="block text-[length:var(--wbp-label)] font-semibold leading-none tracking-[0.12em] opacity-60">
                {translate('create.workflow.name')}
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
            {translate('composer.ui.refHelp')}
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
          <HelperButton active={model.activeHelpers} />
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
    onOpenSettings,
    btnClass,
    showCodexModelChrome,
    showGoogleModelChrome,
    showAntigravityModelChrome,
    activeProviderId,
    controls,
  } = model;
  const hasModelChip =
    model.customModels.length > 0 ||
    (controls.includes('model') &&
      (!!model.gateway ||
        showCodexModelChrome ||
        showGoogleModelChrome ||
        showAntigravityModelChrome));
  return (
    <div className={isRail ? 'create-tool-provider-row' : 'contents'}>
      {commandCenter && onSelectProvider ? (
        <ProviderQuickSwitch
          provider={commandCenter.provider}
          providerOptions={commandCenter.providerOptions}
          compactMode={commandCenter.compactMode}
          hasSiblingChip={hasModelChip}
          onSelectProvider={onSelectProvider}
          onOpenSettings={onOpenSettings}
          placement="top-left"
          showLabel
          variant={isRail ? 'rail' : 'toolbar'}
          className={isRail ? 'min-w-0' : undefined}
          triggerClassName={isRail ? 'create-tool-chip' : btnClass}
        />
      ) : null}

      {hasModelChip ? (
        <ToolbarExecutionPicker model={model} />
      ) : commandCenter && onSelectProvider ? null : (
        <div
          role="status"
          aria-label={translate('composer.ui.providerName', {
            provider: providerBrandChipLabel(activeProviderId),
          })}
          data-tooltip={translate('composer.ui.provider')}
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

function requirementDetail(model: ToolbarModel) {
  return model.requirement?.field === 'prompt' && model.unknownWildcards.length
    ? unknownWildcardNotice(model.unknownWildcards, '\n')
    : model.requirement?.message;
}

function ToolbarGenerateAction({ model }: { model: ToolbarModel }) {
  const { generateBlock, isRail, outputLabel, outputSummary } = model;
  return (
    <Tooltip
      content={generateBlock?.message || requirementDetail(model) || outputSummary}
      position="top"
      className={isRail ? 'flex-1 min-w-0' : undefined}
      hidden={isRail && !generateBlock && !model.requirement && outputLabel === outputSummary}
    >
      <ToolbarGenerateButton model={model} />
    </Tooltip>
  );
}

function ToolbarBlockAction({ model }: { model: ToolbarModel }) {
  if (model.modelConflict)
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => model.setIsExecutionOpen(true)}
      >
        {translate('neon.change')}
      </Button>
    );
  if (model.providerMismatch) {
    const { activeRecipe, commandCenter, generationConfig, onSelectProvider } = model;
    const choice =
      onSelectProvider &&
      commandCenter?.providerOptions.find(
        (option) =>
          option.canExecute &&
          !resolveRecipeProviderBlock(
            option.id,
            activeRecipe,
            generationConfig.googleImageModel,
            generationConfig.googleImageOptions,
          ),
      );
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() =>
          choice ? void onSelectProvider(choice.id) : openStudioSettings('providers', 'accounts')
        }
      >
        {choice
          ? translate('create.block.useProvider', { provider: choice.shortLabel })
          : translate('settings.nav.providers')}
      </Button>
    );
  }
  // Offline has no repair button. Loading its chunk while disconnected would break Create.
  if (model.generateBlock?.code === 'studio_offline') return null;
  if (model.generateBlock?.code === 'wildcard_limit')
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        data-tooltip={translate('wildcards.picks.perImageTip')}
        onClick={() => model.setWildcardMode('perImage')}
      >
        {translate('wildcards.combinations.usePerImage')}
      </Button>
    );
  return model.generateBlock ? (
    <React.Suspense fallback={null}>
      <ComposerBlockAction
        block={model.generateBlock}
        providerId={model.activeProviderId}
        onComfySetUp={model.setComfySetupFor}
        onComfyStarted={model.onComfyStarted}
      />
    </React.Suspense>
  ) : null;
}

/** One state in a few words. Its tooltip says the rest. */
function ToolbarFooterStatus({ model }: { model: ToolbarModel }) {
  const {
    generateBlock,
    requirement,
    shouldShowQuickStartError,
    isGenerating,
    generationFailure,
    runProgress,
    shortcutHint,
    usageNotice,
  } = model;
  const isBusy = isGenerating || Boolean(runProgress?.isActive);
  const failedRun =
    generationFailure?.batchId && runProgress?.batchId === generationFailure.batchId
      ? runProgress
      : null;
  const status = generateBlock
    ? {
        id: 'grok-generate-block',
        tone: generateBlock.code === 'comfy_not_running' ? 'is-off' : 'is-warning',
        text: generateBlock.short ?? generateBlock.message,
        detail: generateBlock.message,
      }
    : isBusy
      ? {
          tone: 'is-busy',
          text: runProgress?.isActive
            ? runProgressText(runProgress)
            : translate('create.run.waiting'),
          detail: translate('create.live.queueMore'),
        }
      : requirement
        ? // The prompt field already shows it after a try without a prompt.
          shouldShowQuickStartError
          ? null
          : {
              id: 'generation-requirement',
              tone: 'is-waiting',
              text:
                requirement.short ??
                (requirement.message === translate('composer.ui.addPrompt')
                  ? requirement.message.replace(/\.$/, '')
                  : translate(
                      requirement.field === 'source'
                        ? 'composer.require.checkSource'
                        : requirement.field === 'styles'
                          ? 'composer.require.checkStyles'
                          : 'composer.require.checkPrompt',
                    )),
              detail: requirementDetail(model),
            }
        : generationFailure && failedRun?.failed !== 0
          ? {
              tone: 'is-failed',
              text: !failedRun
                ? translate('create.live.lastFailed')
                : failedRun.statuses.length > 1
                  ? translate('activity.failedOf', {
                      count: failedRun.failed,
                      total: failedRun.statuses.length,
                    })
                  : translate('create.live.failedOne'),
              detail: failedRun?.failureReason ?? generationFailure.message,
            }
          : usageNotice
            ? {
                tone: 'is-warning',
                text: translate('usageCopy.spendsShort'),
                detail: usageNotice,
              }
            : model.combinations?.count === null
              ? { tone: 'is-waiting', text: translate('wildcards.combinations.counting') }
              : { tone: 'is-ready', text: translate('create.live.readyToGenerate') };
  const failedBatchId = status?.tone === 'is-failed' ? generationFailure?.batchId : null;
  const hidesShortcut = isBusy || Boolean(generateBlock || failedBatchId);
  return (
    <div className="create-footer-meta">
      {status ? (
        <span
          className={`create-local-status ${status.tone}`}
          data-tooltip={status.detail}
          data-tooltip-title={
            requirement && !generateBlock ? translate('create.live.generate') : status.text
          }
          tabIndex={status.detail ? 0 : undefined}
        >
          <span className="create-status-dot" aria-hidden="true" />
          <span id={status.id} role={status.tone === 'is-ready' ? undefined : 'status'}>
            {status.text}
            {status.detail && status.detail.replace(/\.$/, '') !== status.text ? (
              <span className="sr-only">. {status.detail}</span>
            ) : null}
          </span>
        </span>
      ) : null}
      <ToolbarBlockAction model={model} />
      {failedBatchId ? (
        <React.Suspense fallback={null}>
          <ToolbarFailedRun
            key={failedBatchId}
            batchId={failedBatchId}
            revision={failedRun?.statuses.join() ?? ''}
          />
        </React.Suspense>
      ) : null}
      <kbd
        className="create-shortcut-hint"
        hidden={hidesShortcut}
        aria-hidden={hidesShortcut || undefined}
      >
        {shortcutHint}
      </kbd>
    </div>
  );
}

function ToolbarDockOutputOptions({ model }: { model: ToolbarModel }) {
  const {
    isRail,
    controls,
    tuningControls,
    generationConfig,
    updateConfig,
    isContextOnly,
    setIsAspectRatioOpen,
    isAspectRatioOpen,
    setIsExecutionOpen,
    setIsTuningOpen,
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
      {isRail || isContextOnly || !controls.includes('ratio') ? null : (
        <RatioPicker
          ratios={currentRatios}
          value={generationConfig.aspectRatio}
          disabled={model.isGoogleUpscale}
          open={isAspectRatioOpen}
          align="start"
          aria-label={
            model.isGoogleUpscale
              ? translate('composer.ui.matchRatio')
              : translate('ratio.aspectRatioValue', {
                  ratio: generationConfig.aspectRatio,
                })
          }
          className={btnClass}
          onOpenChange={(open) => {
            setIsAspectRatioOpen(open);
            if (open) {
              setIsExecutionOpen(false);
              setIsTuningOpen(false);
              setIsBatchOpen(false);
              setIsSizeOpen(false);
            } else setPreviewRatio(null);
          }}
          onPreview={(ratio) => setPreviewRatio(ratio as AspectRatio | null)}
          onValueChange={(ratio) => {
            updateConfig('aspectRatio', ratio as AspectRatio);
            setPreviewRatio(null);
          }}
        >
          <RatioGlyph ratio={generationConfig.aspectRatio} maxWidth={18} maxHeight={14} />
          <span>
            {model.isGoogleUpscale
              ? translate('composer.ui.matchSource')
              : generationConfig.aspectRatio}
          </span>
        </RatioPicker>
      )}
      {showSizeControl && !isRail ? (
        <React.Suspense fallback={null}>
          <ToolbarRailSizeFieldLazy model={model} variant="dock" />
        </React.Suspense>
      ) : null}
      {isRail || isContextOnly || model.combinations || !controls.includes('count') ? null : (
        <Select<string>
          modal={false}
          value={String(generationConfig.batchCount || 1)}
          open={isBatchOpen}
          onOpenChange={(open) => {
            setIsBatchOpen(open);
            if (open) {
              setIsExecutionOpen(false);
              setIsTuningOpen(false);
            }
          }}
          items={batchCounts.map((count) => ({ value: String(count), label: String(count) }))}
          onValueChange={(value: string | null) => {
            const count = batchCounts.find((candidate) => String(candidate) === value);
            if (count !== undefined) updateConfig('batchCount', count);
          }}
        >
          <SelectTrigger
            ref={batchButtonRef}
            aria-label={translate('composer.ui.batch', { count: generationConfig.batchCount || 1 })}
            className={`${btnClass} min-w-0`}
          >
            <Layers width={14} height={14} />
            <span>{generationConfig.batchCount || 1}x</span>
          </SelectTrigger>
          <SelectContent align="start">
            {batchCounts.map((count) => (
              <SelectItem key={count} value={String(count)}>
                {count}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {!isRail && !isContextOnly && model.hasWildcardTokens ? (
        <ToolbarWildcardPicks model={model} />
      ) : null}

      <ToolbarProviderControls model={model} />
      {!isRail && tuningControls.length > 0 ? <ToolbarTuningPicker model={model} /> : null}
    </div>
  );
}

function ToolbarControls({ model }: { model: ToolbarModel }) {
  const {
    setFooterEl,
    isRail,
    tuningControls,
    closeAllMenus,
    setIsNegativeOpen,
    setIsMobileControlsOpen,
    isContextOnly,
    isMobileControlsOpen,
    btnClass,
    requirement,
    railAction,
  } = model;
  const showTuningPicker = tuningControls.length > 0;
  return (
    <div
      ref={isRail ? setFooterEl : undefined}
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
          data-generation-controls={isContextOnly ? 'frame' : 'generation'}
          aria-label={
            isContextOnly
              ? translate('composer.ui.openFrame')
              : translate('composer.ui.openGeneration')
          }
          aria-expanded={isMobileControlsOpen}
          className={`${btnClass} min-w-0 flex-1 sm:hidden`}
        >
          <SlidersHorizontal width={14} height={14} />
          <span>
            {isContextOnly ? translate('composer.ui.context') : translate('composer.ui.controls')}
          </span>
        </Button>
      )}

      {isRail && !isContextOnly ? <ToolbarRailOutput model={model} /> : null}
      <ToolbarMobileControls model={model} />
      {model.providerMismatch ? <ToolbarFooterStatus model={model} /> : null}

      {!isRail && requirement ? (
        <p id="generation-requirement" className="create-style-empty" role="status">
          {requirement.message}
        </p>
      ) : null}
      {isRail ? (
        isContextOnly || model.batchAction ? (
          <div className={showTuningPicker ? 'create-tool-action-row' : 'contents'}>
            {showTuningPicker ? <ToolbarTuningPicker model={model} /> : null}
            {railAction}
            {model.batchAction ? (
              <React.Suspense fallback={null}>
                <TrackedBatchAction
                  labels={model.batchAction}
                  count={model.combinations?.count ?? model.currentBatch}
                  provider={providerBrandChipLabel(model.activeProviderId)}
                  need={
                    requirement
                      ? {
                          text: requirement.short ?? requirement.message,
                          detail: requirementDetail(model),
                        }
                      : model.combinations?.count === null
                        ? { text: translate('wildcards.combinations.counting') }
                        : null
                  }
                  onGenerate={model.generateBatch}
                  draftKey={JSON.stringify([
                    model.localPrompt,
                    model.generationConfig.recipeParams,
                    model.generationConfig.attachments.map((item) => item.id),
                    model.activeProviderId,
                    model.currentBatch,
                  ])}
                />
              </React.Suspense>
            ) : null}
          </div>
        ) : (
          <>
            {railAction}
            <div className="create-tool-action-row">
              {showTuningPicker ? <ToolbarTuningPicker model={model} /> : null}
              <ToolbarGenerateAction model={model} />
            </div>
            {!model.providerMismatch ? <ToolbarFooterStatus model={model} /> : null}
          </>
        )
      ) : !isContextOnly ? (
        <ToolbarGenerateAction model={model} />
      ) : null}
    </div>
  );
}

const TrackedBatchAction = React.lazy(() => import('./recipes/dock/TrackedBatchAction'));

function ToolbarRailRatioField({ model }: { model: ToolbarModel }) {
  const {
    aspectRatioButtonRef,
    isAspectRatioOpen,
    generationConfig,
    formatOrientation,
    setIsAspectRatioOpen,
    setIsExecutionOpen,
    setIsTuningOpen,
    setIsSizeOpen,
    setIsBatchOpen,
    currentRatios,
    updateConfig,
    setPreviewRatio,
  } = model;
  return (
    <div className="create-field">
      <RatioPicker
        ratios={currentRatios}
        value={generationConfig.aspectRatio}
        disabled={model.isGoogleUpscale}
        open={isAspectRatioOpen}
        triggerRef={aspectRatioButtonRef}
        aria-label={
          model.isGoogleUpscale
            ? translate('composer.ui.sourceFormat')
            : translate('composer.ui.format', {
                ratio: generationConfig.aspectRatio,
                orientation: formatOrientation,
              })
        }
        data-tooltip={
          model.isGoogleUpscale
            ? translate('composer.ui.matchFormat')
            : translate('composer.ui.formatHint', {
                ratio: generationConfig.aspectRatio,
                orientation: formatOrientation,
              })
        }
        className="create-select-field"
        onOpenChange={(open) => {
          setIsAspectRatioOpen(open);
          if (open) {
            setIsExecutionOpen(false);
            setIsTuningOpen(false);
            setIsSizeOpen(false);
            setIsBatchOpen(false);
          } else setPreviewRatio(null);
        }}
        onPreview={(ratio) => setPreviewRatio(ratio as AspectRatio | null)}
        onValueChange={(ratio) => {
          updateConfig('aspectRatio', ratio as AspectRatio);
          setPreviewRatio(null);
        }}
      >
        <RatioGlyph ratio={generationConfig.aspectRatio} />
        <span className="create-select-value">
          <strong id="create-format-value">
            {model.isGoogleUpscale
              ? translate('composer.ui.matchSource')
              : generationConfig.aspectRatio}
          </strong>
        </span>
      </RatioPicker>
    </div>
  );
}

function ToolbarRailCountField({ model }: { model: ToolbarModel }) {
  const { currentBatch, combinations, updateConfig, maxOutputCount } = model;
  if (combinations)
    return (
      <div
        className="create-field create-count-fixed"
        data-tooltip={translate('wildcards.picks.everyCombinationTip')}
      >
        <output aria-label={translate('composer.ui.count')}>
          {combinations.count === null ? '…' : formatNumber(combinations.count)}
        </output>
      </div>
    );
  return (
    <div
      className="create-field"
      data-tooltip={translate('composer.ui.countLimit', { max: maxOutputCount })}
    >
      <React.Suspense
        fallback={
          <div data-name="number-field" className="flex items-center">
            <input
              id="create-quantity-input"
              data-name="number-field-input"
              aria-label={translate('composer.ui.count')}
              value={currentBatch}
              readOnly
              className="h-full w-full bg-transparent text-center tabular-nums"
            />
          </div>
        }
      >
        <InputNumberField
          id="create-quantity-input"
          aria-label={translate('composer.ui.count')}
          decrementAriaLabel={translate('composer.ui.decrease')}
          incrementAriaLabel={translate('composer.ui.increase')}
          value={currentBatch}
          min={1}
          max={maxOutputCount}
          step={1}
          onValueChange={(value: number) => updateConfig('batchCount', value)}
          autoComplete="off"
        />
      </React.Suspense>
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
    <Tooltip content={translate('viewer.details.negativePrompt')}>
      <Button
        variant="ghost"
        type="button"
        aria-label={translate('composer.ui.toggleNegative')}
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
    wildcardContext,
  } = model;
  // A prompt editor too, so wildcard tokens in the negative prompt show as chips.
  return showCodexPromptTools && isNegativeOpen ? (
    <div>
      <span className="create-field-label" aria-hidden="true">
        {translate('viewer.details.negativePrompt')}
      </span>
      <PromptEditor
        editorRef={negativeInputRef}
        id="create-negative-input"
        label={translate('viewer.details.negativePrompt')}
        className="create-negative-input w-full"
        value={generationConfig.negativePrompt || ''}
        onChange={(next) => updateConfig('negativePrompt', next)}
        placeholder={translate('composer.ui.exclude')}
        wildcardContext={wildcardContext}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setIsNegativeOpen(false);
        }}
      />
    </div>
  ) : null;
}

function ToolbarUploadInput({ model }: { model: ToolbarModel }) {
  const { fileInputRef, onFileSelect } = model;
  return (
    <FileUploadInput
      ref={fileInputRef}
      onChange={onFileSelect}
      aria-label={translate('composer.ui.upload')}
      className="hidden"
      accept="image/*"
      multiple
    />
  );
}

function ToolbarPromptInput({ model }: { model: ToolbarModel }) {
  const {
    editorRef,
    addToast,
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
      editorRef={editorRef}
      insertTarget
      actionContext={{
        scope: JSON.stringify([model.activeWorkspaceId, model.activeRecipe]),
        workflow:
          model.activeRecipe && model.activeRecipe !== 'styles'
            ? (storedWorkflowTitle(model.activeRecipe) ?? model.activeRecipe)
            : undefined,
        hasReference: model.generationConfig.attachments.length > 0,
      }}
      wildcardContext={model.wildcardContext}
      onTokensConverted={(count) =>
        addToast(translate('wildcards.pasteConverted', { count }), 'info')
      }
      id={isRail ? 'create-prompt-input' : undefined}
      variant={isRail ? 'rail' : 'dock'}
      prompt={prompt?.value ?? localPrompt}
      isScrambling={isScrambling}
      isHidden={false}
      label={prompt?.label}
      placeholder={prompt?.placeholder ?? getRecipePromptPlaceholder(model.activeRecipe)}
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
      onChange={(next) => {
        if (prompt) {
          promptStore.change(next);
          return;
        }
        setLocalPrompt(next);
        setIsInteracting(true);
      }}
      onKeyDown={handleKeyDown}
      onPaste={(e) => {
        if (!e.clipboardData.files.length) return;
        e.stopPropagation();
        const files = filterImageFiles(e.clipboardData.files, () =>
          addToast(translate('create.dropZone.unsupported'), 'warning'),
        );
        if (files.length > 0) {
          e.preventDefault();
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

/** "2 / 8", or why the attached references stay out of the request. */
const referenceCount = (count: number, max: number) =>
  max > 0 ? `${count} / ${max}` : translate('create.referencesUnused');

function ToolbarReferences({ model }: { model: ToolbarModel }) {
  const { sourceFirst, generationConfig, maxAttachments } = model;
  return (
    <div className="create-reference-area" aria-label={translate('composer.ui.refImages')}>
      <div className="create-reference-heading">
        <Tooltip content={translate('composer.ui.drop')}>
          <Button variant="ghost" type="button" className="cursor-help text-inherit">
            {sourceFirst ? translate('composer.ui.source') : translate('composer.ui.refs')}
          </Button>
        </Tooltip>
        <span className="create-reference-count">
          {referenceCount(generationConfig.attachments.length, maxAttachments)}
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

function useToolbarProvider(props: ToolbarProps, canGenerateGif: boolean) {
  const { language } = useT();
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
    resolveComposerProviderKind(activeProviderId) === 'chatgpt'
      ? 'subscription_http'
      : 'codex_app_server';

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
        providerModel:
          activeProviderId === 'neon'
            ? selectedNeonModel(
                props.neonCatalog?.images ?? neonModels,
                generationConfig.neonModel ?? providerDefaultImageModel,
              )?.id
            : providerDefaultImageModel,
        canGenerateGif,
        catalogError: codexModelCatalogError,
      }),
    [
      activeProviderId,
      activeRecipe,
      language,
      codexModelCatalog,
      codexModelCatalogError,
      codexAvailableTransports,
      generationConfig.codexImageModel,
      generationConfig.googleImageModel,
      generationConfig.googleImageOptions,
      props.neonCatalog,
      generationConfig.neonModel,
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
      canGenerateGif,
      activeProviderReadiness,
    ],
  );
  const {
    controls,
    tuningControls,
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
  const executionChipLabel = selectedGoogleImageModel
    ? selectedGoogleImageModel.shortName
    : showAntigravityModelChrome
      ? selectedAntigravityModel
        ? formatAntigravityModelShortLabel(
            selectedAntigravityModel.id,
            selectedAntigravityModel.label,
          )
        : translate('composer.options.cliDefault')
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
    controls,
    tuningControls,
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
      {!model.ownsReferences && (
        <section className="create-tool-block" aria-label={translate('composer.ui.attachments')}>
          <div className="create-section-header">
            <Tooltip content={translate('composer.ui.drop')}>
              <Button variant="ghost" type="button" className="cursor-help text-inherit">
                {translate('composer.ui.refs')}
              </Button>
            </Tooltip>
            <span className="create-reference-count">
              {referenceCount(generationConfig.attachments.length, maxAttachments)}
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
      )}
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
    showRequirementNotice,
    requirement,
  } = model;
  return (
    <section className="create-prompt-section" aria-label="Prompt">
      <div className="create-section-header">
        <label htmlFor="create-prompt-input">{prompt?.label ?? 'Prompt'}</label>
        <div className="create-prompt-tools">
          <ExtensionActionButtons
            placement="create"
            className="create-icon-button"
            context={{ prompt: prompt?.value ?? model.localPrompt }}
          />
          <HelperButton active={model.activeHelpers} />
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
            {requirement?.message ?? translate('composer.ui.addPrompt')}
          </div>
        ) : null}
        <ToolbarPromptInput model={model} />
        <ToolbarActiveGoogleChips model={model} />
        {model.takesReferences ? <ToolbarReferences model={model} /> : null}
      </div>
      <ToolbarNegativePromptInput model={model} />
      {shouldShowQuickStartError ? (
        <p id="generation-requirement" className="create-prompt-error" role="status">
          {requirement?.message ?? translate('composer.ui.addPrompt')}
        </p>
      ) : showRequirementNotice ? (
        <p className="create-prompt-error" role="alert">
          {requirement?.message}
        </p>
      ) : model.unknownWildcards.length ? (
        // Shown as soon as the prompt names a list that does not exist, not only after Generate.
        <p className="create-prompt-notice" role="status" data-wildcard-unknown>
          {unknownWildcardNotice(model.unknownWildcards)}
        </p>
      ) : null}
    </section>
  );
}

function ToolbarExecutionPicker({ model }: { model: ToolbarModel }) {
  const {
    footerEl,
    executionButtonRef,
    setIsExecutionOpen,
    isExecutionOpen,
    setIsTuningOpen,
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
            setIsTuningOpen(false);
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
          aria-label={translate('composer.ui.execution', {
            provider: getProviderManifest(activeProviderId)?.shortLabel ?? 'Codex',
            summary: executionSummary,
          })}
          aria-haspopup="dialog"
          aria-expanded={isExecutionOpen}
          data-tooltip={translate('composer.ui.model', { summary: executionSummary })}
          className={isRail ? 'create-tool-chip' : btnClass}
        >
          <BrainCircuit width={14} height={14} aria-hidden="true" />
          {isRail ? (
            <span className="create-engine-copy">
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
          align="center"
          anchor={isRail ? footerEl : undefined}
          aria-label={translate('composer.ui.settings')}
          className="create-execution-menu"
        >
          {hasOpened && (
            <React.Suspense
              fallback={
                <div className="create-execution-body" role="status">
                  {translate('composer.ui.loadingSettings')}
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

function ToolbarTuningPicker({ model }: { model: ToolbarModel }) {
  const {
    footerEl,
    isTuningOpen,
    setIsTuningOpen,
    setIsExecutionOpen,
    setIsAspectRatioOpen,
    setIsSizeOpen,
    setIsBatchOpen,
    hasActiveTuning,
    tuningTooltip,
    isRail,
    btnClass,
  } = model;
  const [hasOpened, setHasOpened] = useState(isTuningOpen);
  if (isTuningOpen && !hasOpened) setHasOpened(true);
  return (
    <div className="relative shrink-0">
      <Popover
        open={isTuningOpen}
        onOpenChange={(open) => {
          setIsTuningOpen(open);
          if (open) {
            setIsExecutionOpen(false);
            setIsAspectRatioOpen(false);
            setIsSizeOpen(false);
            setIsBatchOpen(false);
          }
        }}
      >
        <PopoverTrigger
          render={<Button variant="ghost" />}
          type="button"
          aria-label={translate('composer.ui.providerOptions')}
          aria-haspopup="dialog"
          aria-expanded={isTuningOpen}
          data-tooltip={tuningTooltip}
          className={isRail ? 'create-tool-chip create-tuning-trigger' : btnClass}
        >
          <SlidersHorizontal width={16} height={16} aria-hidden="true" />
          {hasActiveTuning ? <span className="create-tuning-dot" aria-hidden="true" /> : null}
        </PopoverTrigger>
        <PopoverContent
          data-toolbar-popup
          side="top"
          align="center"
          anchor={isRail ? footerEl : undefined}
          aria-label={translate('composer.ui.providerOptions')}
          className="create-execution-menu"
        >
          {hasOpened && (
            <React.Suspense
              fallback={
                <div className="create-execution-body" role="status">
                  {translate('composer.ui.loadingOptions')}
                </div>
              }
            >
              <ToolbarTuningOptions model={model} />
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
          <span className="sr-only">{translate('composer.ui.loadingRefs')}</span>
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

/** Add: from the Library, or from this computer. */
function AddReferenceMenu({
  model,
  disabled = false,
  tooltip,
  className,
  children,
}: {
  model: ToolbarModel;
  disabled?: boolean;
  tooltip?: string;
  className: string;
  children: React.ReactNode;
}) {
  const { fileInputRef, activeWorkspaceId, generationConfig, maxAttachments } = model;
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (takeReferenceMenuRequest()) setOpen(true);
  }, []);
  return (
    <>
      <Menu modal={false} open={open} onOpenChange={setOpen}>
        <MenuTrigger
          render={<Button variant="ghost" />}
          type="button"
          disabled={disabled}
          data-add-reference=""
          aria-label={translate('composer.ui.addRef')}
          data-tooltip={tooltip}
          className={className}
        >
          {children}
        </MenuTrigger>
        <MenuContent side="top" align="start" className="w-60 p-1.5">
          <MenuItem onClick={() => setPicking(true)}>
            <Photo width={15} height={15} aria-hidden="true" />
            <span>{translate('referencePicker.fromLibrary')}</span>
          </MenuItem>
          <MenuItem onClick={() => fileInputRef.current?.click()}>
            <FolderOpen width={15} height={15} aria-hidden="true" />
            <span>{translate('referencePicker.fromComputer')}</span>
          </MenuItem>
        </MenuContent>
      </Menu>
      {picking ? (
        <React.Suspense fallback={null}>
          <LibraryImagePicker
            workspaceId={activeWorkspaceId}
            max={Math.max(1, maxAttachments - generationConfig.attachments.length)}
            onAdd={model.addLibraryReferences}
            onClose={() => setPicking(false)}
          />
        </React.Suspense>
      ) : null}
    </>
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
        <AddReferenceMenu model={model} className="create-add-reference">
          <Plus width={16} height={16} aria-hidden="true" />
          <span>{translate('composer.ui.add')}</span>
        </AddReferenceMenu>
      )}
    </div>
  );
}

function ToolbarActiveGoogleChips({ model }: { model: ToolbarModel }) {
  const { activeProviderId, selectedGoogleImageModel, generationConfig, updateConfig } = model;
  if (
    resolveComposerProviderKind(activeProviderId) !== 'google' ||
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
    outputLabel,
    outputSummary,
  } = model;
  const modelAction = model.makesModel ? translate('create.live.makeModel') : null;
  return (
    <Button
      variant="default"
      size="icon"
      type="button"
      onClick={handleTriggerGenerate}
      disabled={Boolean(generateBlock)}
      data-tooltip={generateBlock?.message ?? requirementDetail(model)}
      aria-describedby={
        generateBlock ? 'grok-generate-block' : requirement ? 'generation-requirement' : undefined
      }
      data-studio-generate-button
      // Still clickable: it moves the focus to what is missing.
      data-generate-waits={requirement && !generateBlock && !isGenerating ? '' : undefined}
      aria-label={
        isGenerating
          ? translate('create.live.addToQueue', { outputSummary })
          : (modelAction ?? translate('create.live.generateOutput', { outputSummary }))
      }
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
          <span>
            {modelAction ?? translate('create.live.generateOutput', { outputSummary: outputLabel })}
          </span>
        </>
      ) : (
        <>
          <Wand2 width={14} height={14} aria-hidden="true" />
          <span>{modelAction ?? translate('create.live.generate')}</span>
        </>
      )}
    </Button>
  );
}
