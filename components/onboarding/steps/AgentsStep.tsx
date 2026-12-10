import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import type { StudioOnboardingController } from '../../../hooks/useStudioOnboarding';
import { useT } from '../../../lib/i18n';
import {
  AGENT_CLIENT_IDS,
  type AgentClientId,
  type AgentConnectResponse,
} from '../../../packages/shared/src/systemContracts';
import { getAgentConnect } from '../../../services/studio-api/system';
import { Note, Pill, StepFrame } from '../ui';

const CLIENT_NAMES: Record<AgentClientId, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  antigravity: 'Antigravity',
};

function ConnectAgent() {
  const { t } = useT();
  const [connect, setConnect] = useState<AgentConnectResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [client, setClient] = useState<AgentClientId>('claude');
  const [copied, setCopied] = useState<AgentClientId | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    getAgentConnect(controller.signal)
      .then(setConnect)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);

  const snippet = connect?.snippets[client] ?? '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(client);
    } catch {
      setCopied(null);
    }
  };

  return (
    <section aria-labelledby="ob-connect">
      <h3 id="ob-connect" className="ob-section">
        {t('onboarding.agents.connect')}
      </h3>
      {failed ? (
        <Note tone="warn">{t('onboarding.agents.connectFailed')}</Note>
      ) : (
        <div className="ob-card">
          <div className="ob-segments" role="group" aria-labelledby="ob-connect">
            {AGENT_CLIENT_IDS.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={client === id}
                onClick={() => setClient(id)}
              >
                {CLIENT_NAMES[id]}
              </button>
            ))}
          </div>
          <pre className="ob-snippet">{snippet}</pre>
          <div className="ob-row ob-wrap">
            <p className="ob-sub ob-grow">{t('onboarding.agents.connectH')}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!snippet}
              onClick={() => void copy()}
            >
              {copied === client ? t('onboarding.agents.copied') : t('onboarding.agents.copy')}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

export function AgentsStep({ controller }: { controller: StudioOnboardingController }) {
  const { t } = useT();
  const access = controller.settings?.mcpAccess ?? 'read';
  const isDone = controller.model.steps.agents.state === 'done';
  const options = [
    { id: 'read', label: t('onboarding.agents.read'), hint: t('onboarding.agents.readH') },
    { id: 'organize', label: t('onboarding.agents.org'), hint: t('onboarding.agents.orgH') },
    { id: 'write', label: t('onboarding.agents.full'), hint: t('onboarding.agents.fullH') },
  ] as const;

  return (
    <StepFrame
      controller={controller}
      title={t('onboarding.agents.title')}
      lede={t('onboarding.agents.lede')}
      canSkip={!isDone}
      primary={{ label: t('onboarding.finish'), onClick: () => controller.advance('done') }}
    >
      <fieldset className="ob-radios">
        <legend className="sr-only">{t('onboarding.agents.title')}</legend>
        {options.map((option) => (
          <label key={option.id} className="ob-radio">
            <input
              type="radio"
              name="ob-agent-access"
              checked={access === option.id}
              onChange={() => void controller.saveSettings({ mcpAccess: option.id })}
            />
            <span>
              <span className="ob-title">
                {option.label}{' '}
                {option.id === 'read' ? (
                  <Pill tone="info">{t('onboarding.agents.rec')}</Pill>
                ) : null}
              </span>
              <span className="ob-sub">{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {access === 'write' ? <Note tone="warn">{t('onboarding.agents.fullWarn')}</Note> : null}
      {access === 'off' ? (
        <Note role="status">{t('onboarding.agents.off')}</Note>
      ) : (
        <Button
          type="button"
          variant="link"
          size="sm"
          onClick={() => void controller.saveSettings({ mcpAccess: 'off' })}
        >
          {t('onboarding.agents.offLink')}
        </Button>
      )}
      <ConnectAgent />
    </StepFrame>
  );
}
