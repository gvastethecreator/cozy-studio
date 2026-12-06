import React, { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import type { GlobalSettings } from '../types';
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
import { Button } from './ui/Button';

/** Plan 6.4: the model manager's screen is its own chunk; it loads only with this section. */
const LocalModelsPanel = lazy(() => import('./LocalModelsPanel'));

/** Manual exchange is no installed client, so its name and line come from Cozy's i18n. */
const clientLabel = (id: string, fallback: string) =>
  id === 'manual' ? t('promptWizard.analysis.manual.option') : fallback;
const clientStatus = (capability: VisualProviderCapability) =>
  capability.id === 'manual'
    ? t('promptWizard.analysis.manual.status')
    : providerStatusLabel(capability, t);

/**
 * What to do about a state, in one sentence, and whether checking again can help.
 * Ready agents, manual exchange and Ollama (its own picker explains) get none.
 */
function clientAction(
  capability: VisualProviderCapability,
): { text: string; retry: boolean } | null {
  const agent = capability.label;
  if (capability.id === 'manual' || capability.id === 'ollama') return null;
  if (providerReadyForAnalysis(capability.id, [capability])) return null;
  if (capability.id === 'claude-code' && capability.authentication === 'required')
    return { text: t('promptWizard.settings.agent.claudeLogin'), retry: true };
  // The same order as `providerStatusLabel`, so the action matches the state line.
  if (
    (capability.transport === 'acp' || isCustomAcpId(capability.id)) &&
    capability.protocol === 'error'
  )
    return { text: t('promptWizard.settings.action.acpRestart', { agent }), retry: true };
  if (capability.availability === 'not-checked')
    return { text: t('promptWizard.settings.action.check'), retry: false };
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
    <div className="space-y-3 text-xs text-app-muted">
      <h4 className="text-sm font-semibold text-app-text">
        {t('promptWizard.settings.claude.heading')}
      </h4>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-2">
          <span className="font-semibold text-app-text">
            {t('promptWizard.settings.claude.model')}
          </span>
          <select
            aria-label={t('promptWizard.settings.claude.model')}
            value={model ?? ''}
            onChange={(event) => {
              const next = event.target.value;
              updateGlobalSettings({ claudeModel: isClaudeCodeModel(next) ? next : null });
            }}
            className="studio-field w-full"
          >
            <option value="">{t('promptWizard.settings.claude.accountDefault')}</option>
            {CLAUDE_CODE_MODELS.map((name) => (
              <option key={name} value={name}>
                {name.charAt(0).toUpperCase() + name.slice(1)}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-2">
          <span className="font-semibold text-app-text">
            {t('promptWizard.settings.claude.effort')}
          </span>
          <select
            aria-label={t('promptWizard.settings.claude.effort')}
            value={effort ?? ''}
            onChange={(event) => {
              const next = event.target.value;
              updateGlobalSettings({ claudeEffort: isClaudeCodeEffort(next) ? next : null });
            }}
            className="studio-field w-full"
          >
            <option value="">{t('promptWizard.settings.claude.accountDefault')}</option>
            {CLAUDE_CODE_EFFORTS.map((level) => (
              <option key={level} value={level}>
                {t(`promptWizard.settings.claude.effort.${level}`)}
              </option>
            ))}
          </select>
        </label>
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
      <label className="block space-y-2">
        <span className="font-semibold text-app-text">{heading}</span>
        <select
          aria-label={heading}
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
          {choices.map((client) => {
            const name = clientLabel(
              client.id,
              capabilities.find((item) => item.id === client.id)?.label ??
                ANALYSIS_PROVIDER_REGISTRY.find((item) => item.id === client.id)?.label ??
                client.id,
            );
            // Mark the agents that can analyse now. Manual exchange always can.
            const ready =
              client.id === 'manual' || providerReadyForAnalysis(client.id, capabilities);
            return (
              <option key={client.id} value={client.id}>
                {ready ? t('promptWizard.settings.agent.ready', { agent: name }) : name}
              </option>
            );
          })}
        </select>
        <span className="block text-xs leading-relaxed text-app-muted">
          {selected === 'manual'
            ? t('promptWizard.analysis.manual.status')
            : capability
              ? providerStatusLabel(capability, t)
              : t('promptWizard.settings.agent.unchecked')}
        </span>
      </label>
      {/* The sign-in hint shows once: under Analyze in a session, in the agent list in Settings. */}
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
        label={t('promptWizard.settings.agent.defaultLabel')}
        value={selectedAnalysisProviderId(settings.analysisProviderId)}
        onChange={(value) => onUpdate({ ...settings, analysisProviderId: value })}
      />
      <p className="text-xs leading-relaxed text-app-muted">
        {t('promptWizard.settings.agent.defaultHint')}
      </p>
      <ClaudeCodeOptions />
      <p className="text-sm leading-relaxed text-app-muted">
        {t('promptWizard.settings.agent.privacy')}
      </p>
      <div className="divide-y divide-white/10">
        {capabilities.map((provider) => {
          const action = clientAction(provider);
          return (
            <div key={provider.id} className="space-y-1 py-3 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="font-semibold text-app-text">
                  {clientLabel(provider.id, provider.label)}
                </span>
                <span className="text-app-muted">{clientStatus(provider)}</span>
              </div>
              {action && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="leading-relaxed text-app-text">{action.text}</p>
                  {action.retry && (
                    <button
                      type="button"
                      className="studio-ghost-control px-2"
                      disabled={busy}
                      onClick={() => void inspect()}
                    >
                      {t('promptWizard.settings.action.retry')}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {message && (
        <p role="status" className="text-sm leading-relaxed text-app-text">
          {message}
        </p>
      )}
      <p className="text-xs leading-relaxed text-app-muted">
        {t('promptWizard.settings.agent.otherAgents')}
      </p>
      <Suspense fallback={null}>
        <LocalModelsPanel />
      </Suspense>
    </div>
  );
}
