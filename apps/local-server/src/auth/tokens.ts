import type {
  SubscriptionAuthUpdatedEventPayload,
  SubscriptionProviderId,
} from '../../../../packages/shared/src';
import { publishEvent } from '../events';
import { SubscriptionHttpError } from '../providers/subscriptionHttpError';
import { PROVIDER_API_KEY_SLOT } from '../../../../packages/shared/src/providerSecrets';
import { resolveProviderSecret } from '../providers/secretStore';
import {
  CODEX_ACCESS_TOKEN_REFRESH_SKEW_MS,
  CODEX_OAUTH_CLIENT_ID,
  CODEX_OAUTH_TOKEN_URL,
  GOOGLE_ACCESS_TOKEN_REFRESH_SKEW_MS,
  GOOGLE_OAUTH_TOKEN_URL,
  XAI_ACCESS_TOKEN_REFRESH_SKEW_MS,
  XAI_OAUTH_CLIENT_ID,
  XAI_OAUTH_TOKEN_URL,
  studioPackageVersion,
  studioUserAgent,
} from './constants';
import { readChatgptAccountId, readJwtAccountLabel, readJwtExpiryMs } from './jwt';
import {
  readGoogleOAuthClientCredentials,
  readGoogleOAuthConfig,
  resolveGoogleOAuthEndpoint,
} from './googleOAuthConfig';
import {
  getGoogleCredentialsStore,
  readStoredGoogleCredentialsSafe,
  type GoogleCredentialsStore,
} from './googleCredentials';
import { readOAuthJson, safeOAuthText } from './oauthHttp';
import { revokeSubscriptionToken } from './revoke';
import {
  type StoredSubscriptionTokens,
  type SubscriptionAuthStore,
  getSubscriptionAuthStore,
  isSubscriptionLoggedIn,
} from './store';
import {
  serverText,
  withServerText,
  type ServerMessageCode,
} from '../../../../packages/shared/src/serverMessages';
import { rememberAuthError } from './authErrorText';

export type AuthFetch = typeof fetch;

export interface TokenRefreshDependencies {
  store?: SubscriptionAuthStore;
  fetch?: AuthFetch;
  now?: () => number;
  env?: Record<string, string | undefined>;
  revokeToken?: typeof revokeSubscriptionToken;
  publish?: (type: string, payload: SubscriptionAuthUpdatedEventPayload) => unknown;
}

function formBody(fields: Record<string, string>) {
  return new URLSearchParams(fields).toString();
}

function expiryIso(accessToken: string, expiresIn: unknown, nowMs: number) {
  const seconds =
    typeof expiresIn === 'number'
      ? expiresIn
      : typeof expiresIn === 'string'
        ? Number(expiresIn)
        : Number.NaN;
  if (Number.isFinite(seconds) && seconds > 0) {
    const expiryMs = nowMs + seconds * 1000;
    if (Number.isFinite(expiryMs) && Math.abs(expiryMs) <= 8.64e15) {
      return new Date(expiryMs).toISOString();
    }
  }
  const jwtExpiry = readJwtExpiryMs(accessToken);
  return jwtExpiry ? new Date(jwtExpiry).toISOString() : null;
}

function isExpired(record: StoredSubscriptionTokens, nowMs: number, skewMs: number) {
  if (!record.expiresAt) {
    const jwtExpiry = readJwtExpiryMs(record.accessToken);
    if (jwtExpiry) return jwtExpiry - skewMs <= nowMs;
    const updatedAt = Date.parse(record.updatedAt);
    return !Number.isFinite(updatedAt) || updatedAt + 30 * 24 * 60 * 60_000 - skewMs <= nowMs;
  }
  const expiresAt = Date.parse(record.expiresAt);
  if (!Number.isFinite(expiresAt)) return true;
  return expiresAt - skewMs <= nowMs;
}

function oauthErrorCode(payload: Record<string, unknown>) {
  const error = payload.error;
  const directCode = safeOAuthText(error, 80);
  if (directCode) return directCode;
  if (error && typeof error === 'object') {
    const nested = error as Record<string, unknown>;
    const code = nested.code ?? nested.type;
    const nestedCode = safeOAuthText(code, 80);
    if (nestedCode) return nestedCode;
  }
  return null;
}

function oauthErrorMessage(payload: Record<string, unknown>, fallback: string) {
  const description = payload.error_description;
  const safeDescription = safeOAuthText(description);
  if (safeDescription) return safeDescription;
  const error = payload.error;
  if (error && typeof error === 'object') {
    const message = (error as Record<string, unknown>).message;
    const safeMessage = safeOAuthText(message);
    if (safeMessage) return safeMessage;
  }
  const safeError = safeOAuthText(error);
  if (safeError) return safeError;
  return fallback;
}

function withFallbackText(error: Error, fallback: string, code: ServerMessageCode) {
  return error.message === fallback ? withServerText(error, serverText(code)) : error;
}

function asOAuthToken(value: unknown) {
  if (typeof value !== 'string') return '';
  const token = value.trim();
  return token && token.length <= 64 * 1024 && !/[\s\u0000-\u001f\u007f]/.test(token) ? token : '';
}

async function readRefreshPayload(response: Response, providerLabel: string) {
  const unauthorized = response.status === 401;
  const transient = !unauthorized && (response.ok || isTransientRefreshStatus(response.status));
  try {
    return await readOAuthJson(response);
  } catch {
    throw withServerText(
      new SubscriptionHttpError(`${providerLabel} token refresh returned an invalid response.`, {
        code: unauthorized ? 'invalid_grant' : 'refresh_failed',
        fallbackAllowed: transient,
        httpStatus: response.status,
      }),
      serverText('auth.refreshInvalid', { provider: providerLabel }),
    );
  }
}

export function tokensFromOAuthPayload(
  payload: Record<string, unknown>,
  previous: Pick<StoredSubscriptionTokens, 'refreshToken' | 'accountLabel' | 'chatgptAccountId'>,
  nowMs: number,
): StoredSubscriptionTokens {
  const accessToken = asOAuthToken(payload.access_token);
  if (!accessToken) {
    throw withServerText(
      new SubscriptionHttpError('Token response did not include an access token.', {
        code: 'invalid_grant',
        fallbackAllowed: false,
      }),
      serverText('auth.noAccessToken'),
    );
  }
  const tokenType = safeOAuthText(payload.token_type, 32);
  if (tokenType && tokenType.toLowerCase() !== 'bearer') {
    throw withServerText(
      new SubscriptionHttpError('Token response returned an unsupported token type.', {
        code: 'invalid_grant',
        fallbackAllowed: false,
      }),
      serverText('auth.unsupportedTokenType'),
    );
  }
  let nextRefresh = previous.refreshToken;
  if (payload.refresh_token !== undefined && payload.refresh_token !== null) {
    const suppliedRefresh = asOAuthToken(payload.refresh_token);
    if (
      typeof payload.refresh_token !== 'string' ||
      (payload.refresh_token.trim() && !suppliedRefresh)
    ) {
      throw withServerText(
        new SubscriptionHttpError('Token response returned an invalid refresh token.', {
          code: 'invalid_grant',
          fallbackAllowed: false,
        }),
        serverText('auth.invalidRefreshToken'),
      );
    }
    if (suppliedRefresh) nextRefresh = suppliedRefresh;
  }
  const idToken = asOAuthToken(payload.id_token) || null;
  return {
    status: 'logged_in',
    accessToken,
    refreshToken: nextRefresh,
    expiresAt: expiryIso(accessToken, payload.expires_in, nowMs),
    accountLabel:
      readJwtAccountLabel(idToken) ?? readJwtAccountLabel(accessToken) ?? previous.accountLabel,
    chatgptAccountId: readChatgptAccountId(accessToken) ?? previous.chatgptAccountId,
    lastError: null,
    updatedAt: new Date(nowMs).toISOString(),
  };
}

function throwRefreshTransportError(error: unknown): never {
  if (error instanceof SubscriptionHttpError) throw error;
  const name = error instanceof Error ? error.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') {
    throw withServerText(
      new SubscriptionHttpError('Token refresh timed out.', {
        code: 'timeout',
        fallbackAllowed: true,
      }),
      serverText('auth.refreshTimeout'),
    );
  }
  throw withServerText(
    new SubscriptionHttpError('Token refresh could not reach the provider.', {
      code: 'refresh_failed',
      fallbackAllowed: true,
    }),
    serverText('auth.refreshUnreachable'),
  );
}

function isTransientRefreshStatus(status: number) {
  return status === 408 || status === 429 || status >= 500;
}

async function refreshCodexToken(
  refreshToken: string,
  fetchImpl: AuthFetch,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetchImpl(CODEX_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': studioUserAgent(),
      },
      signal: AbortSignal.timeout(20_000),
      body: formBody({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: CODEX_OAUTH_CLIENT_ID,
      }),
      redirect: 'error',
    });
  } catch (error) {
    throwRefreshTransportError(error);
  }
  if (response.status === 429) {
    throw withServerText(
      new SubscriptionHttpError(
        'Codex token refresh is rate-limited. Credentials are still valid.',
        {
          code: 'http_error',
          fallbackAllowed: true,
          httpStatus: 429,
        },
      ),
      serverText('auth.codexRefreshRateLimited'),
    );
  }
  const payload = await readRefreshPayload(response, 'Codex');
  if (!response.ok) {
    const code = oauthErrorCode(payload);
    const relogin = code === 'invalid_grant' || code === 'invalid_token' || response.status === 401;
    throw withFallbackText(
      new SubscriptionHttpError(oauthErrorMessage(payload, 'Codex token refresh failed.'), {
        code: relogin ? 'invalid_grant' : 'refresh_failed',
        fallbackAllowed: !relogin && isTransientRefreshStatus(response.status),
        httpStatus: response.status,
      }),
      'Codex token refresh failed.',
      'auth.codexRefreshFailed',
    );
  }
  return payload;
}

async function refreshXaiToken(
  refreshToken: string,
  fetchImpl: AuthFetch,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetchImpl(XAI_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': studioUserAgent(),
        'x-grok-client-version': studioPackageVersion(),
        'x-grok-client-surface': 'ui',
      },
      signal: AbortSignal.timeout(20_000),
      body: formBody({
        grant_type: 'refresh_token',
        client_id: XAI_OAUTH_CLIENT_ID,
        refresh_token: refreshToken,
      }),
      redirect: 'error',
    });
  } catch (error) {
    throwRefreshTransportError(error);
  }
  const payload = await readRefreshPayload(response, 'xAI');
  if (!response.ok) {
    const code = oauthErrorCode(payload);
    const relogin =
      response.status !== 429 &&
      (code === 'invalid_grant' || code === 'invalid_token' || response.status === 401);
    throw withFallbackText(
      new SubscriptionHttpError(oauthErrorMessage(payload, 'xAI token refresh failed.'), {
        code: relogin ? 'invalid_grant' : 'refresh_failed',
        fallbackAllowed: !relogin && isTransientRefreshStatus(response.status),
        httpStatus: response.status,
      }),
      'xAI token refresh failed.',
      'auth.xaiRefreshFailed',
    );
  }
  return payload;
}

async function refreshGoogleToken(
  refreshToken: string,
  fetchImpl: AuthFetch,
  env: Record<string, string | undefined>,
): Promise<Record<string, unknown>> {
  let config: ReturnType<typeof readGoogleOAuthClientCredentials>;
  let tokenUrl: string;
  try {
    config = readGoogleOAuthClientCredentials(env);
    tokenUrl = resolveGoogleOAuthEndpoint(env.GOOGLE_OAUTH_TOKEN_URL, GOOGLE_OAUTH_TOKEN_URL);
  } catch (error) {
    throw new SubscriptionHttpError(
      error instanceof Error ? error.message : 'Google OAuth configuration is invalid.',
      { code: 'refresh_failed', fallbackAllowed: false },
    );
  }
  let response: Response;
  try {
    response = await fetchImpl(tokenUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': studioUserAgent(),
      },
      signal: AbortSignal.timeout(20_000),
      body: formBody({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: config.clientId,
        ...(config.clientSecret ? { client_secret: config.clientSecret } : {}),
      }),
      redirect: 'error',
    });
  } catch (error) {
    throwRefreshTransportError(error);
  }
  const payload = await readRefreshPayload(response, 'Google');
  if (!response.ok) {
    const code = oauthErrorCode(payload);
    const relogin =
      response.status !== 429 &&
      (code === 'invalid_grant' || code === 'invalid_token' || response.status === 401);
    throw withFallbackText(
      new SubscriptionHttpError(oauthErrorMessage(payload, 'Google token refresh failed.'), {
        code: relogin ? 'invalid_grant' : 'refresh_failed',
        fallbackAllowed: !relogin && isTransientRefreshStatus(response.status),
        httpStatus: response.status,
      }),
      'Google token refresh failed.',
      'auth.googleRefreshFailed',
    );
  }
  return payload;
}

const refreshLocks = new WeakMap<
  SubscriptionAuthStore,
  Map<SubscriptionProviderId, Promise<string>>
>();

function refreshLockMap(store: SubscriptionAuthStore) {
  let locks = refreshLocks.get(store);
  if (!locks) {
    locks = new Map();
    refreshLocks.set(store, locks);
  }
  return locks;
}

export async function getUsableAccessToken(
  providerId: SubscriptionProviderId,
  {
    store = getSubscriptionAuthStore(),
    fetch: fetchImpl = fetch,
    now = Date.now,
    env = process.env,
    revokeToken = revokeSubscriptionToken,
    publish = publishEvent,
  }: TokenRefreshDependencies = {},
): Promise<string> {
  if (providerId === 'xai') {
    const apiKey = readXaiApiKey(env);
    if (apiKey) return apiKey;
  }

  const storeRefreshLocks = refreshLockMap(store);
  const pending = storeRefreshLocks.get(providerId);
  if (pending) return pending;

  let settle!: (value: string) => void;
  let fail!: (reason: unknown) => void;
  const gate = new Promise<string>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  storeRefreshLocks.set(providerId, gate);

  void (async () => {
    const writeIfCurrent = (generation: number, record: StoredSubscriptionTokens) => {
      if (store.generation(providerId) !== generation) return false;
      store.writeProvider(providerId, record);
      return true;
    };
    const writeAndPublish = (generation: number, record: StoredSubscriptionTokens) => {
      if (!writeIfCurrent(generation, record)) return false;
      publish('auth.updated', {
        providerId,
        status: record.status,
        accountLabel: record.accountLabel,
        ...(record.status === 'logged_in' ? { source: 'refresh' as const } : {}),
      });
      return true;
    };
    try {
      const generation = store.generation(providerId);
      const record = store.readProvider(providerId);
      if (!record.accessToken && !record.refreshToken) {
        throw withServerText(
          new SubscriptionHttpError('Studio Sign in is required before HTTP image generation.', {
            code: 'not_signed_in',
            fallbackAllowed: true,
          }),
          serverText('auth.signInRequired'),
        );
      }
      const skew =
        providerId === 'codex'
          ? CODEX_ACCESS_TOKEN_REFRESH_SKEW_MS
          : providerId === 'xai'
            ? XAI_ACCESS_TOKEN_REFRESH_SKEW_MS
            : GOOGLE_ACCESS_TOKEN_REFRESH_SKEW_MS;
      if (record.accessToken && !isExpired(record, now(), skew)) {
        if (record.status !== 'logged_in' || record.refreshFailureKind || record.lastError) {
          const restored: StoredSubscriptionTokens = {
            ...record,
            status: 'logged_in',
            lastError: null,
          };
          delete restored.refreshFailureKind;
          writeAndPublish(generation, restored);
        }
        settle(record.accessToken);
        return;
      }
      if (!record.refreshToken) {
        writeAndPublish(generation, {
          ...record,
          status: 'refresh_failed',
          refreshFailureKind: 'reauth_required',
          accessToken: null,
          lastError: 'Missing refresh token. Sign in again.',
        });
        throw withServerText(
          new SubscriptionHttpError('Missing refresh token. Sign in again.', {
            code: 'invalid_grant',
            fallbackAllowed: false,
          }),
          serverText('auth.missingRefreshToken'),
        );
      }
      try {
        const payload =
          providerId === 'codex'
            ? await refreshCodexToken(record.refreshToken, fetchImpl)
            : providerId === 'xai'
              ? await refreshXaiToken(record.refreshToken, fetchImpl)
              : await refreshGoogleToken(record.refreshToken, fetchImpl, env);
        let next: StoredSubscriptionTokens;
        try {
          next = tokensFromOAuthPayload(payload, record, now());
        } catch (error) {
          if (error instanceof SubscriptionHttpError && error.code === 'invalid_grant') {
            const providerLabel =
              providerId === 'codex' ? 'Codex' : providerId === 'xai' ? 'xAI' : 'Google';
            throw withServerText(
              new SubscriptionHttpError(
                `${providerLabel} token refresh returned an invalid response.`,
                {
                  code: 'refresh_failed',
                  fallbackAllowed: true,
                },
              ),
              serverText('auth.refreshInvalid', { provider: providerLabel }),
            );
          }
          throw error;
        }
        if (store.generation(providerId) !== generation) {
          try {
            await revokeToken(providerId, next, { fetch: fetchImpl, env });
          } catch {
            // The local generation changed; never restore these newly issued tokens.
          }
          throw withServerText(
            new SubscriptionHttpError('Studio Sign in was cancelled.', {
              code: 'not_signed_in',
              fallbackAllowed: true,
            }),
            serverText('auth.signInCancelled'),
          );
        }
        store.writeProvider(providerId, next);
        publish('auth.updated', {
          providerId,
          status: next.status,
          accountLabel: next.accountLabel,
          source: 'refresh',
        });
        settle(next.accessToken!);
      } catch (error) {
        if (error instanceof Error) rememberAuthError(error.message, error);
        if (error instanceof SubscriptionHttpError && error.code === 'invalid_grant') {
          writeAndPublish(generation, {
            ...record,
            status: 'refresh_failed',
            refreshFailureKind: 'reauth_required',
            accessToken: null,
            refreshToken: null,
            lastError: error.message,
          });
        } else if (
          error instanceof SubscriptionHttpError &&
          (error.code === 'refresh_failed' ||
            error.code === 'timeout' ||
            error.code === 'http_error')
        ) {
          const transient =
            error.fallbackAllowed &&
            Boolean(record.accessToken) &&
            record.refreshFailureKind !== 'reauth_required';
          const nextRecord: StoredSubscriptionTokens = {
            ...record,
            status: 'refresh_failed',
            refreshFailureKind: transient ? 'transient' : 'reauth_required',
            lastError: error.message,
          };
          if (transient) {
            writeIfCurrent(generation, nextRecord);
          } else {
            writeAndPublish(generation, nextRecord);
          }
        }
        throw error;
      }
    } catch (error) {
      fail(error);
    } finally {
      if (storeRefreshLocks.get(providerId) === gate) storeRefreshLocks.delete(providerId);
    }
  })();

  return gate;
}

export const XAI_KEY_ENV_NAMES = ['XAI_API_KEY'] as const;

/** The xAI API key: `XAI_API_KEY`, or the key saved for Grok in Studio Settings. */
export function readXaiApiKey(env: Record<string, string | undefined> = process.env) {
  return (
    resolveProviderSecret('grok', PROVIDER_API_KEY_SLOT, XAI_KEY_ENV_NAMES, env)?.value ?? null
  );
}

export function readGoogleApiKey(
  env: Record<string, string | undefined> = process.env,
  store: GoogleCredentialsStore = getGoogleCredentialsStore(),
) {
  return (
    env.GOOGLE_API_KEY?.trim() ||
    env.GEMINI_API_KEY?.trim() ||
    env.NANO_BANANA_API_KEY?.trim() ||
    readStoredGoogleCredentialsSafe(store).apiKey ||
    null
  );
}

export function invalidateStoredAccessToken(
  providerId: SubscriptionProviderId,
  message: string,
  store: SubscriptionAuthStore = getSubscriptionAuthStore(),
  publish: (type: string, payload: SubscriptionAuthUpdatedEventPayload) => unknown = publishEvent,
) {
  store.bumpGeneration(providerId);
  const record = store.readProvider(providerId);
  const next: StoredSubscriptionTokens = {
    ...record,
    status: record.refreshToken ? 'refresh_failed' : 'logged_out',
    ...(record.refreshToken ? { refreshFailureKind: 'reauth_required' as const } : {}),
    accessToken: null,
    lastError: safeOAuthText(message) || 'Provider rejected the access token.',
  };
  store.writeProvider(providerId, next);
  publish('auth.updated', {
    providerId,
    status: next.status,
    accountLabel: next.accountLabel,
  });
}

export function isCodexHttpCredentialReady(
  store: SubscriptionAuthStore = getSubscriptionAuthStore(),
) {
  return isSubscriptionLoggedIn(store.readProvider('codex'));
}

export function isGrokHttpCredentialReady(
  store: SubscriptionAuthStore = getSubscriptionAuthStore(),
  env: Record<string, string | undefined> = process.env,
) {
  return isSubscriptionLoggedIn(store.readProvider('xai')) || Boolean(readXaiApiKey(env));
}

export function isGoogleOAuthCredentialReady(
  store: SubscriptionAuthStore = getSubscriptionAuthStore(),
  env: Record<string, string | undefined> = process.env,
) {
  if (!isSubscriptionLoggedIn(store.readProvider('google'))) return false;
  try {
    readGoogleOAuthConfig(env);
    return true;
  } catch {
    return false;
  }
}
