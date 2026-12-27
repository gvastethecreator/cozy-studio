import { parseGatewayPaste, providerGuides } from '../../lib/providerSetup';
import { ProviderSetupGuide } from './ProviderSetupGuide';
import type { ServerText } from '../../packages/shared/src/serverMessages';
import { IconEye, IconEyeOff } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  providerSecretInputText,
  validateProviderSecretInput,
  MAX_PROVIDER_SECRET_LENGTH,
  type ProviderSecretStatus,
  type ProviderSecretStatusResponse,
} from '../../packages/shared/src/providerSecrets';
import { t, useT } from '../../lib/i18n';
import { removeProviderSecret, saveProviderSecret } from '../../services/studio-api/providers';
import { StudioApiError } from '../../services/studio-api/http';
import { SettingsInfo } from './SettingsLayout';
import { localizedServerText } from '../../lib/serverText';

function localizedSecretIssue(value: string) {
  const issue = validateProviderSecretInput(value);
  return issue && localizedServerText(providerSecretInputText(value), issue);
}

function sourceText(status: ProviderSecretStatus) {
  if (status.source === 'env')
    return status.envName ?? status.envNames[0] ?? t('settings.apiKey.sourceEnv');
  if (status.source === 'os_store') return t('settings.apiKey.sourceStudio');
  if (status.source === 'file') return t('settings.apiKey.sourceFile');
  return null;
}

/** Shows or hides what is typed in a key field; a saved key never comes back. */
export function ShowKeyButton({
  show,
  label,
  onClick,
}: {
  show: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      type="button"
      aria-pressed={show}
      aria-label={label}
      data-tooltip={label}
      onClick={onClick}
    >
      {show ? <IconEyeOff aria-hidden="true" /> : <IconEye aria-hidden="true" />}
    </Button>
  );
}

/**
 * A provider's API key (ADR 0017). The key goes to the Provider Secret store and never
 * comes back: Studio shows only where it comes from and a masked hint.
 */
export function ProviderApiKeyControls({
  status,
  onChanged,
  onDraftChange,
  onApprovalChanged,
  onUncertain,
  onChecked,
  initialResult,
  nested = false,
}: {
  status: ProviderSecretStatus;
  onChanged: (next: ProviderSecretStatusResponse) => void;
  /** Says whether the field holds a key that is typed but not saved yet. */
  onDraftChange?: (hasDraft: boolean) => void;
  onApprovalChanged?: () => void;
  initialResult?: ServerText;
  nested?: boolean;
  onChecked?: () => void;
  onUncertain?: () => void;
}) {
  const { t } = useT();
  const address = status.slot === 'base_url';
  const keyName = status.label.match(/^(.+) API (key|token)$/);
  const label = address
    ? t('neon.url')
    : status.address
      ? t('neon.token')
      : keyName
        ? t(keyName[2] === 'token' ? 'settings.apiKey.tokenName' : 'settings.apiKey.keyName', {
            provider: keyName[1]!,
          })
        : status.label;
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
  const uncertain = status.receipt && !status.configured;
  const showForm = !fromEnv && (editing || (!status.configured && !status.address && !nested));
  const replacement = address || status.address ? parseGatewayPaste(value) : undefined;
  const inputError =
    status.address && (!replacement?.api_key || replacement.base_url)
      ? t('setup.invalid')
      : address && (!replacement?.base_url || replacement.api_key)
        ? t('server.neon.address')
        : status.approvalId
          ? value.length > MAX_PROVIDER_SECRET_LENGTH || !/^[!-~]+$/.test(value)
            ? t('extensions.provider.keyFormat', { max: String(MAX_PROVIDER_SECRET_LENGTH) })
            : null
          : localizedSecretIssue(value);
  const validationError = submitted ? inputError : null;
  // The guide names the key and holds its field until there is one to show.
  const guide = status.approvalId ? undefined : providerGuides[status.providerId];
  const showHeader = !guide || status.configured || uncertain || editing;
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

  const failed = (error: unknown, fallback: string) => {
    if (status.approvalId) {
      reset();
      if (error instanceof StudioApiError && error.status === 412) {
        onApprovalChanged?.();
        return;
      }
      // Never reflect a response body from a credential write in the interface.
      setServerError(fallback);
      onUncertain?.();
    } else
      setServerError(
        status.address || address ? fallback : error instanceof Error ? error.message : fallback,
      );
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (busy || inputError || status.retired) return;
    setBusy('save');
    setStatusMessage(null);
    setServerError(null);
    try {
      onChanged(
        await saveProviderSecret(
          status,
          replacement?.base_url ?? replacement?.api_key ?? value.trim(),
        ),
      );
      reset();
      setStatusMessage(t('settings.apiKey.saved', { label }));
    } catch (error) {
      failed(error, t('settings.apiKey.saveFailed'));
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async () => {
    if (busy || status.retired) return;
    setBusy('remove');
    setStatusMessage(null);
    setServerError(null);
    try {
      onChanged(await removeProviderSecret(status));
      reset();
      setStatusMessage(t('settings.apiKey.removed', { label }));
    } catch (error) {
      failed(error, t('settings.apiKey.removeFailed'));
    } finally {
      setBusy(null);
    }
  };

  const form = showForm ? (
    <form className="settings-google-form" noValidate onSubmit={(event) => void handleSave(event)}>
      {/* The header or the step above already names the key and explains it. */}
      <label htmlFor={inputId} className="sr-only">
        {label}
      </label>
      <div className="settings-key-field">
        <Input
          id={inputId}
          type={show ? 'text' : 'password'}
          placeholder={address ? 'https://br-…-api.ai.…neon.tech' : guide?.example}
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
        {!address && !status.address && (
          <ShowKeyButton
            show={show}
            label={t(show ? 'settings.apiKey.hideLabel' : 'settings.apiKey.showLabel', { label })}
            onClick={() => setShow((visible) => !visible)}
          />
        )}
        <Button
          variant={hasDraft ? 'default' : 'secondary'}
          type="submit"
          disabled={busy !== null}
          size="sm"
        >
          {busy === 'save'
            ? t('settings.apiKey.saving')
            : address
              ? t('neon.save')
              : t('settings.apiKey.save')}
        </Button>
        {editing ? (
          <Button variant="ghost" type="button" onClick={reset} size="sm">
            {t('settings.apiKey.cancel')}
          </Button>
        ) : null}
      </div>
      <span id={hintId} className="sr-only">
        {keyHint}
      </span>
      {validationError ? (
        <p id={errorId} className="settings-field-error">
          {validationError}
        </p>
      ) : null}
    </form>
  ) : null;
  const guided = guide && !nested && (!status.configured || Boolean(status.address)) && !editing;
  if (nested && !showHeader && !form && !statusMessage && !serverError) return null;

  return (
    <div className="settings-account-auth settings-provider-key" data-secret-source={status.source}>
      {showHeader ? (
        <div className="settings-google-key-header">
          <div className="settings-account-identity">
            <span className="flex items-center gap-1 settings-account-label">
              {label}
              {fromEnv ? (
                <SettingsInfo
                  text={t('settings.apiKey.envInfo', { name: status.envName ?? envList })}
                  label={label}
                />
              ) : (
                <SettingsInfo text={keyHint} label={label} />
              )}
            </span>
            <span className="settings-google-meta [overflow-wrap:anywhere]">
              {status.configured
                ? `${sourceText(status)} · ${status.hint ?? t('settings.apiKey.configured')}`
                : t(uncertain ? 'extensions.provider.uncertain' : 'settings.apiKey.notConfigured')}
            </span>
          </div>
          {(saved || uncertain) && !editing ? (
            <div className="settings-google-actions">
              {saved && (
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
                  size="sm"
                >
                  {t('settings.apiKey.replace')}
                </Button>
              )}
              <Button
                variant="outline"
                type="button"
                disabled={busy !== null}
                onClick={() => void handleRemove()}
                size="sm"
                className="settings-auth-remove"
              >
                {busy === 'remove' ? t('settings.apiKey.removing') : t('settings.apiKey.remove')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {status.address && (
        <ProviderApiKeyControls nested status={status.address} onChanged={onChanged} />
      )}

      {guided ? (
        <ProviderSetupGuide
          providerId={status.providerId}
          status={status}
          onChanged={onChanged}
          onChecked={onChecked}
          initialResult={initialResult}
          pasteInfo={<SettingsInfo text={keyHint} label={label} />}
        >
          {form}
        </ProviderSetupGuide>
      ) : (
        form
      )}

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
