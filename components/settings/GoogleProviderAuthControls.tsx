import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { IconExternalLink as OpenNewWindow } from '@tabler/icons-react';
import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';

import type { GoogleCredentialsPublicStatus } from '../../packages/shared/src/subscriptionAuth';
import {
  clearGoogleCredentials,
  getGoogleCredentialsStatus,
  saveGoogleCredentials,
} from '../../services/studio-api/auth';
import { createStudioEventStream } from '../../services/studioEventSource';
import { SettingsInfo } from './SettingsLayout';
import { SubscriptionAuthControls } from './SubscriptionAuthControls';

const AI_STUDIO_KEY_URL = 'https://aistudio.google.com/apikey';

const controlBase =
  'inline-flex h-9 items-center justify-center gap-(--space-2) rounded-[var(--wb-radius)] px-(--space-3) text-[11px] font-semibold transition-[color,background-color,border-color,scale] studio-pressable disabled:cursor-not-allowed disabled:opacity-60';
const controlPrimary = `${controlBase}`;
const controlGhost = `${controlBase}`;
const controlQuiet = `${controlBase} border border-[color:var(--wb-line)] bg-transparent text-[color:var(--wb-muted)] hover:border-rose-500/2 hover:bg-rose-500/10 hover:text-[color:var(--wb-danger)]`;

function validateApiKeyInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'Paste a Gemini API key from Google AI Studio.';
  if (trimmed.length < 16 || /\s/.test(trimmed)) {
    return 'That does not look like a valid Gemini API key.';
  }
  return null;
}

export function GoogleProviderAuthControls({
  onCredentialsChanged,
}: {
  onCredentialsChanged?: () => Promise<void> | void;
}) {
  const apiKeyInputId = useId();
  const apiKeyHintId = useId();
  const apiKeyErrorId = useId();
  const oauthClientInputId = useId();
  const oauthClientErrorId = useId();
  const cloudProjectInputId = useId();
  const cloudProjectErrorId = useId();
  const oauthSecretInputId = useId();

  const [credentials, setCredentials] = useState<GoogleCredentialsPublicStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<
    'save-key' | 'clear-key' | 'save-oauth' | 'clear-oauth' | null
  >(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [editingApiKey, setEditingApiKey] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiKeyTouched, setApiKeyTouched] = useState(false);
  const [apiKeySubmitted, setApiKeySubmitted] = useState(false);

  const [editingOAuth, setEditingOAuth] = useState(false);
  const [oauthClientIdInput, setOAuthClientIdInput] = useState('');
  const [cloudProjectInput, setCloudProjectInput] = useState('');
  const [oauthSecretInput, setOAuthSecretInput] = useState('');
  const [oauthSubmitted, setOAuthSubmitted] = useState(false);

  const loadCredentials = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    try {
      const next = await getGoogleCredentialsStatus({ signal });
      if (signal?.aborted) return;
      setCredentials(next);
      setServerError(null);
    } catch (loadError) {
      if (signal?.aborted) return;
      setServerError(
        loadError instanceof Error ? loadError.message : 'Unable to load Google credential status.',
      );
    } finally {
      // react-doctor-disable-next-line react-doctor/no-loading-flag-reset-outside-finally -- aborted superseded requests must not clear active load
      if (!signal?.aborted) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadCredentials(controller.signal);
    return () => controller.abort();
  }, [loadCredentials]);

  useEffect(() => {
    const stream = createStudioEventStream();
    const unsubscribe = stream.onAuthUpdated((payload) => {
      if (payload.providerId !== 'google') return;
      void getGoogleCredentialsStatus()
        .then((next) => setCredentials(next))
        .catch(() => undefined);
    });
    return () => {
      unsubscribe();
      stream.close();
    };
  }, []);

  const apiKeyValidationError =
    apiKeyTouched || apiKeySubmitted ? validateApiKeyInput(apiKeyInput) : null;
  const oauthClientError =
    oauthSubmitted && !oauthClientIdInput.trim() ? 'Enter a Google OAuth Desktop Client ID.' : null;
  const cloudProjectError =
    oauthSubmitted && !cloudProjectInput.trim() ? 'Enter a Google Cloud Project ID.' : null;

  const isBusy = busyAction !== null;
  const showApiKeyForm = !isLoading && (!credentials?.apiKeyConfigured || editingApiKey);
  const showOAuthForm =
    !isLoading &&
    credentials?.oauthSource !== 'env' &&
    (!credentials?.oauthConfigured || editingOAuth);

  const handleSaveApiKey = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setApiKeySubmitted(true);
    const validationError = validateApiKeyInput(apiKeyInput);
    if (validationError) return;
    setBusyAction('save-key');
    setServerError(null);
    setStatusMessage(null);
    try {
      const next = await saveGoogleCredentials({ apiKey: apiKeyInput.trim(), validate: true });
      setCredentials(next);
      setApiKeyInput('');
      setShowApiKey(false);
      setEditingApiKey(false);
      setApiKeyTouched(false);
      setApiKeySubmitted(false);
      setStatusMessage('Gemini API key verified and saved.');
      await onCredentialsChanged?.();
    } catch (saveError) {
      setServerError(
        saveError instanceof Error ? saveError.message : 'Unable to verify and save API key.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveApiKey = async () => {
    setBusyAction('clear-key');
    setServerError(null);
    setStatusMessage(null);
    try {
      const next = await clearGoogleCredentials('api_key');
      setCredentials(next);
      setEditingApiKey(false);
      setStatusMessage('Saved Gemini API key removed.');
      await onCredentialsChanged?.();
    } catch (clearError) {
      setServerError(
        clearError instanceof Error ? clearError.message : 'Unable to remove saved API key.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveOAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setOAuthSubmitted(true);
    if (!oauthClientIdInput.trim() || !cloudProjectInput.trim()) return;
    setBusyAction('save-oauth');
    setServerError(null);
    setStatusMessage(null);
    try {
      const next = await saveGoogleCredentials({
        oauthClientId: oauthClientIdInput.trim(),
        cloudProjectId: cloudProjectInput.trim(),
        oauthClientSecret: oauthSecretInput.trim() || null,
      });
      setCredentials(next);
      setOAuthClientIdInput('');
      setCloudProjectInput('');
      setOAuthSecretInput('');
      setEditingOAuth(false);
      setOAuthSubmitted(false);
      setStatusMessage('Google Cloud OAuth settings saved. You can sign in below.');
      await onCredentialsChanged?.();
    } catch (saveError) {
      setServerError(
        saveError instanceof Error
          ? saveError.message
          : 'Unable to save Google Cloud OAuth settings.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearOAuth = async () => {
    setBusyAction('clear-oauth');
    setServerError(null);
    setStatusMessage(null);
    try {
      const next = await clearGoogleCredentials('oauth');
      setCredentials(next);
      setEditingOAuth(false);
      setStatusMessage('Saved Google Cloud OAuth settings removed.');
      await onCredentialsChanged?.();
    } catch (clearError) {
      setServerError(
        clearError instanceof Error
          ? clearError.message
          : 'Unable to remove Google Cloud OAuth settings.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="settings-account-auth settings-google-auth">
      <div className="settings-google-key-header">
        <div className="settings-account-identity">
          <span className="flex items-center gap-1 settings-account-label">
            Gemini API key
            {!isLoading && credentials?.apiKeySource === 'env' ? (
              <SettingsInfo
                text={`Loaded from your environment. Update or unset ${credentials.apiKeyEnvName ?? 'GEMINI_API_KEY'} to change it.`}
                label="Gemini API key"
              />
            ) : null}
          </span>
          <GoogleApiKeyMeta isLoading={isLoading} credentials={credentials} />
        </div>
        {!isLoading && credentials?.apiKeySource === 'store' && !editingApiKey ? (
          <div className="settings-google-actions">
            <Button
              variant="ghost"
              type="button"
              disabled={isBusy}
              onClick={() => {
                setEditingApiKey(true);
                setApiKeyInput('');
                setApiKeyTouched(false);
                setApiKeySubmitted(false);
                setServerError(null);
              }}
              className={controlGhost}
            >
              Replace
            </Button>
            <Button
              variant="ghost"
              type="button"
              disabled={isBusy}
              onClick={() => void handleRemoveApiKey()}
              className={controlQuiet}
            >
              {busyAction === 'clear-key' ? 'Removing…' : 'Remove'}
            </Button>
          </div>
        ) : null}
      </div>

      {showApiKeyForm ? (
        <GoogleApiKeyForm
          apiKeyInputId={apiKeyInputId}
          apiKeyHintId={apiKeyHintId}
          apiKeyErrorId={apiKeyErrorId}
          apiKeyInput={apiKeyInput}
          showApiKey={showApiKey}
          apiKeyValidationError={apiKeyValidationError}
          isBusy={isBusy}
          isSaving={busyAction === 'save-key'}
          editingApiKey={editingApiKey}
          onSubmit={(event) => void handleSaveApiKey(event)}
          onChangeInput={setApiKeyInput}
          onBlurInput={() => setApiKeyTouched(true)}
          onToggleShow={() => setShowApiKey((visible) => !visible)}
          onCancelEdit={() => {
            setEditingApiKey(false);
            setApiKeyInput('');
            setShowApiKey(false);
            setApiKeyTouched(false);
            setApiKeySubmitted(false);
          }}
        />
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

      <GoogleOAuthAdvancedSection
        credentials={credentials}
        editingOAuth={editingOAuth}
        showOAuthForm={showOAuthForm}
        isBusy={isBusy}
        busyAction={busyAction}
        oauthClientInputId={oauthClientInputId}
        oauthClientErrorId={oauthClientErrorId}
        cloudProjectInputId={cloudProjectInputId}
        cloudProjectErrorId={cloudProjectErrorId}
        oauthSecretInputId={oauthSecretInputId}
        oauthClientIdInput={oauthClientIdInput}
        cloudProjectInput={cloudProjectInput}
        oauthSecretInput={oauthSecretInput}
        oauthClientError={oauthClientError}
        cloudProjectError={cloudProjectError}
        onStartEditOAuth={() => {
          setEditingOAuth(true);
          setCloudProjectInput(credentials?.cloudProjectId ?? '');
          setOAuthClientIdInput('');
          setOAuthSecretInput('');
          setOAuthSubmitted(false);
        }}
        onClearOAuth={() => void handleClearOAuth()}
        onSubmitOAuth={(event) => void handleSaveOAuth(event)}
        onChangeOAuthClientId={setOAuthClientIdInput}
        onChangeCloudProject={setCloudProjectInput}
        onChangeOAuthSecret={setOAuthSecretInput}
        onCancelEditOAuth={() => {
          setEditingOAuth(false);
          setOAuthSubmitted(false);
        }}
      />
    </div>
  );
}

function GoogleApiKeyMeta({
  isLoading,
  credentials,
}: {
  isLoading: boolean;
  credentials: GoogleCredentialsPublicStatus | null;
}) {
  if (isLoading) return <span className="settings-google-meta">Checking credentials…</span>;
  if (credentials?.apiKeySource === 'env') {
    return (
      <span className="settings-google-meta">
        {credentials.apiKeyEnvName ?? 'GEMINI_API_KEY'} · {credentials.apiKeyHint ?? 'set'}
      </span>
    );
  }
  if (credentials?.apiKeySource === 'store') {
    return (
      <span className="settings-google-meta">
        Saved in Studio · {credentials.apiKeyHint ?? 'configured'}
      </span>
    );
  }
  return <span className="settings-google-meta">Not configured</span>;
}

function GoogleApiKeyForm({
  apiKeyInputId,
  apiKeyHintId,
  apiKeyErrorId,
  apiKeyInput,
  showApiKey,
  apiKeyValidationError,
  isBusy,
  isSaving,
  editingApiKey,
  onSubmit,
  onChangeInput,
  onBlurInput,
  onToggleShow,
  onCancelEdit,
}: {
  apiKeyInputId: string;
  apiKeyHintId: string;
  apiKeyErrorId: string;
  apiKeyInput: string;
  showApiKey: boolean;
  apiKeyValidationError: string | null;
  isBusy: boolean;
  isSaving: boolean;
  editingApiKey: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onChangeInput: (value: string) => void;
  onBlurInput: () => void;
  onToggleShow: () => void;
  onCancelEdit: () => void;
}) {
  return (
    <form className="settings-google-form" noValidate onSubmit={onSubmit}>
      <div className="settings-google-field-top">
        <span className="flex items-center gap-1">
          <label htmlFor={apiKeyInputId} className="settings-google-field-label">
            API key
          </label>
          <SettingsInfo
            text="Saved privately on this machine and verified before saving."
            label="API key"
          />
        </span>
        <a
          href={AI_STUDIO_KEY_URL}
          target="_blank"
          rel="noreferrer"
          className="settings-google-link"
        >
          Get key in Google AI Studio
          <OpenNewWindow width={12} height={12} aria-hidden="true" />
        </a>
      </div>
      <div className="settings-google-input-row">
        <Input
          id={apiKeyInputId}
          type={showApiKey ? 'text' : 'password'}
          value={apiKeyInput}
          onChange={(event) => onChangeInput(event.target.value)}
          onBlur={onBlurInput}
          autoComplete="off"
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="none"
          required
          placeholder="AIza…"
          aria-invalid={Boolean(apiKeyValidationError) || undefined}
          aria-describedby={apiKeyValidationError ? apiKeyErrorId : apiKeyHintId}
          className="settings-google-input"
        />
        <Button
          variant="ghost"
          type="button"
          aria-pressed={showApiKey}
          aria-label={showApiKey ? 'Hide Gemini API key' : 'Show Gemini API key'}
          onClick={onToggleShow}
          className={controlGhost}
        >
          {showApiKey ? 'Hide' : 'Show'}
        </Button>
      </div>
      <span id={apiKeyHintId} className="sr-only">
        Saved privately on this machine and verified before saving.
      </span>
      {apiKeyValidationError ? (
        <p id={apiKeyErrorId} className="settings-field-error">
          {apiKeyValidationError}
        </p>
      ) : null}
      <div className="settings-google-actions">
        <Button variant="default" type="submit" disabled={isBusy} className={controlPrimary}>
          {isSaving ? 'Verifying…' : 'Save & verify'}
        </Button>
        {editingApiKey ? (
          <Button
            variant="ghost"
            type="button"
            disabled={isBusy}
            onClick={onCancelEdit}
            className={controlGhost}
          >
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function GoogleOAuthAdvancedSection({
  credentials,
  editingOAuth,
  showOAuthForm,
  isBusy,
  busyAction,
  oauthClientInputId,
  oauthClientErrorId,
  cloudProjectInputId,
  cloudProjectErrorId,
  oauthSecretInputId,
  oauthClientIdInput,
  cloudProjectInput,
  oauthSecretInput,
  oauthClientError,
  cloudProjectError,
  onStartEditOAuth,
  onClearOAuth,
  onSubmitOAuth,
  onChangeOAuthClientId,
  onChangeCloudProject,
  onChangeOAuthSecret,
  onCancelEditOAuth,
}: {
  credentials: GoogleCredentialsPublicStatus | null;
  editingOAuth: boolean;
  showOAuthForm: boolean;
  isBusy: boolean;
  busyAction: 'save-key' | 'clear-key' | 'save-oauth' | 'clear-oauth' | null;
  oauthClientInputId: string;
  oauthClientErrorId: string;
  cloudProjectInputId: string;
  cloudProjectErrorId: string;
  oauthSecretInputId: string;
  oauthClientIdInput: string;
  cloudProjectInput: string;
  oauthSecretInput: string;
  oauthClientError: string | null;
  cloudProjectError: string | null;
  onStartEditOAuth: () => void;
  onClearOAuth: () => void;
  onSubmitOAuth: (event: FormEvent<HTMLFormElement>) => void;
  onChangeOAuthClientId: (value: string) => void;
  onChangeCloudProject: (value: string) => void;
  onChangeOAuthSecret: (value: string) => void;
  onCancelEditOAuth: () => void;
}) {
  return (
    <details className="settings-provider-advanced">
      <summary>
        <span>Google Cloud OAuth (Advanced)</span>
        {credentials?.oauthConfigured ? <span> · Configured</span> : null}
        <SettingsInfo
          text="Optional. Sign in with a Google Cloud OAuth Desktop client and Cloud project instead of an AI Studio API key."
          label="Google Cloud OAuth"
        />
      </summary>
      <div className="settings-provider-advanced-body">
        {credentials?.oauthConfigured ? (
          <>
            <SubscriptionAuthControls
              providerId="google"
              compact
              optional={credentials.apiKeyConfigured}
            />
            <p className="settings-google-meta">
              Client {credentials.oauthClientIdHint ?? 'set'} · Project{' '}
              {credentials.cloudProjectId ?? 'set'}
              {credentials.oauthSource === 'env' ? ' (environment)' : ''}
            </p>
            {credentials.oauthSource === 'store' && !editingOAuth ? (
              <div className="settings-google-actions">
                <Button
                  variant="ghost"
                  type="button"
                  disabled={isBusy}
                  onClick={onStartEditOAuth}
                  className={controlGhost}
                >
                  Edit OAuth config
                </Button>
                <Button
                  variant="ghost"
                  type="button"
                  disabled={isBusy}
                  onClick={onClearOAuth}
                  className={controlQuiet}
                >
                  {busyAction === 'clear-oauth' ? 'Removing…' : 'Clear OAuth config'}
                </Button>
              </div>
            ) : null}
          </>
        ) : null}

        {showOAuthForm ? (
          <form className="settings-google-form" noValidate onSubmit={onSubmitOAuth}>
            <label htmlFor={oauthClientInputId} className="settings-google-field-label">
              OAuth Client ID
            </label>
            <Input
              id={oauthClientInputId}
              type="text"
              value={oauthClientIdInput}
              onChange={(event) => onChangeOAuthClientId(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="none"
              required
              placeholder="1234567890-abc.apps.googleusercontent.com"
              aria-invalid={Boolean(oauthClientError) || undefined}
              aria-describedby={oauthClientError ? oauthClientErrorId : undefined}
              className="settings-google-input"
            />
            {oauthClientError ? (
              <p id={oauthClientErrorId} className="settings-field-error">
                {oauthClientError}
              </p>
            ) : null}

            <label htmlFor={cloudProjectInputId} className="settings-google-field-label">
              Google Cloud Project ID
            </label>
            <Input
              id={cloudProjectInputId}
              type="text"
              value={cloudProjectInput}
              onChange={(event) => onChangeCloudProject(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="none"
              required
              placeholder="my-gemini-project"
              aria-invalid={Boolean(cloudProjectError) || undefined}
              aria-describedby={cloudProjectError ? cloudProjectErrorId : undefined}
              className="settings-google-input"
            />
            {cloudProjectError ? (
              <p id={cloudProjectErrorId} className="settings-field-error">
                {cloudProjectError}
              </p>
            ) : null}

            <label htmlFor={oauthSecretInputId} className="settings-google-field-label">
              Client Secret (optional)
            </label>
            <Input
              id={oauthSecretInputId}
              type="password"
              value={oauthSecretInput}
              onChange={(event) => onChangeOAuthSecret(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="none"
              placeholder="Optional for Desktop clients"
              className="settings-google-input"
            />

            <div className="settings-google-actions">
              <Button variant="ghost" type="submit" disabled={isBusy} className={controlGhost}>
                {busyAction === 'save-oauth' ? 'Saving…' : 'Save OAuth config'}
              </Button>
              {editingOAuth ? (
                <Button
                  variant="ghost"
                  type="button"
                  disabled={isBusy}
                  onClick={onCancelEditOAuth}
                  className={controlQuiet}
                >
                  Cancel
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}
      </div>
    </details>
  );
}
