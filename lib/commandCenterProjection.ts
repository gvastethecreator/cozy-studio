import type {
  EditableStudioSettings,
  GenerationProviderCapabilitiesResponse,
  GenerationProviderRuntimePreflightResponse,
} from '../packages/shared/src';
import type { GenerationProviderId } from '../packages/shared/src/generationContracts';
import {
  isExtensionProviderId,
  listCustomProviderManifests,
  listExtensionProviderManifests,
} from '../packages/shared/src/providers/registry';
import { selectProviderReadiness } from './providerReadiness';
import { getProviderFacts } from '../packages/shared/src/providerCapabilities';
import { summarizeGrokProviderStatusLine } from './grokImagineUiPolicy';
import { t } from './i18n';
import type { StudioRuntimeStatusItem, StudioStatusTone } from './studioDiagnostics';
import { localizedDiagnostics, localizedServerText } from './serverText';

export interface CommandCenterRuntimeProjection {
  label: string;
  tone: StudioStatusTone;
  tooltip: string;
}

export interface CommandCenterProviderProjection {
  id: GenerationProviderId;
  label: string;
  shortLabel: string;
  toolbarLabel: string;
  status: 'active' | 'planned' | 'not_configured' | 'off' | 'unknown' | 'offline';
  tone: StudioStatusTone;
  tooltip: string;
  canExecute: boolean;
  statusDetail: string;
}

export interface CommandCenterQueueProjection {
  activeCount: number;
  reviewCount: number;
  /** Failed jobs since the last Clear in Activity. */
  failedCount?: number;
  isOpen: boolean;
}

export interface StudioCommandCenterProjection {
  compactMode: boolean;
  runtimeStatus: CommandCenterRuntimeProjection;
  provider: CommandCenterProviderProjection;
  providerOptions: CommandCenterProviderProjection[];
  queue: CommandCenterQueueProjection;
}

export interface BuildStudioCommandCenterProjectionArgs {
  settings: Pick<EditableStudioSettings, 'defaultProviderId' | 'commandCenterCompactMode'> | null;
  providerCapabilities: GenerationProviderCapabilitiesResponse | null;
  providerRuntimePreflight: GenerationProviderRuntimePreflightResponse | null;
  statusItems: StudioRuntimeStatusItem[];
  activeJobCount: number;
  reviewJobCount: number;
  failedJobCount?: number;
  isQueueOpen: boolean;
}

/** Ready only when the backend is up and the selected provider can generate. */
export function summarizeCommandCenterRuntimeStatus(
  statusItems: StudioRuntimeStatusItem[],
  provider: CommandCenterProviderProjection,
): CommandCenterRuntimeProjection {
  const backend = statusItems.find((item) => item.key === 'backend');
  if (backend?.tone === 'danger') {
    return {
      label: t('commandCenter.attention'),
      tone: 'danger',
      tooltip: `${backend.label}: ${backend.value}`,
    };
  }

  if (!backend || provider.status === 'unknown') {
    return {
      label: t('commandCenter.checking'),
      tone: 'warning',
      tooltip: t('commandCenter.loading'),
    };
  }

  // Off is not a fault: the same word and quiet tone as the rest of Studio.
  if (provider.status === 'off') {
    return {
      label: provider.statusDetail,
      tone: 'warning',
      tooltip: `${provider.label}: ${provider.tooltip}`,
    };
  }

  if (!provider.canExecute) {
    return {
      label: t('commandCenter.attention'),
      tone: 'danger',
      tooltip: `${provider.label}: ${provider.statusDetail}. ${provider.tooltip}`,
    };
  }

  return {
    label: t('commandCenter.ready'),
    tone: 'success',
    tooltip: t('status.providerReady', { provider: provider.label }),
  };
}

const QUICK_SWITCH_PROVIDER_IDS = [
  'chatgpt',
  'codex',
  'grok',
  'antigravity',
  'google',
] as const satisfies readonly GenerationProviderId[];

function resolveProviderToolbarLabel(providerId: GenerationProviderId, compactMode: boolean) {
  const label = getProviderFacts(providerId)?.compactLabel ?? providerId;
  return compactMode ? label.slice(0, 3) : label;
}

function buildProviderProjection({
  providerId,
  compactMode,
  providerCapabilities,
  providerRuntimePreflight,
  offline,
}: Pick<
  BuildStudioCommandCenterProjectionArgs,
  'providerCapabilities' | 'providerRuntimePreflight'
> & {
  providerId: GenerationProviderId;
  compactMode: boolean;
  /** The Studio server does not answer, so no provider state is current. */
  offline: boolean;
}): CommandCenterProviderProjection {
  if (offline) {
    return {
      id: providerId,
      label: getProviderFacts(providerId)?.label ?? providerId,
      shortLabel: getProviderFacts(providerId)?.compactLabel ?? providerId,
      toolbarLabel: resolveProviderToolbarLabel(providerId, compactMode),
      status: 'offline',
      tone: 'warning',
      tooltip: t('settings.providers.offlineDetail'),
      canExecute: false,
      statusDetail: t('settings.providers.offline'),
    };
  }
  const capability =
    providerCapabilities?.providers.find((provider) => provider.providerId === providerId) ?? null;
  const preflight =
    providerRuntimePreflight?.providers.find((provider) => provider.providerId === providerId) ??
    null;
  const status = capability?.status ?? 'unknown';
  const extension = isExtensionProviderId(providerId);
  const canExecute = extension
    ? selectProviderReadiness(
        { capabilities: providerCapabilities, runtimePreflight: providerRuntimePreflight },
        providerId,
      ).canExecute
    : Boolean(capability?.canExecute && (preflight?.canAttemptExecution ?? true));
  const tone: StudioStatusTone =
    status === 'active' && canExecute
      ? 'success'
      : status === 'not_configured' || preflight?.canAttemptExecution === false
        ? 'danger'
        : 'warning';
  const detail = extension
    ? t(canExecute ? 'extensions.provider.options' : 'extensions.provider.notReady')
    : capability
      ? localizedServerText(capability.detailText, capability.detail)
      : t('commandCenter.providerLoading');
  const extraDiagnostics = localizedDiagnostics(preflight ?? undefined, capability?.detail);
  const diagnostics = extraDiagnostics.length ? ` ${extraDiagnostics.join(' ')}` : '';
  const statusDetail = extension
    ? t(canExecute ? 'extensions.provider.ready' : 'settings.providers.notConfigured')
    : providerId === 'grok'
      ? summarizeGrokProviderStatusLine({
          canExecute,
          status,
          diagnostics: preflight?.diagnostics ?? [],
          subscriptionAuthState: capability?.subscriptionAuthState,
        })
      : canExecute
        ? providerId === 'chatgpt'
          ? t('commandCenter.sessionConnected')
          : t('commandCenter.ready')
        : status === 'off'
          ? t('comfyWidget.off')
          : status === 'unknown'
            ? t('commandCenter.checkingRuntime')
            : status === 'not_configured' && providerId !== 'chatgpt'
              ? t('settings.providers.notConfigured')
              : providerId === 'chatgpt'
                ? t(
                    capability?.subscriptionAuthState === 'refresh_failed'
                      ? 'onboarding.status.expired'
                      : 'onboarding.status.notSignedIn',
                  )
                : t('commandCenter.needsSetup');

  return {
    id: providerId,
    label: capability?.label ?? getProviderFacts(providerId)?.label ?? providerId,
    shortLabel: getProviderFacts(providerId)?.compactLabel ?? providerId,
    toolbarLabel: resolveProviderToolbarLabel(providerId, compactMode),
    status,
    tone,
    tooltip: `${detail}${diagnostics}`,
    canExecute,
    statusDetail,
  };
}

export function buildStudioCommandCenterProjection({
  settings,
  providerCapabilities,
  providerRuntimePreflight,
  statusItems,
  activeJobCount,
  reviewJobCount,
  failedJobCount,
  isQueueOpen,
}: BuildStudioCommandCenterProjectionArgs): StudioCommandCenterProjection {
  const activeProviderId = settings?.defaultProviderId ?? 'chatgpt';
  const compactMode = Boolean(settings?.commandCenterCompactMode);
  const offline = statusItems.find((item) => item.key === 'backend')?.tone === 'danger';
  const provider = buildProviderProjection({
    providerId: activeProviderId,
    compactMode,
    providerCapabilities,
    providerRuntimePreflight,
    offline,
  });

  return {
    compactMode,
    runtimeStatus: summarizeCommandCenterRuntimeStatus(statusItems, provider),
    provider,
    providerOptions: [
      ...QUICK_SWITCH_PROVIDER_IDS,
      // Custom providers follow the built-ins once their status has loaded (ADR 0017).
      ...listCustomProviderManifests().map((manifest) => manifest.id),
      ...listExtensionProviderManifests().map((manifest) => manifest.id),
    ].map((providerId) =>
      buildProviderProjection({
        providerId,
        compactMode,
        providerCapabilities,
        providerRuntimePreflight,
        offline,
      }),
    ),
    queue: {
      activeCount: activeJobCount,
      reviewCount: reviewJobCount,
      failedCount: failedJobCount,
      isOpen: isQueueOpen,
    },
  };
}
