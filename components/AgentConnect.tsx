import { useEffect, useState } from 'react';
import {
  IconCheck as Check,
  IconCopy as Copy,
  IconPlug as AnyAgent,
  IconRobot as Robot,
} from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { useT } from '../lib/i18n';
import {
  AGENT_CLIENT_IDS,
  type AgentClientId,
  type AgentConnectResponse,
} from '../packages/shared/src/systemContracts';
import { getAgentConnect } from '../services/studio-api/system';
import { CozyLoader } from './CozyMascot';
import { SettingsInfo, SettingsProblem } from './settings/SettingsLayout';

/** The name of each agent and its mark in assets/providers. */
const CLIENTS: Record<Exclude<AgentClientId, 'other'>, { name: string; mark: string }> = {
  claude: { name: 'Claude Code', mark: 'claude-code' },
  codex: { name: 'Codex', mark: 'codex' },
  grok: { name: 'Grok Build', mark: 'grok' },
  antigravity: { name: 'Antigravity', mark: 'antigravity' },
  cursor: { name: 'Cursor', mark: 'cursor' },
  copilot: { name: 'GitHub Copilot', mark: 'copilot' },
  opencode: { name: 'OpenCode', mark: 'opencode' },
  'claude-desktop': { name: 'Claude Desktop', mark: 'claude' },
};

/** The agent behind the name a client gives itself over MCP, such as "claude-code". */
export function connectedAgent(client: string): { name: string; id: AgentClientId } {
  const id: AgentClientId = /claude[- ]?code/i.test(client)
    ? 'claude'
    : /claude/i.test(client)
      ? 'claude-desktop'
      : /copilot|visual studio code|vscode/i.test(client) && !/cursor/i.test(client)
        ? 'copilot'
        : ((['codex', 'grok', 'antigravity', 'cursor', 'opencode'] as const).find((known) =>
            client.toLowerCase().includes(known),
          ) ?? 'other');
  return { id, name: id === 'other' ? client : CLIENTS[id].name };
}

export function AgentGlyph({ client, size }: { client: AgentClientId | null; size: number }) {
  if (!client) return <Robot aria-hidden="true" width={size} height={size} />;
  if (client === 'other') return <AnyAgent aria-hidden="true" width={size} height={size} />;
  return (
    <span
      aria-hidden="true"
      className={`provider-mark provider-mark-${CLIENTS[client].mark}`}
      style={{ width: size, height: size }}
    />
  );
}

/** Choose an agent and copy what connects it to this Studio: a command or a settings file entry. */
export function AgentConnect() {
  const { t } = useT();
  const [connect, setConnect] = useState<AgentConnectResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [client, setClient] = useState<AgentClientId>('claude');
  const [copyState, setCopyState] = useState<'copied' | 'failed' | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    getAgentConnect(controller.signal)
      .then(setConnect)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);

  if (failed)
    return (
      <SettingsProblem
        onRetry={() => {
          setFailed(false);
          setAttempt((value) => value + 1);
        }}
      >
        {t('onboarding.agents.connectFailed')}
      </SettingsProblem>
    );
  if (!connect)
    return (
      <p className="agent-connect-loading" role="status">
        <CozyLoader aria-hidden="true" className="size-4" /> {t('onboarding.agents.loading')}
      </p>
    );

  const snippet = connect.snippets[client];
  const file = connect.files[client];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };
  return (
    <div className="agent-connect">
      <div
        className="settings-segmented"
        role="group"
        aria-label={t('settings.agents.chooseClient')}
      >
        {AGENT_CLIENT_IDS.map((id) => (
          <Button
            key={id}
            variant="ghost"
            type="button"
            aria-pressed={client === id}
            className="studio-segment"
            onClick={() => {
              setClient(id);
              setCopyState(null);
            }}
          >
            <AgentGlyph client={id} size={16} />
            {id === 'other' ? t('settings.agents.otherClient') : CLIENTS[id].name}
          </Button>
        ))}
      </div>
      <div className="agent-connect-how">
        <span>
          {file === undefined
            ? t('settings.agents.pasteCommand')
            : file
              ? t('settings.agents.addToFile', { file })
              : t('settings.agents.addToOther')}
        </span>
        {file === undefined ? null : (
          <SettingsInfo
            text={t('settings.agents.mergeTip')}
            label={t('settings.agents.addTopic')}
          />
        )}
      </div>
      <div className="agent-connect-code">
        <pre>{snippet}</pre>
        <Button type="button" variant="ghost" size="sm" onClick={() => void copy()}>
          {copyState === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          <span role="status">
            {t(copyState === 'copied' ? 'onboarding.agents.copied' : 'onboarding.agents.copy')}
          </span>
        </Button>
      </div>
      {copyState === 'failed' ? (
        <SettingsProblem>{t('onboarding.agents.copyFailed')}</SettingsProblem>
      ) : null}
    </div>
  );
}
