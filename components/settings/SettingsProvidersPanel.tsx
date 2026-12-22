import { IconRefresh } from '@tabler/icons-react';
import { Badge } from '@/components/ui/badge';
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
import type { GenerationProviderId } from '../../packages/shared/src/generationContracts';
import {
  getProviderFacts,
  type GenerationProviderCapabilitiesResponse,
  type GenerationProviderRuntimePreflightResponse,
} from '../../packages/shared/src/providerCapabilities';
import { subscriptionProviderIdForGeneration } from '../../packages/shared/src/subscriptionAuth';
import type { ProviderDefaultSettings } from '../../packages/shared/src/studioSettings';
import type { StudioSettingsFormState } from '../../lib/studioSettingsForm';
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import type {
  ProviderSecretStatus,
  ProviderSecretStatusResponse,
} from '../../packages/shared/src/providerSecrets';
import {
  createCustomProvider,
  getProviderSecretStatus,
  updateCustomProvider,
} from '../../services/studio-api/providers';
import type { CustomProviderIssue } from '../../packages/shared/src/customProviders';
import {
  providerReadyLabel,
  providerRuntimeLabel,
  providerSecretLabel,
} from '../../lib/subscriptionAuthUi';
import {
  providerBrandChipLabel,
  providerReadyPillClass,
  providerRuntimeStatusDotClass,
} from '../../lib/providerBrand';
import { useT } from '../../lib/i18n';
import { SettingsGroup, SettingsInfo, SettingsRow } from './SettingsLayout';
import { ComfyOffLine, ComfyStartButton } from '../ComfyStartButton';
import { ProviderBrandMark, ProviderUntestedBadge } from '../ProviderBrandMark';
import { AntigravityProviderControls } from './AntigravityProviderControls';
import { GoogleProviderAuthControls } from './GoogleProviderAuthControls';
import { SubscriptionAuthControls } from './SubscriptionAuthControls';
import { ProviderExecutionDefaultsFields } from './ProviderExecutionDefaultsFields';
import { ProviderApiKeyControls } from './ProviderApiKeyControls';
import { CustomProvidersSection, useCustomProviders } from './CustomProvidersSection';
import { CustomProviderPage } from './CustomProviderPage';
import {
  compareGenerationProviderPresentation,
  getProviderManifest,
  isExtensionProviderId,
} from '../../packages/shared/src/providers/registry';
import { selectProviderReadiness } from '../../lib/providerReadiness';
import {
  CHATGPT_CREDIT_SPEND_POLICIES,
  type ChatgptCreditSpendPolicy,
} from '../../packages/shared/src/chatgptUsage';
import { localizedDiagnostics, localizedServerText } from '../../lib/serverText';

const CREDIT_POLICY_LABEL_KEYS = {
  ask: 'settings.providers.creditPolicy.ask',
  use: 'settings.providers.creditPolicy.use',
  stop: 'settings.providers.creditPolicy.stop',
} as const satisfies Record<ChatgptCreditSpendPolicy, string>;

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
  // Keep the current choice visible if revoked. New extension choices require a live preflight.
  const extensionReady = (id: GenerationProviderId) =>
    selectProviderReadiness(
      { capabilities: providerCapabilities, runtimePreflight: providerRuntimePreflight },
      id,
    ).canExecute;
  const extensionSelected = isExtensionProviderId(defaultProviderId);
  const isChoosable = (providerId: GenerationProviderId) =>
    providerId === defaultProviderId ||
    (isExtensionProviderId(providerId)
      ? extensionReady(providerId)
      : capabilityByProvider.get(providerId)?.canExecute !== false ||
        capabilityByProvider.get(providerId)?.status === 'off');
  const choosable = providerOptions.filter(isChoosable);
  // Custom providers have their own group below the built-ins (ADR 0017).
  const isCustom = (providerId: GenerationProviderId) =>
    getProviderManifest(providerId)?.origin === 'custom';
  const sortedProviders =
    providerCapabilities?.providers
      .filter(
        (provider) => !isCustom(provider.providerId) && !isExtensionProviderId(provider.providerId),
      )
      .toSorted((left, right) =>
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
  // Saved-key status for the providers with a Settings key field (ADR 0017).
  const [allSecrets, setSecretStatus] = useState<ProviderSecretStatus[]>([]);
  // Extension slots are bound to a reviewed policy and managed in Code extensions.
  const secretStatus = allSecrets.filter((item) => item.approvalId === undefined && !item.retired);
  useEffect(() => {
    let live = true;
    getProviderSecretStatus()
      .then((response) => {
        if (live) setSecretStatus(response.secrets);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const [updatedAccount, setUpdatedAccount] = useState<string>();
  const apiKeyProps = (providerId: GenerationProviderId) => ({
    apiKey: secretStatus.find((secret) => secret.providerId === providerId),
    onApiKeyChanged: (next: ProviderSecretStatusResponse) => {
      setUpdatedAccount(providerId);
      setSecretStatus(next.secrets);
      void onRefreshProviders?.();
    },
  });
  const customProviders = useCustomProviders(async () => {
    await onRefreshProviders?.();
    const next = await getProviderSecretStatus().catch(() => null);
    if (next) setSecretStatus(next.secrets);
  });
  // A custom provider's page replaces the list: 'new', or the provider id.
  const [customPage, setCustomPage] = useState<string | null>(null);
  // Back from a page, the list opens where the custom providers are.
  const [cameBack, setCameBack] = useState(false);
  const closeCustomPage = () => {
    setCustomPage(null);
    setCameBack(true);
  };
  const customRecord =
    customPage && customPage !== 'new'
      ? customProviders.records?.find((record) => record.descriptor.id === customPage)
      : undefined;
  const withWarnings = (message: string, warnings: CustomProviderIssue[]) =>
    [message, ...warnings.map((warning) => warning.message)].join(' ');

  if (customPage === 'new' || customRecord) {
    const providerId = customRecord?.descriptor.id;
    return (
      <CustomProviderPage
        key={customPage}
        record={customRecord}
        capability={providerId ? capabilityByProvider.get(providerId) : undefined}
        apiKey={providerId ? apiKeyProps(providerId).apiKey : undefined}
        onApiKeyChanged={(next) => {
          setSecretStatus(next.secrets);
          void onRefreshProviders?.();
        }}
        onBack={closeCustomPage}
        onRemoved={async (label) => {
          closeCustomPage();
          await customProviders.afterChange(t('settings.customProviders.removed', { label }));
        }}
        onSubmit={async (payload) => {
          const result = providerId
            ? await updateCustomProvider(providerId, payload)
            : await createCustomProvider(payload);
          closeCustomPage();
          await customProviders.afterChange(
            withWarnings(
              t(providerId ? 'settings.customProviders.saved' : 'settings.customProviders.added', {
                label: result.provider.descriptor.label,
              }),
              result.warnings,
            ),
          );
        }}
      />
    );
  }

  return (
    <>
      <SettingsGroup id="providers.default">
        <SettingsRow
          id="defaultProvider"
          layout="stack"
          status={
            (
              extensionSelected
                ? !extensionReady(defaultProviderId)
                : // Off has its own line, with Start ComfyUI, in the provider's options.
                  defaultCapability &&
                  !defaultCapability.canExecute &&
                  defaultCapability.status !== 'off'
            ) ? (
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
              if (choosable.includes(providerId as GenerationProviderId))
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
                  <ProviderBrandMark providerId={providerId} size="sm" />
                  <span className="settings-provider-option-name">
                    {providerBrandChipLabel(providerId)}
                    {/* The status after the name says "not set up", so the badge does not. */}
                    <ProviderUntestedBadge providerId={providerId} />
                  </span>
                  {isSelected ? (
                    <Badge className="text-[color:var(--wb-ink)]">
                      {t('settings.providers.defaultPill')}
                    </Badge>
                  ) : null}
                  <span className="settings-provider-option-meta">
                    {isExtensionProviderId(providerId) ? (
                      t(
                        extensionReady(providerId)
                          ? 'extensions.provider.ready'
                          : 'settings.providers.notConfigured',
                      )
                    ) : meta && capability ? (
                      <>
                        <span
                          aria-hidden="true"
                          className={`settings-provider-status-dot ${meta.locked ? 'bg-[color:var(--wb-warning)]' : providerRuntimeStatusDotClass(capability)}`}
                        />
                        {meta.runtimeSummary ?? meta.readyLabel}
                      </>
                    ) : null}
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
            {extensionSelected ? (
              <p className="text-xs text-[color:var(--wb-muted)]">
                {t('extensions.provider.options')}
              </p>
            ) : defaultCapability ? (
              <ProviderAccountBody
                provider={defaultCapability}
                preflight={preflightByProvider.get(defaultProviderId)}
                chatgptCreditSpend={formState.chatgptCreditSpend}
                onChangeChatgptCreditSpend={changeCreditSpend}
                onRefreshProviders={onRefreshProviders}
                {...apiKeyProps(defaultProviderId)}
              />
            ) : null}
            {!extensionSelected && (
              <div className="settings-provider-model">
                <ProviderExecutionDefaultsFields
                  neonCatalog={preflightByProvider.get(defaultProviderId)?.neonCatalog}
                  value={selectedProviderDefaults}
                  onChange={updateSelectedProviderDefaults}
                  availableModels={preflightByProvider.get(defaultProviderId)?.availableModels}
                  availableModelOptions={
                    preflightByProvider.get(defaultProviderId)?.availableModelOptions
                  }
                  providerDefaultModel={preflightByProvider.get(defaultProviderId)?.defaultModel}
                />
              </div>
            )}
            {defaultCapability && !extensionSelected ? (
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
                        expanded={updatedAccount === provider.providerId}
                        key={provider.providerId}
                        provider={provider}
                        preflight={preflightByProvider.get(provider.providerId)}
                        chatgptCreditSpend={formState.chatgptCreditSpend}
                        onChangeChatgptCreditSpend={changeCreditSpend}
                        onRefreshProviders={onRefreshProviders}
                        {...apiKeyProps(provider.providerId)}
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
                        {...apiKeyProps(provider.providerId)}
                      />
                    ))}
                  </ul>
                </div>
              ) : null}
              <CustomProvidersSection
                providers={customProviders}
                capabilities={providerCapabilities.providers.filter((provider) =>
                  isCustom(provider.providerId),
                )}
                secretStatus={secretStatus}
                onOpen={setCustomPage}
                scrollIntoViewOnMount={cameBack}
              />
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
        ? t('settings.providers.comfyReady')
        : provider.status === 'off'
          ? null
          : t('settings.providers.comfySetup')
      : ['codex', 'grok', 'antigravity'].includes(provider.providerId)
        ? providerRuntimeLabel(preflight?.localRuntimeState)
        : null;
  const secretLabel =
    subscriptionId || provider.providerId === 'neon' || provider.providerId === 'comfy'
      ? null
      : providerSecretLabel(preflight?.secretState, preflight?.secretSource);
  const locked =
    preflight?.neonCatalog?.source === 'branch' &&
    !preflight.neonCatalog.images.some((m) => !m.locked);
  const readyLabel = locked
    ? t('neon.locked')
    : provider.providerId === 'chatgpt' && provider.canExecute
      ? t('diag.connected')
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
          : localizedServerText(provider.detailText, provider.detail);
  const runtimeSummary = [runtimeLabel, secretLabel].filter(Boolean).join(' · ') || null;
  const extraDiagnostics = localizedDiagnostics(preflight, provider.detail).join(' ') || null;
  return { subscriptionId, readyLabel, attention, runtimeSummary, extraDiagnostics, locked };
}

interface ProviderAccountProps {
  provider: ProviderCapability;
  preflight: ProviderPreflight | undefined;
  chatgptCreditSpend: ChatgptCreditSpendPolicy;
  onChangeChatgptCreditSpend: (policy: ChatgptCreditSpendPolicy) => void;
  onRefreshProviders?: () => Promise<void> | void;
  apiKey?: ProviderSecretStatus;
  onApiKeyChanged?: (next: ProviderSecretStatusResponse) => void;
}

/** What a provider needs: what is wrong, and its sign-in or key controls. */
function ProviderAccountBody({
  provider,
  preflight,
  chatgptCreditSpend,
  onChangeChatgptCreditSpend,
  onRefreshProviders,
  apiKey,
  onApiKeyChanged,
}: ProviderAccountProps) {
  const { t } = useT();
  const { subscriptionId, attention } = resolveProviderAccountPresentation(provider, preflight, t);
  return (
    <>
      {provider.status === 'off' ? (
        <ComfyOffLine />
      ) : provider.canExecute || provider.providerId === 'chatgpt' ? null : (
        <p className="settings-provider-attention" data-tooltip={attention}>
          {attention}
        </p>
      )}
      <ProviderAccountAuthControls
        provider={provider}
        preflight={preflight}
        subscriptionId={subscriptionId}
        // The sign-in row already says what is missing; the reason is its tooltip.
        statusHint={
          provider.providerId === 'chatgpt' && !provider.canExecute ? attention : undefined
        }
        chatgptCreditSpend={chatgptCreditSpend}
        onChangeChatgptCreditSpend={onChangeChatgptCreditSpend}
        onRefreshProviders={onRefreshProviders}
        apiKey={apiKey}
        onApiKeyChanged={onApiKeyChanged}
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
      {provider.canExecute ? (
        <p>{localizedServerText(provider.detailText, provider.detail)}</p>
      ) : null}
      {extraDiagnostics ? <p>{extraDiagnostics}</p> : null}
    </details>
  );
}

function ProviderRowHeading({ provider }: { provider: ProviderCapability }) {
  return (
    <>
      <ProviderBrandMark providerId={provider.providerId} size="sm" />
      <span className="settings-provider-option-name">
        {getProviderFacts(provider.providerId)?.shortLabel ?? provider.label}
        <ProviderUntestedBadge providerId={provider.providerId} status={provider.status} />
      </span>
    </>
  );
}

/** A ready provider that is not the default: one line, its account behind a closed line. */
function ReadyProviderRow(props: ProviderAccountProps & { expanded: boolean }) {
  const { t } = useT();
  const { provider, preflight } = props;
  const { readyLabel, runtimeSummary } = resolveProviderAccountPresentation(provider, preflight, t);
  return (
    <li className="settings-provider-row" data-provider={provider.providerId}>
      <div className="settings-provider-row-line">
        <ProviderRowHeading provider={provider} />
        <span className="settings-provider-option-meta">{runtimeSummary}</span>
        <Badge
          className={providerReadyPillClass({
            canExecute: provider.canExecute,
            status: provider.status,
          })}
        >
          {readyLabel}
        </Badge>
      </div>
      <details open={props.expanded || undefined} className="settings-provider-row-details">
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
    !!subscriptionId ||
    !!props.apiKey;
  return (
    <li className="settings-provider-row" data-provider={provider.providerId} data-unavailable="">
      <div className="settings-provider-row-line">
        <ProviderRowHeading provider={provider} />
        <span
          className="settings-provider-option-meta settings-provider-reason"
          data-tooltip={attention}
        >
          {attention}
        </span>
        {provider.status === 'off' ? (
          <ComfyStartButton />
        ) : !hasSetup && onRefreshProviders ? (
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
            apiKey={props.apiKey}
            onApiKeyChanged={props.onApiKeyChanged}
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
  apiKey,
  onApiKeyChanged,
  statusHint,
}: {
  provider: ProviderCapability;
  preflight: ProviderPreflight | undefined;
  subscriptionId: ReturnType<typeof subscriptionProviderIdForGeneration>;
  statusHint?: string;
  chatgptCreditSpend: ChatgptCreditSpendPolicy;
  onChangeChatgptCreditSpend: (policy: ChatgptCreditSpendPolicy) => void;
  onRefreshProviders?: () => Promise<void> | void;
  apiKey?: ProviderSecretStatus;
  onApiKeyChanged?: (next: ProviderSecretStatusResponse) => void;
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
      ) : subscriptionId ? (
        <SubscriptionAuthControls
          providerId={subscriptionId}
          compact
          optional={provider.canExecute}
          statusHint={statusHint}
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
