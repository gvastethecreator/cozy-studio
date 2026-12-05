import React, { useEffect, useState, useSyncExternalStore } from 'react';
import type { GlobalSettings } from '../types';
import type { AnalysisProviderId } from '../domain/analysis/contracts';
import {
  ANALYSIS_PROVIDER_REGISTRY,
  analysisClientChoices,
  getProviderCapabilities,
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
import { hasVisualConnection, inspectVisualClients } from '../services/visualAnalysisClient';
import { useSettingsStore } from '../store/settingsStore';
import { t, useT } from '../../../lib/i18n';
import { Button } from './ui/Button';

/** Manual exchange is no installed client, so its name and line come from Cozy's i18n. */
const clientLabel = (id: string, fallback: string) =>
  id === 'manual' ? t('promptWizard.analysis.manual.option') : fallback;
const clientStatus = (capability: VisualProviderCapability) =>
  capability.id === 'manual'
    ? t('promptWizard.analysis.manual.status')
    : providerStatusLabel(capability, t);

export function useProviderCapabilities() {
  return useSyncExternalStore(
    subscribeProviderCapabilities,
    getProviderCapabilities,
    getProviderCapabilities,
  );
}

/** Local model choice and the privacy promise. Shown only while Ollama is selected. */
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
    <div className="space-y-2">
      <p className="studio-list-row px-3 py-2 text-xs leading-relaxed text-app-text">
        {t('promptWizard.settings.ollama.private')}
      </p>
      {ready && (
        <label className="block space-y-2">
          <span className="font-semibold text-app-text">
            {t('promptWizard.settings.ollama.modelLabel')}
          </span>
          <select
            aria-label={t('promptWizard.settings.ollama.modelLabel')}
            value={model ?? ''}
            disabled={disabled}
            onChange={(event) => updateGlobalSettings({ ollamaModel: event.target.value })}
            className="studio-field w-full"
          >
            <option value="" disabled>
              {t('promptWizard.settings.ollama.choose')}
            </option>
            {capability?.models?.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          {saved && !model && <span>{t('promptWizard.settings.ollama.modelGone')}</span>}
        </label>
      )}
      {capability?.availability === 'not-detected' && (
        <p className="leading-relaxed">{t('promptWizard.settings.ollama.install')}</p>
      )}
      {capability?.availability === 'detected' && capability.protocol === 'error' && (
        <p className="leading-relaxed">{t('promptWizard.settings.ollama.start')}</p>
      )}
      {capability?.protocol === 'v1' && !ready && (
        <p className="leading-relaxed">
          {t('promptWizard.settings.ollama.noModel', {
            models: OLLAMA_SUGGESTED_VISION_MODELS.map((name) => `ollama pull ${name}`).join(', '),
          })}
        </p>
      )}
    </div>
  );
}

export function AnalysisClientSelector({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: AnalysisProviderId) => void;
  disabled?: boolean;
}) {
  useT();
  const capabilities = useProviderCapabilities();
  const choices = analysisClientChoices(value, capabilities);
  const selected = parseAnalysisProviderId(value);
  const capability = capabilities.find((item) => item.id === selected);
  useEffect(() => {
    if (!hasVisualConnection()) return;
    void loadProviderCapabilities(() => inspectVisualClients());
  }, []);
  return (
    <div className="min-w-0 space-y-3 text-xs text-app-muted">
      <label className="block space-y-2">
        <span className="font-semibold text-app-text">
          {t('promptWizard.settings.agent.label')}
        </span>
        <select
          aria-label={t('promptWizard.settings.agent.label')}
          value={selected ?? ''}
          disabled={disabled}
          onChange={(event) => {
            const next = parseAnalysisProviderId(event.target.value);
            if (next) onChange(next);
          }}
          className="studio-field w-full"
        >
          {selected === undefined && (
            <option value="">{t('promptWizard.settings.agent.unknown')}</option>
          )}
          {choices.map((client) => (
            <option key={client.id} value={client.id}>
              {clientLabel(
                client.id,
                capabilities.find((item) => item.id === client.id)?.label ??
                  ANALYSIS_PROVIDER_REGISTRY.find((item) => item.id === client.id)?.label ??
                  client.id,
              )}
            </option>
          ))}
        </select>
        <span className="block text-xs leading-relaxed text-app-muted">
          {selected === 'manual'
            ? t('promptWizard.analysis.manual.status')
            : capability
              ? providerStatusLabel(capability, t)
              : t('promptWizard.settings.agent.unchecked')}
        </span>
      </label>
      {selected === 'claude-code' && capability?.authentication === 'required' && (
        <p className="text-xs leading-relaxed">{t('promptWizard.settings.agent.claudeLogin')}</p>
      )}
      {selected === 'ollama' && <OllamaModelPicker capability={capability} disabled={disabled} />}
    </div>
  );
}

/** The agent section of Prompt Wizard's settings: pick, check and read each agent's state. */
export function AnalysisClientsSettings({
  settings,
  onUpdate,
}: {
  settings: GlobalSettings;
  onUpdate: (settings: GlobalSettings) => void;
}) {
  useT();
  const capabilities = useProviderCapabilities();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const inspect = async () => {
    setBusy(true);
    setMessage('');
    try {
      if (!hasVisualConnection()) throw new Error(t('promptWizard.settings.agent.needsConnection'));
      replaceProviderCapabilities(await inspectVisualClients());
      setMessage(t('promptWizard.settings.agent.checked'));
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : t('promptWizard.settings.agent.checkFailed'),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="settings-group space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3>{t('promptWizard.settings.agent.heading')}</h3>
        <Button
          variant="secondary"
          onClick={() => void inspect()}
          isLoading={busy}
          loadingText={t('promptWizard.settings.agent.checking')}
        >
          {t('promptWizard.settings.agent.check')}
        </Button>
      </div>
      <AnalysisClientSelector
        value={selectedAnalysisProviderId(settings.analysisProviderId)}
        onChange={(value) => onUpdate({ ...settings, analysisProviderId: value })}
      />
      <p className="text-sm leading-relaxed text-app-muted">
        {t('promptWizard.settings.agent.privacy')}
      </p>
      <div className="divide-y divide-white/10">
        {capabilities.map((provider) => (
          <div
            key={provider.id}
            className="flex flex-wrap items-start justify-between gap-2 py-3 text-xs"
          >
            <span className="font-semibold text-app-text">
              {clientLabel(provider.id, provider.label)}
            </span>
            <span className="text-app-muted">{clientStatus(provider)}</span>
          </div>
        ))}
      </div>
      {message && (
        <p role="status" className="text-sm leading-relaxed text-app-text">
          {message}
        </p>
      )}
      <p className="text-xs leading-relaxed text-app-muted">
        {t('promptWizard.settings.agent.otherAgents')}
      </p>
    </div>
  );
}
