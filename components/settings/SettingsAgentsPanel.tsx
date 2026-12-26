import type { Dispatch, SetStateAction } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  IconBug as Diagnose,
  IconCheck as Check,
  IconCopy as Copy,
  IconX as Remove,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { addToastToStore } from '../../contexts/toastStore';
import { useMcpStatus } from '../../hooks/useMcpStatus';
import { formatDateTime, useT } from '../../lib/i18n';
import { resolveMcpStatusSummary } from '../../lib/statusBarProjection';
import type { StudioSettingsFormState } from '../../lib/studioSettingsForm';
import { AgentConnect, AgentGlyph, connectedAgent } from '../AgentConnect';
import { FolderPicker } from '../FolderPicker';
import { RowMark, RowState, UnfoldingRow, type RowTone } from './RowDetails';
import { SettingsGroup, SettingsListRow, SettingsRow } from './SettingsLayout';

const MCP_ACCESS_LEVELS = ['off', 'read', 'organize', 'write'] as const;

const DIAGNOSTIC_PROMPTS = [
  'missingImages',
  'duplicates',
  'brokenThumbnails',
  'slowLibrary',
  'dbSchema',
  'providerAuth',
] as const;

/** Read-only checks the user can hand to an agent that has Studio's tools. */
function DiagnosticPrompts() {
  const { t } = useT();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async (id: string, text: string) => {
    window.clearTimeout(timer.current);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(text);
      setFailed(false);
      setCopiedId(id);
      timer.current = window.setTimeout(() => setCopiedId(null), 2500);
    } catch {
      setFailed(true);
    }
  };
  return (
    <>
      <ul className="settings-agent-prompts">
        {DIAGNOSTIC_PROMPTS.map((id) => {
          const title = t(`settings.maintenance.prompt.${id}.title`);
          const text = t(`settings.maintenance.prompt.${id}.text`);
          const copied = copiedId === id;
          return (
            <li key={id} data-diagnostic-prompt={id}>
              <details className="settings-disclosure">
                <summary>
                  <span className="grid min-w-0">
                    <strong>{title}</strong>
                    <small>{t(`settings.maintenance.prompt.${id}.summary`)}</small>
                  </span>
                </summary>
                <pre className="settings-diagnostic-prompt-code">{text}</pre>
              </details>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                aria-label={`${t('settings.maintenance.promptsCopy')}: ${title}`}
                data-tooltip-off=""
                onClick={() => void copy(id, text)}
              >
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                <span>
                  {t(copied ? 'settings.maintenance.promptsCopied' : 'settings.agents.copy')}
                </span>
              </Button>
            </li>
          );
        })}
      </ul>
      {failed ? (
        <p role="alert" className="text-xs text-[color:var(--wb-danger)]">
          {t('settings.maintenance.promptsCopyFailed')}
        </p>
      ) : null}
    </>
  );
}

/** Which agent called last and how it went. The server counts from the moment Studio opened. */
function AgentStatus() {
  const { t } = useT();
  const status = useMcpStatus();
  const summary = resolveMcpStatusSummary(status);
  const agent = status?.client ? connectedAgent(status.client) : null;
  const called = status?.lastCallAt ? new Date(status.lastCallAt) : null;
  const today = called?.toDateString() === new Date().toDateString();
  const [name, detail, tone]: [string, string, RowTone | null] = !status
    ? [t('settings.agents.checking'), '', null]
    : status.access === 'off'
      ? [t('settings.agents.off'), t('settings.agents.offHint'), 'muted']
      : !called
        ? [t('settings.agents.none'), t('settings.agents.noneHint'), null]
        : [
            agent?.name ?? t('statusBar.mcp.title'),
            summary.problem ??
              t('settings.agents.lastCall', {
                time: formatDateTime(called, {
                  ...(today ? {} : { day: 'numeric', month: 'short' }),
                  hour: '2-digit',
                  minute: '2-digit',
                }),
                tool: status.lastTool ?? t('statusBar.mcp.callFallback'),
              }),
            summary.problem ? 'warning' : summary.tone === 'active' ? 'ready' : 'muted',
          ];
  return (
    <ul className="settings-list">
      <SettingsListRow
        mark={
          <RowMark>
            <AgentGlyph client={agent?.id ?? null} size={20} />
          </RowMark>
        }
        name={name}
        detail={
          <span role="status">{detail ? <RowState tone={tone}>{detail}</RowState> : null}</span>
        }
      />
    </ul>
  );
}

const sameFolder = (left: string, right: string) => {
  const plain = (value: string) => value.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
  return plain(left) === plain(right);
};

export function SettingsAgentsPanel({
  formState,
  savedFolders: folders,
  setFormState,
  disabled,
}: {
  formState: StudioSettingsFormState;
  savedFolders: string[];
  setFormState: Dispatch<SetStateAction<StudioSettingsFormState>>;
  disabled: boolean;
}) {
  const { t } = useT();
  const accessName = useId();
  const foldersRef = useRef<HTMLDivElement>(null);
  const saving = formState.mcpAllowedImportRoots !== folders.join('\n');
  const allowed = (path: string) => folders.some((folder) => sameFolder(folder, path));
  const setFolders = (next: string[]) =>
    setFormState((current) => ({ ...current, mcpAllowedImportRoots: next.join('\n') }));
  return (
    <div className="settings-form-stack">
      <SettingsGroup id="agents.connect">
        <SettingsRow id="agentConnect" layout="stack">
          <AgentStatus />
          <AgentConnect />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup id="agents.access">
        <SettingsRow id="agentAccess" layout="stack">
          <fieldset disabled={disabled} className="settings-agent-levels">
            <legend className="sr-only">{t('settings.agents.access')}</legend>
            {MCP_ACCESS_LEVELS.map((level) => (
              <label key={level}>
                <input
                  type="radio"
                  className="sr-only"
                  name={accessName}
                  value={level}
                  checked={formState.mcpAccess === level}
                  onChange={() => setFormState((current) => ({ ...current, mcpAccess: level }))}
                />
                <strong>{t(`settings.agents.access.${level}`)}</strong>
                <span>{t(`settings.agents.level.${level}`)}</span>
              </label>
            ))}
          </fieldset>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup
        id="agents.folders"
        action={
          <FolderPicker
            purpose="images"
            value=""
            disabled={disabled || saving}
            draftKey="cozy-studio-import-folder-draft"
            draftHint={(path) =>
              allowed(path)
                ? t('settings.agents.alreadyAllowed')
                : t('settings.agents.confirmFolder')
            }
            addLabel={t('settings.importSources.addFolder')}
            dialogTitle={t('settings.agents.folderTitle')}
            onPick={(path) => {
              if (allowed(path)) {
                addToastToStore(t('settings.agents.alreadyAllowed'), 'info');
                return;
              }
              setFolders([...folders, path]);
            }}
          />
        }
      >
        <SettingsRow id="importFolders" layout="stack">
          {saving ? (
            <p role="status" className="settings-empty-line">
              {t('settings.chrome.saving')}
            </p>
          ) : null}
          {folders.length > 0 ? (
            <div ref={foldersRef} tabIndex={-1} className="settings-folder-chips">
              {folders.map((folder) => (
                <span key={folder} className="settings-folder-chip">
                  <span>{folder}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={disabled || saving}
                    aria-label={t('settings.agents.removeFolder', { path: folder })}
                    data-tooltip={t('settings.agents.removeFolder', { path: folder })}
                    onClick={() => {
                      // The button goes away with the focus in it: the list takes it.
                      foldersRef.current?.focus();
                      setFolders(folders.filter((entry) => entry !== folder));
                    }}
                  >
                    <Remove aria-hidden="true" />
                  </Button>
                </span>
              ))}
            </div>
          ) : saving ? null : (
            <p className="settings-empty-line">{t('settings.agents.noFolders')}</p>
          )}
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup id="agents.prompts" hideHeading>
        <SettingsRow id="agentDiagnostics" layout="stack">
          <ul className="settings-list">
            <UnfoldingRow
              mark={
                <RowMark>
                  <Diagnose width={20} height={20} />
                </RowMark>
              }
              name={t('settings.row.agentDiagnostics')}
              state={t('settings.agents.promptsReady', { count: DIAGNOSTIC_PROMPTS.length })}
            >
              <DiagnosticPrompts />
            </UnfoldingRow>
          </ul>
        </SettingsRow>
      </SettingsGroup>
    </div>
  );
}
