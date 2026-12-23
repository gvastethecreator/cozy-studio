import type { Dispatch, SetStateAction } from 'react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { IconCheck as Check, IconCopy as Copy } from '@tabler/icons-react';
import { useT } from '../../lib/i18n';
import type { StudioSettingsFormState } from '../../lib/studioSettingsForm';
import { SettingsGroup, SettingsRow } from './SettingsLayout';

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

export function SettingsAgentsPanel({
  formState,
  setFormState,
  disabled,
}: {
  formState: StudioSettingsFormState;
  setFormState: Dispatch<SetStateAction<StudioSettingsFormState>>;
  disabled: boolean;
}) {
  const { t } = useT();
  return (
    <div className="settings-form-stack">
      <fieldset disabled={disabled} className="min-w-0">
        <legend className="sr-only">{t('settings.agents.heading')}</legend>
        <SettingsGroup id="agents.access">
          <SettingsRow id="agentAccess">
            <Select<string>
              modal={false}
              value={formState.mcpAccess}
              onValueChange={(value: string | null) =>
                setFormState((current) => ({
                  ...current,
                  mcpAccess: (value ?? '') as StudioSettingsFormState['mcpAccess'],
                }))
              }
              items={MCP_ACCESS_LEVELS.map((level) => ({
                value: level,
                label: t(`settings.agents.access.${level}`),
              }))}
            >
              <SelectTrigger aria-label={t('settings.agents.access')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MCP_ACCESS_LEVELS.map((level) => (
                  <SelectItem key={level} value={level}>
                    {t(`settings.agents.access.${level}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingsRow>
          <SettingsRow id="importFolders" layout="stack">
            <Textarea
              aria-label={t('settings.agents.importFolders')}
              placeholder={t('settings.agents.importFoldersPlaceholder')}
              rows={3}
              value={formState.mcpAllowedImportRoots}
              onChange={(event) =>
                setFormState((current) => ({
                  ...current,
                  mcpAllowedImportRoots: event.target.value,
                }))
              }
            />
          </SettingsRow>
        </SettingsGroup>
      </fieldset>
      <SettingsGroup id="agents.prompts">
        <SettingsRow id="agentDiagnostics" layout="stack">
          <DiagnosticPrompts />
        </SettingsRow>
      </SettingsGroup>
    </div>
  );
}
