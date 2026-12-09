import { Field, FieldLabel } from '@/components/ui/field';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import {
  compareGenerationProviderPresentation,
  type GenerationProviderId,
} from '../../packages/shared/src/generationContracts';
import type {
  GenerationProviderCapabilitiesResponse,
  GenerationProviderRuntimePreflightResponse,
} from '../../packages/shared/src/providerCapabilities';
import { subscriptionProviderIdForGeneration } from '../../packages/shared/src/subscriptionAuth';
import type { ProviderDefaultSettings } from '../../packages/shared/src/studioSettings';
import type { StudioSettingsFormState } from '../../lib/studioSettingsForm';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import {
  providerReadyLabel,
  providerRuntimeLabel,
  providerSecretLabel,
} from '../../lib/subscriptionAuthUi';
import { providerBrandChipLabel, providerReadyPillClass } from '../../lib/providerBrand';
import { useT } from '../../lib/i18n';
import { SettingsGroup, SettingsInfo, SettingsRow } from './SettingsLayout';
import { ProviderBrandMark, ProviderUntestedBadge } from '../ProviderBrandMark';
import { AntigravityProviderControls } from './AntigravityProviderControls';
import { GoogleProviderAuthControls } from './GoogleProviderAuthControls';
import { SubscriptionAuthControls } from './SubscriptionAuthControls';
import { ProviderExecutionDefaultsFields } from './ProviderExecutionDefaultsFields';
import {
  CHATGPT_CREDIT_SPEND_POLICIES,
  CHATGPT_CREDIT_SPEND_POLICY_LABELS,
  type ChatgptCreditSpendPolicy,
} from '../../packages/shared/src/chatgptUsage';

interface SettingsProvidersPanelProps {
  formState: StudioSettingsFormState;
  onFormChange: Dispatch<SetStateAction<StudioSettingsFormState>>;
  providerOptions: GenerationProviderId[];
  providerCapabilities: GenerationProviderCapabilitiesResponse | null;
  providerRuntimePreflight: GenerationProviderRuntimePreflightResponse | null;
  onRefreshProviders?: () => Promise<void> | void;
}

function StatusPill({ children, className }: { children: ReactNode; className: string }) {
  return (
    <span
      className={`inline-flex h-6 shrink-0 items-center rounded-[var(--wb-radius)] border px-1.5 text-[length:var(--wbp-label)] font-semibold ${className}`}
    >
      {children}
    </span>
  );
}

export function SettingsProvidersPanel({
  formState,
  onFormChange: setFormState,
  providerOptions,
  providerCapabilities,
  providerRuntimePreflight,
  onRefreshProviders,
}: SettingsProvidersPanelProps) {
  const { t } = useT();
  const { defaultProviderId, providerDefaults } = formState;
  const selectedProviderDefaults: ProviderDefaultSettings = providerDefaults[defaultProviderId] ?? {
    providerId: defaultProviderId,
    model: null,
    reasoningEffort: null,
    serviceTier: null,
  };
  const updateSelectedProviderDefaults = (patch: Partial<ProviderDefaultSettings>) => {
    setFormState((prev) => {
      const current = prev.providerDefaults[prev.defaultProviderId] ?? {
        providerId: prev.defaultProviderId,
        model: null,
        reasoningEffort: null,
        serviceTier: null,
      };
      return {
        ...prev,
        providerDefaults: {
          ...prev.providerDefaults,
          [prev.defaultProviderId]: {
            ...current,
            ...patch,
            providerId: prev.defaultProviderId,
          },
        },
      };
    });
  };

  const preflightByProvider = new Map(
    providerRuntimePreflight?.providers.map((p) => [p.providerId, p]) ?? [],
  );
  const capabilityByProvider = new Map(
    providerCapabilities?.providers.map((p) => [p.providerId, p]) ?? [],
  );
  const defaultCapability = capabilityByProvider.get(defaultProviderId);

  return (
    <>
      <SettingsGroup id="providers.default">
        <SettingsRow
          id="defaultProvider"
          layout="stack"
          status={
            defaultCapability && !defaultCapability.canExecute ? (
              <p className="settings-provider-attention" role="status">
                {t('settings.providers.defaultNotReady', {
                  provider: providerBrandChipLabel(defaultProviderId),
                })}
              </p>
            ) : null
          }
        >
          <RadioGroup
            className="settings-provider-picker"
            name="default-provider"
            aria-label="Default provider"
            value={defaultProviderId}
            onValueChange={(providerId) => {
              if (providerOptions.includes(providerId as GenerationProviderId))
                setFormState((prev) => ({
                  ...prev,
                  defaultProviderId: providerId as GenerationProviderId,
                }));
            }}
          >
            {providerOptions.map((providerId) => {
              const isSelected = providerId === defaultProviderId;
              return (
                <label
                  key={providerId}
                  className="settings-provider-option flex items-center rounded-lg border border-control-edge px-3 text-foreground"
                  data-selected={isSelected}
                >
                  <RadioGroupItem
                    value={providerId}
                    aria-label={providerBrandChipLabel(providerId)}
                  />
                  <ProviderBrandMark
                    providerId={providerId}
                    size="sm"
                    canExecute={capabilityByProvider.get(providerId)?.canExecute}
                    status={capabilityByProvider.get(providerId)?.status}
                  />
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-medium">
                    {providerBrandChipLabel(providerId)}
                    <ProviderUntestedBadge
                      providerId={providerId}
                      status={capabilityByProvider.get(providerId)?.status}
                    />
                  </span>
                </label>
              );
            })}
          </RadioGroup>
        </SettingsRow>
        <SettingsRow id="modelSettings" layout="stack">
          <details className="settings-provider-defaults">
            <summary aria-label="Model and execution settings">
              Model and execution settings <span>{providerBrandChipLabel(defaultProviderId)}</span>
            </summary>
            <ProviderExecutionDefaultsFields
              value={selectedProviderDefaults}
              onChange={updateSelectedProviderDefaults}
              availableModels={preflightByProvider.get(defaultProviderId)?.availableModels}
              availableModelOptions={
                preflightByProvider.get(defaultProviderId)?.availableModelOptions
              }
              providerDefaultModel={preflightByProvider.get(defaultProviderId)?.defaultModel}
            />
          </details>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup id="providers.accounts">
        <SettingsRow id="accounts" layout="stack">
          {providerCapabilities ? (
            <div className="settings-provider-accounts">
              {providerCapabilities.providers
                .toSorted((left, right) =>
                  compareGenerationProviderPresentation(left.providerId, right.providerId),
                )
                .map((provider) => {
                  const preflight = preflightByProvider.get(provider.providerId);
                  const subscriptionId = subscriptionProviderIdForGeneration(provider.providerId);
                  const runtimeLabel =
                    provider.providerId === 'comfy'
                      ? provider.canExecute
                        ? 'Endpoint and workflow ready'
                        : 'Set an endpoint and workflow'
                      : ['codex', 'grok', 'antigravity'].includes(provider.providerId)
                        ? providerRuntimeLabel(preflight?.localRuntimeState)
                        : null;
                  const secretLabel =
                    subscriptionId || provider.providerId === 'comfy'
                      ? null
                      : providerSecretLabel(preflight?.secretState, preflight?.secretSource);
                  const readyLabel =
                    provider.providerId === 'chatgpt' && provider.canExecute
                      ? 'Connected'
                      : providerReadyLabel({
                          canExecute: provider.canExecute,
                          status: provider.status,
                        });
                  // The sign-in row below is the action; don't send the user to Settings from Settings.
                  const attention =
                    provider.providerId === 'chatgpt'
                      ? t(
                          provider.subscriptionAuthState === 'refresh_failed'
                            ? 'onboarding.chatgpt.expired'
                            : 'onboarding.chatgpt.signedOut',
                        )
                      : provider.providerId === 'google'
                        ? t('settings.providers.googleSetup')
                        : provider.providerId === 'grok'
                          ? t('settings.providers.grokSetup')
                          : provider.detail;

                  return (
                    <div
                      key={provider.providerId}
                      className="settings-provider-account"
                      data-provider={provider.providerId}
                    >
                      <div className="settings-provider-account-header">
                        <ProviderBrandMark
                          providerId={provider.providerId}
                          size="md"
                          canExecute={provider.canExecute}
                          status={provider.status}
                        />
                        <div className="settings-provider-account-heading">
                          <div className="settings-provider-account-title">
                            <span>{provider.label}</span>
                            {provider.isDefault ? <small>Default</small> : null}
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <ProviderUntestedBadge
                              providerId={provider.providerId}
                              status={provider.status}
                            />
                            {provider.status === 'not_configured' ? null : (
                              <StatusPill
                                className={providerReadyPillClass({
                                  canExecute: provider.canExecute,
                                  status: provider.status,
                                })}
                              >
                                {readyLabel}
                              </StatusPill>
                            )}
                          </div>
                        </div>
                      </div>
                      {runtimeLabel || secretLabel ? (
                        <p className="settings-provider-runtime">
                          {[runtimeLabel, secretLabel].filter(Boolean).join(' · ')}
                        </p>
                      ) : null}
                      {!provider.canExecute && (
                        <p className="settings-provider-attention" title={attention}>
                          {attention}
                        </p>
                      )}
                      {provider.providerId === 'google' ? (
                        <GoogleProviderAuthControls onCredentialsChanged={onRefreshProviders} />
                      ) : subscriptionId ? (
                        <SubscriptionAuthControls
                          providerId={subscriptionId}
                          compact
                          optional={provider.canExecute}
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
                            aria-label="When the ChatGPT window is used up"
                            className="block min-w-0"
                          >
                            <strong>When the ChatGPT window is used up</strong>
                            <SettingsInfo
                              label="When the ChatGPT window is used up"
                              text="ChatGPT then spends the account's credits, which cost money. Studio, MCP and agents follow this setting."
                            />
                          </FieldLabel>
                          <Select<string>
                            modal={false}
                            value={String(formState.chatgptCreditSpend)}
                            onValueChange={(nextValue: string | null) =>
                              setFormState((current) => ({
                                ...current,
                                chatgptCreditSpend: (nextValue ?? '') as ChatgptCreditSpendPolicy,
                              }))
                            }
                            items={[
                              ...[
                                CHATGPT_CREDIT_SPEND_POLICIES.map((policy) => ({
                                  value: String(policy),
                                  label: String(CHATGPT_CREDIT_SPEND_POLICY_LABELS[policy]),
                                })),
                              ]
                                .flat()
                                .filter((item) => item != null && typeof item === 'object'),
                            ]}
                          >
                            <SelectTrigger
                              className=""
                              aria-label="When the ChatGPT window is used up"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {CHATGPT_CREDIT_SPEND_POLICIES.map((policy) => (
                                <SelectItem key={policy} value={String(policy)}>
                                  {CHATGPT_CREDIT_SPEND_POLICY_LABELS[policy]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </Field>
                      ) : null}
                      <details className="settings-provider-details">
                        <summary>Connection details</summary>
                        {provider.canExecute ? <p>{provider.detail}</p> : null}
                        {preflight?.diagnostics.length ? (
                          <p>
                            {preflight.diagnostics
                              .filter((detail) => detail !== provider.detail)
                              .join(' ')}
                          </p>
                        ) : null}
                      </details>
                    </div>
                  );
                })}
            </div>
          ) : (
            <p className="settings-note">Provider status loads with Studio Settings.</p>
          )}
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}
