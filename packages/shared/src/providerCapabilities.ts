import type {
  BuiltInGenerationProvider,
  GenerationProviderId,
  ProviderRuntimeKind,
} from './generationContracts';
import type { EditableStudioSettings } from './studioSettings';
import { GOOGLE_NANO_BANANA_3_MODEL } from './googleImageContract';
import type { ProviderManifest } from './providers/manifest';
import { BUILT_IN_PROVIDER_MANIFESTS, getProviderManifest } from './providers/registry';

export type ProviderCapabilityStatus = 'active' | 'planned' | 'not_configured';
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
}

export interface GenerationProviderCapabilitiesResponse {
  providers: GenerationProviderCapability[];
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
  | 'outputFormat';

export const TUNING_CONTROL_IDS = [
  'background',
  'size',
  'reasoning',
  'speed',
  'operation',
  'thinking',
  'interaction',
  'outputFormat',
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

/** Facts for a built-in provider, or null for an unknown id such as one from an old record. */
export function getProviderFacts(providerId: string | null | undefined): ProviderFacts | null {
  const manifest = getProviderManifest(providerId);
  return manifest ? PROVIDER_FACTS[manifest.id] : null;
}

export interface ResolveComposerControlsContext {
  googleImageModel?: string | null;
  googleOperation?: 'prompt' | 'upscale' | 'svg_layering';
  googleImageSizesCount?: number;
  canGenerateGif?: boolean;
}

/** Active controls for a provider in the current model/context, hiding unsupported options. */
export function resolveProviderComposerControls(
  providerId: GenerationProviderId,
  context?: ResolveComposerControlsContext,
): ComposerControlId[] {
  const baseControls = (getProviderFacts(providerId) ?? PROVIDER_FACTS.dry_run).controls;
  if (providerId === 'google') {
    const isNb3 = context?.googleImageModel === GOOGLE_NANO_BANANA_3_MODEL;
    const operation = context?.googleOperation ?? 'prompt';
    const sizesCount = context?.googleImageSizesCount ?? 2;
    return baseControls.filter((control) => {
      if (control === 'size') return sizesCount > 1;
      if (control === 'background') return isNb3 && operation !== 'upscale';
      if (control === 'operation') return isNb3;
      if (control === 'thinking') return isNb3 && operation !== 'upscale';
      if (control === 'outputFormat') return isNb3 && operation !== 'svg_layering';
      if (control === 'interaction') return isNb3 && operation !== 'svg_layering';
      return true;
    });
  }
  if (providerId === 'openai') {
    return baseControls.filter((control) =>
      control === 'outputFormat' ? Boolean(context?.canGenerateGif) : true,
    );
  }
  return [...baseControls];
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
  };
}

/** Projection of the provider manifests (ADR 0017). */
export const BUILT_IN_PROVIDER_CAPABILITIES: readonly ProviderCapabilityDefinition[] =
  BUILT_IN_PROVIDER_MANIFESTS.map(projectProviderCapability);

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
      };
    }),
  };
}
