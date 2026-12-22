import { Field, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import type {
  GenerationProviderCapabilitiesResponse,
  GenerationProviderRuntimePreflightResponse,
} from '../../packages/shared/src/providerCapabilities';
import type {
  ProviderSecretStatus,
  ProviderSecretStatusResponse,
} from '../../packages/shared/src/providerSecrets';
import type { SubscriptionProviderId } from '../../packages/shared/src/subscriptionAuth';
import {
  CHATGPT_CREDIT_SPEND_POLICIES,
  type ChatgptCreditSpendPolicy,
} from '../../packages/shared/src/chatgptUsage';
import { useT } from '../../lib/i18n';
import { AntigravityProviderControls } from './AntigravityProviderControls';
import { GoogleProviderAuthControls } from './GoogleProviderAuthControls';
import { ProviderApiKeyControls } from './ProviderApiKeyControls';
import { SettingsInfo } from './SettingsLayout';
import { SubscriptionAuthView, type SubscriptionAuth } from './SubscriptionAuthControls';

export type ProviderCapability = GenerationProviderCapabilitiesResponse['providers'][number];
export type ProviderPreflight = GenerationProviderRuntimePreflightResponse['providers'][number];

const CREDIT_POLICY_LABEL_KEYS = {
  ask: 'settings.providers.creditPolicy.ask',
  use: 'settings.providers.creditPolicy.use',
  stop: 'settings.providers.creditPolicy.stop',
} as const satisfies Record<ChatgptCreditSpendPolicy, string>;

export interface ProviderAccountProps {
  provider: ProviderCapability;
  preflight: ProviderPreflight | undefined;
  chatgptCreditSpend: ChatgptCreditSpendPolicy;
  onChangeChatgptCreditSpend: (policy: ChatgptCreditSpendPolicy) => void;
  onRefreshProviders?: () => Promise<void> | void;
  apiKey?: ProviderSecretStatus;
  onApiKeyChanged?: (next: ProviderSecretStatusResponse) => void;
}

/** What a provider needs to connect: its key, its sign-in or its program, and how it may spend. */
export function ProviderAccountAuthControls({
  provider,
  preflight,
  chatgptCreditSpend,
  onChangeChatgptCreditSpend,
  onRefreshProviders,
  apiKey,
  onApiKeyChanged,
  signIn,
  signInId,
  signInOutside,
}: ProviderAccountProps & {
  signIn?: SubscriptionAuth;
  signInId?: SubscriptionProviderId;
  signInOutside: boolean;
}) {
  const { t } = useT();
  return (
    <>
      {apiKey && onApiKeyChanged ? (
        <ProviderApiKeyControls
          status={apiKey}
          initialResult={preflight?.connectionMessage}
          onChanged={onApiKeyChanged}
          onChecked={onRefreshProviders}
        />
      ) : null}
      {provider.providerId === 'google' ? (
        <GoogleProviderAuthControls onCredentialsChanged={onRefreshProviders} />
      ) : signIn && signInId ? (
        <SubscriptionAuthView
          auth={signIn}
          providerId={signInId}
          compact
          optional={provider.canExecute}
          signInOutside={signInOutside}
        />
      ) : null}
      {provider.providerId === 'antigravity' ? (
        <AntigravityProviderControls
          canExecute={provider.canExecute}
          localRuntimeState={preflight?.localRuntimeState}
          cliVersion={preflight?.cliVersion}
          defaultModel={preflight?.defaultModel}
          availableModelOptions={preflight?.availableModelOptions}
          onRefreshProviders={onRefreshProviders}
        />
      ) : null}
      {provider.providerId === 'chatgpt' ? (
        <Field className="settings-row settings-provider-credit-policy">
          <FieldLabel
            aria-label={t('settings.providers.creditPolicy.title')}
            className="block min-w-0"
          >
            <strong>{t('settings.providers.creditPolicy.title')}</strong>
            <SettingsInfo
              label={t('settings.providers.creditPolicy.title')}
              text={t('settings.providers.creditPolicy.info')}
            />
          </FieldLabel>
          <Select<string>
            modal={false}
            value={String(chatgptCreditSpend)}
            onValueChange={(nextValue: string | null) =>
              onChangeChatgptCreditSpend((nextValue ?? '') as ChatgptCreditSpendPolicy)
            }
            items={CHATGPT_CREDIT_SPEND_POLICIES.map((policy) => ({
              value: String(policy),
              label: t(CREDIT_POLICY_LABEL_KEYS[policy]),
            }))}
          >
            <SelectTrigger aria-label={t('settings.providers.creditPolicy.title')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CHATGPT_CREDIT_SPEND_POLICIES.map((policy) => (
                <SelectItem key={policy} value={String(policy)}>
                  {t(CREDIT_POLICY_LABEL_KEYS[policy])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      ) : null}
    </>
  );
}
