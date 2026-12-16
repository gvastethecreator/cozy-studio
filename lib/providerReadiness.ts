import type {
  GenerationProviderCapabilitiesResponse,
  GenerationProviderId,
  GenerationProviderRuntimePreflightResponse,
} from '../packages/shared/src';
import type { LocalizedChatgptUsageCopy } from './chatgptUsageCopy';
import type { StudioImageSize } from '../packages/shared/src/providerCapabilities';
import {
  getProviderManifest,
  isExtensionProviderId,
} from '../packages/shared/src/providers/registry';
import { t } from './i18n';
import type { GrokImagineGenerateBlock } from './grokImagineUiPolicy';
import { type ServerText } from '../packages/shared/src/serverMessages';

/** Whether a provider can run a job now, with the facts that explain a block. */
export interface ProviderReadiness {
  canExecute: boolean;
  selectionBlock?: GrokImagineGenerateBlock;
  status?: string;
  /** Identifies the reviewed activation and key revision. It grants no access on its own. */
  approvalId?: string;
  diagnostics?: string[];
  diagnosticTexts?: ServerText[][];
  /** ChatGPT only: the usage state in the wording every surface shares. */
  usage?: LocalizedChatgptUsageCopy | null;
  /** Antigravity only: true when live quota reports 0% remaining. */
  antigravityExhausted?: boolean;
}

export const PROVIDER_NOT_READY: ProviderReadiness = { canExecute: false };

export function resolveExtensionProviderBlock(
  providerId: GenerationProviderId,
  readiness: ProviderReadiness,
  references: number,
  imageSize?: StudioImageSize,
) {
  if (!isExtensionProviderId(providerId)) return null;
  const manifest = getProviderManifest(providerId);
  if (
    !readiness.canExecute ||
    !readiness.approvalId ||
    readiness.approvalId !== manifest?.approvalId
  )
    return {
      code: 'extension_provider_unavailable',
      message: t('extensions.provider.notReady'),
      short: t('create.block.notReady', { provider: manifest?.shortLabel ?? providerId }),
      action: 'setUp' as const,
    };
  const { maxInputImages: max, controls, imageSizes } = manifest.facts;
  if (imageSize && controls.includes('size') && !imageSizes.includes(imageSize))
    return {
      code: 'extension_provider_size',
      message: t('extensions.provider.chooseSize', { size: imageSize }),
    };
  if (references > max)
    return {
      code: 'extension_provider_references',
      message: t(max ? 'extensions.provider.tooMany' : 'extensions.provider.noImages', { max }),
    };
  return null;
}

/** Ready only when both the capability report and the runtime preflight allow execution. */
export function selectProviderReadiness(
  providerDomain: {
    capabilities: GenerationProviderCapabilitiesResponse | null;
    runtimePreflight: GenerationProviderRuntimePreflightResponse | null;
  },
  providerId: GenerationProviderId | null,
): ProviderReadiness {
  if (!providerId)
    return {
      canExecute: false,
      selectionBlock: {
        code: 'provider_settings_unknown',
        message: t('composer.ui.checkProvider'),
        short: t('create.block.noProvider'),
        action: 'setUp',
      },
    };
  const capability = providerDomain.capabilities?.providers.find(
    (provider) => provider.providerId === providerId,
  );
  const preflight = providerDomain.runtimePreflight?.providers.find(
    (provider) => provider.providerId === providerId,
  );
  const extension = isExtensionProviderId(providerId);
  const approvalId = extension
    ? providerDomain.capabilities?.extensionProviders?.find(
        (manifest) => manifest.id === providerId,
      )?.approvalId
    : undefined;
  return {
    ...(approvalId && { approvalId }),
    canExecute:
      capability?.canExecute === true &&
      preflight?.canAttemptExecution === true &&
      (!extension ||
        Boolean(approvalId && approvalId === getProviderManifest(providerId)?.approvalId)),
    status: capability?.status,
    diagnostics: preflight?.diagnostics,
    diagnosticTexts: preflight?.diagnosticTexts,
  };
}
