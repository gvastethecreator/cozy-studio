import type {
  SubscriptionAuthStatus,
  SubscriptionProviderId,
} from '../packages/shared/src/subscriptionAuth';
import { t } from './i18n';

export function subscriptionAuthStatusLabel(
  status: SubscriptionAuthStatus | 'loading' | null | undefined,
) {
  if (status === 'logged_in') return t('settings.account.status.signedIn');
  if (status === 'pending') return t('settings.account.status.pending');
  if (status === 'refresh_failed') return t('settings.account.status.expired');
  if (status === 'logged_out') return t('settings.account.status.signedOut');
  return t('settings.account.status.checking');
}

export function subscriptionAuthOpenLabel(providerId: SubscriptionProviderId) {
  if (providerId === 'codex') return t('settings.account.openChatgpt');
  if (providerId === 'xai') return t('settings.account.openXai');
  return t('settings.account.openGoogle');
}

export function providerReadyLabel({
  canExecute,
  status,
}: {
  canExecute: boolean;
  status: string;
}) {
  if (status === 'incomplete') return t('settings.comfyModels.notReady');
  if (canExecute) return t('settings.providers.ready');
  if (status === 'off') return t('comfyWidget.off');
  if (status === 'planned') return t('settings.providers.planned');
  if (status === 'unknown') return t('settings.account.status.checking');
  if (status === 'not_configured') return t('settings.providers.notConfigured');
  return t('settings.providers.needsSetup');
}

export function providerRuntimeLabel(state: string | null | undefined) {
  if (state === 'configured') return t('settings.providers.cli.available');
  if (state === 'missing') return t('settings.providers.cli.missing');
  if (state === 'invalid') return t('settings.providers.cli.invalid');
  if (state === 'not_required') return t('settings.providers.cli.notRequired');
  return null;
}

export function providerSecretLabel(
  state: string | null | undefined,
  source: string | null | undefined,
) {
  if (state === 'configured')
    return source
      ? t('settings.providers.key.configuredSource', { source })
      : t('settings.providers.key.configured');
  if (state === 'missing') return t('settings.providers.key.missing');
  if (state === 'not_required') return null;
  return null;
}
