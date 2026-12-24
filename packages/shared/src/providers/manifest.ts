import type {
  BuiltInGenerationProvider,
  GenerationProviderId,
  ProviderRuntimeKind,
} from '../generationContracts';
import type { ComposerControlId, StudioImageSize } from '../providerCapabilities';
import { type ReadinessTexts } from '../serverMessages';

/** Studio sign-in store a provider can use. The ChatGPT store keeps its internal `codex` id. */
export type ProviderSignInStore = 'codex' | 'xai' | 'google';

/** How a provider proves who the user is. A provider can offer more than one route. */
export interface ProviderAuth {
  /** Takes an API key from a backend environment variable or a Studio store. */
  apiKey?: boolean;
  /** Studio sign-in store. */
  signIn?: ProviderSignInStore;
  /** A local CLI owns its own sign-in; Studio never reads it. */
  cliLogin?: boolean;
}

/** Fixed, non-secret limits and controls. The UI derives its provider chrome from these. */
export interface ProviderManifestFacts {
  /** Explicit support for the built-in Styles workflow with pack-provided artist descriptions. */
  styleTransfer?: 'artist_descriptions';
  maxInputImages: number;
  /** Images one generation can request. */
  maxOutputCount: number;
  /** Native transparent output. */
  supportsTransparentBackground: boolean;
  /** Output sizes the provider honors; other saved sizes run at 1K. */
  imageSizes: readonly StudioImageSize[];
  /** Declarative Create composer controls supported by this provider. */
  controls: readonly ComposerControlId[];
  /** Workflow features this provider handles well; workflows name the ones they need. */
  features: readonly ProviderFeature[];
  /** Built-in gateways can qualify individual routes before every model has been tested. */
  workflowModels?: readonly {
    id: string;
    /** Provider whose mark identifies the maker behind a gateway route. */
    makerId?: string;
    features: readonly ProviderFeature[];
    maxInputImages: number;
  }[];
  /** Promote the first reference when an edit does not name a base image. */
  editInput?: boolean;
}

/**
 * What a provider handles well enough for workflows to rely on (ADR 0019 → requires).
 * `multi_reference`: keeps one identity across several reference images. `precise_edit`: changes
 * one part of a source image and keeps the rest. `exact_layout`: follows exact grids, panels and
 * sheet layouts. `perception_maps`: draws pixel-aligned depth, normal and mask maps.
 * `model_output`: runs `model_generate` and returns a preview picture plus a GLB (ADR 0023).
 */
export const PROVIDER_FEATURES = [
  'multi_reference',
  'precise_edit',
  'exact_layout',
  'perception_maps',
  'model_output',
] as const;
export type ProviderFeature = (typeof PROVIDER_FEATURES)[number];

/** What a workflow needs from a provider. Omitted fields need nothing. */
export interface WorkflowProviderRequirements {
  features?: readonly ProviderFeature[];
  minInputImages?: number;
}

/**
 * Approved extension providers can serve model workflows. Other workflows require a tested provider or explicit built-in model capabilities.
 * Every provider must have all requested features and accept enough input images.
 */
export function providerMeetsRequirements(
  manifest: {
    tested: boolean;
    origin?: ProviderManifest['origin'];
    facts: Pick<ProviderManifestFacts, 'features' | 'maxInputImages' | 'workflowModels'>;
  },
  requires: WorkflowProviderRequirements = {},
  model?: string | null,
) {
  const routes = manifest.origin === 'built_in' && manifest.facts.workflowModels;
  if (routes) {
    const matches = (m: Pick<ProviderManifestFacts, 'features' | 'maxInputImages'>) =>
      (requires.features ?? []).every((feature) => m.features.includes(feature)) &&
      m.maxInputImages >= (requires.minInputImages ?? 0);
    return model
      ? matches(routes.find((m) => m.id === model) ?? { features: [], maxInputImages: 0 })
      : routes.some(matches);
  }
  return (
    (manifest.tested ||
      ((manifest.origin === 'extension' || manifest.origin === 'custom') &&
        requires.features?.includes('model_output') === true &&
        manifest.facts.maxInputImages >= 1)) &&
    (requires.features ?? []).every((feature) => manifest.facts.features.includes(feature)) &&
    manifest.facts.maxInputImages >= (requires.minInputImages ?? 0)
  );
}

/** Readiness copy shown by the capability catalog. */
export interface ProviderReadinessCopy {
  activeDetail: string;
  plannedDetail: string;
  missingDetail: string;
  /** Shown instead of `activeDetail` when a Studio sign-in is ready. */
  subscriptionReadyDetail?: string;
  /** Codes of the details above; built-in providers need none. */
  texts?: ReadinessTexts;
}

/** One choice of a provider field, in Settings or the Create composer. */
export interface ProviderFieldChoice {
  value: string;
  label: string;
}

/** The execution default fields Settings renders for a provider. */
export interface ProviderDefaultsFields {
  model: {
    /**
     * `runtime`: a select of the models the provider runtime reports, or free text when it
     * reports none. `text`: free text, with optional suggestions.
     */
    source: 'runtime' | 'text';
    /** Who picks the model when the user leaves it empty: a local CLI or the provider. */
    defaultFrom: 'cli' | 'provider';
    suggestions?: readonly string[];
    /** Title-case model ids that the runtime lists without a label. */
    titleCaseIds?: boolean;
  };
  /** Choices for the reasoning select; null shows free text; false hides the field. */
  reasoning: readonly ProviderFieldChoice[] | null | false;
  /** Choices for the service tier select; null hides the field. */
  serviceTier: readonly ProviderFieldChoice[] | null;
}

/**
 * The Settings panel for a provider's execution defaults: generic fields, or a built-in panel
 * for a provider whose defaults need their own controls.
 */
export type ProviderSettingsPanel =
  | { kind: 'fields'; fields: ProviderDefaultsFields }
  | { kind: 'chatgpt_http' }
  | { kind: 'google_image' };

/**
 * The execution chrome of the Create composer. `other` shows the provider name and the generic
 * options; the others are built-in model and option panels.
 */
export type ProviderComposerKind =
  | 'codex'
  | 'chatgpt'
  | 'grok'
  | 'google'
  | 'antigravity'
  | 'other';

/**
 * When a declared composer control shows. Every condition that is set must hold; a control
 * without a rule always shows.
 */
export interface ComposerControlRule {
  /** Shows only for these image models. */
  models?: readonly string[];
  /** Hidden while one of these operations is selected. */
  hiddenForOperations?: readonly string[];
  /** Shows only when there is more than one image size to choose from. */
  needsSizeChoice?: boolean;
  /** Shows only when the selected model can make animated GIFs. */
  needsGif?: boolean;
}

/** How Studio renders a provider's settings and per-job options. */
export interface ProviderUi {
  settings: ProviderSettingsPanel;
  composer: ProviderComposerKind;
  /** Output formats the composer offers when its `outputFormat` control shows. */
  outputFormats?: readonly ProviderFieldChoice[];
  /** Conditions for controls in `facts.controls` that depend on the model or operation. */
  controlRules?: Partial<Record<ComposerControlId, ComposerControlRule>>;
}

export const SERVICE_TIER_CHOICES: readonly ProviderFieldChoice[] = [
  { value: 'fast', label: 'Fast' },
  { value: 'flex', label: 'Flex' },
];

/** Defaults fields for a provider with a model list, free-text reasoning and service tiers. */
export const GENERIC_DEFAULTS_FIELDS: ProviderDefaultsFields = {
  model: { source: 'runtime', defaultFrom: 'provider' },
  reasoning: null,
  serviceTier: SERVICE_TIER_CHOICES,
};

/** Declarative, non-secret description of one Generation Provider (ADR 0017). */
export interface ProviderManifest {
  /** A built-in id, or `custom.<slug>` for a custom provider. */
  id: GenerationProviderId;
  /** `custom` for a provider the user added in Settings (ADR 0017, level 2). */
  origin: 'built_in' | 'custom' | 'extension';
  /** Execution revision for this activation and credential set. Separate from key management. */
  approvalId?: string;
  /** Full name, such as `Codex app-server`. */
  label: string;
  /** Brand name next to the provider mark, such as `Antigravity`. */
  shortLabel: string;
  /** Narrow chrome such as the status bar and the provider switch. */
  compactLabel: string;
  runtimeKind: ProviderRuntimeKind;
  auth: ProviderAuth;
  requiresSecret: boolean;
  requiresLocalRuntime: boolean;
  facts: ProviderManifestFacts;
  readiness: ProviderReadinessCopy;
  /**
   * Workflow inputs Create shows for each run: a custom `comfy-workflow` provider only (ADR 0017,
   * amendment). Never the reference into the workflow.
   */
  workflowControls?: readonly import('../customProviders').ComfyWorkflowControlSpec[];
  /** Verified against the live service. Untested adapters carry the Untested label. */
  tested: boolean;
  /** Position in visible provider lists, from 0. Null keeps it out of the presentation order. */
  order: number | null;
  /** Studio reads this provider's usage at `GET /api/providers/:id/usage`. */
  reportsUsage: boolean;
  ui: ProviderUi;
}

const STUDIO_MAX_INPUT_IMAGES = 10;
const PROVIDER_BATCH_MAX = 10;
const STANDARD_SIZES = ['512px', '1K'] as const satisfies readonly StudioImageSize[];

export interface DefineProviderManifestInput {
  id: BuiltInGenerationProvider;
  label: string;
  shortLabel: string;
  compactLabel?: string;
  runtimeKind: ProviderRuntimeKind;
  auth?: ProviderAuth;
  requiresSecret?: boolean;
  requiresLocalRuntime?: boolean;
  facts?: Partial<ProviderManifestFacts>;
  readiness: ProviderReadinessCopy;
  tested?: boolean;
  order: number | null;
  reportsUsage?: boolean;
  ui?: ProviderUi;
}

/** Fills the Studio-wide defaults: 10 inputs, 10 outputs, 512px and 1K, ratio and count. */
export function defineProviderManifest(input: DefineProviderManifestInput): ProviderManifest {
  return {
    id: input.id,
    origin: 'built_in',
    label: input.label,
    shortLabel: input.shortLabel,
    compactLabel: input.compactLabel ?? input.shortLabel,
    runtimeKind: input.runtimeKind,
    auth: input.auth ?? {},
    requiresSecret: input.requiresSecret ?? false,
    requiresLocalRuntime: input.requiresLocalRuntime ?? false,
    facts: {
      maxInputImages: STUDIO_MAX_INPUT_IMAGES,
      maxOutputCount: PROVIDER_BATCH_MAX,
      supportsTransparentBackground: false,
      imageSizes: STANDARD_SIZES,
      controls: ['ratio', 'count'],
      features: [],
      ...input.facts,
    },
    readiness: input.readiness,
    tested: input.tested ?? true,
    order: input.order,
    reportsUsage: input.reportsUsage ?? false,
    ui: input.ui ?? {
      settings: { kind: 'fields', fields: GENERIC_DEFAULTS_FIELDS },
      composer: 'other',
    },
  };
}

export { STUDIO_MAX_INPUT_IMAGES };
