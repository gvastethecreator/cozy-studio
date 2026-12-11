import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useId, useState, type FormEvent } from 'react';
import {
  validateProviderSecretInput,
  type ProviderSecretStatus,
  type ProviderSecretStatusResponse,
} from '../../packages/shared/src/providerSecrets';
import { removeProviderSecret, saveProviderSecret } from '../../services/studio-api/providers';
import { SettingsInfo } from './SettingsLayout';

const controlBase =
  'inline-flex h-9 items-center justify-center gap-(--space-2) rounded-[var(--wb-radius)] px-(--space-3) text-[11px] font-semibold transition-[color,background-color,border-color,scale] studio-pressable disabled:cursor-not-allowed disabled:opacity-60';
const controlQuiet = `${controlBase} border border-[color:var(--wb-line)] bg-transparent text-[color:var(--wb-muted)] hover:border-rose-500/2 hover:bg-rose-500/10 hover:text-[color:var(--wb-danger)]`;

function sourceText(status: ProviderSecretStatus) {
  if (status.source === 'env') return status.envName ?? status.envNames[0] ?? 'Environment';
  if (status.source === 'os_store') return 'Saved in Studio';
  if (status.source === 'file') return 'Saved in a private file';
  return null;
}

/**
 * A provider's API key (ADR 0017). The key goes to the Provider Secret store and never
 * comes back: Studio shows only where it comes from and a masked hint.
 */
export function ProviderApiKeyControls({
  status,
  onChanged,
}: {
  status: ProviderSecretStatus;
  onChanged: (next: ProviderSecretStatusResponse) => void;
}) {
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

  const fromEnv = status.source === 'env';
  const saved = status.source === 'os_store' || status.source === 'file';
  const showForm = !fromEnv && (!status.configured || editing);
  const validationError = submitted ? validateProviderSecretInput(value) : null;
  const envList = status.envNames.join(' or ');
  // Custom providers have no environment variable; their key is only the saved one.
  const keyHint = envList
    ? `Saved privately on this machine. ${envList} wins when it is set.`
    : 'Saved privately on this machine.';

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
      setStatusMessage(`${status.label} saved.`);
    } catch (error) {
      setServerError(error instanceof Error ? error.message : 'Studio could not save the key.');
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
      setStatusMessage(`${status.label} removed.`);
    } catch (error) {
      setServerError(error instanceof Error ? error.message : 'Studio could not remove the key.');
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
                text={`Loaded from your environment. Update or unset ${status.envName ?? envList} to change it.`}
                label={status.label}
              />
            ) : null}
          </span>
          <span className="settings-google-meta">
            {status.configured
              ? `${sourceText(status)} · ${status.hint ?? 'configured'}`
              : 'Not configured'}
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
              Replace
            </Button>
            <Button
              variant="ghost"
              type="button"
              disabled={busy !== null}
              onClick={() => void handleRemove()}
              className={controlQuiet}
            >
              {busy === 'remove' ? 'Removing…' : 'Remove'}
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
          <div className="settings-google-field-top">
            <span className="flex items-center gap-1">
              <label htmlFor={inputId} className="settings-google-field-label">
                {status.label}
              </label>
              <SettingsInfo text={keyHint} label={status.label} />
            </span>
          </div>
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
              aria-label={show ? `Hide ${status.label}` : `Show ${status.label}`}
              onClick={() => setShow((visible) => !visible)}
              className={controlBase}
            >
              {show ? 'Hide' : 'Show'}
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
              {busy === 'save' ? 'Saving…' : 'Save'}
            </Button>
            {editing ? (
              <Button variant="ghost" type="button" onClick={reset} className={controlBase}>
                Cancel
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
