import type { BuiltInGenerationProvider, ProviderRuntimeKind } from '../generationContracts';
import type { ComposerControlId, StudioImageSize } from '../providerCapabilities';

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

/** Readiness copy shown by the capability catalog. */
export interface ProviderReadinessCopy {
  activeDetail: string;
  plannedDetail: string;
  missingDetail: string;
  /** Shown instead of `activeDetail` when a Studio sign-in is ready. */
  subscriptionReadyDetail?: string;
}

/** Declarative, non-secret description of one Generation Provider (ADR 0017). */
export interface ProviderManifest {
  id: BuiltInGenerationProvider;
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
  /** Verified against the live service. Untested adapters carry the Untested label. */
  tested: boolean;
  /** Position in visible provider lists, from 0. Null keeps it out of the presentation order. */
  order: number | null;
  /** Studio reads this provider's usage at `GET /api/providers/:id/usage`. */
  reportsUsage: boolean;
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
}

/** Fills the Studio-wide defaults: 10 inputs, 10 outputs, 512px and 1K, ratio and count. */
export function defineProviderManifest(input: DefineProviderManifestInput): ProviderManifest {
  return {
    id: input.id,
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
      ...input.facts,
    },
    readiness: input.readiness,
    tested: input.tested ?? true,
    order: input.order,
    reportsUsage: input.reportsUsage ?? false,
  };
}

export { STUDIO_MAX_INPUT_IMAGES };
