import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  validateProviderSecretInput,
  type ProviderSecretStatus,
  type ProviderSecretStatusResponse,
} from '../../packages/shared/src/providerSecrets';
import { t, useT } from '../../lib/i18n';
import { removeProviderSecret, saveProviderSecret } from '../../services/studio-api/providers';
import { SettingsInfo } from './SettingsLayout';

const controlBase =
  'inline-flex h-9 items-center justify-center gap-(--space-2) rounded-[var(--wb-radius)] px-(--space-3) text-[11px] font-semibold transition-[color,background-color,border-color,scale] studio-pressable disabled:cursor-not-allowed disabled:opacity-60';
const controlQuiet = `${controlBase} border border-[color:var(--wb-line)] bg-transparent text-[color:var(--wb-muted)] hover:border-rose-500/2 hover:bg-rose-500/10 hover:text-[color:var(--wb-danger)]`;

function sourceText(status: ProviderSecretStatus) {
  if (status.source === 'env')
    return status.envName ?? status.envNames[0] ?? t('settings.apiKey.sourceEnv');
  if (status.source === 'os_store') return t('settings.apiKey.sourceStudio');
  if (status.source === 'file') return t('settings.apiKey.sourceFile');
  return null;
}

/**
 * A provider's API key (ADR 0017). The key goes to the Provider Secret store and never
 * comes back: Studio shows only where it comes from and a masked hint.
 */
export function ProviderApiKeyControls({
  status,
  onChanged,
  onDraftChange,
}: {
  status: ProviderSecretStatus;
  onChanged: (next: ProviderSecretStatusResponse) => void;
  /** Says whether the field holds a key that is typed but not saved yet. */
  onDraftChange?: (hasDraft: boolean) => void;
}) {
  const { t } = useT();
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [show, setShow] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const hasDraft = value !== '';
  useEffect(() => onDraftChange?.(hasDraft), [hasDraft, onDraftChange]);

  const fromEnv = status.source === 'env';
  const saved = status.source === 'os_store' || status.source === 'file';
  const showForm = !fromEnv && (!status.configured || editing);
  const validationError = submitted ? validateProviderSecretInput(value) : null;
  const envList = status.envNames.join(` ${t('settings.apiKey.envOr')} `);
  // Custom providers have no environment variable; their key is only the saved one.
  const keyHint = envList
    ? t('settings.apiKey.hintEnv', { env: envList })
    : t('settings.apiKey.hint');

  const reset = () => {
    setEditing(false);
    setValue('');
    setShow(false);
    setSubmitted(false);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (validateProviderSecretInput(value)) return;
    setBusy('save');
    setServerError(null);
    try {
      onChanged(await saveProviderSecret(status.providerId, status.slot, value.trim()));
      reset();
      setStatusMessage(t('settings.apiKey.saved', { label: status.label }));
    } catch (error) {
      setServerError(error instanceof Error ? error.message : t('settings.apiKey.saveFailed'));
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async () => {
    setBusy('remove');
    setServerError(null);
    try {
      onChanged(await removeProviderSecret(status.providerId, status.slot));
      reset();
      setStatusMessage(t('settings.apiKey.removed', { label: status.label }));
    } catch (error) {
      setServerError(error instanceof Error ? error.message : t('settings.apiKey.removeFailed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="settings-account-auth settings-provider-key" data-secret-source={status.source}>
      <div className="settings-google-key-header">
        <div className="settings-account-identity">
          <span className="flex items-center gap-1 settings-account-label">
            {status.label}
            {fromEnv ? (
              <SettingsInfo
                text={t('settings.apiKey.envInfo', { name: status.envName ?? envList })}
                label={status.label}
              />
            ) : (
              <SettingsInfo text={keyHint} label={status.label} />
            )}
          </span>
          <span className="settings-google-meta">
            {status.configured
              ? `${sourceText(status)} · ${status.hint ?? t('settings.apiKey.configured')}`
              : t('settings.apiKey.notConfigured')}
          </span>
        </div>
        {saved && !editing ? (
          <div className="settings-google-actions">
            <Button
              variant="ghost"
              type="button"
              disabled={busy !== null}
              onClick={() => {
                setEditing(true);
                setValue('');
                setSubmitted(false);
                setServerError(null);
              }}
              className={controlBase}
            >
              {t('settings.apiKey.replace')}
            </Button>
            <Button
              variant="ghost"
              type="button"
              disabled={busy !== null}
              onClick={() => void handleRemove()}
              className={controlQuiet}
            >
              {busy === 'remove' ? t('settings.apiKey.removing') : t('settings.apiKey.remove')}
            </Button>
          </div>
        ) : null}
      </div>

      {showForm ? (
        <form
          className="settings-google-form"
          noValidate
          onSubmit={(event) => void handleSave(event)}
        >
          {/* The header above already names the key and explains it. */}
          <label htmlFor={inputId} className="sr-only">
            {status.label}
          </label>
          <div className="settings-google-input-row">
            <Input
              id={inputId}
              type={show ? 'text' : 'password'}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="none"
              required
              aria-invalid={Boolean(validationError) || undefined}
              aria-describedby={validationError ? errorId : hintId}
              className="settings-google-input"
            />
            <Button
              variant="ghost"
              type="button"
              aria-pressed={show}
              aria-label={
                show
                  ? t('settings.apiKey.hideLabel', { label: status.label })
                  : t('settings.apiKey.showLabel', { label: status.label })
              }
              onClick={() => setShow((visible) => !visible)}
              className={controlBase}
            >
              {show ? t('settings.apiKey.hide') : t('settings.apiKey.show')}
            </Button>
          </div>
          <span id={hintId} className="sr-only">
            {keyHint}
          </span>
          {validationError ? (
            <p id={errorId} className="settings-field-error">
              {validationError}
            </p>
          ) : null}
          <div className="settings-google-actions">
            <Button
              variant="default"
              type="submit"
              disabled={busy !== null}
              className={controlBase}
            >
              {busy === 'save' ? t('settings.apiKey.saving') : t('settings.apiKey.save')}
            </Button>
            {editing ? (
              <Button variant="ghost" type="button" onClick={reset} className={controlBase}>
                {t('settings.apiKey.cancel')}
              </Button>
            ) : null}
          </div>
        </form>
      ) : null}

      <p
        role="status"
        aria-live="polite"
        className={statusMessage ? 'settings-google-status' : 'sr-only'}
      >
        {statusMessage ?? ''}
      </p>
      {serverError ? (
        <p role="alert" className="text-[12px] leading-relaxed text-[color:var(--wb-danger)]">
          {serverError}
        </p>
      ) : null}
    </div>
  );
}
