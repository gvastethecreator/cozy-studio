import { IconRefresh } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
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

type ProviderCapability = GenerationProviderCapabilitiesResponse['providers'][number];
type ProviderPreflight = GenerationProviderRuntimePreflightResponse['providers'][number];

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
  const defaultLabel = providerBrandChipLabel(defaultProviderId);
  // Until status loads, every option stays choosable. The default always stays in the list.
  const isChoosable = (providerId: GenerationProviderId) =>
    providerId === defaultProviderId || capabilityByProvider.get(providerId)?.canExecute !== false;
  const choosable = providerOptions.filter(isChoosable);
  const sortedProviders =
    providerCapabilities?.providers.toSorted((left, right) =>
      compareGenerationProviderPresentation(left.providerId, right.providerId),
    ) ?? [];
  const otherReady = sortedProviders.filter(
    (provider) => provider.providerId !== defaultProviderId && provider.canExecute,
  );
  const unavailable = sortedProviders.filter(
    (provider) => provider.providerId !== defaultProviderId && !provider.canExecute,
  );
  const changeCreditSpend = (policy: ChatgptCreditSpendPolicy) =>
    setFormState((current) => ({ ...current, chatgptCreditSpend: policy }));

  return (
    <>
      <SettingsGroup id="providers.default">
        <SettingsRow
          id="defaultProvider"
          layout="stack"
          status={
            defaultCapability && !defaultCapability.canExecute ? (
              <p className="settings-provider-attention" role="status">
                {t('settings.providers.defaultNotReady', { provider: defaultLabel })}
              </p>
            ) : null
          }
        >
          <RadioGroup
            className="settings-provider-list"
            name="default-provider"
            aria-label={t('settings.row.defaultProvider')}
            value={defaultProviderId}
            onValueChange={(providerId) => {
              if (providerOptions.includes(providerId as GenerationProviderId))
                setFormState((prev) => ({
                  ...prev,
                  defaultProviderId: providerId as GenerationProviderId,
                }));
            }}
          >
            {choosable.map((providerId) => {
              const isSelected = providerId === defaultProviderId;
              const capability = capabilityByProvider.get(providerId);
              const meta = capability
                ? resolveProviderAccountPresentation(
                    capability,
                    preflightByProvider.get(providerId),
                    t,
                  )
                : null;
              return (
                <label
                  key={providerId}
                  className="settings-provider-option"
                  data-selected={isSelected}
                >
                  <RadioGroupItem
                    value={providerId}
                    aria-label={providerBrandChipLabel(providerId)}
                  />
                  <ProviderBrandMark
                    providerId={providerId}
                    size="sm"
                    canExecute={capability?.canExecute}
                    status={capability?.status}
                  />
                  <span className="settings-provider-option-name">
                    {providerBrandChipLabel(providerId)}
                    <ProviderUntestedBadge providerId={providerId} status={capability?.status} />
                  </span>
                  {isSelected ? (
                    <span className="settings-provider-default-pill">
                      {t('settings.providers.defaultPill')}
                    </span>
                  ) : null}
                  <span className="settings-provider-option-meta">
                    {meta ? (meta.runtimeSummary ?? meta.readyLabel) : null}
                  </span>
                </label>
              );
            })}
          </RadioGroup>
        </SettingsRow>
        <SettingsRow id="modelSettings" layout="stack">
          <section
            className="settings-provider-selected"
            aria-label={t('settings.providers.optionsFor', { provider: defaultLabel })}
            data-provider={defaultCapability ? defaultProviderId : undefined}
          >
            <h4>{t('settings.providers.optionsFor', { provider: defaultLabel })}</h4>
            {defaultCapability ? (
              <ProviderAccountBody
                provider={defaultCapability}
                preflight={preflightByProvider.get(defaultProviderId)}
                chatgptCreditSpend={formState.chatgptCreditSpend}
                onChangeChatgptCreditSpend={changeCreditSpend}
                onRefreshProviders={onRefreshProviders}
              />
            ) : null}
            <div className="settings-provider-model">
              <h5>{t('settings.providers.modelSettings')}</h5>
              <ProviderExecutionDefaultsFields
                value={selectedProviderDefaults}
                onChange={updateSelectedProviderDefaults}
                availableModels={preflightByProvider.get(defaultProviderId)?.availableModels}
                availableModelOptions={
                  preflightByProvider.get(defaultProviderId)?.availableModelOptions
                }
                providerDefaultModel={preflightByProvider.get(defaultProviderId)?.defaultModel}
              />
            </div>
            {defaultCapability ? (
              <ProviderConnectionDetails
                provider={defaultCapability}
                preflight={preflightByProvider.get(defaultProviderId)}
              />
            ) : null}
          </section>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup id="providers.accounts">
        <SettingsRow id="accounts" layout="stack">
          {providerCapabilities ? (
            <div className="settings-provider-accounts-list">
              {otherReady.length > 0 ? (
                <div className="settings-provider-subsection">
                  <h4>{t('settings.providers.otherReady')}</h4>
                  <ul>
                    {otherReady.map((provider) => (
                      <ReadyProviderRow
                        key={provider.providerId}
                        provider={provider}
                        preflight={preflightByProvider.get(provider.providerId)}
                        chatgptCreditSpend={formState.chatgptCreditSpend}
                        onChangeChatgptCreditSpend={changeCreditSpend}
                        onRefreshProviders={onRefreshProviders}
                      />
                    ))}
                  </ul>
                </div>
              ) : null}
              {unavailable.length > 0 ? (
                <div className="settings-provider-subsection">
                  <h4>{t('settings.providers.notAvailable')}</h4>
                  <ul>
                    {unavailable.map((provider) => (
                      <UnavailableProviderRow
                        key={provider.providerId}
                        provider={provider}
                        preflight={preflightByProvider.get(provider.providerId)}
                        chatgptCreditSpend={formState.chatgptCreditSpend}
                        onChangeChatgptCreditSpend={changeCreditSpend}
                        onRefreshProviders={onRefreshProviders}
                      />
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="settings-note">{t('settings.providers.statusLoading')}</p>
          )}
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}

function resolveProviderAccountPresentation(
  provider: ProviderCapability,
  preflight: ProviderPreflight | undefined,
  t: ReturnType<typeof useT>['t'],
) {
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
      : providerReadyLabel({ canExecute: provider.canExecute, status: provider.status });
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
  const runtimeSummary = [runtimeLabel, secretLabel].filter(Boolean).join(' · ') || null;
  const extraDiagnostics =
    preflight?.diagnostics.filter((detail) => detail !== provider.detail).join(' ') || null;
  return { subscriptionId, readyLabel, attention, runtimeSummary, extraDiagnostics };
}

interface ProviderAccountProps {
  provider: ProviderCapability;
  preflight: ProviderPreflight | undefined;
  chatgptCreditSpend: ChatgptCreditSpendPolicy;
  onChangeChatgptCreditSpend: (policy: ChatgptCreditSpendPolicy) => void;
  onRefreshProviders?: () => Promise<void> | void;
}

/** What a provider needs: what is wrong, and its sign-in or key controls. */
function ProviderAccountBody({
  provider,
  preflight,
  chatgptCreditSpend,
  onChangeChatgptCreditSpend,
  onRefreshProviders,
}: ProviderAccountProps) {
  const { t } = useT();
  const { subscriptionId, attention } = resolveProviderAccountPresentation(provider, preflight, t);
  return (
    <>
      {!provider.canExecute && (
        <p className="settings-provider-attention" title={attention}>
          {attention}
        </p>
      )}
      <ProviderAccountAuthControls
        provider={provider}
        preflight={preflight}
        subscriptionId={subscriptionId}
        chatgptCreditSpend={chatgptCreditSpend}
        onChangeChatgptCreditSpend={onChangeChatgptCreditSpend}
        onRefreshProviders={onRefreshProviders}
      />
    </>
  );
}

function ProviderConnectionDetails({
  provider,
  preflight,
}: {
  provider: ProviderCapability;
  preflight: ProviderPreflight | undefined;
}) {
  const { t } = useT();
  const { runtimeSummary, extraDiagnostics } = resolveProviderAccountPresentation(
    provider,
    preflight,
    t,
  );
  if (!provider.canExecute && !runtimeSummary && !extraDiagnostics) return null;
  return (
    <details className="settings-provider-details">
      <summary>{t('settings.providers.connectionDetails')}</summary>
      {runtimeSummary ? <p>{runtimeSummary}</p> : null}
      {provider.canExecute ? <p>{provider.detail}</p> : null}
      {extraDiagnostics ? <p>{extraDiagnostics}</p> : null}
    </details>
  );
}

function ProviderRowHeading({ provider }: { provider: ProviderCapability }) {
  return (
    <>
      <ProviderBrandMark
        providerId={provider.providerId}
        size="sm"
        canExecute={provider.canExecute}
        status={provider.status}
      />
      <span className="settings-provider-option-name">
        {provider.label}
        <ProviderUntestedBadge providerId={provider.providerId} status={provider.status} />
      </span>
    </>
  );
}

/** A ready provider that is not the default: one line, its account behind a closed line. */
function ReadyProviderRow(props: ProviderAccountProps) {
  const { t } = useT();
  const { provider, preflight } = props;
  const { readyLabel, runtimeSummary } = resolveProviderAccountPresentation(provider, preflight, t);
  return (
    <li className="settings-provider-row" data-provider={provider.providerId}>
      <div className="settings-provider-row-line">
        <ProviderRowHeading provider={provider} />
        <span className="settings-provider-option-meta">{runtimeSummary}</span>
        <StatusPill
          className={providerReadyPillClass({
            canExecute: provider.canExecute,
            status: provider.status,
          })}
        >
          {readyLabel}
        </StatusPill>
      </div>
      <details className="settings-provider-row-details">
        <summary>{t('settings.providers.account')}</summary>
        <ProviderAccountBody {...props} />
        <ProviderConnectionDetails provider={provider} preflight={preflight} />
      </details>
    </li>
  );
}

/** A provider that cannot generate: why, and the one way to fix it. */
function UnavailableProviderRow(props: ProviderAccountProps) {
  const { t } = useT();
  const { provider, preflight, onRefreshProviders } = props;
  const { subscriptionId, attention } = resolveProviderAccountPresentation(provider, preflight, t);
  const hasSetup =
    provider.providerId === 'google' ||
    provider.providerId === 'antigravity' ||
    provider.providerId === 'chatgpt' ||
    !!subscriptionId;
  return (
    <li className="settings-provider-row" data-provider={provider.providerId} data-unavailable="">
      <div className="settings-provider-row-line">
        <ProviderRowHeading provider={provider} />
        <span className="settings-provider-option-meta settings-provider-reason" title={attention}>
          {attention}
        </span>
        {!hasSetup && onRefreshProviders ? (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => void onRefreshProviders()}
          >
            <IconRefresh className="size-3" aria-hidden="true" />
            {t('settings.providers.checkAgain')}
          </Button>
        ) : null}
      </div>
      {hasSetup ? (
        <details className="settings-provider-row-details">
          <summary>{t('settings.providers.setUp')}</summary>
          <ProviderAccountAuthControls
            provider={provider}
            preflight={preflight}
            subscriptionId={subscriptionId}
            chatgptCreditSpend={props.chatgptCreditSpend}
            onChangeChatgptCreditSpend={props.onChangeChatgptCreditSpend}
            onRefreshProviders={onRefreshProviders}
          />
        </details>
      ) : null}
    </li>
  );
}

function ProviderAccountAuthControls({
  provider,
  preflight,
  subscriptionId,
  chatgptCreditSpend,
  onChangeChatgptCreditSpend,
  onRefreshProviders,
}: {
  provider: ProviderCapability;
  preflight: ProviderPreflight | undefined;
  subscriptionId: ReturnType<typeof subscriptionProviderIdForGeneration>;
  chatgptCreditSpend: ChatgptCreditSpendPolicy;
  onChangeChatgptCreditSpend: (policy: ChatgptCreditSpendPolicy) => void;
  onRefreshProviders?: () => Promise<void> | void;
}) {
  return (
    <>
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
          <FieldLabel aria-label="When the ChatGPT window is used up" className="block min-w-0">
            <strong>When the ChatGPT window is used up</strong>
            <SettingsInfo
              label="When the ChatGPT window is used up"
              text="ChatGPT then spends the account's credits, which cost money. Studio, MCP and agents follow this setting."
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
              label: String(CHATGPT_CREDIT_SPEND_POLICY_LABELS[policy]),
            }))}
          >
            <SelectTrigger aria-label="When the ChatGPT window is used up">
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
    </>
  );
}
