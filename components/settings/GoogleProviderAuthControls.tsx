import { ProviderSetupGuide } from './ProviderSetupGuide';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { IconExternalLink as OpenNewWindow } from '@tabler/icons-react';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';

import type { GoogleCredentialsPublicStatus } from '../../packages/shared/src/subscriptionAuth';
import {
  clearGoogleCredentials,
  getGoogleCredentialsStatus,
  saveGoogleCredentials,
} from '../../services/studio-api/auth';
import { createStudioEventStream } from '../../services/studioEventSource';
import { ShowKeyButton } from './ProviderApiKeyControls';
import { SettingsInfo } from './SettingsLayout';
import { SubscriptionAuthControls } from './SubscriptionAuthControls';
import { t } from '../../lib/i18n';

const AI_STUDIO_KEY_URL = 'https://aistudio.google.com/apikey';

function validateApiKeyInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return t('settings.google.pasteKey');
  if (trimmed.length < 16 || /\s/.test(trimmed)) {
    return t('settings.google.invalidKey');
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

  // The initial read decides what may render: a failure is not an empty keychain.
  type CredentialsLoad =
    | { status: 'loading' }
    | { status: 'ready'; credentials: GoogleCredentialsPublicStatus }
    | { status: 'error'; message: string };
  const [load, setLoad] = useState<CredentialsLoad>({ status: 'loading' });
  const credentials = load.status === 'ready' ? load.credentials : null;
  const isLoading = load.status === 'loading';
  const currentRead = useRef<AbortController | null>(null);
  const setCredentials = (next: GoogleCredentialsPublicStatus) => {
    currentRead.current?.abort();
    setLoad({ status: 'ready', credentials: next });
  };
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

  const loadCredentials = useCallback(async (background = false) => {
    currentRead.current?.abort();
    const controller = new AbortController();
    currentRead.current = controller;
    const { signal } = controller;
    if (!background) setLoad({ status: 'loading' });
    try {
      const next = await getGoogleCredentialsStatus({ signal });
      if (!signal.aborted) setLoad({ status: 'ready', credentials: next });
    } catch (loadError) {
      if (signal.aborted) return;
      const message =
        loadError instanceof Error ? loadError.message : t('settings.google.loadFailed');
      setLoad((previous) =>
        background && previous.status === 'ready' ? previous : { status: 'error', message },
      );
    }
  }, []);

  useEffect(() => {
    void loadCredentials();
    const stream = createStudioEventStream();
    const unsubscribe = stream.onAuthUpdated((payload) => {
      if (payload.providerId === 'google') void loadCredentials(true);
    });
    return () => {
      currentRead.current?.abort();
      unsubscribe();
      stream.close();
    };
  }, [loadCredentials]);

  const apiKeyValidationError =
    apiKeyTouched || apiKeySubmitted ? validateApiKeyInput(apiKeyInput) : null;
  const oauthClientError =
    oauthSubmitted && !oauthClientIdInput.trim() ? t('settings.google.enterClientId') : null;
  const cloudProjectError =
    oauthSubmitted && !cloudProjectInput.trim() ? t('settings.google.enterProjectId') : null;

  const isBusy = busyAction !== null;
  const showApiKeyForm =
    load.status === 'ready' && (!credentials?.apiKeyConfigured || editingApiKey);
  const showOAuthForm =
    load.status === 'ready' &&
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
      setStatusMessage(t('settings.google.keySaved'));
      await onCredentialsChanged?.();
    } catch (saveError) {
      setServerError(
        saveError instanceof Error ? saveError.message : t('settings.google.keySaveFailed'),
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
      setStatusMessage(t('settings.google.keyRemoved'));
      await onCredentialsChanged?.();
    } catch (clearError) {
      setServerError(
        clearError instanceof Error ? clearError.message : t('settings.google.keyRemoveFailed'),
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
      setStatusMessage(t('settings.google.oauthSaved'));
      await onCredentialsChanged?.();
    } catch (saveError) {
      setServerError(
        saveError instanceof Error ? saveError.message : t('settings.google.oauthSaveFailed'),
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
      setStatusMessage(t('settings.google.oauthRemoved'));
      await onCredentialsChanged?.();
    } catch (clearError) {
      setServerError(
        clearError instanceof Error ? clearError.message : t('settings.google.oauthRemoveFailed'),
      );
    } finally {
      setBusyAction(null);
    }
  };

  // The guide names the key and holds its field until there is one to show.
  const guided = showApiKeyForm && !editingApiKey;
  const apiKeyForm = showApiKeyForm ? (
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
  ) : null;

  return (
    <div className="settings-account-auth settings-google-auth">
      {guided ? null : (
        <div className="settings-google-key-header">
          <div className="settings-account-identity">
            <span className="flex items-center gap-1 settings-account-label">
              {t('settings.google.apiKeyTitle')}
              {!isLoading && credentials?.apiKeySource === 'env' ? (
                <SettingsInfo
                  text={t('settings.google.envInfo', {
                    name: credentials.apiKeyEnvName ?? 'GEMINI_API_KEY',
                  })}
                  label={t('settings.google.apiKeyTitle')}
                />
              ) : null}
            </span>
            {load.status === 'error' ? null : (
              <GoogleApiKeyMeta isLoading={isLoading} credentials={credentials} />
            )}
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
                size="sm"
              >
                {t('settings.google.replace')}
              </Button>
              <Button
                variant="outline"
                type="button"
                disabled={isBusy}
                onClick={() => void handleRemoveApiKey()}
                size="sm"
                className="settings-auth-remove"
              >
                {busyAction === 'clear-key'
                  ? t('settings.apiKey.removing')
                  : t('settings.apiKey.remove')}
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {load.status === 'error' ? (
        <div className="grid gap-2">
          <p role="alert" className="text-[12px] leading-relaxed text-[color:var(--wb-danger)]">
            {load.message}
          </p>
          <div>
            <Button
              variant="outline"
              type="button"
              size="sm"
              onClick={() => void loadCredentials()}
            >
              {t('settings.retry')}
            </Button>
          </div>
        </div>
      ) : null}

      {guided ? (
        <ProviderSetupGuide
          providerId="google"
          pasteInfo={
            <SettingsInfo
              text={t('settings.google.keyInfo')}
              label={t('settings.google.keyLabel')}
            />
          }
        >
          {apiKeyForm}
        </ProviderSetupGuide>
      ) : (
        apiKeyForm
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
  if (isLoading)
    return <span className="settings-google-meta">{t('settings.google.checking')}</span>;
  if (credentials?.apiKeySource === 'env') {
    return (
      <span className="settings-google-meta">
        {credentials.apiKeyEnvName ?? 'GEMINI_API_KEY'} ·{' '}
        {credentials.apiKeyHint ?? t('settings.google.hintSet')}
      </span>
    );
  }
  if (credentials?.apiKeySource === 'store') {
    return (
      <span className="settings-google-meta">
        {t('settings.google.savedInStudio', {
          hint: credentials.apiKeyHint ?? t('settings.google.hintConfigured'),
        })}
      </span>
    );
  }
  return <span className="settings-google-meta">{t('settings.google.notConfigured')}</span>;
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
      {editingApiKey ? (
        <div className="settings-google-field-top">
          <span className="flex items-center gap-1">
            <label htmlFor={apiKeyInputId} className="settings-google-field-label">
              {t('settings.google.keyLabel')}
            </label>
            <SettingsInfo
              text={t('settings.google.keyInfo')}
              label={t('settings.google.keyLabel')}
            />
          </span>
          <a
            href={AI_STUDIO_KEY_URL}
            target="_blank"
            rel="noreferrer"
            className="settings-google-link"
          >
            {t('settings.google.getKey')}
            <OpenNewWindow width={12} height={12} aria-hidden="true" />
          </a>
        </div>
      ) : (
        <label htmlFor={apiKeyInputId} className="sr-only">
          {t('settings.google.keyLabel')}
        </label>
      )}
      <div className="settings-key-field">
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
        <ShowKeyButton
          show={showApiKey}
          label={t(showApiKey ? 'settings.google.hideKeyLabel' : 'settings.google.showKeyLabel')}
          onClick={onToggleShow}
        />
        <Button
          variant={apiKeyInput ? 'default' : 'secondary'}
          type="submit"
          disabled={isBusy}
          size="sm"
        >
          {isSaving ? t('settings.google.verifying') : t('settings.google.saveVerify')}
        </Button>
        {editingApiKey ? (
          <Button variant="ghost" type="button" disabled={isBusy} onClick={onCancelEdit} size="sm">
            {t('settings.apiKey.cancel')}
          </Button>
        ) : null}
      </div>
      <span id={apiKeyHintId} className="sr-only">
        {t('settings.google.keyInfo')}
      </span>
      {apiKeyValidationError ? (
        <p id={apiKeyErrorId} className="settings-field-error">
          {apiKeyValidationError}
        </p>
      ) : null}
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
        <span>{t('settings.google.oauthTitle')}</span>
        {credentials?.oauthConfigured ? <span>{t('settings.google.oauthConfigured')}</span> : null}
        <SettingsInfo
          text={t('settings.google.oauthInfo')}
          label={t('settings.google.oauthInfoLabel')}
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
              {t(
                credentials.oauthSource === 'env'
                  ? 'settings.google.oauthMetaEnv'
                  : 'settings.google.oauthMeta',
                {
                  client: credentials.oauthClientIdHint ?? t('settings.google.hintSet'),
                  project: credentials.cloudProjectId ?? t('settings.google.hintSet'),
                },
              )}
            </p>
            {credentials.oauthSource === 'store' && !editingOAuth ? (
              <div className="settings-google-actions">
                <Button
                  variant="ghost"
                  type="button"
                  disabled={isBusy}
                  onClick={onStartEditOAuth}
                  size="sm"
                >
                  {t('settings.google.editOauth')}
                </Button>
                <Button
                  variant="outline"
                  type="button"
                  disabled={isBusy}
                  onClick={onClearOAuth}
                  size="sm"
                  className="settings-auth-remove"
                >
                  {busyAction === 'clear-oauth'
                    ? t('settings.apiKey.removing')
                    : t('settings.google.clearOauth')}
                </Button>
              </div>
            ) : null}
          </>
        ) : null}

        {showOAuthForm ? (
          <form className="settings-google-form" noValidate onSubmit={onSubmitOAuth}>
            <label htmlFor={oauthClientInputId} className="settings-google-field-label">
              {t('settings.google.oauthClientId')}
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
              {t('settings.google.cloudProjectLabel')}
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
              {t('settings.google.clientSecret')}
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
              placeholder={t('settings.google.secretPlaceholder')}
              className="settings-google-input"
            />

            <div className="settings-google-actions">
              <Button variant="ghost" type="submit" disabled={isBusy} size="sm">
                {busyAction === 'save-oauth'
                  ? t('settings.apiKey.saving')
                  : t('settings.google.saveOauth')}
              </Button>
              {editingOAuth ? (
                <Button
                  variant="outline"
                  type="button"
                  disabled={isBusy}
                  onClick={onCancelEditOAuth}
                  size="sm"
                >
                  {t('settings.apiKey.cancel')}
                </Button>
              ) : null}
            </div>
          </form>
        ) : null}
      </div>
    </details>
  );
}
