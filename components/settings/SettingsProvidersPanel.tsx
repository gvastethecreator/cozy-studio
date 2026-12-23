import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { GenerationProviderId } from '../../packages/shared/src/generationContracts';
import type {
  GenerationProviderCapabilitiesResponse,
  GenerationProviderRuntimePreflightResponse,
} from '../../packages/shared/src/providerCapabilities';
import type { ProviderDefaultSettings } from '../../packages/shared/src/studioSettings';
import type { StudioSettingsFormState } from '../../lib/studioSettingsForm';
import type {
  ProviderSecretStatus,
  ProviderSecretStatusResponse,
} from '../../packages/shared/src/providerSecrets';
import {
  createCustomProvider,
  getProviderSecretStatus,
  updateCustomProvider,
  type CustomProviderView,
} from '../../services/studio-api/providers';
import type { CustomProviderIssue } from '../../packages/shared/src/customProviders';
import type { ChatgptCreditSpendPolicy } from '../../packages/shared/src/chatgptUsage';
import {
  compareGenerationProviderPresentation,
  getProviderManifest,
  isExtensionProviderId,
} from '../../packages/shared/src/providers/registry';
import { providerBrandChipLabel } from '../../lib/providerBrand';
import { selectProviderReadiness } from '../../lib/providerReadiness';
import { useT } from '../../lib/i18n';
import { ProviderUntestedBadge } from '../ProviderBrandMark';
import { SettingsGroup, SettingsRow } from './SettingsLayout';
import {
  ProviderDefaultsNotice,
  ProviderModelControl,
  ProviderRunOptions,
} from './ProviderExecutionDefaultsFields';
import { ProviderAccountRow, UseProviderButton } from './ProviderAccountRow';
import { ProviderRow, type ProviderInUse } from './ProviderRow';
import { AddProvider, CustomProviderRow, useCustomProviders } from './CustomProvidersSection';
import { CustomProviderPage, issueText } from './CustomProviderPage';

interface SettingsProvidersPanelProps {
  formState: StudioSettingsFormState;
  onFormChange: Dispatch<SetStateAction<StudioSettingsFormState>>;
  providerOptions: GenerationProviderId[];
  providerCapabilities: GenerationProviderCapabilitiesResponse | null;
  providerRuntimePreflight: GenerationProviderRuntimePreflightResponse | null;
  onRefreshProviders?: () => Promise<void> | void;
}

type ProviderCapability = GenerationProviderCapabilitiesResponse['providers'][number];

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
  const defaultsProps = {
    value: selectedProviderDefaults,
    onChange: updateSelectedProviderDefaults,
    preflight: preflightByProvider.get(defaultProviderId),
  };
  const defaultCapability = capabilityByProvider.get(defaultProviderId);
  const defaultLabel = providerBrandChipLabel(defaultProviderId);
  // New extension choices require a live preflight; the current one stays visible if revoked.
  const extensionReady = (id: GenerationProviderId) =>
    selectProviderReadiness(
      { capabilities: providerCapabilities, runtimePreflight: providerRuntimePreflight },
      id,
    ).canExecute;
  const extensionSelected = isExtensionProviderId(defaultProviderId);
  const defaultReady = extensionSelected
    ? extensionReady(defaultProviderId)
    : // Off has its own state, with Start beside it.
      !defaultCapability || defaultCapability.canExecute || defaultCapability.status === 'off';
  const canChoose = ({ providerId, canExecute, status }: ProviderCapability) =>
    providerOptions.includes(providerId) && (canExecute || status === 'off');
  const inUseRow = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<GenerationProviderId | null>(null);
  const chooseProvider = (providerId: GenerationProviderId) => {
    setFormState((prev) => ({ ...prev, defaultProviderId: providerId }));
    setChosen(providerId);
  };
  // Its button is gone from the list: the focus follows the provider to the top.
  useEffect(() => {
    if (chosen && chosen === defaultProviderId)
      inUseRow.current?.querySelector<HTMLElement>('button, input')?.focus();
  }, [chosen, defaultProviderId]);
  // Custom providers have their own row, with Test, Edit and Remove (ADR 0017).
  const isCustom = (providerId: GenerationProviderId) =>
    getProviderManifest(providerId)?.origin === 'custom';
  const otherProviders =
    providerCapabilities?.providers
      .filter(
        ({ providerId }) =>
          providerId !== defaultProviderId &&
          // A test adapter: it makes no real image, so the list leaves it out, as Create does.
          providerId !== 'dry_run' &&
          !isCustom(providerId) &&
          !isExtensionProviderId(providerId),
      )
      .toSorted((left, right) =>
        compareGenerationProviderPresentation(left.providerId, right.providerId),
      ) ?? [];
  const otherExtensions = providerOptions.filter(
    (id) => id !== defaultProviderId && isExtensionProviderId(id) && extensionReady(id),
  );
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
  const apiKeyProps = (providerId: GenerationProviderId) => ({
    apiKey: secretStatus.find((secret) => secret.providerId === providerId),
    onApiKeyChanged: (next: ProviderSecretStatusResponse) => {
      setSecretStatus(next.secrets);
      void onRefreshProviders?.();
    },
  });
  const accountProps = (providerId: GenerationProviderId) => ({
    preflight: preflightByProvider.get(providerId),
    chatgptCreditSpend: formState.chatgptCreditSpend,
    onChangeChatgptCreditSpend: (policy: ChatgptCreditSpendPolicy) =>
      setFormState((current) => ({ ...current, chatgptCreditSpend: policy })),
    onRefreshProviders,
    ...apiKeyProps(providerId),
  });
  const inUse: ProviderInUse = {
    model: (
      <span data-settings-row="modelSettings" className="settings-provider-row-model">
        <ProviderModelControl {...defaultsProps} />
      </span>
    ),
    options: <ProviderRunOptions {...defaultsProps} />,
    notice: (
      <>
        {defaultReady ? null : (
          <p className="settings-provider-attention" role="status">
            {t('settings.providers.defaultNotReady', { provider: defaultLabel })}
          </p>
        )}
        <ProviderDefaultsNotice {...defaultsProps} />
      </>
    ),
  };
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
  const isInUse = (record: CustomProviderView) => record.descriptor.id === defaultProviderId;
  const defaultRecord = customProviders.records?.find(isInUse);
  const otherRecords = customProviders.records?.filter((record) => !isInUse(record)) ?? [];
  const customRow = (record: CustomProviderView, use?: ProviderInUse) => {
    const id = record.descriptor.id;
    const capability = capabilityByProvider.get(id);
    return (
      <CustomProviderRow
        key={id}
        record={record}
        capability={capability}
        apiKey={apiKeyProps(id).apiKey}
        inUse={use}
        onUse={capability && canChoose(capability) ? () => chooseProvider(id) : undefined}
        onEdit={() => setCustomPage(id)}
        onRemoved={(label) =>
          customProviders.afterChange(t('settings.customProviders.removed', { label }))
        }
      />
    );
  };
  const [modelsOpen, setModelsOpen] = useState(false);
  const chooseComfyModels = () => setModelsOpen(true);
  const accountRow = (provider: ProviderCapability) => (
    <ProviderAccountRow
      key={provider.providerId}
      provider={provider}
      onChooseModels={chooseComfyModels}
      onUse={canChoose(provider) ? () => chooseProvider(provider.providerId) : undefined}
      {...accountProps(provider.providerId)}
    />
  );
  const withWarnings = (message: string, warnings: CustomProviderIssue[]) =>
    [message, ...warnings.map(issueText)].join(' ');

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
        <SettingsRow id="defaultProvider" layout="stack">
          <div ref={inUseRow}>
            {defaultRecord ? (
              customRow(defaultRecord, inUse)
            ) : defaultCapability && !extensionSelected ? (
              <ProviderAccountRow
                key={defaultProviderId}
                provider={defaultCapability}
                inUse={inUse}
                onChooseModels={chooseComfyModels}
                {...accountProps(defaultProviderId)}
              />
            ) : (
              <ProviderRow
                key={defaultProviderId}
                providerId={defaultProviderId}
                name={defaultLabel}
                badge={<ProviderUntestedBadge providerId={defaultProviderId} />}
                state={
                  !extensionSelected
                    ? {
                        tone: 'muted',
                        text: t(
                          providerCapabilities
                            ? 'settings.providers.notConfigured'
                            : 'settings.account.status.checking',
                        ),
                      }
                    : defaultReady
                      ? { tone: 'ready', text: t('extensions.provider.ready') }
                      : { tone: 'warning', text: t('settings.providers.notConfigured') }
                }
                action={extensionSelected ? undefined : inUse.model}
                notice={inUse.notice}
                details={
                  extensionSelected ? <p>{t('extensions.provider.options')}</p> : inUse.options
                }
                inUse
              />
            )}
          </div>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup id="providers.accounts">
        <SettingsRow id="accounts" layout="stack">
          {providerCapabilities ? (
            <div className="settings-provider-accounts-list">
              <ul className="settings-provider-rows">
                {otherExtensions.map((id) => (
                  <ProviderRow
                    key={id}
                    providerId={id}
                    name={providerBrandChipLabel(id)}
                    badge={<ProviderUntestedBadge providerId={id} />}
                    state={{ tone: 'ready', text: t('extensions.provider.ready') }}
                    action={<UseProviderButton providerId={id} onUse={() => chooseProvider(id)} />}
                    details={<p>{t('extensions.provider.options')}</p>}
                  />
                ))}
                {/* One list, so a row stays open when its provider becomes ready and moves up. */}
                {[
                  ...otherProviders.filter(canChoose).map(accountRow),
                  ...otherRecords.map((record) => customRow(record)),
                  ...otherProviders.filter((provider) => !canChoose(provider)).map(accountRow),
                ]}
              </ul>
              <AddProvider
                providers={customProviders}
                onOpen={setCustomPage}
                modelsOpen={modelsOpen}
                onModelsOpenChange={setModelsOpen}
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
