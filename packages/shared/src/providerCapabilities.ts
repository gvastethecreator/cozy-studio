import type {
  BuiltInGenerationProvider,
  GenerationProviderId,
  ProviderRuntimeKind,
} from './generationContracts';
import type { EditableStudioSettings } from './studioSettings';
import type { ProviderManifest } from './providers/manifest';
import {
  BUILT_IN_PROVIDER_MANIFESTS,
  getProviderManifest,
  listCustomProviderManifests,
  listExtensionProviderManifests,
} from './providers/registry';
import type { ComfyServerState } from './comfyServer';
import {
  builtInReadinessTexts,
  serverText,
  type ReadinessTexts,
  type ServerText,
} from './serverMessages';

/** `off` and `incomplete` come from the provider's ComfyUI server. See `withComfyServerState`. */
export type ProviderCapabilityStatus =
  | 'active'
  | 'planned'
  | 'not_configured'
  | 'off'
  | 'incomplete';
export type ProviderSecretState = 'not_required' | 'configured' | 'missing';
export type ProviderLocalRuntimeState = 'not_required' | 'configured' | 'missing' | 'invalid';
export type ProviderSubscriptionAuthState =
  | 'not_applicable'
  | 'logged_out'
  | 'pending'
  | 'logged_in'
  | 'refresh_failed';

export interface GenerationProviderCapability {
  providerId: GenerationProviderId;
  label: string;
  runtimeKind: ProviderRuntimeKind;
  status: ProviderCapabilityStatus;
  isDefault: boolean;
  hasAdapter: boolean;
  canExecute: boolean;
  secretState: ProviderSecretState;
  subscriptionAuthState: ProviderSubscriptionAuthState;
  detail: string;
  detailText?: ServerText;
}

export interface GenerationProviderCapabilitiesResponse {
  providers: GenerationProviderCapability[];
  /** Manifests of the custom providers, which clients register (ADR 0017). */
  customProviders?: ProviderManifest[];
  extensionProviders?: ProviderManifest[];
}

export interface GenerationProviderRuntimePreflight {
  providerId: GenerationProviderId;
  runtimeKind: ProviderRuntimeKind;
  /** Every execution route currently usable for this provider. */
  availableRuntimeKinds?: ProviderRuntimeKind[];
  secretState: ProviderSecretState;
  secretSource: string | null;
  /** Captured subscription route readiness, even when another secret source takes priority. */
  subscriptionAuthReady?: boolean;
  localRuntimeState: ProviderLocalRuntimeState;
  localRuntimeSource: string | null;
  canAttemptExecution: boolean;
  diagnostics: string[];
  /** Parts of each diagnostic, aligned with `diagnostics`; empty when it has no code. */
  diagnosticTexts?: ServerText[][];
  connectionMessage?: ServerText;
  neonCatalog?: import('./providers/neon').NeonCatalog;
  availableModels?: string[];
  /** Human-readable model labels aligned with `availableModels`, when the runtime provides them. */
  availableModelOptions?: Array<{ id: string; label: string }>;
  defaultModel?: string | null;
  cliVersion?: string | null;
}

export interface GenerationProviderRuntimePreflightResponse {
  providers: GenerationProviderRuntimePreflight[];
}

export type StudioImageSize = '512px' | '1K' | '2K' | '4K' | '8K';

export type ComposerControlId =
  | 'ratio'
  | 'count'
  | 'model'
  | 'background'
  | 'negative'
  | 'size'
  | 'reasoning'
  | 'speed'
  | 'operation'
  | 'thinking'
  | 'interaction'
  | 'outputFormat'
  /** The inputs a custom ComfyUI workflow shows in Create (ADR 0017, amendment). */
  | 'workflow';

export const TUNING_CONTROL_IDS = [
  'background',
  'size',
  'reasoning',
  'speed',
  'operation',
  'thinking',
  'interaction',
  'outputFormat',
  'workflow',
] as const satisfies readonly ComposerControlId[];

const TUNING_CONTROL_SET: ReadonlySet<ComposerControlId> = new Set(TUNING_CONTROL_IDS);

/** Fixed, non-secret facts about one built-in provider. The UI derives its labels and limits from these. */
export interface ProviderFacts {
  /** Full name, such as `Codex app-server`. */
  label: string;
  /** Brand name next to the provider mark, such as `Antigravity`. */
  shortLabel: string;
  /** Narrow chrome such as the status bar and the provider switch. */
  compactLabel: string;
  maxInputImages: number;
  /** Images one generation can request. */
  maxOutputCount: number;
  /** Native transparent output. */
  supportsTransparentBackground: boolean;
  /** Output sizes the provider honors; other saved sizes run at 1K. */
  imageSizes: readonly StudioImageSize[];
  /** Declarative Create composer controls supported by this provider. */
  controls: readonly ComposerControlId[];
}

function projectProviderFacts(manifest: ProviderManifest): ProviderFacts {
  return {
    label: manifest.label,
    shortLabel: manifest.shortLabel,
    compactLabel: manifest.compactLabel,
    ...manifest.facts,
  };
}

/** Projection of the provider manifests (ADR 0017). */
export const PROVIDER_FACTS = Object.fromEntries(
  BUILT_IN_PROVIDER_MANIFESTS.map((manifest) => [manifest.id, projectProviderFacts(manifest)]),
) as Readonly<Record<BuiltInGenerationProvider, ProviderFacts>>;

/** Facts for a built-in or custom provider, or null for an unknown id such as one from an old record. */
export function getProviderFacts(providerId: string | null | undefined): ProviderFacts | null {
  const manifest = getProviderManifest(providerId);
  return manifest ? projectProviderFacts(manifest) : null;
}

export interface ResolveComposerControlsContext {
  imageModel?: string | null;
  operation?: string;
  imageSizesCount?: number;
  canGenerateGif?: boolean;
}

/**
 * Active controls for a provider in the current model and operation: the manifest's controls,
 * filtered by its `ui.controlRules`.
 */
export function resolveProviderComposerControls(
  providerId: GenerationProviderId,
  context?: ResolveComposerControlsContext,
): ComposerControlId[] {
  const manifest = getProviderManifest(providerId);
  const baseControls = (manifest?.facts ?? PROVIDER_FACTS.dry_run).controls;
  const rules = manifest?.ui.controlRules ?? {};
  const operation = context?.operation ?? 'prompt';
  return baseControls.filter((control) => {
    const rule = rules[control];
    if (!rule) return true;
    if (rule.models && !rule.models.includes(context?.imageModel ?? '')) return false;
    if (rule.hiddenForOperations?.includes(operation)) return false;
    if (rule.needsSizeChoice && (context?.imageSizesCount ?? 2) <= 1) return false;
    if (rule.needsGif && !context?.canGenerateGif) return false;
    return true;
  });
}

export function resolveProviderTuningControls(
  controls: readonly ComposerControlId[],
): ComposerControlId[] {
  return controls.filter((control) => TUNING_CONTROL_SET.has(control));
}

export interface CreateProviderCapabilitiesInput {
  settings: Pick<EditableStudioSettings, 'defaultProviderId'>;
  secretConfigured?: Partial<Record<GenerationProviderId, boolean>>;
  localRuntimeConfigured?: Partial<Record<GenerationProviderId, boolean>>;
  subscriptionAuthConfigured?: Partial<Record<GenerationProviderId, boolean>>;
  subscriptionAuthState?: Partial<Record<GenerationProviderId, ProviderSubscriptionAuthState>>;
  providers?: readonly ProviderCapabilityDefinition[];
}

export interface ProviderCapabilityDefinition {
  providerId: GenerationProviderId;
  label: string;
  runtimeKind: ProviderRuntimeKind;
  hasAdapter: boolean;
  requiresSecret: boolean;
  requiresLocalRuntime?: boolean;
  activeDetail: string;
  subscriptionReadyDetail?: string;
  plannedDetail: string;
  missingDetail: string;
  texts?: ReadinessTexts;
}

function projectProviderCapability(manifest: ProviderManifest): ProviderCapabilityDefinition {
  const { activeDetail, plannedDetail, missingDetail, subscriptionReadyDetail } =
    manifest.readiness;
  return {
    providerId: manifest.id,
    label: manifest.label,
    runtimeKind: manifest.runtimeKind,
    hasAdapter: true,
    requiresSecret: manifest.requiresSecret,
    ...(manifest.requiresLocalRuntime ? { requiresLocalRuntime: true } : {}),
    activeDetail,
    ...(subscriptionReadyDetail ? { subscriptionReadyDetail } : {}),
    plannedDetail,
    missingDetail,
    texts: manifest.readiness.texts ?? builtInReadinessTexts(manifest.id),
  };
}

/** Projection of the provider manifests (ADR 0017). */
export const BUILT_IN_PROVIDER_CAPABILITIES: readonly ProviderCapabilityDefinition[] =
  BUILT_IN_PROVIDER_MANIFESTS.map(projectProviderCapability);

/** Built-in capability definitions, then the custom providers'. */
export function listProviderCapabilityDefinitions(): ProviderCapabilityDefinition[] {
  return [
    ...BUILT_IN_PROVIDER_CAPABILITIES,
    ...listCustomProviderManifests().map(projectProviderCapability),
    ...listExtensionProviderManifests().map(projectProviderCapability),
  ];
}

function resolveSecretState(requiresSecret: boolean, configured: boolean): ProviderSecretState {
  if (!requiresSecret) return 'not_required';
  return configured ? 'configured' : 'missing';
}

function resolveSubscriptionAuthState(
  providerId: GenerationProviderId,
  subscriptionAuthState: Partial<Record<GenerationProviderId, ProviderSubscriptionAuthState>>,
): ProviderSubscriptionAuthState {
  if (getProviderManifest(providerId)?.auth.signIn) {
    return subscriptionAuthState[providerId] ?? 'logged_out';
  }
  return 'not_applicable';
}

export function createGenerationProviderCapabilities({
  settings,
  secretConfigured = {},
  localRuntimeConfigured = {},
  subscriptionAuthConfigured = {},
  subscriptionAuthState = {},
  providers = BUILT_IN_PROVIDER_CAPABILITIES,
}: CreateProviderCapabilitiesInput): GenerationProviderCapabilitiesResponse {
  return {
    providers: providers.map((provider) => {
      const secretReady = Boolean(secretConfigured[provider.providerId]);
      const subscriptionReady = Boolean(subscriptionAuthConfigured[provider.providerId]);
      const localReady = Boolean(localRuntimeConfigured[provider.providerId]);
      const runtimeReady = provider.requiresLocalRuntime ? localReady || subscriptionReady : true;
      const credentialReady = !provider.requiresSecret || secretReady || subscriptionReady;
      const configured = credentialReady && runtimeReady;
      const canExecute = provider.hasAdapter && configured;
      const status: ProviderCapabilityStatus = canExecute
        ? 'active'
        : configured
          ? 'planned'
          : 'not_configured';
      const runtimeKind =
        subscriptionReady && provider.providerId === 'grok'
          ? 'subscription_http'
          : provider.runtimeKind;
      const activeDetail =
        subscriptionReady && provider.subscriptionReadyDetail
          ? provider.subscriptionReadyDetail
          : provider.activeDetail;

      const variant =
        status === 'planned'
          ? 'planned'
          : status !== 'active'
            ? 'missing'
            : activeDetail === provider.subscriptionReadyDetail
              ? 'subscription'
              : 'active';

      return {
        providerId: provider.providerId,
        label: provider.label,
        runtimeKind,
        status,
        isDefault: settings.defaultProviderId === provider.providerId,
        hasAdapter: provider.hasAdapter,
        canExecute,
        secretState: resolveSecretState(provider.requiresSecret, secretReady || subscriptionReady),
        subscriptionAuthState: resolveSubscriptionAuthState(
          provider.providerId,
          subscriptionAuthState,
        ),
        detail:
          status === 'active'
            ? activeDetail
            : status === 'planned'
              ? provider.plannedDetail
              : provider.missingDetail,
        ...(provider.texts?.[variant] ? { detailText: provider.texts[variant] } : {}),
      };
    }),
  };
}

/**
 * The readiness every surface and `studio_providers` show for a ComfyUI provider that is set up:
 * `off` when its server does not answer, `incomplete` when the server lacks something the workflow
 * needs. Incomplete still executes: another choice in Create can replace the missing file, and
 * Create checks that for each run. Returns the same object when nothing changes.
 */
export function withComfyServerState<T extends GenerationProviderCapabilitiesResponse | null>(
  capabilities: T,
  state: Pick<ComfyServerState, 'offProviders' | 'incompleteProviders'> | null | undefined,
): T {
  const statusOf = ({ canExecute, providerId }: GenerationProviderCapability) =>
    !canExecute
      ? null
      : state?.offProviders?.includes(providerId)
        ? 'off'
        : state?.incompleteProviders?.includes(providerId)
          ? 'incomplete'
          : null;
  if (!capabilities?.providers.some(statusOf)) return capabilities;
  return {
    ...capabilities,
    providers: capabilities.providers.map((provider) => {
      const status = statusOf(provider);
      if (!status) return provider;
      return {
        ...provider,
        status,
        canExecute: status === 'incomplete',
        detail:
          status === 'off'
            ? 'ComfyUI is off. Start ComfyUI to use this provider.'
            : 'ComfyUI lacks something this provider needs: model files, nodes or a newer version.',
        detailText: serverText(status === 'off' ? 'detail.comfy.off' : 'detail.comfy.incomplete'),
      };
    }),
  };
}
