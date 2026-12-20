import type { WorkflowActionLabels } from '../../packages/shared/src/extensionApi/manifest';
import type {
  GenerationOutputContract,
  GenerationOutputFidelity,
  GenerationProviderId,
  GenerationQualityPresetId,
  GenerationTaskKind,
} from '../../packages/shared/src/generationContracts';
import type { RecipeProviderDirectives } from '../../packages/shared/src/recipeProviderDirectives';
import type { WorkflowProviderRequirements } from '../../packages/shared/src/providers/manifest';
import type { Dispatch, SetStateAction } from 'react';
import type { Job } from '../../packages/shared/src/types';
import type { Attachment, GeneratedImageWithConfig, ImageGenerationConfig } from '../../types';
import type { MessageKey } from '../i18n/en';
import type { RecipeAliasId } from '../recipeAliases';
import type { GenerationVariationScope } from '../generationVariation';
import type { RegisteredRecipeId } from '../recipeIds';

export type RecipeParameterKind = 'string' | 'number' | 'boolean' | 'record' | 'enum' | 'color';
export type RecipeParameterControlKind =
  | 'text'
  | 'select'
  | 'slider'
  | 'toggle'
  | 'color'
  | 'record';

export interface RecipeParameterDescriptor {
  id: string;
  label: string;
  kind: RecipeParameterKind;
  group?: string;
  control?: RecipeParameterControlKind;
  required?: boolean;
  defaultValue?: unknown;
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
}

export interface RecipeModule {
  id: RegisteredRecipeId;
  title: string;
  description: string;
  defaultTask: GenerationTaskKind;
  supportedTasks: GenerationTaskKind[];
  /** What the workflow needs from a provider (ADR 0019); custom providers count too. */
  requires: WorkflowProviderRequirements;
  /** Built-in providers that meet `requires`, for listings. */
  supportedProviders: GenerationProviderId[];
  /** How far repeated or sibling results may drift from the workflow contract. */
  variation: GenerationVariationScope;
  /** How closely outputs keep the input's pixels. Omitted means `standard`. */
  outputFidelity?: GenerationOutputFidelity;
  /** How the shared composer presents the workflow. Omitted fields are off. */
  composer?: RecipeComposerLayout;
  /** `ui-only` workflows run only in the Studio UI; studio_generate refuses them. Omitted means `generate`. */
  mcp?: 'generate' | 'ui-only';
  parameters: RecipeParameterDescriptor[];
}

export interface RecipeComposerLayout {
  /** The first attachment is the source image that the workflow changes. */
  sourceFirst?: boolean;
  /** The workflow page has its own controls and Generate button; the composer shows only context. */
  ownsGenerate?: boolean;
  ownsBatchStatus?: boolean;
  /** A new source image sets the aspect ratio. */
  aspectFromSource?: boolean;
  /** The controls sit in a dock under the picture, so Create shows no Workflow column. */
  dock?: boolean;
  /** The workflow supplies the entire rail, including the prompt and primary action. */
  ownsRail?: boolean;
  /** The view has its own source and reference controls. */
  ownsReferences?: boolean;
  /** Studio tracks the composer's batch and offers stop and retry. */
  trackedAction?:
    | { en: WorkflowActionLabels; es?: WorkflowActionLabels }
    | {
        title: MessageKey;
        single: MessageKey;
        many: MessageKey;
        edit: MessageKey;
      };
}

export type RecipeParams = Record<string, unknown>;

export interface RecipeDirectiveContext {
  /** Attached images, including the source image. */
  referenceCount: number;
}

export interface RecipePlanInput {
  config: ImageGenerationConfig;
  /** Recipe params after the output background projection. */
  params: RecipeParams;
  referenceCount: number;
}

/** Quality intent fields a recipe sets. An undefined field keeps the generic value. */
export interface RecipeQualityPlan {
  style?: string | null;
  color?: string | null;
  materials?: string | null;
  /** Added after the background instruction. */
  constraints?: string[];
  negative?: string[];
}

export interface RecipePlan {
  dimensions?: GenerationOutputContract['dimensions'];
  directives: RecipeProviderDirectives | null;
  quality?: RecipeQualityPlan;
  negativePrompt?: string | null;
  stylePresetId?: string | null;
  metadata?: {
    spriteAtlas?: unknown;
    animationSequence?: unknown;
  };
}

export interface RecipeBackgroundBehavior {
  /** A background the workflow itself sets, before the generic rules. */
  native?(config: ImageGenerationConfig): GenerationOutputContract['background'] | undefined;
  /** The workflow fills the sheet with its chosen color, also when a reference is attached. */
  usesSheetFill?(params: RecipeParams): boolean;
  /** Extra effective params after the generic non-transparent projection. */
  project?(config: ImageGenerationConfig, params: RecipeParams): RecipeParams;
}

/** Views a workflow keeps inside its one draft, such as one view per alias. */
export interface RecipeDraftBehavior {
  /** Shows the named view, or the last active one, in the composer fields. */
  activate(config: ImageGenerationConfig, view?: string): ImageGenerationConfig;
  /** Saves the composer fields back into the active view after an edit. */
  commit(config: ImageGenerationConfig): ImageGenerationConfig;
  /** Loads a saved draft over the stored one. */
  restore(stored: ImageGenerationConfig, loaded: ImageGenerationConfig): ImageGenerationConfig;
  /** Extension views edit the active controls, including choices excluded from the current action. */
  actions?: {
    editorParams(config: ImageGenerationConfig): RecipeParams;
    edit(config: ImageGenerationConfig, params: RecipeParams): ImageGenerationConfig;
    project(config: ImageGenerationConfig, actionId: string): ImageGenerationConfig | null;
  };
}

/** Recipe-specific behavior. Every hook is optional except the reference instruction. */
export interface RecipeBehavior {
  /** Attachment cap that replaces the provider input-image limit. */
  maxReferences?: number;
  /** Strength sent with every attached reference. */
  referenceStrength?(params: RecipeParams): number;
  /** Task prompt when the composer prompt is empty and a reference is attached. */
  referencePromptFallback?: string;
  variationScope?(params: RecipeParams): GenerationVariationScope | undefined;
  /** Adjusts the task after the generic requested/default task choice. */
  resolveTask?(
    task: GenerationTaskKind,
    referenceCount: number,
    params: RecipeParams,
  ): GenerationTaskKind;
  attachmentRole?(params: RecipeParams, index: number): 'input' | 'reference';
  referenceInstruction(params: RecipeParams, attachment: Attachment, index: number): string;
  /** Quality preset for tasks without a task-bound preset. */
  qualityPresetId?(
    task: GenerationTaskKind,
    referenceCount: number,
  ): GenerationQualityPresetId | undefined;
  background?: RecipeBackgroundBehavior;
  draft?: RecipeDraftBehavior;
  directives(
    params: RecipeParams,
    context: RecipeDirectiveContext,
  ): RecipeProviderDirectives | null;
  /** Spec contributions. Without it, the spec carries only the directives. */
  plan?(input: RecipePlanInput): RecipePlan;
}

export interface RecipeDefinition extends RecipeBehavior {
  module: RecipeModule;
}

/** The props the Create page passes to every workflow view. A view reads the ones it needs. */
export interface WorkflowViewProps {
  /** The alias that opened the workflow, if any. */
  recipeAliasId?: RecipeAliasId | null;
  workspaceId?: string;
  config: ImageGenerationConfig;
  updateConfig: <K extends keyof ImageGenerationConfig>(
    key: K,
    value: ImageGenerationConfig[K],
  ) => void;
  setConfig: Dispatch<SetStateAction<ImageGenerationConfig>>;
  updateAttachment: (id: string, newProps: Partial<Attachment>) => void;
  onFileSelect: (files: File[], replaceId?: string, options?: Pick<Attachment, 'strength'>) => void;
  onGenerate: (
    promptOverride?: string,
    configOverrides?: Partial<ImageGenerationConfig>,
    options?: {
      preventModal?: boolean;
      useCurrentAttachments?: boolean;
      suppressSuccessToast?: boolean;
      onJobCreated?: (job: Job) => void;
    },
  ) => void | Promise<import('../../types').GenerationExecutionOutcome | void>;
  isGenerating: boolean;
  images: GeneratedImageWithConfig[];
  onSelectImage: (image: GeneratedImageWithConfig) => void;
  activeProviderId: GenerationProviderId;
}
