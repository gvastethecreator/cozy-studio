import { useEffect, useState } from 'react';
import {
  IconDatabaseFilled as Database,
  IconRefresh as RefreshCw,
  IconSettingsFilled as Gear,
  IconTrashFilled as Trash,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useT } from '../../lib/i18n';
import { openStudioSettings } from '../../lib/studioSettingsDomains';
import type { WorkflowModuleId } from '../../packages/shared/src/workflowModules';
import { erasePromptWizardData, getPromptWizardData } from '../../services/studio-api/promptWizard';
import {
  getEditableStudioSettings,
  updateEditableStudioSettings,
} from '../../services/studio-api/settings';
import { promptWizardEraseError } from '../settings/promptWizardErase';
import { SettingsInfo } from '../settings/SettingsLayout';

// The built-in workflow modules (ADR 0011) inside Settings → Extensions: their saved switches and
// what a module with its own settings adds to its row.

/** The saved module switches. A change applies after Studio reloads. */
export function useWorkflowModules() {
  const [disabled, setDisabled] = useState<WorkflowModuleId[] | null>(null);
  const [needsReload, setNeedsReload] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getEditableStudioSettings()
      .then((settings) => setDisabled(settings.disabledWorkflowModules))
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : String(reason)),
      );
  }, []);

  return {
    isOn: (id: WorkflowModuleId) => !disabled?.includes(id),
    locked: !disabled || saving,
    needsReload,
    error,
    toggle: async (id: WorkflowModuleId, enabled: boolean) => {
      if (!disabled) return;
      setSaving(true);
      setError(null);
      try {
        const saved = await updateEditableStudioSettings({
          disabledWorkflowModules: enabled
            ? disabled.filter((item) => item !== id)
            : [...disabled, id],
        });
        setDisabled(saved.disabledWorkflowModules);
        setNeedsReload(true);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
      } finally {
        setSaving(false);
      }
    },
  };
}

export function ModulesReloadNotice() {
  const { t } = useT();
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-(--space-3) rounded-[var(--wb-radius)] bg-[color:color-mix(in_oklab,var(--wb-warning)_12%,transparent)] px-(--space-3) py-(--space-2)"
    >
      <span className="text-xs text-[color:var(--wb-ink)]">{t('settings.modules.reloadHint')}</span>
      <Button variant="secondary" size="xs" type="button" onClick={() => window.location.reload()}>
        <RefreshCw aria-hidden="true" />
        {t('settings.modules.reloadNow')}
      </Button>
    </div>
  );
}

/**
 * A turned-off Prompt Wizard keeps its library. Local presence and erase stay available here
 * with the same checked backup as the Wizard's own Settings.
 */
function PromptWizardDataFooter({ isEnabled }: { isEnabled: boolean }) {
  const { t } = useT();
  const [present, setPresent] = useState<boolean | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let cancelled = false;
    getPromptWizardData()
      .then((data) => {
        if (!cancelled) setPresent(data.present);
      })
      .catch(() => {
        if (!cancelled) setPresent(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const erase = async () => {
    setConfirm(false);
    setBusy(true);
    setMessage('');
    try {
      const result = await erasePromptWizardData();
      setMessage(
        result.backupPath
          ? t('promptWizard.settings.erase.done', { path: result.backupPath })
          : t('promptWizard.settings.erase.nothing'),
      );
      setPresent(false);
    } catch (reason) {
      setMessage(promptWizardEraseError(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-auto grid gap-(--space-2) border-t border-[color:var(--wb-line)] pt-(--space-3) text-xs">
      <div className="flex flex-wrap items-center justify-between gap-(--space-2)">
        <div className="flex min-w-0 items-center gap-1.5 text-[color:var(--wb-muted)]">
          <Database className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="font-medium text-[color:var(--wb-ink)]">
            {t('settings.packs.local')}
          </span>
          <span>
            {present === null
              ? t('extensions.runtime.job.checking')
              : present
                ? isEnabled
                  ? t('settings.packs.saved')
                  : t('settings.packs.retained')
                : t('extensions.trust.noTools')}
          </span>
          {present && !isEnabled ? (
            <SettingsInfo
              text={t('promptWizard.settings.erase.offBody')}
              label={t('promptWizard.settings.erase.button')}
            />
          ) : null}
        </div>
        {present && !confirm ? (
          <Button
            variant="secondary"
            size="xs"
            type="button"
            disabled={busy}
            onClick={() => {
              setMessage('');
              setConfirm(true);
            }}
            className="shrink-0 text-[color:var(--wb-danger)]!"
          >
            <Trash className="size-3.5" aria-hidden="true" />
            {busy ? t('promptWizard.settings.erase.busy') : t('promptWizard.settings.erase.button')}
          </Button>
        ) : null}
      </div>
      {present && confirm ? (
        <div
          role="group"
          aria-label={t('promptWizard.settings.erase.confirmTitle')}
          className="grid gap-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-(--space-3)"
        >
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-[color:var(--wb-ink)]">
              {t('promptWizard.settings.erase.confirmTitle')}
            </span>
            <SettingsInfo
              text={t('settings.packs.backup')}
              label={t('promptWizard.settings.erase.confirmTitle')}
            />
          </div>
          <div className="flex flex-wrap gap-(--space-2)">
            <Button
              variant="secondary"
              size="xs"
              type="button"
              disabled={busy}
              onClick={() => void erase()}
              className="text-[color:var(--wb-danger)]!"
            >
              <Trash className="size-3.5" aria-hidden="true" />
              {t('promptWizard.settings.erase.confirm')}
            </Button>
            <Button variant="secondary" size="xs" type="button" onClick={() => setConfirm(false)}>
              {t('promptWizard.settings.erase.cancel')}
            </Button>
          </div>
        </div>
      ) : null}
      {message ? (
        <p
          role="status"
          className="text-[11px] leading-snug break-all text-[color:var(--wb-muted)]"
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}

/** Prompt Wizard's gear: its settings while it is on, and its kept library while it is off. */
export function PromptWizardSettingsButton({ enabled }: { enabled: boolean }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const label = t('settings.modules.openSettings', { name: t('nav.promptWizard') });
  const trigger = (
    <Button
      variant="ghost"
      size="icon-sm"
      type="button"
      aria-label={label}
      data-tooltip={label}
      onClick={enabled ? () => openStudioSettings('prompt-wizard') : undefined}
      className="shrink-0 text-[color:var(--wb-muted)] hover:text-[color:var(--wb-ink)]"
    >
      <Gear className="size-4" aria-hidden="true" />
    </Button>
  );
  // While the module is off its settings section is hidden; its kept library still shows here.
  if (enabled) return trigger;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger} aria-haspopup="dialog" aria-expanded={open} />
      <PopoverContent
        align="end"
        aria-label={label}
        className="grid w-80 gap-(--space-2) p-(--space-3) text-xs"
      >
        <strong className="text-sm text-[color:var(--wb-ink)]">{label}</strong>
        <p className="text-[color:var(--wb-muted)]">{t('settings.modules.offSettings')}</p>
        <PromptWizardDataFooter isEnabled={false} />
      </PopoverContent>
    </Popover>
  );
}
