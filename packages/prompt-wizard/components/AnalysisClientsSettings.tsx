import React, { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { IconCheck, IconCopy, IconRefresh } from '@tabler/icons-react';
import type { GlobalSettings } from '../types';
import { AnalysisAgentMark } from './AnalysisAgentMark';
import type { AnalysisProviderId } from '../domain/analysis/contracts';
import {
  ANALYSIS_PROVIDER_REGISTRY,
  analysisClientChoices,
  CLAUDE_ANALYSIS_DEFAULT_MODEL,
  CLAUDE_CHAT_DEFAULT_EFFORT,
  CLAUDE_CHAT_DEFAULT_MODEL,
  CLAUDE_CHAT_FAST_MODEL,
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
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { RadioGroup, RadioGroupItem } from '../../../components/ui/radio-group';
import { SettingsInfo } from '../../../components/settings/SettingsLayout';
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

type ClientActionInfo = { text: string; retry: boolean; unchecked?: boolean };

/**
 * What to do about an unready state, and whether re-probing can verify a fix.
 */
function clientAction(capability: VisualProviderCapability): ClientActionInfo | null {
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
        text: t('promptWizard.settings.action.localMissing'),
        retry: true,
      };
  }
  if (
    (capability.transport === 'acp' || isCustomAcpId(capability.id)) &&
    capability.protocol === 'error'
  )
    return { text: t('promptWizard.settings.action.acpRestart', { agent }), retry: true };
  if (capability.availability === 'not-checked')
    return { text: t('promptWizard.settings.action.check'), retry: true, unchecked: true };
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

/**
 * A prompt for another agent that installs and sets up a local analysis client. Agent prompts stay
 * English. Only local processes get one; sign-ins and Cozy's own Codex stay with the user.
 */
function clientSetupPrompt(capability: VisualProviderCapability): string | null {
  if (capability.id === 'ollama')
    return [
      'Set up Ollama on this computer for local image analysis.',
      '1. Install Ollama from https://ollama.com if it is missing, and start it so it listens only on 127.0.0.1:11434.',
      `2. Pull one vision model, the first that fits this GPU: ${OLLAMA_SUGGESTED_VISION_MODELS.join(', ')}.`,
      '3. Do not expose Ollama beyond loopback and do not change other tools.',
      '4. Run `ollama list` and report the installed vision model.',
    ].join('\n');
  if (capability.id === 'opencode')
    return [
      'Set up the OpenCode CLI on this computer for image analysis.',
      '1. Install OpenCode from https://opencode.ai if it is missing, so the `opencode` command is on PATH.',
      '2. Configure a model that accepts image input. Sign-ins and API keys stay with the user: ask for them, never print them.',
      '3. Confirm that `opencode --version` and `opencode acp --pure` start without errors.',
      '4. Report the version and the model you configured.',
    ].join('\n');
  if (capability.transport === 'acp' || isCustomAcpId(capability.id))
    return [
      `Set up the ${capability.label} client on this computer for image analysis.`,
      '1. Install or update it to a version that speaks the Agent Client Protocol (ACP) with image input.',
      '2. Sign-ins and API keys stay with the user: ask for them, never print them.',
      '3. Confirm that its ACP command starts from the command line without errors.',
      '4. Report the command and the version.',
    ].join('\n');
  return null;
}

function ClaudeModelEffortRow({
  use,
  hint,
  modelLabel,
  effortLabel,
  model,
  effort,
  onModel,
  onEffort,
  fastModel,
}: {
  /** What the pair is used for, e.g. images or chat. */
  use: string;
  hint: string;
  modelLabel: string;
  effortLabel: string;
  model: string;
  effort: string;
  onModel: (next: string) => void;
  onEffort: (next: string) => void;
  /** A model to mark as the faster choice in the list. */
  fastModel?: string;
}) {
  return (
    <div className="grid min-w-0 grid-cols-1 items-center gap-(--space-2) sm:grid-cols-[minmax(6rem,auto)_minmax(0,1fr)_minmax(0,1fr)]">
      <span className="flex items-center gap-1 font-medium text-[color:var(--wb-ink)]">
        {use}
        <SettingsInfo label={use} text={hint} />
      </span>
      <Select
        aria-label={modelLabel}
        className="min-w-0"
        value={model}
        onValueChange={onModel}
        options={[
          { label: t('promptWizard.settings.claude.accountDefault'), value: '' },
          ...CLAUDE_CODE_MODELS.map((name) => {
            const label = name.charAt(0).toUpperCase() + name.slice(1);
            return {
              label:
                name === fastModel
                  ? t('promptWizard.settings.claude.fasterModel', { model: label })
                  : label,
              value: name,
            };
          }),
        ]}
      />
      <Select
        aria-label={effortLabel}
        className="min-w-0"
        value={effort}
        onValueChange={onEffort}
        options={[
          { label: t('promptWizard.settings.claude.defaultEffort'), value: '' },
          ...CLAUDE_CODE_EFFORTS.map((level) => ({
            label: t(`promptWizard.settings.claude.effort.${level}`),
            value: level,
          })),
        ]}
      />
    </div>
  );
}

/**
 * Claude Code's `--model` and `--effort`. Empty means the account's own default. Unset, the
 * analysis row is Sonnet for every turn with an image, and the chat row, for turns without one, is
 * Sonnet at the account's effort.
 */
function ClaudeCodeOptions() {
  const model = useSettingsStore((state) => state.globalSettings.claudeModel);
  const effort = useSettingsStore((state) => state.globalSettings.claudeEffort);
  const chatModel = useSettingsStore((state) => state.globalSettings.claudeChatModel);
  const chatEffort = useSettingsStore((state) => state.globalSettings.claudeChatEffort);
  const updateGlobalSettings = useSettingsStore((state) => state.updateGlobalSettings);
  return (
    <div className="min-w-0 space-y-(--space-2) text-xs text-[color:var(--wb-muted)]">
      <ClaudeModelEffortRow
        use={t('promptWizard.settings.claude.images')}
        hint={t('promptWizard.settings.claude.hint')}
        modelLabel={t('promptWizard.settings.claude.model')}
        effortLabel={t('promptWizard.settings.claude.effort')}
        model={model === undefined ? CLAUDE_ANALYSIS_DEFAULT_MODEL : (model ?? '')}
        effort={effort ?? ''}
        onModel={(next) =>
          updateGlobalSettings({ claudeModel: isClaudeCodeModel(next) ? next : null })
        }
        onEffort={(next) =>
          updateGlobalSettings({ claudeEffort: isClaudeCodeEffort(next) ? next : null })
        }
      />
      <ClaudeModelEffortRow
        use={t('promptWizard.settings.claude.chat')}
        hint={t('promptWizard.settings.claude.chatHint')}
        modelLabel={t('promptWizard.settings.claude.chatModel')}
        effortLabel={t('promptWizard.settings.claude.chatEffort')}
        model={chatModel === undefined ? CLAUDE_CHAT_DEFAULT_MODEL : (chatModel ?? '')}
        effort={(chatEffort === undefined ? CLAUDE_CHAT_DEFAULT_EFFORT : chatEffort) ?? ''}
        fastModel={CLAUDE_CHAT_FAST_MODEL}
        onModel={(next) =>
          updateGlobalSettings({ claudeChatModel: isClaudeCodeModel(next) ? next : null })
        }
        onEffort={(next) =>
          updateGlobalSettings({ claudeChatEffort: isClaudeCodeEffort(next) ? next : null })
        }
      />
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
  compact,
}: {
  capability?: VisualProviderCapability;
  disabled?: boolean;
  compact?: boolean;
}) {
  const saved = useSettingsStore((state) => state.globalSettings.ollamaModel);
  const updateGlobalSettings = useSettingsStore((state) => state.updateGlobalSettings);
  const ready = capability ? providerReadyForAnalysis('ollama', [capability]) : false;
  const model = ollamaModelFor(saved, capability);
  const picker = (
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
  );
  const gone = saved && !model && (
    <span className="block text-[color:var(--wb-warning)]">
      {t('promptWizard.settings.ollama.modelGone')}
    </span>
  );
  if (compact)
    return (
      <div className="min-w-0 space-y-1 text-xs">
        <div className="grid min-w-0 items-center gap-(--space-2) sm:grid-cols-[minmax(6rem,auto)_minmax(0,1fr)]">
          <span className="flex items-center gap-1 font-medium text-[color:var(--wb-ink)]">
            {t('promptWizard.settings.ollama.modelLabel')}
            <SettingsInfo
              label={t('promptWizard.settings.ollama.modelLabel')}
              text={t('promptWizard.settings.ollama.private')}
            />
          </span>
          {ready && picker}
        </div>
        {ready && gone}
      </div>
    );
  return (
    <div className="min-w-0 space-y-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] p-(--space-3) text-xs">
      <p className="leading-relaxed text-[color:var(--wb-muted)]">
        {t('promptWizard.settings.ollama.private')}
      </p>
      {ready && (
        <div className="block min-w-0 space-y-1.5">
          <span className="font-semibold text-[color:var(--wb-ink)]">
            {t('promptWizard.settings.ollama.modelLabel')}
          </span>
          {picker}
          {gone}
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
    <div className="min-w-0 space-y-(--space-3) text-xs text-app-muted">
      <div className="block space-y-(--space-2)">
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

/** What the client can do, as one tooltip line. */
function capabilitySummary(capability: VisualProviderCapability): string {
  const parts: string[] = [];
  if (capability.image === 'supported') parts.push(t('promptWizard.settings.cap.vision'));
  else if (capability.image === 'unsupported') parts.push(t('promptWizard.settings.cap.noVision'));
  else parts.push(t('promptWizard.settings.cap.visionUnchecked'));

  if (capability.structuredReport === 'supported' || capability.automaticAnalysis)
    parts.push(t('promptWizard.settings.cap.report'));
  else if (capability.manualTransfer) parts.push(t('promptWizard.settings.cap.manualImport'));

  if (capability.id === 'claude-code') {
    parts.push(
      capability.authentication === 'succeeded'
        ? t('promptWizard.settings.cap.subscriptionActive')
        : capability.authentication === 'required'
          ? t('promptWizard.settings.cap.subscriptionSignIn')
          : t('promptWizard.settings.cap.authUnverified'),
    );
  } else if (capability.id === 'ollama' || capability.id === 'local-model') {
    parts.push(t('promptWizard.settings.cap.localOnly'));
  } else if (capability.id === 'manual') {
    parts.push(t('promptWizard.settings.cap.noAuth'));
  } else if (capability.transport === 'acp' || isCustomAcpId(capability.id)) {
    parts.push(
      capability.protocol === 'error'
        ? t('promptWizard.settings.cap.acpError')
        : t('promptWizard.settings.cap.acpToolsDenied'),
    );
  } else if (capability.id === 'codex') {
    parts.push(
      capability.availability === 'detected'
        ? t('promptWizard.settings.cap.cozyCliReady')
        : t('promptWizard.settings.cap.cozyCliCheck'),
    );
  }
  return parts.join(' · ');
}

function ClientAction({
  action,
  busy,
  onRetry,
}: {
  action: ClientActionInfo;
  busy: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-(--space-2) text-xs">
      <p className="min-w-0 flex-1 leading-relaxed text-[color:var(--wb-ink)]">{action.text}</p>
      {action.retry && (
        <Button type="button" variant="secondary" size="xs" disabled={busy} onClick={onRetry}>
          <IconRefresh className="size-3" aria-hidden="true" />
          {action.unchecked
            ? t('promptWizard.settings.action.checkNow')
            : t('promptWizard.settings.action.retry')}
        </Button>
      )}
    </div>
  );
}

function CopySetupPromptButton({ prompt }: { prompt: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      data-tooltip={t('promptWizard.settings.agent.copySetupHint')}
      onClick={() => {
        void navigator.clipboard
          ?.writeText(prompt)
          .then(() => setCopied(true))
          .catch(() => undefined);
      }}
    >
      {copied ? (
        <IconCheck className="size-3" aria-hidden="true" />
      ) : (
        <IconCopy className="size-3" aria-hidden="true" />
      )}
      {copied
        ? t('promptWizard.settings.agent.copied')
        : t('promptWizard.settings.agent.copySetup')}
    </Button>
  );
}

/** Analysis agent choice for Prompt Wizard settings, plus Built-in Local Model Setup. */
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
  // The chosen agent always stays in the list, even when it stopped working.
  const usable = displayClients.filter(
    (item) => item.id === selectedId || clientReadinessTone(item) !== 'unavailable',
  );
  const unavailable = displayClients.filter(
    (item) => item.id !== selectedId && clientReadinessTone(item) === 'unavailable',
  );

  return (
    <div className="min-w-0 space-y-(--space-6)">
      <section
        className="settings-group min-w-0 grid-cols-1"
        aria-labelledby="wizard-clients-heading"
      >
        <header className="settings-group-header">
          <h3 id="wizard-clients-heading">{t('promptWizard.settings.agent.heading')}</h3>
        </header>

        <div className="settings-group-body min-w-0 grid-cols-1">
          <div className="min-w-0 space-y-(--space-3)">
            <RadioGroup
              aria-label={t('promptWizard.settings.agent.defaultLabel')}
              value={selectedId}
              onValueChange={(nextValue) => {
                const next = parseAnalysisProviderId(nextValue);
                if (next) onUpdate({ ...settings, analysisProviderId: next });
              }}
              className="grid min-w-0 grid-cols-1 gap-1.5"
            >
              {usable.map((provider) => (
                <AgentRow
                  key={provider.id}
                  provider={provider}
                  selected={provider.id === selectedId}
                  busy={busy}
                  onRetry={() => void runInspect()}
                />
              ))}
            </RadioGroup>

            {unavailable.length > 0 && (
              <details className="settings-disclosure min-w-0">
                <summary>
                  {t('promptWizard.settings.agent.notAvailable')} ({unavailable.length})
                </summary>
                <ul className="grid min-w-0 gap-1 pt-1">
                  {unavailable.map((provider) => (
                    <UnavailableAgentRow
                      key={provider.id}
                      provider={provider}
                      busy={busy}
                      onRetry={() => void runInspect()}
                    />
                  ))}
                </ul>
              </details>
            )}

            {message && (
              <p role="status" className="text-xs leading-relaxed text-[color:var(--wb-ink)]">
                {message}
              </p>
            )}

            <p className="flex items-center gap-1 text-xs text-[color:var(--wb-muted)]">
              {t('promptWizard.settings.agent.privacyShort')}
              <SettingsInfo
                label={t('promptWizard.settings.agent.heading')}
                text={`${t('promptWizard.settings.agent.privacy')} ${t('promptWizard.settings.agent.otherAgents')}`}
              />
            </p>
          </div>
        </div>
      </section>

      <Suspense fallback={null}>
        <LocalModelsSettings />
      </Suspense>
    </div>
  );
}

/** One line per agent; only the chosen one opens its options. */
function AgentRow({
  provider,
  selected,
  busy,
  onRetry,
}: {
  provider: VisualProviderCapability;
  selected: boolean;
  busy: boolean;
  onRetry: () => void;
}) {
  const tone: ClientReadinessTone = clientReadinessTone(provider);
  const title = clientLabel(provider.id, provider.label);
  const action = clientAction(provider);
  const detail = ANALYSIS_PROVIDER_REGISTRY.find((item) => item.id === provider.id)?.detail;
  const shortStatus =
    provider.id === 'manual' ? t('promptWizard.analysis.manual.short') : clientStatus(provider);
  const hasOptions =
    selected && (provider.id === 'claude-code' || provider.id === 'ollama' || !!action);
  return (
    <div
      className={`min-w-0 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] transition-colors ${
        selected ? 'bg-[var(--accent-tint)]' : 'bg-[var(--wb-panel)]'
      }`}
      data-provider={provider.id}
      data-selected={selected}
    >
      <div className="flex min-w-0 items-center gap-1 pr-(--space-3)">
        <label
          className="flex min-h-(--control-height-lg) min-w-0 flex-1 cursor-pointer items-center gap-(--space-3) py-1.5 pl-(--space-3) text-xs"
          data-tooltip={
            selected
              ? capabilitySummary(provider)
              : [action?.text, capabilitySummary(provider)].filter(Boolean).join(' · ')
          }
        >
          <RadioGroupItem
            value={provider.id}
            aria-label={t('promptWizard.settings.agent.useAsDefault', { agent: title })}
          />
          <AnalysisAgentMark id={provider.id} size="sm" />
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-(--space-3) gap-y-0.5">
            <span className="font-semibold text-[color:var(--wb-ink)]">{title}</span>
            {selected && <Badge>{t('promptWizard.settings.agent.defaultPill')}</Badge>}
            <span className="min-w-0 text-[color:var(--wb-muted)]">{shortStatus}</span>
          </span>
          <span
            aria-hidden="true"
            className={`size-2 shrink-0 rounded-full ${
              provider.availability === 'not-checked'
                ? 'bg-[color:var(--wb-muted)] opacity-50'
                : clientDotClass(tone)
            }`}
          />
        </label>
        {detail && (
          <SettingsInfo
            label={title}
            text={provider.id === 'manual' ? clientStatus(provider) : detail}
          />
        )}
      </div>
      {hasOptions && (
        <div className="min-w-0 space-y-(--space-2) border-t border-[color:var(--wb-line)] px-(--space-3) py-(--space-2)">
          {action && <ClientAction action={action} busy={busy} onRetry={onRetry} />}
          {provider.id === 'claude-code' && <ClaudeCodeOptions />}
          {provider.id === 'ollama' && <OllamaModelPicker capability={provider} compact />}
        </div>
      )}
    </div>
  );
}

/** An agent that cannot run: its state, the fix in a tooltip and one action. */
function UnavailableAgentRow({
  provider,
  busy,
  onRetry,
}: {
  provider: VisualProviderCapability;
  busy: boolean;
  onRetry: () => void;
}) {
  const title = clientLabel(provider.id, provider.label);
  const action = clientAction(provider);
  const setupPrompt = clientSetupPrompt(provider);
  return (
    <li
      className="flex min-w-0 flex-wrap items-center justify-end gap-x-(--space-3) gap-y-1 rounded-[var(--wb-radius)] border border-dashed border-[color:var(--wb-line)] px-(--space-3) py-1 text-xs"
      data-provider={provider.id}
    >
      <AnalysisAgentMark id={provider.id} size="sm" />
      <span className="flex min-w-0 flex-1 basis-36 flex-wrap items-center gap-x-(--space-3) gap-y-0.5">
        <span className="font-medium text-[color:var(--wb-ink)]">{title}</span>
        <span className="flex min-w-0 items-center gap-1 text-[color:var(--wb-muted)]">
          {clientStatus(provider)}
          {action && <SettingsInfo label={title} text={action.text} />}
        </span>
      </span>
      {setupPrompt ? (
        <CopySetupPromptButton prompt={setupPrompt} />
      ) : (
        (action?.retry ?? true) && (
          <Button type="button" variant="secondary" size="xs" disabled={busy} onClick={onRetry}>
            <IconRefresh className="size-3" aria-hidden="true" />
            {action?.unchecked
              ? t('promptWizard.settings.action.checkNow')
              : t('promptWizard.settings.action.retry')}
          </Button>
        )
      )}
    </li>
  );
}
