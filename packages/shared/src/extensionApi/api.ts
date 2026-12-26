import type {
  UserStylePresetDraft,
  UserStylePresetAssets,
  UserStyleVisualDnaKey,
} from '../userStyles';
import type { CatalogImageModel } from '../types';
import type { ServerText } from '../serverMessages';
import type { GenerationOutputContract, GenerationTaskKind } from '../generationContracts';
import type {
  HelperContextBlock,
  HelperContextRequest,
  HelperDepth,
  HelperMatchContext,
  HelperMatchSummary,
  HelperText,
} from '../helpers/types';
import type { RecipeProviderDirectives } from '../recipeProviderDirectives';
import type {
  CodeExtensionContributions,
  CodeExtensionPermission,
  CodeExtensionWorkflow,
  ExtensionTranslations,
} from './manifest';
import type { WorkflowLabels } from './workflowLabels';
import type {
  ExtensionCredentialsApi,
  ExtensionProviderDefinition,
  ExtensionProviderReview,
} from './providers';
import type {
  ExtensionEventSubscription,
  StudioEventForExtension,
  ExtensionRunScope,
  ExtensionRunJob,
  ExtensionRunDispatch,
} from './protocol';
export type { ExtensionRunScope, ExtensionRunJob, ExtensionRunDispatch } from './protocol';
import type { ExtensionRuntimeConnection, ExtensionRuntimeSummary } from './runtime';
import type { ExtensionComfyApi, ExtensionComfyStartResult } from './comfyLauncher';
import type { ExtensionImagesApi } from './images';

// Shared contracts load no DOM or Bun lib. Where the runtime declares the Fetch API (the browser,
// Bun), these resolve to its real Request, Response and RequestInit; elsewhere to a minimal shape.
export type ExtensionRequest = typeof globalThis extends { Request: { prototype: infer R } }
  ? R
  : { readonly method: string; readonly url: string };
export type ExtensionResponse = typeof globalThis extends { Response: { prototype: infer R } }
  ? R
  : { readonly status: number; readonly ok: boolean };
type ExtensionUploadFile = typeof globalThis extends { File: { prototype: infer F } } ? F : never;
export type ExtensionRequestInit = typeof globalThis extends {
  Request: new (input: never, init?: infer I) => unknown;
}
  ? NonNullable<I>
  : { method?: string; headers?: Record<string, string>; body?: unknown };

// Extension API v1 (ADR 0016). `ctx` is the only door from an extension's server to Studio, and
// `host` the only door from its UI. Both are versioned with STUDIO_EXTENSION_API_VERSION.

/* ---------- Server side ---------- */

/** A Library image as an extension sees it: ids and metadata, never file paths. */
export interface ExtensionCatalogImage {
  id: string;
  workspaceId: string;
  prompt: string | null;
  origin: string | null;
  tags: string[];
  mimeType: string;
  width: number | null;
  height: number | null;
  createdAt: string;
  /** Studio's own URL of the thumbnail (or of the image when it has none), for `host.library.thumbnail`. */
  thumbnailUrl: string | null;
  /** API 1.20.0. A readable name: the title a rename gave, else the file name without folder or extension. */
  name: string;
}

/** API 1.30.0. Generation details only, without file paths or raw settings. */
export interface ExtensionCatalogSource {
  catalogImageId: string;
  prompt: string | null;
  aspectRatio: string | null;
  recipeId: string | null;
  styleNames: string[];
}

export interface ExtensionCatalogPage {
  images: ExtensionCatalogImage[];
  nextCursor: string | null;
}

export interface ExtensionCatalogPageQuery {
  workspaceId: string;
  unorganized?: boolean;
  cursor?: string;
  /** At most 200. */
  limit?: number;
}

export interface ExtensionOrganizeInput {
  /** Who asked for the change: the user in the extension's view, or an agent through a tool. */
  source?: 'ui' | 'agent';
  workspaceId: string;
  /** At most 100 images per call. */
  imageIds: string[];
  addTags?: string[];
  removeTags?: string[];
  addToCollection?: string;
  removeFromCollection?: string;
}

export interface ExtensionOrganizeResult {
  /** Null when the call changed nothing. */
  operationId: string | null;
  changedCount: number;
}

export interface ExtensionUndoCheck {
  /** A newer organize change in the same workspace that must be undone first. */
  blockingOperationId: string | null;
  missingOperationIds: string[];
}

export interface ExtensionContactSheet {
  mimeType: string;
  bytes: Uint8Array;
  width: number;
  height: number;
  /** Image ids in cell order; an unreadable image is left out. */
  placed: string[];
}

/** API 1.5.0: the applied styles a wildcard call ranks by. `presetIds` are `<packId>/<presetId>`. */
export interface ExtensionStyleContext {
  presetIds?: string[];
  packIds?: string[];
  categories?: string[];
}

export interface ExtensionWildcardList {
  /** `<source>:<path>`. */
  id: string;
  source: string;
  path: string;
  title: string;
  description: string | null;
  kind: 'list' | 'template';
  entryCount: number;
}

export interface ExtensionWildcardSearch {
  /** Lists that suit the given styles. */
  forStyles: (ExtensionWildcardList & { samples: string[] })[];
  lists: (ExtensionWildcardList & { samples: string[] })[];
  keywords: { value: string; list: string; path: string; source: string }[];
}

export interface ExtensionWildcardPage {
  list: ExtensionWildcardList & { listHash: string; sourceVersion: string | null };
  offset: number;
  total: number;
  entries: { text: string; weight: number }[];
}

/** A preview roll: the resolver intake runs, with no job and no spend. */
export interface ExtensionWildcardRoll {
  seed: number;
  template: string;
  results: {
    index: number;
    text: string;
    picks: { list: string; value: string; depth: number }[];
  }[];
  issues: { code: 'wildcard_unknown' | 'wildcard_invalid'; list?: string; reason: string }[];
}

/**
 * API 1.5.0: Studio's helper index (ADR 0021), read only. A helper the user turned off is never
 * matched and answers `helper_disabled` when asked by id.
 */
export interface ExtensionHelpersApi {
  /** Helpers that apply to the context, explicit and pinned ones first. */
  match(context?: HelperMatchContext): Promise<HelperMatchSummary[]>;
  /** One helper's Brief (default) or full body; `not_found` for an unknown id. */
  get(id: string, options?: { depth?: HelperDepth }): Promise<HelperText>;
  /** One block inside a token budget: explicit ids first, then matches, Briefs before bodies. */
  context(request: HelperContextRequest): Promise<HelperContextBlock>;
}

export type { AnalysisInput, AnalysisClient, AnalysisOutcome } from './analysis';
export interface ExtensionServerContext {
  /** API 1.29.0. Needs analysis.run and a user grant for each new job. */
  readonly analysis: import('./analysis').ExtensionAnalysis;
  readonly id: string;
  readonly version: string;
  readonly apiVersion: string;
  readonly permissions: readonly CodeExtensionPermission[];
  /** API 1.18.0. Only inside a worker-authorized provider execution. */
  readonly credentials: ExtensionCredentialsApi;
  /** The extension's own data folder `ExtensionData/<id>/`. Needs `storage`. */
  readonly storage: {
    /** Per-catalog search store. Previous assets are read-only. */
    searchStore(): Promise<{ file: string; previousAssets: string | null }>;
    readonly dir: string;
    /** A path inside the data folder; throws for a name that escapes it. */
    file(name: string): string;
  };
  /** API 1.11.0. Local processing in Studio. Needs images.process and storage. */
  readonly images: ExtensionImagesApi;
  /** API 1.12.0. Only jobs of this installation's declared runs. Needs workflows.runs. */
  readonly jobs: {
    /** API 1.13.0. Once inside an authorized jobs.submit tool. Only the approved dry run. */
    submit(): Promise<{ jobId: string }>;
    list(
      query: ExtensionRunScope & { after?: string },
    ): Promise<{ jobs: ExtensionRunJob[]; next: string | null }>;
  };
  readonly outputs: {
    /** API 1.13.0. Once inside an authorized outputs.capture tool, for the approved file. */
    capture(input: { file: string }): Promise<{ catalogId: string }>;
  };
  /** The extension's own settings, stored by Studio outside Studio Settings. */
  readonly settings: {
    get<T extends Record<string, unknown>>(): Promise<T>;
    set(value: Record<string, unknown>): Promise<void>;
  };
  /** Needs `catalog.read`; `organize`, `undo` and `checkUndo` need `catalog.organize`. */
  readonly catalog: {
    workspaces(): Promise<{ id: string; name: string }[]>;
    /** API 1.39.0. Live files in pages of 128, or one image. No Library paths. */
    indexPage(
      workspaceId: string,
      cursor: number | string,
    ): Promise<{ id: string; stamp: string | null }[]>;
    /** Upright, sRGB, square linear resize, no alpha. Edge from 16 through 512. */
    rgb(workspaceId: string, id: string, edge: number): Promise<Uint8Array | null>;
    page(query: ExtensionCatalogPageQuery): Promise<ExtensionCatalogPage>;
    image(id: string): Promise<ExtensionCatalogImage | null>;
    /** API 1.30.0. An imported input has no generation prompt. */
    source(id: string): Promise<ExtensionCatalogSource | null>;
    /**
     * The image file. With `maxEdge` (64 to 2048, API 1.1.0): a JPEG fitted inside that many
     * pixels, upright, with transparency on white, for tools such as a local vision model.
     */
    imageBytes(
      id: string,
      options?: { maxEdge?: number },
    ): Promise<{ mimeType: string; bytes: Uint8Array } | null>;
    tags(workspaceId: string): Promise<string[]>;
    collections(workspaceId: string): Promise<string[]>;
    contactSheet(
      imageIds: string[],
      layout: { columns: number; cell: number },
    ): Promise<ExtensionContactSheet>;
    organize(input: ExtensionOrganizeInput): Promise<ExtensionOrganizeResult>;
    undo(
      operationId: string,
    ): Promise<{ alreadyUndone: boolean; skippedImageIds: string[] } | null>;
    checkUndo(operationIds: string[]): Promise<ExtensionUndoCheck>;
  };
  readonly events: {
    /** Publishes `ext.<id>.<name>` on Studio's event channel. */
    emit(name: string, payload: unknown): void;
    subscribe(
      pattern: ExtensionEventSubscription,
      listener: (event: StudioEventForExtension) => void,
    ): () => void;
  };
  /**
   * The model engine of `runtime/catalog.json` (API 1.1.0). Needs `runtime`. Studio owns the
   * download (only after the user confirms), the folder and the process; `start` waits while a
   * ComfyUI job holds the GPU and returns how to reach the engine on loopback.
   */
  readonly runtime: {
    status(): Promise<ExtensionRuntimeSummary>;
    /** API 1.39.0. Read-only, receipt-checked files in this extension's catalog. */
    file(name: string): Promise<string | null>;
    /** Without `modelId`: the recommended installed model, else the first installed one. */
    /** API 1.30.0. Set cpuExperts only when the user chooses CPU offload. */
    start(
      modelId?: string,
      options?: { cpuExperts?: boolean },
    ): Promise<ExtensionRuntimeConnection>;
    stop(): Promise<void>;
  };
  /** API 1.5.0. Needs `wildcards.read`. Lists of every enabled source, read only. */
  readonly wildcards: {
    search(
      query?: ExtensionStyleContext & { q?: string; limit?: number },
    ): Promise<ExtensionWildcardSearch>;
    /** One list's entries, in pages of at most 500; `not_found` for an unknown id. */
    get(listId: string, page?: { offset?: number; limit?: number }): Promise<ExtensionWildcardPage>;
    resolve(
      prompt: string,
      options?: ExtensionStyleContext & { seed?: number; count?: number },
    ): Promise<ExtensionWildcardRoll>;
  };
  /** API 1.5.0. Needs `helpers.read`. */
  readonly helpers: ExtensionHelpersApi;
  /**
   * API 1.6.0. Needs `comfy.launch`. Starts and stops ComfyUI installs Studio detected, with a
   * command line Studio builds, on loopback only. The user allows each install once.
   */
  readonly comfy: ExtensionComfyApi;
  readonly log: {
    info(message: string): void;
    warn(message: string): void;
    error(message: string): void;
  };
}

export interface ExtensionRoutes {
  /** A fetch handler (for example a Hono app). Paths are relative to `/api/ext/<id>`. */
  fetch(request: ExtensionRequest): ExtensionResponse | Promise<ExtensionResponse>;
}

export type ExtensionToolHandler = (args: Record<string, unknown>) => unknown;

/** What Studio hands `buildSpec` (API 1.3.0). Studio already checked `params` against the schema. */
export interface WorkflowBuildInput {
  recipeId: string;
  /** The task requested by the agent or Create operation, or null for the workflow's choice. */
  task: GenerationTaskKind | null;
  prompt: string;
  negativePrompt: string | null;
  /** API 1.7.0. Studio's output choice, so workflow directives can respect transparent output. */
  outputBackground?: GenerationOutputContract['background'];
  /** `recipeParams` with the schema defaults filled in. */
  params: Record<string, unknown>;
  /** Ordered ids. API 1.9.0 marks a sequence's anchor without sharing file names or paths. */
  references: { id: string; anchor?: boolean }[];
}

/**
 * The workflow's part of a Generation Task Spec (API 1.3.0). Studio checks it, then builds the spec
 * itself: provider, model, size, output and filing stay with Studio.
 */
export interface WorkflowSpecContribution {
  /** API 1.43.0. For an action with conditional inputs, the active subset of instructionFields. */
  instructionFields?: string[];
  /** API 1.27.0. Required output geometry in whole pixels. */
  dimensions?: { width: number; height: number };
  /** One of the manifest's `tasks.supported`. */
  task: GenerationTaskKind;
  prompt: string;
  negativePrompt?: string | null;
  /** `recipe-provider-directives/v1` with this workflow's `recipeId`. */
  directives: RecipeProviderDirectives;
  quality?: {
    style?: string | null;
    color?: string | null;
    materials?: string | null;
    constraints?: string[];
    negative?: string[];
  };
  /** One entry per input reference, in order: `input` marks the image being edited. */
  references?: { role: 'input' | 'reference'; instruction: string }[];
}

export interface ExtensionRunParticipant {
  /** API 1.41.0. Return a handoff, never submit a provider job from the child. */
  operate?(input: import('./protocol').RunOperation): Promise<import('./protocol').RunSnapshot>;
  /** Read only. Return null to accept, or a short explanation for the user. */
  validateDispatch(input: ExtensionRunDispatch): string | null | Promise<string | null>;
  /** Idempotent by job id and attempt. Also receives open jobs during recovery. */
  onJobsAccepted(jobs: ExtensionRunJob[]): void | Promise<void>;
  /** Return true when the run changed. */
  onJobSettled(job: ExtensionRunJob): boolean | Promise<boolean>;
}

export interface ExtensionWorkflowDefinition {
  /** Required when the workflow manifest declares runs. */
  runs?: ExtensionRunParticipant;
  /** A pure function of its input: no I/O, no clock, no randomness. */
  buildSpec(
    input: WorkflowBuildInput,
  ): WorkflowSpecContribution | Promise<WorkflowSpecContribution>;
}

export interface ExtensionServerParts {
  /** API 1.18.0. Dedicated first-party provider servers, keyed by scoped provider id. */
  providers?: Record<string, ExtensionProviderDefinition>;
  routes?: ExtensionRoutes;
  /** Handlers for the tools the manifest declares, by tool name. */
  tools?: Record<string, ExtensionToolHandler>;
  /** API 1.3.0: the definitions of the manifest's `workflows`, by recipe id. */
  workflows?: Record<string, ExtensionWorkflowDefinition>;
  /**
   * API 1.6.0, with `contributes.comfyLauncher`: Create's Start ComfyUI calls `start` with no
   * install; the extension picks one and usually answers what `ctx.comfy.start` answered.
   */
  comfyLauncher?: {
    start(input: { installId?: string }): Promise<ExtensionComfyStartResult>;
  };
  start?(): void | Promise<void>;
  /** Called before the process exits; stop helper processes here. */
  stop?(): void | Promise<void>;
  /** Called on the first start after an update; the host backs up the data folder first. */
  migrate?(fromVersion: string | null): void | Promise<void>;
}

/** The default export of a server entry. */
export type ExtensionServerDefinition = (
  ctx: ExtensionServerContext,
) => ExtensionServerParts | Promise<ExtensionServerParts>;

/* ---------- UI side ---------- */

/** A component in the page's React copy. Typed loosely so the contract carries no React types. */
export type ExtensionComponent<Props = Record<string, never>> = (props: Props) => unknown;

/**
 * A new `id` means a new handoff, even for the same context.
 */
export interface ExtensionViewHandoff {
  id: number;
  prompt?: string;
  intent?: string;
  reference?: { name: string; dataUrl: string };
  /** A declared view or Library action. */
  action: string;
  imageIds?: string[];
  workspaceId?: string;
}

export interface ExtensionViewLink {
  project?: string;
  session?: string;
}
export interface ExtensionViewProps {
  link?: ExtensionViewLink;
  /** Supplied to views.dock. */
  selectedImageIds?: readonly string[];
  close?: () => void;
  /** True while the view is on screen. */
  active: boolean;
  handoff?: ExtensionViewHandoff;
}

/** One choice of a `ControlDropdown`: the stored value and the text the user reads. */
export interface ExtensionControlOption {
  value: string;
  label: string;
}

/** API 1.3.1: Create's compact parameter picker. The tooltip explains the choice. */
export interface ExtensionControlDropdownProps {
  title: string;
  value: string;
  options: ExtensionControlOption[];
  onSelect: (value: string) => void;
  tooltip?: string;
  icon?: ExtensionHostIcon;
}

/** The small, explicit set of Studio primitives an extension may draw with (customUI tokens). */
export interface ExtensionUiPrimitives {
  /** API 1.43.0. Multiline instruction with Create's wildcard menu and chips. */
  InstructionEditor: ExtensionComponent<{
    label: string;
    value: string;
    placeholder: string;
    onChange: (text: string) => void;
    rows: 2 | 3;
    disabled?: boolean;
    maxLength?: number;
  }>;
  Button: ExtensionComponent<Record<string, unknown>>;
  Input: ExtensionComponent<Record<string, unknown>>;
  Loader: ExtensionComponent<{ label?: string }>;
  /** API 1.3.1. */
  ControlDropdown: ExtensionComponent<ExtensionControlDropdownProps>;
}

/** API 1.9.0: the active workspace, workflow and origin only. Studio owns the images. */
export interface ExtensionFrameSequence {
  frames: { id: string; index: number; isOrigin: boolean }[];
  sequenceId: string | null;
  sourceFrameId: string | null;
  /** Null until Studio locates the current reference in the loaded frames. */
  currentRefIndex: number | null;
  isLoading: boolean;
  hasError: boolean;
  hasMore: boolean;
  uploadFailed: boolean;
  retry(): void;
  loadMore(): void;
  select(id: string): void;
  upload(file: ExtensionUploadFile): void;
  focusPrompt(): void;
}

type ExtensionAbortSignal = typeof globalThis extends { AbortSignal: { prototype: infer S } }
  ? S
  : never;

/** API 1.34.0. A view-local handle. No file name, URL, catalog id or reusable access token. */
export interface WorkflowPixelSource {
  readonly id: string;
  /** Fresh upright RGBA8, optionally scaled down to a long edge of 1 to 8192 pixels. */
  read(options?: { maxEdge?: number; signal?: ExtensionAbortSignal }): Promise<{
    width: number;
    height: number;
    rgba: Uint8ClampedArray;
  }>;
}

/** API 1.35.0. A generated image in row-major RGBA8. Studio encodes the PNG. */
export interface WorkflowEditImage {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

/** A single reviewed edit. The input always comes from Create's current selection. */
export interface WorkflowEditRequest {
  sourceId: string;
  params: Record<string, unknown>;
  prompt: string;
  variants: number;
  outputBackground?: 'workflow' | 'transparent';
  guide?: WorkflowEditImage | { restoredId: string };
  mask?: WorkflowEditImage;
}

/**
 * API 1.36.0. One PNG in the active workspace. All steps start from the same selected input.
 * clearMask fills only the white area with neutral gray before the masked edit.
 */
export interface WorkflowImageStep extends Omit<WorkflowEditRequest, 'variants'> {
  /** Unique in the plan, up to 80 characters. */
  id: string;
  /** Localized review title, up to 100 characters. */
  label: string;
  clearMask?: true;
}

export interface WorkflowStepOutcome {
  status: 'completed' | 'cancelled' | 'failed' | 'needs_review';
  /** Completed steps only, in order. Handles expire with the input, workspace or editor. */
  results: { id: string; image: WorkflowPixelSource }[];
  /** The first step that did not complete. No later step was submitted. */
  stoppedAt?: string;
  /** Only after a confirmed failure. Reviews this one step again and returns only its outcome. */
  retry?: (signal?: ExtensionAbortSignal) => Promise<WorkflowStepOutcome>;
}

/**
 * API 1.3.1: what Create hands a workflow's `View` (ADR 0019 → D-c). Studio keeps the Create state;
 * the view reads it and asks for changes.
 */
export interface ExtensionWorkflowViewProps {
  /** API 1.34.0. Only while the approved editor owns this input. A guide is never an input. */
  sourcePixels?: { readonly input: WorkflowPixelSource; readonly guide?: WorkflowPixelSource };
  /** API 1.35.0. Studio checks the proposal and asks the user before starting the batch. */
  reviewEdit?(request: WorkflowEditRequest, signal?: ExtensionAbortSignal): Promise<boolean>;
  /** API 1.36.0. Requires reviewedEdit.steps. Review one to four named edits in order. */
  reviewSteps?(
    steps: WorkflowImageStep[],
    signal?: ExtensionAbortSignal,
  ): Promise<WorkflowStepOutcome>;
  /** API 1.16.0. The registered view named by the current alias. Absent on the main route. */
  aliasView?: string;
  /** API 1.33.0. Editors with a Studio dock or source-first layout replace the first image in place through Create. */
  replaceSource?(file: ExtensionUploadFile): void;
  /** Also available for queued run workflows with declared references. */
  addReferences?(files: ExtensionUploadFile[]): void;
  /** API 1.16.0. Studio asks before submitting one action or a set of up to eight different
   * actions in the active view. A set requests one image per action. Only Studio owns references. */
  reviewActions?(
    actions: {
      params: Record<string, unknown>;
      /** API 1.33.0. Localized name shown next to this prompt in the review. */
      label?: string;
      prompt: string;
      outputBackground?: 'transparent' | 'workflow';
    }[],
  ): Promise<boolean>;
  /** API 1.27.0. Review up to 48 ordered items once. Resolve each handoff after
   * the previous job settles. Abort stops before the next dispatch. */
  reviewRun?(
    items: { id: string; prompt: string; variants: number; referenceImageIds: string[] }[],
    prepare: (
      id: string,
    ) => Promise<Parameters<NonNullable<ExtensionWorkflowViewProps['generateRunItem']>>[0]>,
    signal: { readonly aborted: boolean },
  ): Promise<boolean>;
  /** API 1.14.0. Run views ask Studio to review one handoff. Only the user's
   * Generate button sends it to Create. False means dismissed or no longer current. */
  generateRunItem?(input: {
    runId: string;
    params: Record<string, unknown>;
    prompt: string;
    /** API 1.35.0. Optional per-item choice. Omit to use the workflow rules. */
    outputBackground?: 'workflow' | 'transparent';
    referenceImageIds: string[];
    variants: number;
  }): Promise<boolean>;
  /** API 1.14.0. Studio previews the registered file and asks before saving it.
   * A dismissal returns null. The workflow must declare an outputs.capture tool. */
  captureOutput?(input: {
    runId: string;
    jobId: string;
    file: string;
  }): Promise<{ catalogId: string } | null>;
  /** `recipeParams` with schema defaults. Alias views edit the active mode's controls,
   * including choices excluded by the current action. Only effective values reach jobs. */
  params: Record<string, unknown>;
  /** On the main route of an alias workflow, pass just {mode} to open its saved view. */
  setParams: (next: Record<string, unknown>) => void;
  prompt: string;
  setPrompt: (next: string) => void;
  /** How many reference images Create holds. */
  references: number;
  /** API 1.9.0: available only with composer.sequence and catalog.read. */
  sequence?: ExtensionFrameSequence;
  /** API 1.10.0: registered maps requiring perception_maps. Only the host configures the draft. */
  perception?: {
    supported: boolean;
    /** Whether the draft matches the recommendation, when Studio has one for this provider. */
    ready: boolean;
    applyRecommended?: () => void;
  };
  /** API 1.24.0. Studio rail views may focus the prompt and request a supported canvas ratio. */
  focusPrompt?(): void;
  setAspectRatio?(ratio: string): void;
  /** API 1.8.0: the current canvas and effective output background, read only. */
  aspectRatio: string;
  outputBackground: GenerationOutputContract['background'];
  isGenerating: boolean;
  /** Why Generate is disabled, or null. */
  generateBlock: string | null;
  /** Generate with the current state. Run views must use generateRunItem instead. */
  generate: () => void;
  workspaceId: string | null;
  /** The selected provider, read only. */
  providerId: string;
  language: 'en' | 'es';
}

interface DockSelection {
  label: string;
  value: string;
  onChange(id: string): void;
}

interface DockOption {
  id: string;
  label: string;
}

/** API 1.24.0. The manifest selects who owns the rail, action and results. */
export interface ExtensionDockKit {
  Layout: ExtensionComponent<
    {
      title: string;
      stage: unknown;
      controls: unknown;
    } & (
      | {
          /** Studio rail. The host wraps the two rows and manages the optional settings panel. */
          icon: unknown;
          stageActions?: unknown;
          primary?: unknown;
          advanced?: unknown;
          changed?: boolean;
          onReset?: () => void;
        }
      | {
          /** Workflow rail. The view supplies the whole dock in controls and handles its own results. */
          rail: unknown;
          action?: { execute: () => void; disabled: boolean; content: unknown };
        }
    )
  >;
  StageUpload: ExtensionComponent<{ title: string }>;
  /** API 1.33.0. Studio draws the source and handles replacement, including load errors. */
  SourceStage?: ExtensionComponent<{ title: string; alt: string; allowPrompt?: boolean }>;
  /** API 1.38.0. An integer slider with an editable number and step buttons. */
  RangeField?: ExtensionComponent<{
    label: string;
    inputLabel?: string;
    value: number;
    min: number;
    max: number;
    onChange(value: number): void;
  }>;
  Group: ExtensionComponent<{ name?: string; children: unknown }>;
  ChoiceTiles: ExtensionComponent<
    DockSelection & {
      /** API 1.38.0. Mark the selected preset when its settings have changed. */
      changed?: boolean;
      choices: readonly (DockOption & { image: string; hint?: string })[];
    }
  >;
  TextChoice: ExtensionComponent<DockSelection & { choices: readonly DockOption[] }>;
  OptionList: ExtensionComponent<
    DockSelection & { options: readonly DockOption[]; icon?: unknown }
  >;
  AdvancedGroup: ExtensionComponent<{ title: string; icon: unknown; children: unknown }>;
  AdvancedRow: ExtensionComponent<{
    label: string;
    hint: string;
    stack?: boolean;
    /** API 1.38.0. Restore the automatic value for this row. */
    auto?: { active: boolean; onAuto(): void };
    children: unknown;
  }>;
}

/** API 1.3.1: Create's places a workflow draws in. */
export interface ExtensionCreateKit {
  /** Present when a workflow declares composer.dock. */
  dock?: ExtensionDockKit;
  /** The workflow area: `children` in the canvas, `controls` in Create's parameter dock. */
  Layout: ExtensionComponent<{ controls?: unknown; children?: unknown; editorLabel?: string }>;
  /** API 1.8.0: first reference and its remove button. The image stays with Studio. */
  ReferencePreview: ExtensionComponent<{ removeLabel: string }>;
  /** API 1.10.0: first reference at its natural aspect ratio for an annotation overlay. */
  SourceImage: ExtensionComponent<{
    alt: string;
    className?: string;
    index?: number;
    removeLabel?: string;
    /** API 1.33.0. No event, path or image data is exposed. */
    onError?(): void;
  }>;
  /** API 1.9.0: a loaded frame, or the active reference when frameId is omitted. */
  FrameImage: ExtensionComponent<{
    frameId?: string;
    alt: string;
    className?: string;
    thumbnail?: boolean;
  }>;
  /** Create's results for the current workspace. */
  Results: ExtensionComponent;
}

/** API 1.3.1: a workflow's Create part. `buildSpec` is the same pure function as on the server. */
export interface ExtensionUiWorkflow {
  View: ExtensionComponent<ExtensionWorkflowViewProps>;
  /** API 1.44.0. A short localized fix for the Studio Generate button, or null when ready.
   * Pure and synchronous. Share the rule with buildSpec, which still checks every caller. */
  generationIssue?(
    draft: Pick<
      ExtensionWorkflowViewProps,
      'params' | 'prompt' | 'references' | 'outputBackground'
    >,
  ): string | null;
  buildSpec(
    input: WorkflowBuildInput,
  ): WorkflowSpecContribution | Promise<WorkflowSpecContribution>;
  /**
   * API 1.21.0, optional. Load recipe calls it when an image's `paramsVersion` is older than the
   * manifest's. Return the controls in the current shape (a pure function: no network, no files).
   * It runs in the same place and with the same 10 second limit as `buildSpec`. A throw or an
   * answer that is not an object makes Studio keep only the saved keys that still fit the schema.
   */
  upgradeParams?(
    controls: Record<string, unknown>,
    fromVersion: number,
  ): Record<string, unknown> | Promise<Record<string, unknown>>;
}

export const EXTENSION_HOST_ICONS = [
  'alert',
  'check',
  'refresh',
  'puzzle',
  'tags',
  'trash',
  'sparkles',
  'scissors',
] as const;
export type ExtensionHostIcon = (typeof EXTENSION_HOST_ICONS)[number];

export type {
  ExtensionGeneration,
  GenerationInput,
  GenerationRequest,
  GenerationReceipt,
  ExtensionJobBatch,
  GenerationPreview,
} from './generation';
export interface ExtensionUiHost {
  /** API 1.31.0. Needs generation.submit and catalog.read. Only Studio confirms spending. */
  readonly generation: import('./generation').ExtensionGeneration;
  readonly analysis: import('./analysis').ExtensionAnalysisUi;
  readonly apiVersion: string;
  readonly extensionId: string;
  language(): 'en' | 'es';
  /** Looks up `ext.<id>.*` texts registered with `registerMessages`. */
  t(key: string, params?: Record<string, string | number>): string;
  registerMessages(language: 'en' | 'es', messages: Record<string, string>): void;
  readonly api: {
    /** Absolute URL of a path under `/api/ext/<id>/`. */
    url(path: string): string;
    fetch(path: string, init?: ExtensionRequestInit): Promise<ExtensionResponse>;
    json<T>(path: string, init?: ExtensionRequestInit): Promise<T>;
  };
  readonly events: {
    subscribe(type: string, listener: (event: StudioEventForExtension) => void): () => void;
  };
  /** API 1.28.0. Needs catalog.read. No model path or file access. */
  readonly catalog: {
    detail(id: string): Promise<{
      id: string;
      model: Pick<CatalogImageModel, 'format' | 'sizeBytes' | 'stats'> | null;
    }>;
  };
  readonly library: {
    /** Tells Studio's open Library views that tags or collections changed, so they reload. */
    changed(): void;
    /** A loadable URL for an image's `thumbnailUrl`, at most `maxEdge` pixels on its long side. */
    thumbnail(thumbnailUrl: string, maxEdge?: number): string;
    /**
     * API 1.20.0. Needs `library.save`. Studio shows its own dialog with a preview, the workspace
     * and the source image; only the user's answer saves. Resolves `{catalogId}`, or null when the
     * user declines or the dialog is dismissed. `file` is one static PNG up to 32 MiB, 8192 pixels
     * a side and 16 million pixels; Studio keeps it as it is. `sourceImageId` is the Library image
     * it came from, or null for a local file.
     */
    saveResult(input: {
      file: { readonly size: number; readonly type: string };
      workspaceId: string;
      sourceImageId: string | null;
      title?: string;
      /** One short word for how it relates to its source, such as "Cutout" (32 characters at most). */
      relation?: string;
    }): Promise<{ catalogId: string } | null>;
  };
  readonly ui: ExtensionUiPrimitives;
  /** API 1.3.1. */
  readonly create: ExtensionCreateKit;
  /**
   * API 1.5.0. Needs `helpers.read`: the same calls as `ctx.helpers`, over Studio's API. Without
   * the permission every call rejects with `permission_denied`.
   */
  readonly helpers: ExtensionHelpersApi;
  readonly icons: Record<ExtensionHostIcon, ExtensionComponent<{ size?: number }>>;
  /** Opens Settings → Extensions, where the user manages this extension and its local model (1.1.0). */
  openSettings(): void;
  /** API 1.32.0. Navigation and draft review only. */
  open(request: ExtensionOpenRequest): boolean;
  readonly styles: ExtensionStyles;
}

export type ExtensionOpenRequest =
  | { kind: 'image'; imageId: string; imageIds?: string[] }
  | { kind: 'compare'; imageIds: string[] }
  | { kind: 'variation'; sourceImageId: string; prompt: string }
  | { kind: 'create'; prompt: string; referenceIds: readonly string[]; mode?: 'replace' | 'append' }
  | { kind: 'styles'; query?: string }
  | { kind: 'style'; packId: string; presetId: string }
  | { kind: 'batch'; batchId: string }
  | { kind: 'jobs' }
  | { kind: 'toast'; message: string; tone?: 'success' | 'warning' | 'error' | 'info' }
  | { kind: 'view'; link?: ExtensionViewLink; newTab?: boolean };

export interface ExtensionStyle {
  id: string;
  name: string;
  packId: string;
  packName: string;
  categoryName: string;
  tags: string[];
  styleAnchors?: string[];
  defaultImage?: string;
}
export interface ExtensionStyles {
  search(query?: string): Promise<ExtensionStyle[]>;
  directions(packId: string, presetId: string): Promise<string>;
  Picker: ExtensionComponent<{ onPick: (style: ExtensionStyle) => void; onClose: () => void }>;
  draft(input: {
    draft: UserStylePresetDraft;
    assets: UserStylePresetAssets;
    pendingFields: UserStyleVisualDnaKey[];
    suggestedFields?: UserStyleVisualDnaKey[];
    requestFields?: (
      fields: UserStyleVisualDnaKey[],
    ) => Promise<Partial<Record<UserStyleVisualDnaKey, string>>>;
    data?: Record<string, unknown>;
    returnTo?: ExtensionViewLink;
  }): void;
}

/** API 1.42.0. Bound to one editor revision. No image bytes or style text. */
export interface ExtensionPromptActionProps {
  prompt: string;
  hasStyles: boolean;
  hasReference: boolean;
  workflow?: string;
  /** False if the draft changed or text composition is in progress. */
  replace(next: string): boolean;
  /** Available until the next edit. */
  undo?: () => void;
  openSettings(): void;
}

export interface ExtensionUiParts {
  promptAction?: ExtensionComponent<ExtensionPromptActionProps>;
  /** `main` opens from the rail item. */
  views?: Record<string, ExtensionComponent<ExtensionViewProps>>;
  settingsPanel?: ExtensionComponent;
  /** API 1.3.1: the Create part of the manifest's `workflows`, by recipe id. */
  workflows?: Record<string, ExtensionUiWorkflow>;
}

/** The default export of a UI entry. */
export type ExtensionUiDefinition = (host: ExtensionUiHost) => ExtensionUiParts;

/* ---------- Host listing (`/api/ext-host/extensions`) ---------- */

export type CodeExtensionState =
  /** Installed or found in a dev source, never enabled. */
  | 'disabled'
  /** Enabled before, but a new version asks for more permissions or an installed file changed. */
  | 'needs_approval'
  /** Outside the Studio or API range; it never loads. */
  | 'blocked'
  | 'enabled';

export type CodeExtensionProcessState = 'none' | 'stopped' | 'starting' | 'running' | 'failed';

export interface CodeExtensionListItem {
  /** Only on enable, when copied runs need replacement Library images. */
  missingRuns?: string[];
  /** API 1.17.0. Only verified provider declarations may be reviewed. */
  providerReview?: ExtensionProviderReview;
  id: string;
  title: string;
  description: string | null;
  /** API 1.23.0: the manifest's translated title and description. */
  labels?: ExtensionTranslations;
  publisher: string;
  version: string;
  origin: 'installed' | 'dev';
  /**
   * Installed from an official source with a verified archive and unchanged files. An official
   * extension enables with an inline switch; any other one shows the trust dialog.
   */
  official: boolean;
  /** Only a verified official workflow can appear in the grouped trust dialog. */
  workflowOffer?: { source: string; sha256: string };
  /** Folder name of the source, never a full path. */
  sourceLabel: string;
  state: CodeExtensionState;
  /** Why the extension is blocked or needs approval. */
  reason: string | null;
  reasonText?: ServerText;
  process: CodeExtensionProcessState;
  lastError: string | null;
  permissions: CodeExtensionPermission[];
  /** Permissions added since the last approval. */
  newPermissions: CodeExtensionPermission[];
  hasServer: boolean;
  hasRuntime: boolean;
  /** API 1.6.0: it answers Create's Start ComfyUI (`contributes.comfyLauncher`). */
  comfyLauncher: boolean;
  /** The enabled extension has a Settings contribution, independent of its rail view. */
  settingsPanel?: boolean;
  promptAction?: boolean;
  ui: { entry: string } | null;
  rail: { icon: string; labels: Partial<Record<'en' | 'es', string>> } | null;
  /** Action ids that open the view from a Library selection or a workspace menu. */
  libraryActions: string[];
  librarySearch?: boolean;
  viewActions?: CodeExtensionContributions['viewActions'];
  keepMounted?: boolean;
  imageBadge?: CodeExtensionContributions['imageBadge'];
  mcpToolPrefix?: string;
  /** The tool that proposes image names for Library renames (API 1.2.0); null without one. */
  imageNames: string | null;
  tools: { name: string; access: string; runAction?: 'outputs.capture' | 'jobs.submit' }[];
  /** API 1.3.1: the manifest's workflows, each with its parameter schema (null when unreadable). */
  workflows: CodeExtensionListWorkflow[];
  dataBytes: number;
}

export interface CodeExtensionListWorkflow extends CodeExtensionWorkflow {
  schema: Record<string, unknown> | null;
}

export interface CodeExtensionsResponse {
  previousSearchIndex?: boolean;
  apiVersion: string;
  extensions: CodeExtensionListItem[];
  /** Data folders of extensions that are no longer installed. */
  keptData: { id: string; bytes: number }[];
  /** API 1.21.0. The last label seen for each workflow id, kept after an uninstall. */
  workflowLabels?: WorkflowLabels;
  invalid: { folder: string; issues: string[] }[];
}
