import {
  listProviderCapabilityDefinitions,
  createGenerationProviderCapabilities,
  type GenerationProviderRuntimePreflight,
  type GenerationProviderCapabilitiesResponse,
} from '../../../packages/shared/src/providerCapabilities';
import type { CodexRuntimeDoctorReport } from '../../../packages/shared/src';
import type { GrokRuntimeDoctorReport } from './providers/grok/grokRuntimeDoctor';
import type { AntigravityRuntimeDoctorReport } from './providers/antigravity/antigravityRuntimeDoctor';
import type { EditableStudioSettings } from '../../../packages/shared/src/studioSettings';
import type { GenerationProviderId } from '../../../packages/shared/src/generationContracts';
import {
  createProviderReadinessMaps,
  createProviderReadinessMapsFromPreflights,
} from './providers/runtimeConfig';
import { serverText } from '../../../packages/shared/src/serverMessages';

export interface ProviderExecutionBlocker {
  [key: string]: unknown;
  error: string;
  code: 'provider_not_registered' | 'provider_runtime_blocked';
  providerId: GenerationProviderId;
  status: string;
  detail: string;
  diagnostics: string[];
}

export interface ReadProviderCapabilitiesOptions {
  env?: Record<string, string | undefined>;
  /** With preflights, the capability report reads readiness from them and ignores the runtimes. */
  preflights?: readonly GenerationProviderRuntimePreflight[];
  codexRuntime?: Pick<CodexRuntimeDoctorReport, 'canRunJobs'>;
  grokRuntime?: GrokRuntimeDoctorReport;
  antigravityRuntime?: AntigravityRuntimeDoctorReport;
  subscriptionReady?: { codexHttpReady?: boolean; grokHttpReady?: boolean };
}

export function readProviderCapabilities(
  settings: Pick<EditableStudioSettings, 'defaultProviderId'>,
  {
    env = process.env,
    preflights,
    codexRuntime,
    grokRuntime,
    antigravityRuntime,
    subscriptionReady,
  }: ReadProviderCapabilitiesOptions = {},
): GenerationProviderCapabilitiesResponse {
  const readiness = preflights
    ? createProviderReadinessMapsFromPreflights(preflights)
    : createProviderReadinessMaps(env, grokRuntime, {
        ...subscriptionReady,
        antigravityRuntime,
      });
  if (!preflights) readiness.localRuntimeConfigured.codex = codexRuntime?.canRunJobs ?? true;

  const capabilities = createGenerationProviderCapabilities({
    settings,
    providers: listProviderCapabilityDefinitions(),
    secretConfigured: readiness.secretConfigured,
    localRuntimeConfigured: readiness.localRuntimeConfigured,
    subscriptionAuthConfigured: readiness.subscriptionAuthConfigured,
    subscriptionAuthState: readiness.subscriptionAuthState,
  });
  // A failed model probe can follow a successful sign-in. The generic missing-CLI
  // detail would contradict the current diagnostic in the submission error.
  const probe = preflights?.find((p) => p.providerId === 'antigravity');
  const detailText = probe?.diagnosticTexts?.[0]?.[0];
  if (detailText?.code === 'antigravity.modelsTimeout') {
    const provider = capabilities.providers.find((p) => p.providerId === 'antigravity');
    if (provider && probe?.diagnostics[0]) {
      provider.detail = probe.diagnostics[0];
      provider.detailText = detailText;
    }
  }
  return capabilities;
}

export function getProviderExecutionBlocker(
  capabilities: GenerationProviderCapabilitiesResponse,
  providerId: GenerationProviderId,
  runtimePreflights: GenerationProviderRuntimePreflight[] = [],
): ProviderExecutionBlocker | null {
  const capability = capabilities.providers.find((provider) => provider.providerId === providerId);
  const runtimePreflight = runtimePreflights.find((provider) => provider.providerId === providerId);

  if (!capability) {
    return {
      error: 'Provider is not registered.',
      errorText: serverText('provider.notRegistered'),
      code: 'provider_not_registered',
      providerId,
      status: 'unknown',
      detail: 'Add the provider to the backend capability catalog before creating jobs.',
      detailText: serverText('provider.blockedNotRegisteredDetail'),
      diagnostics: [],
    };
  }

  if (capability.canExecute) {
    return null;
  }

  return {
    error: 'Provider cannot execute jobs yet.',
    errorText: serverText('provider.blocked'),
    code: 'provider_runtime_blocked',
    providerId,
    status: capability.status,
    detail: capability.detail,
    detailText: capability.detailText,
    diagnostics: runtimePreflight?.diagnostics ?? [],
    diagnosticTexts: runtimePreflight?.diagnosticTexts,
  };
}
