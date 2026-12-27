import { useCallback } from 'react';
import { useLatestRef } from './useLatestRef';
import {
  COZY_RECIPE_INSPECT_MAX_BYTES,
  type ImageRecipeInspection,
} from '../packages/shared/src/cozyRecipe';
import type { StudioImageSize } from '../packages/shared/src';
import type { ToastUiActionsValue } from '../contexts/ToastUiContext';
import { getLanguage, t } from '../lib/i18n';
import { cachedWorkflowLabel, currentCodeExtensions } from '../lib/codeExtensionState';
import { checkedWorkflowControls } from '../lib/workflowControls';
import { jobGuide } from '../services/studio-api/workflowSource';
import { pairWorkflowGuide } from '../lib/workflowSources';
import { workflowLabelTitle } from '../packages/shared/src/extensionApi/workflowLabels';
import { openStudioSettingsExtension } from '../lib/studioSettingsDomains';
import {
  findInstalledExtensionWorkflow,
  fitExtensionWorkflowParams,
  upgradeExtensionWorkflowParams,
  type ExtensionWorkflowClaim,
} from '../lib/workflowExtensions';
import {
  extensionWorkflowLabel,
  localizeExtension,
} from '../packages/shared/src/extensionApi/manifest';
import { isRegisteredRecipeId } from '../lib/recipeIds';
import type { CodeExtensionListItem } from '../packages/shared/src/extensionApi/api';
import { listAvailableExtensions, workflowOffers } from '../services/studio-api/extensions';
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
import {
  createUserStyleRuntimePack,
  USER_STYLE_PACK_ID,
} from '../components/recipes/userStyleRuntimeAdapter';
import { listUserStylePresets } from '../services/studio-api/userStyles';
import { buildGeneratedImageContextAttachment } from './useGenerationConfig';
import { mapInstructions } from '../packages/shared/src/wildcards/fields';
import { pinPicks } from '../packages/shared/src/wildcards/resolve';
import {
  currentWildcardLists,
  refreshWildcardLists,
  unknownWildcardLists,
  type WildcardListState,
} from './useWildcardLists';

const MAX_STYLE_MIX_SLOTS = 5;
const VALID_IMAGE_SIZES = new Set<StudioImageSize>(['512px', '1K', '2K', '4K', '8K']);
const ALL_RATIO_OPTIONS = [...IMAGE_GEN_RATIO_OPTIONS, ...GOOGLE_EXTENDED_RATIO_OPTIONS];
const KNOWN_RATIOS = new Set<string>(ALL_RATIO_OPTIONS.map((option) => option.ratio));
const INSPECTABLE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const INSPECTABLE_EXTENSIONS = /\.(png|jpe?g|webp)$/i;

/** What load recipe says about a workflow extension's image (ADR 0019 → D-e). */
export interface ImageRecipeWorkflowNotice {
  /**
   * `off`: installed but not on, so the setup opens in Default. `get`: not installed, but a source
   * publishes the extension. `older` and `newer`: the settings come from another params version.
   * `partial`: the version matches but some saved controls no longer fit.
   */
  kind: 'off' | 'get' | 'older' | 'newer' | 'partial';
  name: string;
  /** The extension's title. */
  extension: string;
  /** The extension's id, for the button that opens Settings → Extensions on its entry. */
  extensionId: string;
  /** Saved settings the workflow could not take, by key. */
  dropped: string[];
  /** Why `upgradeParams` did not give a usable answer; null when it ran or there was none. */
  upgradeFailure: string | null;
}

export interface ImageRecipeRestoreWarnings {
  missingWorkflow: string | null;
  /** A known workflow whose module is turned off; the setup opens in Create instead. */
  disabledWorkflow: string | null;
  workflow: ImageRecipeWorkflowNotice | null;
  missingStylePacks: string[];
  missingStylePresets: string[];
  /** Wildcard lists the restored prompt names that are not in the Wildcards folder. */
  missingWildcardLists: string[];
  unmatchedReferences: string[];
}

export interface ImageRecipeRestorePlan {
  samePicks?: Partial<ImageGenerationConfig>;
  config: ImageGenerationConfig;
  restoreOriginalReferences: boolean;
  warnings: ImageRecipeRestoreWarnings;
}

export interface BuildImageRecipeRestorePlanDeps {
  workspaceId?: string;
  /** Installed code extensions; the loaded list by default. */
  extensions?: readonly CodeExtensionListItem[];
  /** Runs the workflow's `upgradeParams`; null when it has none. Throws when it fails. */
  upgradeParams?: (
    claim: ExtensionWorkflowClaim,
    controls: Record<string, unknown>,
    fromVersion: number,
  ) => Promise<Record<string, unknown> | null>;
  loadPack?: (packId: string) => Promise<StyleRuntimePack | null>;
  loadPacks?: () => Promise<StyleRuntimePack[]>;
  maxAttachments?: number;
  defaultStyleIntensity?: number;
  /** The user's wildcard lists; the shared index by default. */
  loadWildcardLists?: () => Promise<WildcardListState | null>;
}

async function loadCurrentWildcardLists() {
  await refreshWildcardLists(true);
  return currentWildcardLists();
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
  let workflowNotice: ImageRecipeWorkflowNotice | null = null;
  let restoredControls: Record<string, unknown> = recipe.controls;
  const extensions = recipe.recipeId ? (deps.extensions ?? (await currentCodeExtensions())) : [];
  const owner = findInstalledExtensionWorkflow(extensions, recipe.recipeId);
  if (owner && owner.extension.state === 'enabled') {
    // The enabled owner runs the id, built-in or not; older params get the schema defaults.
    resolvedRecipeId = owner.workflow.recipeId;
    const saved = recipe.workflow?.paramsVersion ?? 1;
    const current = owner.workflow.paramsVersion;
    // Images from a built-in workflow can share the extension's version but not its schema.
    if (saved !== current || !checkedWorkflowControls(owner.workflow, recipe.controls)) {
      let controls = recipe.controls;
      let upgradeFailure: string | null = null;
      if (saved < current && Object.keys(controls).length > 0) {
        try {
          const upgraded = await (deps.upgradeParams ?? upgradeExtensionWorkflowParams)(
            owner,
            controls,
            saved,
          );
          if (upgraded) controls = upgraded;
        } catch (error) {
          upgradeFailure = error instanceof Error ? error.message : String(error);
        }
      }
      const fit = fitExtensionWorkflowParams(owner.workflow, controls);
      restoredControls = fit.params;
      if (saved !== current || fit.dropped.length)
        workflowNotice = {
          kind: saved === current ? 'partial' : saved < current ? 'older' : 'newer',
          name: extensionWorkflowLabel(owner.workflow, getLanguage()).title,
          extension: owner.extension.title,
          extensionId: owner.extension.id,
          dropped: fit.dropped,
          upgradeFailure,
        };
    }
  } else if (recipe.recipeId && (owner || !isRegisteredRecipeId(recipe.recipeId))) {
    // Only the shared draft belongs in Default. Do not carry workflow controls into Styles.
    restoredControls = {};
    const available = owner
      ? null
      : await findAvailableExtension(recipe.recipeId, recipe.workflow?.extensionId).catch(
          () => null,
        );
    const cached = cachedWorkflowLabel(recipe.recipeId);
    const cachedName = cached ? workflowLabelTitle(cached, getLanguage()) : null;
    if (owner)
      workflowNotice = {
        kind: 'off',
        name: extensionWorkflowLabel(owner.workflow, getLanguage()).title,
        extension: owner.extension.title,
        extensionId: owner.extension.id,
        dropped: [],
        upgradeFailure: null,
      };
    else if (available)
      workflowNotice = {
        kind: 'get',
        name: cachedName ?? available.title,
        extension: available.title,
        extensionId: available.id,
        dropped: [],
        upgradeFailure: null,
      };
    else missingWorkflow = cachedName ?? recipe.recipeId;
  } else if (recipe.recipeId) {
    if (!isRecipeEnabled(recipe.recipeId)) {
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
    // Older recipes also copied the workflow's own preset into an unscoped style.
    if ((owner || recipe.workflow) && !style.packId && style.presetId === recipe.controls.presetId)
      continue;
    if (restoredSlots.length >= MAX_STYLE_MIX_SLOTS) {
      missingStylePresets.add(style.presetName || style.presetId);
      continue;
    }
    let pack: StyleRuntimePack | null = null;
    let preset: StyleRuntimePack['presets'][number] | undefined;

    if (style.packId) {
      if (!packCache.has(style.packId)) {
        try {
          // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Packs are cached per id and usually number 1-2.
          const pack =
            style.packId === USER_STYLE_PACK_ID
              ? createUserStyleRuntimePack((await listUserStylePresets()).styles)
              : await loadPack(style.packId);
          packCache.set(style.packId, pack);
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
  const unmatchedReferences: string[] = [];
  const editor = owner?.extension.state === 'enabled' && owner.workflow.sourcePixels ? owner : null;
  for (const [index, reference] of inspection.references.entries()) {
    const image = reference.catalogImage;
    const label =
      reference.role === 'input'
        ? t('extensions.run.input')
        : reference.role === 'mask'
          ? t('extensions.run.mask')
          : reference.role === 'control'
            ? t('inspector.fact.controlAssets')
            : editor?.workflow.sourcePixels === 'input-and-guide' && index === 1
              ? t('extensions.run.guide')
              : t('viewer.details.originInput');
    if (
      reference.jobGuideUrl &&
      index === 1 &&
      reference.role === 'reference' &&
      editor?.workflow.sourcePixels === 'input-and-guide' &&
      recipe.workflow?.extensionId === editor.extension.id &&
      matchedAttachments[0] &&
      maxAttachments > 1 &&
      pairWorkflowGuide(
        matchedAttachments[0],
        {
          id: crypto.randomUUID(),
          catalogImageId: matchedAttachments[0].catalogImageId,
          name: 'guide.png',
          strength: 1,
          dataUrl: '',
          [jobGuide]: reference.jobGuideUrl,
        },
        editor,
      )
    )
      continue;
    if (
      !image ||
      image.sourceExists === false ||
      image.isDeleted ||
      reference.role === 'mask' ||
      reference.role === 'control' ||
      (editor && deps.workspaceId && image.workspaceId !== deps.workspaceId) ||
      matchedAttachments.length >= maxAttachments
    ) {
      unmatchedReferences.push(label);
      continue;
    }
    const attachment = buildGeneratedImageContextAttachment(materializeCatalogEntryImage(image));
    // The legacy edit pair is input then reference. Never promote a surviving guide or mask
    // when the input is missing, or put the guide in the workspace's shared reference list.
    if (!editor || (index === 0 && reference.role === 'input')) matchedAttachments.push(attachment);
    else if (
      index !== 1 ||
      reference.role !== 'reference' ||
      !matchedAttachments[0] ||
      editor.workflow.sourcePixels !== 'input-and-guide' ||
      (recipe.workflow && recipe.workflow.extensionId !== editor.extension.id) ||
      !pairWorkflowGuide(matchedAttachments[0], attachment, editor)
    )
      unmatchedReferences.push(label);
  }

  if (resolvedRecipeId === 'styles' && restoredSlots.length === 0) {
    resolvedRecipeId = null;
  }

  const baseControls = Object.keys(restoredControls).length > 0 ? { ...restoredControls } : null;
  const outputBackground =
    recipe.background === 'transparent' || recipe.background === 'workflow'
      ? recipe.background
      : owner?.extension.state === 'enabled' && owner.workflow.output?.backgroundRules
        ? undefined
        : currentConfig.outputBackground;

  let nextConfig: ImageGenerationConfig = {
    ...currentConfig,
    prompt: recipe.prompt,
    negativePrompt:
      recipe.recipeId === 'styles' && typeof baseControls?.baseNegativePrompt === 'string'
        ? baseControls.baseNegativePrompt
        : (recipe.negativePrompt ?? ''),
    aspectRatio: resolveRestoredAspectRatio(
      recipe.aspectRatio,
      recipe.imageSize,
      currentConfig.aspectRatio,
    ),
    imageSize: resolveRestoredImageSize(recipe.imageSize, currentConfig.imageSize),
    outputBackground,
    recipeId: resolvedRecipeId,
    recipeParams:
      restoredSlots.length > 0
        ? { ...(baseControls ?? {}), selectedStyleDraft: restoredSlots }
        : resolvedRecipeId
          ? baseControls
          : null,
    attachments: matchedAttachments,
  };

  if (restoredSlots.length > 0 && (!recipe.recipeId || resolvedRecipeId === 'styles')) {
    nextConfig = projectStyleCompositionDraft(nextConfig);
  }
  const samePicks: Partial<ImageGenerationConfig> = {};
  const roll = recipe.wildcards;
  const pinned = roll?.picks.length ? pinPicks(recipe.prompt, roll.picks) : null;
  if (pinned && pinned !== recipe.prompt) samePicks.prompt = pinned;
  if (roll?.negativePicks?.length && nextConfig.negativePrompt) {
    const negative = pinPicks(nextConfig.negativePrompt, roll.negativePicks);
    if (negative && negative !== nextConfig.negativePrompt) samePicks.negativePrompt = negative;
  }
  const paths =
    owner?.workflow.instructionFields ?? (resolvedRecipeId === 'styles' ? 'styles' : undefined);
  if (paths && nextConfig.recipeParams && roll?.fields?.length) {
    // Imported images supply values only. The installed owner decides which paths can change.
    const fields = new Map(roll.fields.map((field) => [field.path, field]));
    let changed = false;
    const params = mapInstructions(
      nextConfig.recipeParams,
      paths,
      (path, text) => {
        const field = fields.get(path);
        if (!field?.picks.length) return text;
        const value = pinPicks(field.template, field.picks) ?? field.resolved;
        if (value !== text) changed = true;
        return value;
      },
      recipe.prompt,
      samePicks.prompt ?? recipe.prompt,
      samePicks.negativePrompt ?? recipe.negativePrompt,
    );
    if (changed) samePicks.recipeParams = params;
  }
  // Restore reads the person's exclusions from the style draft before adding layer rules.
  if (resolvedRecipeId === 'styles' && samePicks.negativePrompt !== undefined) {
    samePicks.recipeParams = {
      ...(samePicks.recipeParams ?? nextConfig.recipeParams),
      baseNegativePrompt: samePicks.negativePrompt,
    };
  }
  const templates = [
    recipe.prompt,
    recipe.negativePrompt,
    ...(roll?.fields ?? []).map((field) => field.template),
  ].join('\n');
  const missingWildcardLists = templates.includes('@{')
    ? unknownWildcardLists(
        templates,
        await (deps.loadWildcardLists ?? loadCurrentWildcardLists)().catch(() => null),
      )
    : [];

  return {
    config: nextConfig,
    ...(Object.keys(samePicks).length && { samePicks }),
    restoreOriginalReferences: matchedAttachments.length > 0,
    warnings: {
      missingWorkflow,
      disabledWorkflow,
      workflow: workflowNotice,
      missingStylePacks: Array.from(missingStylePacks),
      missingStylePresets: Array.from(missingStylePresets),
      missingWildcardLists,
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
  const notice = warnings.workflow;
  if (notice?.kind === 'off')
    parts.push(t('imageRecipe.workflowOff', { name: notice.name, extension: notice.extension }));
  if (notice?.kind === 'get') parts.push(t('imageRecipe.workflowGet', { name: notice.name }));
  const changes: string[] = [];
  if (notice?.kind === 'older' || notice?.kind === 'newer')
    changes.push(
      t(notice.kind === 'older' ? 'imageRecipe.workflowOlder' : 'imageRecipe.workflowNewer', {
        name: notice.name,
      }),
    );
  if (notice?.upgradeFailure)
    changes.push(
      t('imageRecipe.workflowUpgradeFailed', {
        name: notice.name,
        reason: notice.upgradeFailure,
      }),
    );
  if (notice?.dropped.length)
    changes.push(t('imageRecipe.workflowDropped', { keys: notice.dropped.join(', ') }));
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
  if (warnings.missingWildcardLists.length > 0) {
    parts.push(
      t('imageRecipe.missingWildcards', { lists: warnings.missingWildcardLists.join(', ') }),
    );
  }
  const partial = parts.length
    ? t('imageRecipe.partialRestore', { details: parts.join('; ') })
    : null;
  return [partial, ...changes].filter(Boolean).join(' ') || null;
}

async function findAvailableExtension(recipeId: string, extensionId?: string) {
  if (!extensionId) {
    // Older images identify only the workflow. Only official offers attest to that mapping.
    const { available } = await workflowOffers(true);
    const offer = available.find((entry) => entry.recipeIds.includes(recipeId));
    return offer ? localizeExtension(offer, getLanguage()) : null;
  }
  const { sources } = await listAvailableExtensions();
  for (const source of sources)
    for (const entry of source.extensions)
      if (entry.id === extensionId && !entry.installedVersion)
        return localizeExtension(entry, getLanguage());
  return null;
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
  // Restoring from the Library can switch workflows before the toast action runs.
  const restore = useLatestRef({ activeWorkspaceId, handleLoadRecipe });
  const applyInspection = useCallback(
    async (
      inspection: ImageRecipeInspection,
      workflowControlValues?: ImageGenerationConfig['workflowControlValues'],
    ) => {
      const current = generationConfigRef.current;
      const plan = await buildImageRecipeRestorePlan(
        inspection,
        workflowControlValues
          ? {
              ...current,
              workflowControlValues: { ...current.workflowControlValues, ...workflowControlValues },
            }
          : current,
        {
          workspaceId: activeWorkspaceId,
          maxAttachments,
          defaultStyleIntensity,
        },
      );
      if (!plan) return false;

      const { warnings } = plan;
      // Never substitute the current draft's images for missing originals.
      const offerSettings = (message: string) => {
        addToast(message, 'warning', 12_000, {
          label: t('imageRecipe.settingsOnly'),
          run: async () => {
            if (restore.current.activeWorkspaceId !== activeWorkspaceId) return;
            await restore.current.handleLoadRecipe({ ...plan.config, attachments: [] });
          },
        });
      };
      if (warnings.unmatchedReferences.length) {
        offerSettings(
          t('imageRecipe.unmatchedReferences', {
            details: [...new Set(warnings.unmatchedReferences)].join(', '),
          }),
        );
        return false;
      }
      const restored = await handleLoadRecipe(plan.config, {
        restoreOriginalReferences: plan.restoreOriginalReferences,
        quiet: true,
      });
      if (!restored) {
        if (plan.restoreOriginalReferences) offerSettings(t('genActions.refsUnreadable'));
        return false;
      }

      const warning = formatImageRecipeRestoreWarning(warnings);
      const notice = warnings.workflow;
      // Get or Enable only opens the extension's entry in Settings; nothing installs or turns on.
      const workflowAction =
        notice && (notice.kind === 'get' || notice.kind === 'off')
          ? {
              label: t(
                notice.kind === 'get' ? 'imageRecipe.getWorkflow' : 'imageRecipe.enableWorkflow',
                { name: notice.name },
              ),
              run: () => openStudioSettingsExtension(notice.extensionId),
            }
          : undefined;
      // The template comes back (New picks); the toast offers the same picks as pinned chips.
      const samePicks = plan.samePicks;
      if (samePicks) {
        if (workflowAction)
          addToast(warning ?? t('imageRecipe.restored'), 'warning', 12_000, workflowAction);
        addToast(
          workflowAction ? t('imageRecipe.newPicks') : (warning ?? t('imageRecipe.newPicks')),
          workflowAction ? 'info' : warning ? 'warning' : 'success',
          10_000,
          {
            label: t('imageRecipe.samePicks'),
            run: async () => {
              const draft = generationConfigRef.current;
              if (
                restore.current.activeWorkspaceId !== activeWorkspaceId ||
                draft.recipeId !== plan.config.recipeId
              )
                return;
              await restore.current.handleLoadRecipe({ ...draft, ...samePicks }, { quiet: true });
            },
          },
        );
        return true;
      }
      addToast(
        warning ?? t('imageRecipe.restored'),
        warning ? 'warning' : 'success',
        workflowAction ? 12_000 : undefined,
        workflowAction,
      );
      return true;
    },
    [
      activeWorkspaceId,
      addToast,
      defaultStyleIntensity,
      generationConfigRef,
      handleLoadRecipe,
      maxAttachments,
      restore,
    ],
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

  // The catalog config contains the resolved job prompt. Only the recipe has its template.
  const reuseImageSettings = useCallback(
    async (
      config: ImageGenerationConfig,
      options?: { imageId?: string; restoreOriginalReferences?: boolean },
    ) => {
      if (options?.imageId) {
        try {
          const inspection = await getCatalogImageRecipe(options.imageId, {
            workspaceId: activeWorkspaceId,
          });
          if (
            options.restoreOriginalReferences &&
            inspection.recipe &&
            inspection.references.length
          )
            return await applyInspection(inspection, config.workflowControlValues);
          if (!options.restoreOriginalReferences && inspection.recipe?.wildcards)
            return await applyInspection(
              { ...inspection, references: [] },
              config.workflowControlValues,
            );
        } catch (error) {
          addToast(error instanceof Error ? error.message : t('imageRecipe.loadFailed'), 'error');
          return false;
        }
      }
      const current = generationConfigRef.current;
      return handleLoadRecipe(
        {
          ...config,
          draftProviderId: current.draftProviderId,
          customModel: current.customModel,
          neonModel: current.neonModel,
        },
        options,
      );
    },
    [activeWorkspaceId, addToast, applyInspection, generationConfigRef, handleLoadRecipe],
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
        // A recognized setup must not fall through to attaching its output as an input.
        await applyInspection(inspection);
        return true;
      } catch {
        return false;
      }
    },
    [activeWorkspaceId, applyInspection],
  );

  return {
    reuseImageSettings,
    loadRecipeFromCatalogImage,
    tryLoadRecipeFromDroppedFiles,
  };
}
