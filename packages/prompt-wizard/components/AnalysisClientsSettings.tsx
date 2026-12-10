import React, { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { IconRefresh } from '@tabler/icons-react';
import type { GlobalSettings } from '../types';
import { AnalysisAgentMark } from './AnalysisAgentMark';
import type { AnalysisProviderId } from '../domain/analysis/contracts';
import {
  ANALYSIS_PROVIDER_REGISTRY,
  analysisClientChoices,
  CLAUDE_CODE_EFFORTS,
  CLAUDE_CODE_MODELS,
  getProviderCapabilities,
  isClaudeCodeEffort,
  isClaudeCodeModel,
  isCustomAcpId,
  loadProviderCapabilities,
  OLLAMA_SUGGESTED_VISION_MODELS,
  ollamaModelFor,
  parseAnalysisProviderId,
  providerReadyForAnalysis,
  selectedAnalysisProviderId,
  providerStatusLabel,
  replaceProviderCapabilities,
  subscribeProviderCapabilities,
  type VisualProviderCapability,
} from '../domain/analysis/providers';
import { inspectVisualClients } from '../services/visualAnalysisClient';
import { useSettingsStore } from '../store/settingsStore';
import { t, useT } from '../../../lib/i18n';
import { Button } from '../../../components/ui/button';
import { RadioGroup, RadioGroupItem } from '../../../components/ui/radio-group';
import { Select } from './ui/Form';

import {
  clientDotClass,
  clientLabel,
  clientReadinessTone,
  type ClientReadinessTone,
} from './analysisClientsMeta';

/** Lazy-loaded so the local model manager stays out of initial startup. */
const LocalModelsSettings = lazy(() => import('./LocalModelsSettings'));

const clientStatus = (capability: VisualProviderCapability) =>
  capability.id === 'manual'
    ? t('promptWizard.analysis.manual.status')
    : providerStatusLabel(capability, t);

function clientPillClass(tone: ClientReadinessTone): string {
  if (tone === 'ready')
    return 'border-emerald-500/20 bg-emerald-500/12 text-[color:var(--wb-success)]';
  if (tone === 'unavailable')
    return 'border-rose-500/20 bg-rose-500/12 text-[color:var(--wb-danger)]';
  return 'border-amber-500/20 bg-amber-500/12 text-[color:var(--wb-warning)]';
}

function clientPillLabel(capability: VisualProviderCapability, tone: ClientReadinessTone): string {
  if (capability.id === 'manual') return t('promptWizard.settings.agent.pill.alwaysReady');
  if (tone === 'ready') return t('promptWizard.settings.agent.pill.ready');
  if (tone === 'unavailable') return t('promptWizard.settings.agent.pill.unavailable');
  return t('promptWizard.settings.agent.pill.action');
}

/**
 * What to do about an unready state, and whether re-probing can verify a fix.
 */
function clientAction(
  capability: VisualProviderCapability,
): { text: string; retry: boolean } | null {
  const agent = capability.label;
  if (capability.id === 'manual') return null;
  if (providerReadyForAnalysis(capability.id, [capability])) return null;
  if (capability.id === 'claude-code' && capability.authentication === 'required')
    return { text: t('promptWizard.settings.agent.claudeLogin'), retry: true };
  if (capability.id === 'ollama') {
    if (capability.availability === 'not-detected')
      return { text: t('promptWizard.settings.ollama.install'), retry: true };
    if (capability.availability === 'detected' && capability.protocol === 'error')
      return { text: t('promptWizard.settings.ollama.start'), retry: true };
    if (capability.protocol === 'v1')
      return {
        text: t('promptWizard.settings.ollama.noModel', {
          models: OLLAMA_SUGGESTED_VISION_MODELS.map((name) => `ollama pull ${name}`).join(', '),
        }),
        retry: true,
      };
  }
  if (capability.id === 'local-model') {
    if (capability.localState === 'unsupported')
      return { text: t('promptWizard.localModels.hw.unsupported'), retry: false };
    if (capability.localState === 'missing')
      return {
        text: 'Download the llama.cpp engine and a vision model in Built-in Local Model Setup below.',
        retry: true,
      };
  }
  if (
    (capability.transport === 'acp' || isCustomAcpId(capability.id)) &&
    capability.protocol === 'error'
  )
    return { text: t('promptWizard.settings.action.acpRestart', { agent }), retry: true };
  if (capability.availability === 'not-checked')
    return { text: t('promptWizard.settings.action.check'), retry: true };
  if (capability.availability === 'not-detected')
    return capability.id === 'codex'
      ? { text: t('promptWizard.settings.action.codexMissing'), retry: true }
      : { text: t('promptWizard.settings.action.install', { agent }), retry: true };
  if (capability.availability === 'unsupported-client' || capability.protocol === 'unsupported')
    return { text: t('promptWizard.settings.action.update', { agent }), retry: true };
  if (capability.availability === 'detected')
    return { text: t('promptWizard.settings.action.manualOnly'), retry: false };
  return null;
}

/** Claude Code's `--model` and `--effort`. Empty means the account's own default. */
function ClaudeCodeOptions() {
  const model = useSettingsStore((state) => state.globalSettings.claudeModel);
  const effort = useSettingsStore((state) => state.globalSettings.claudeEffort);
  const updateGlobalSettings = useSettingsStore((state) => state.updateGlobalSettings);
  return (
    <div className="min-w-0 space-y-2.5 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] p-3 text-xs text-[color:var(--wb-muted)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-[color:var(--wb-ink)]">
          {t('promptWizard.settings.claude.heading')} defaults
        </span>
        <span className="text-[11px]">Subscription session · no API key</span>
      </div>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <div className="block min-w-0 space-y-1.5">
          <span className="font-medium text-[color:var(--wb-ink)]">
            {t('promptWizard.settings.claude.model')}
          </span>
          <Select
            aria-label={t('promptWizard.settings.claude.model')}
            className="min-w-0"
            value={model ?? ''}
            onValueChange={(next) =>
              updateGlobalSettings({ claudeModel: isClaudeCodeModel(next) ? next : null })
            }
            options={[
              { label: t('promptWizard.settings.claude.accountDefault'), value: '' },
              ...CLAUDE_CODE_MODELS.map((name) => ({
                label: name.charAt(0).toUpperCase() + name.slice(1),
                value: name,
              })),
            ]}
          />
        </div>
        <div className="block min-w-0 space-y-1.5">
          <span className="font-medium text-[color:var(--wb-ink)]">
            {t('promptWizard.settings.claude.effort')}
          </span>
          <Select
            aria-label={t('promptWizard.settings.claude.effort')}
            className="min-w-0"
            value={effort ?? ''}
            onValueChange={(next) =>
              updateGlobalSettings({ claudeEffort: isClaudeCodeEffort(next) ? next : null })
            }
            options={[
              { label: t('promptWizard.settings.claude.accountDefault'), value: '' },
              ...CLAUDE_CODE_EFFORTS.map((level) => ({
                label: t(`promptWizard.settings.claude.effort.${level}`),
                value: level,
              })),
            ]}
          />
        </div>
      </div>
      <p className="leading-relaxed">{t('promptWizard.settings.claude.hint')}</p>
    </div>
  );
}

export function useProviderCapabilities() {
  return useSyncExternalStore(
    subscribeProviderCapabilities,
    getProviderCapabilities,
    getProviderCapabilities,
  );
}

/** Local model choice and the privacy promise. Shown only while Ollama is selected or ready. */
function OllamaModelPicker({
  capability,
  disabled,
}: {
  capability?: VisualProviderCapability;
  disabled?: boolean;
}) {
  const saved = useSettingsStore((state) => state.globalSettings.ollamaModel);
  const updateGlobalSettings = useSettingsStore((state) => state.updateGlobalSettings);
  const ready = capability ? providerReadyForAnalysis('ollama', [capability]) : false;
  const model = ollamaModelFor(saved, capability);
  return (
    <div className="min-w-0 space-y-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] p-3 text-xs">
      <p className="leading-relaxed text-[color:var(--wb-muted)]">
        {t('promptWizard.settings.ollama.private')}
      </p>
      {ready && (
        <div className="block min-w-0 space-y-1.5">
          <span className="font-semibold text-[color:var(--wb-ink)]">
            {t('promptWizard.settings.ollama.modelLabel')}
          </span>
          <Select
            aria-label={t('promptWizard.settings.ollama.modelLabel')}
            className="min-w-0"
            value={model ?? ''}
            disabled={disabled}
            onValueChange={(next) => updateGlobalSettings({ ollamaModel: next })}
            options={[
              { label: t('promptWizard.settings.ollama.choose'), value: '', disabled: true },
              ...(capability?.models ?? []).map((name) => ({ label: name, value: name })),
            ]}
          />
          {saved && !model && (
            <span className="block text-[color:var(--wb-warning)]">
              {t('promptWizard.settings.ollama.modelGone')}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function AnalysisClientSelector({
  value,
  onChange,
  disabled,
  label,
}: {
  value: string;
  onChange: (value: AnalysisProviderId) => void;
  disabled?: boolean;
  /** Settings names it "Default agent"; a session keeps the plain label. */
  label?: string;
}) {
  useT();
  const capabilities = useProviderCapabilities();
  const choices = analysisClientChoices(value, capabilities);
  const selected = parseAnalysisProviderId(value);
  const capability = capabilities.find((item) => item.id === selected);
  const heading = label ?? t('promptWizard.settings.agent.label');
  useEffect(() => {
    void loadProviderCapabilities(() => inspectVisualClients());
  }, []);
  return (
    <div className="min-w-0 space-y-3 text-xs text-app-muted">
      <div className="block space-y-2">
        <span className="font-semibold text-app-text">{heading}</span>
        <Select
          aria-label={heading}
          className="min-w-0"
          value={selected ?? ''}
          disabled={disabled}
          onValueChange={(nextValue) => {
            const next = parseAnalysisProviderId(nextValue);
            if (next) onChange(next);
          }}
          options={[
            ...(selected === undefined
              ? [{ label: t('promptWizard.settings.agent.unknown'), value: '' }]
              : []),
            ...choices.map((client) => {
              const name = clientLabel(
                client.id,
                capabilities.find((item) => item.id === client.id)?.label ??
                  ANALYSIS_PROVIDER_REGISTRY.find((item) => item.id === client.id)?.label ??
                  client.id,
              );
              const ready =
                client.id === 'manual' || providerReadyForAnalysis(client.id, capabilities);
              return {
                label: ready ? t('promptWizard.settings.agent.ready', { agent: name }) : name,
                value: client.id,
              };
            }),
          ]}
        />
        <span className="block text-xs leading-relaxed text-app-muted">
          {selected === 'manual'
            ? t('promptWizard.analysis.manual.status')
            : capability
              ? providerStatusLabel(capability, t)
              : t('promptWizard.settings.agent.unchecked')}
        </span>
      </div>
      {selected === 'ollama' && <OllamaModelPicker capability={capability} disabled={disabled} />}
    </div>
  );
}

function buildDisplayCapabilities(
  capabilities: readonly VisualProviderCapability[],
): VisualProviderCapability[] {
  const byId = new Map(capabilities.map((item) => [item.id, item]));
  const items: VisualProviderCapability[] = ANALYSIS_PROVIDER_REGISTRY.map(
    (definition) =>
      byId.get(definition.id) ?? {
        id: definition.id,
        label: definition.label,
        transport: definition.transport,
        automaticAnalysis: definition.automaticAnalysis,
        manualTransfer: definition.manualTransfer,
        availability: definition.id === 'manual' ? 'detected' : 'not-checked',
        authentication: 'not-checked',
        image: definition.id === 'manual' ? 'supported' : 'not-checked',
        text: 'supported',
        structuredReport: 'supported',
        protocol: 'not-checked',
      },
  );
  for (const capability of capabilities) {
    if (!items.some((item) => item.id === capability.id)) items.push(capability);
  }
  return items;
}

function CapabilityPill({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'good' | 'warn' | 'bad' | 'neutral';
}) {
  const toneClass =
    tone === 'good'
      ? 'border-emerald-500/20 bg-emerald-500/10 text-[color:var(--wb-success)]'
      : tone === 'warn'
        ? 'border-amber-500/20 bg-amber-500/10 text-[color:var(--wb-warning)]'
        : tone === 'bad'
          ? 'border-rose-500/20 bg-rose-500/10 text-[color:var(--wb-danger)]'
          : 'border-[color:var(--wb-line)] bg-[var(--wb-well)] text-[color:var(--wb-muted)]';
  return (
    <span
      className={`inline-flex items-center rounded-[var(--wb-radius)] border px-2 py-0.5 text-[11px] font-medium ${toneClass}`}
    >
      {label}
    </span>
  );
}

function capabilityPills(capability: VisualProviderCapability) {
  const pills: { label: string; tone: 'good' | 'warn' | 'bad' | 'neutral' }[] = [];
  if (capability.image === 'supported') {
    pills.push({ label: 'Image vision', tone: 'good' });
  } else if (capability.image === 'unsupported') {
    pills.push({ label: 'No image input', tone: 'bad' });
  } else {
    pills.push({ label: 'Vision unchecked', tone: 'neutral' });
  }

  if (capability.structuredReport === 'supported' || capability.automaticAnalysis) {
    pills.push({ label: 'Structured report', tone: 'good' });
  } else if (capability.manualTransfer) {
    pills.push({ label: 'Manual import', tone: 'neutral' });
  }

  if (capability.id === 'claude-code') {
    pills.push({
      label:
        capability.authentication === 'succeeded'
          ? 'Subscription active'
          : capability.authentication === 'required'
            ? 'Subscription sign-in needed'
            : 'Auth unverified',
      tone:
        capability.authentication === 'succeeded'
          ? 'good'
          : capability.authentication === 'required'
            ? 'warn'
            : 'neutral',
    });
  } else if (capability.id === 'ollama' || capability.id === 'local-model') {
    pills.push({ label: 'Local only', tone: 'good' });
  } else if (capability.id === 'manual') {
    pills.push({ label: 'No auth needed', tone: 'neutral' });
  } else if (capability.transport === 'acp' || isCustomAcpId(capability.id)) {
    pills.push({
      label: capability.protocol === 'error' ? 'ACP error' : 'ACP tools denied',
      tone: capability.protocol === 'error' ? 'bad' : 'neutral',
    });
  } else if (capability.id === 'codex') {
    pills.push({
      label: capability.availability === 'detected' ? 'Cozy CLI ready' : 'Cozy CLI check',
      tone: capability.availability === 'detected' ? 'good' : 'neutral',
    });
  }

  return pills;
}

/** Visual Client Setup Cards + Built-in Local Model Setup for Prompt Wizard settings. */
export function AnalysisClientsSettings({
  settings,
  onUpdate,
  onInspect,
  inspecting,
  inspectMessage,
}: {
  settings: GlobalSettings;
  onUpdate: (settings: GlobalSettings) => void;
  onInspect?: () => Promise<void>;
  inspecting?: boolean;
  inspectMessage?: string;
}) {
  useT();
  const capabilities = useProviderCapabilities();
  const [localBusy, setLocalBusy] = useState(false);
  const [localMessage, setLocalMessage] = useState('');
  const busy = inspecting ?? localBusy;
  const message = inspectMessage ?? localMessage;
  const selectedId = selectedAnalysisProviderId(settings.analysisProviderId);

  useEffect(() => {
    void loadProviderCapabilities(() => inspectVisualClients());
  }, []);

  const runInspect = async () => {
    if (onInspect) {
      await onInspect();
      return;
    }
    setLocalBusy(true);
    setLocalMessage('');
    try {
      replaceProviderCapabilities(await inspectVisualClients());
      setLocalMessage(t('promptWizard.settings.agent.checked'));
    } catch (error) {
      setLocalMessage(
        error instanceof Error ? error.message : t('promptWizard.settings.agent.checkFailed'),
      );
    } finally {
      setLocalBusy(false);
    }
  };

  const displayClients = buildDisplayCapabilities(capabilities);

  return (
    <div className="min-w-0 space-y-6">
      <section
        className="settings-group min-w-0 grid-cols-1"
        aria-labelledby="wizard-clients-heading"
      >
        <header className="settings-group-header">
          <h3 id="wizard-clients-heading">{t('promptWizard.settings.agent.heading')}</h3>
          <div className="settings-group-action">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void runInspect()}
            >
              <IconRefresh
                className={`size-3.5 ${busy ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {busy
                ? t('promptWizard.settings.agent.checking')
                : t('promptWizard.settings.agent.check')}
            </Button>
          </div>
        </header>

        <div className="settings-group-body min-w-0 grid-cols-1">
          <div className="settings-row min-w-0" data-layout="stack">
            <div className="settings-row-label">
              <span>{t('promptWizard.settings.agent.defaultLabel')}</span>
              <span className="settings-row-status">
                {t('promptWizard.settings.agent.defaultHint')}
              </span>
            </div>
            <div className="settings-row-control min-w-0 space-y-3">
              <RadioGroup
                aria-label={t('promptWizard.settings.agent.defaultLabel')}
                value={selectedId}
                onValueChange={(nextValue) => {
                  const next = parseAnalysisProviderId(nextValue);
                  if (next) onUpdate({ ...settings, analysisProviderId: next });
                }}
                className="grid min-w-0 grid-cols-1 items-stretch gap-3 sm:grid-cols-2"
              >
                {displayClients.map((provider) => {
                  const isDefault = provider.id === selectedId;
                  const tone = clientReadinessTone(provider);
                  const dotClass = clientDotClass(tone);
                  const pillClass = clientPillClass(tone);
                  const pillLabel = clientPillLabel(provider, tone);
                  const action = clientAction(provider);
                  const definition = ANALYSIS_PROVIDER_REGISTRY.find(
                    (item) => item.id === provider.id,
                  );
                  const pills = capabilityPills(provider);
                  const title = clientLabel(provider.id, provider.label);

                  return (
                    <div
                      key={provider.id}
                      className={`settings-provider-account min-w-0 max-w-full transition-colors ${
                        isDefault
                          ? 'border-[color:var(--wb-accent)]/60 bg-[var(--accent-tint)]/25'
                          : ''
                      }`}
                      data-provider={provider.id}
                      data-selected={isDefault}
                    >
                      <div className="settings-provider-account-header">
                        <AnalysisAgentMark id={provider.id} />
                        <div className="settings-provider-account-heading">
                          <div className="settings-provider-account-title">
                            <span className="flex flex-wrap items-center gap-1.5">{title}</span>
                            <small>{clientStatus(provider)}</small>
                          </div>
                          <span
                            className={`inline-flex h-6 shrink-0 items-center gap-1.5 rounded-[var(--wb-radius)] border px-2 text-[11px] font-semibold ${pillClass}`}
                          >
                            <span
                              aria-hidden="true"
                              className={`size-1.5 rounded-full ${dotClass}`}
                            />
                            {pillLabel}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {pills.map((pill) => (
                          <CapabilityPill key={pill.label} label={pill.label} tone={pill.tone} />
                        ))}
                      </div>

                      {action && (
                        <div className="mt-3 space-y-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] p-2.5 text-xs">
                          <p className="leading-relaxed text-[color:var(--wb-ink)]">
                            {action.text}
                          </p>
                          {action.retry && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="xs"
                              disabled={busy}
                              onClick={() => void runInspect()}
                            >
                              <IconRefresh className="size-3" aria-hidden="true" />
                              {t('promptWizard.settings.action.retry')}
                            </Button>
                          )}
                        </div>
                      )}

                      {provider.id === 'claude-code' && (
                        <div className="mt-3">
                          <ClaudeCodeOptions />
                        </div>
                      )}

                      {provider.id === 'ollama' && (
                        <div className="mt-3">
                          <OllamaModelPicker capability={provider} />
                        </div>
                      )}

                      {/* One default control per card: the radio. The selected card also
                          gets the accent border. */}
                      <div className="mt-3 border-t border-[color:var(--wb-line)] pt-3">
                        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[color:var(--wb-ink)]">
                          <RadioGroupItem
                            value={provider.id}
                            aria-label={t('promptWizard.settings.agent.useAsDefault', {
                              agent: title,
                            })}
                          />
                          <span>
                            {isDefault
                              ? t('promptWizard.settings.agent.isDefault')
                              : t('promptWizard.settings.agent.makeDefault')}
                          </span>
                        </label>
                      </div>

                      {definition?.detail && (
                        <details className="settings-provider-details">
                          <summary>{t('promptWizard.settings.agent.connectionDetails')}</summary>
                          <p>{definition.detail}</p>
                        </details>
                      )}
                    </div>
                  );
                })}
              </RadioGroup>

              {message && (
                <p role="status" className="text-xs leading-relaxed text-[color:var(--wb-ink)]">
                  {message}
                </p>
              )}

              <p className="text-xs leading-relaxed text-[color:var(--wb-muted)]">
                {t('promptWizard.settings.agent.privacy')}{' '}
                {t('promptWizard.settings.agent.otherAgents')}
              </p>
            </div>
          </div>
        </div>
      </section>

      <Suspense fallback={null}>
        <LocalModelsSettings />
      </Suspense>
    </div>
  );
}
