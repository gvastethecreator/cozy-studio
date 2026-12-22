import type {
  BuiltInGenerationProvider,
  CodexRuntimeDoctorReport,
  GenerationProviderId,
  GenerationProviderRuntimePreflight,
  ProviderRuntimeKind,
  ProviderSecretState,
  ProviderSubscriptionAuthState,
} from '../../../../packages/shared/src';
import {
  DEFAULT_GROK_IMAGINE_HTTP_MODEL,
  GROK_IMAGINE_HTTP_MODELS,
} from '../../../../packages/shared/src/grokImagineContract';
import {
  DEFAULT_GOOGLE_IMAGE_MODEL,
  GOOGLE_IMAGE_MODEL_OPTIONS,
  GOOGLE_IMAGE_MODELS,
} from '../../../../packages/shared/src/googleImageContract';
import { readCodexRuntimeDoctor } from './codex/codexRuntimeDoctor';
import {
  readAntigravityRuntimeDoctor,
  type AntigravityRuntimeDoctorReport,
} from './antigravity/antigravityRuntimeDoctor';
import { readGrokRuntimeDoctor, type GrokRuntimeDoctorReport } from './grok/grokRuntimeDoctor';
import {
  isCodexHttpCredentialReady,
  isGoogleOAuthCredentialReady,
  isGrokHttpCredentialReady,
  readXaiApiKey,
} from '../auth/tokens';
import { getSubscriptionAuthStore, isSubscriptionLoggedIn } from '../auth/store';
import { readGoogleOAuthConfig } from '../auth/googleOAuthConfig';
import { readStoredGoogleCredentialsSafe } from '../auth/googleCredentials';
import type { ProviderEnvRuntime } from './adapter';
import { PROVIDER_API_KEY_SLOT } from '../../../../packages/shared/src/providerSecrets';
import { missingProviderSecretMessage, resolveProviderSecret } from './secretStore';
import { getProviderAdapter, listProviderAdapters } from './registry';
import {
  errorServerText,
  serverText,
  type ServerText,
} from '../../../../packages/shared/src/serverMessages';

/**
 * Providers that run on the external worker runtime: every built-in except Codex and dry run, and
 * the custom providers.
 */
export type ExternalExecutableProviderId =
  | `${string}/${string}`
  | Exclude<BuiltInGenerationProvider, 'codex' | 'dry_run'>
  | `custom.${string}`;

interface ExternalProviderRuntimeDefinition extends ProviderEnvRuntime {
  providerId: ExternalExecutableProviderId;
  runtimeKind: ProviderRuntimeKind;
}

/** Env-only readiness of the adapters that declare it, in registry order. */
function listEnvProviderRuntimes(): ExternalProviderRuntimeDefinition[] {
  return listProviderAdapters().flatMap((adapter) =>
    adapter.envRuntime && isExternalExecutableProviderId(adapter.manifest.id)
      ? [
          {
            providerId: adapter.manifest.id,
            runtimeKind: adapter.manifest.runtimeKind,
            ...adapter.envRuntime,
          },
        ]
      : [],
  );
}

export function isExternalExecutableProviderId(
  providerId: GenerationProviderId | null | undefined,
): providerId is ExternalExecutableProviderId {
  return getProviderAdapter(providerId)?.workerTarget === 'external';
}

export type ProviderRuntimePreflight = GenerationProviderRuntimePreflight & {
  providerId: ExternalExecutableProviderId;
};

function firstConfiguredEnvName(env: Record<string, string | undefined>, names: readonly string[]) {
  return names.find((name) => Boolean(env[name]?.trim())) ?? null;
}

function isValidLocalRuntimeUrl(value: string | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return false;

  try {
    const url = new URL(trimmed);
    return ['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol);
  } catch {
    return false;
  }
}

function resolveSecretState(
  definition: Pick<ProviderEnvRuntime, 'secretEnvNames' | 'secretRequired'>,
  secretSource: string | null,
) {
  if (definition.secretEnvNames.length === 0 && !definition.secretRequired)
    return 'not_required' satisfies ProviderSecretState;
  return secretSource ? 'configured' : 'missing';
}

function resolveLocalRuntimeState(
  localRuntimeEnvNames: readonly string[],
  localRuntimeUrl: string | null,
) {
  if (localRuntimeEnvNames.length === 0) return 'not_required';
  if (!localRuntimeUrl) return 'missing';
  return isValidLocalRuntimeUrl(localRuntimeUrl) ? 'configured' : 'invalid';
}

function createPreflight(
  definition: ExternalProviderRuntimeDefinition,
  env: Record<string, string | undefined>,
): ProviderRuntimePreflight {
  const secret = definition.approvedKeysReady
    ? null
    : resolveProviderSecret(
        definition.providerId,
        PROVIDER_API_KEY_SLOT,
        definition.secretEnvNames,
        env,
      );
  const secretSource = definition.approvedKeysReady
    ? definition.approvedKeysReady()
      ? 'Studio'
      : null
    : secret
      ? (secret.envName ?? (secret.source === 'file' ? 'Studio private file' : 'Studio'))
      : null;
  // An endpoint variable wins over the endpoint saved in Studio Settings.
  const localRuntimeEnvName = firstConfiguredEnvName(env, definition.localRuntimeEnvNames);
  const savedLocalRuntimeUrl = localRuntimeEnvName
    ? null
    : (definition.savedLocalRuntimeUrl?.() ?? null);
  const localRuntimeSource =
    localRuntimeEnvName ?? (savedLocalRuntimeUrl ? 'Studio Settings' : null);
  const missingRequiredConfig = (definition.requiredConfigEnvNames ?? []).filter(
    (name) => !env[name]?.trim(),
  );
  const issue = definition.configurationIssue?.(env);
  const secretState = resolveSecretState(definition, issue ? null : secretSource);
  const localRuntimeState = resolveLocalRuntimeState(
    definition.localRuntimeEnvNames,
    localRuntimeEnvName ? (env[localRuntimeEnvName] ?? null) : savedLocalRuntimeUrl,
  );
  const notes = createDiagnostics();

  if (issue) notes.add(issue.message, issue.text);
  else if (secretState === 'missing') {
    if (definition.secretEnvNames.length > 0)
      notes.add(
        missingProviderSecretMessage(definition.secretEnvNames),
        serverText('provider.secretMissingEnv', { names: definition.secretEnvNames.join(', ') }),
      );
    else
      notes.add(
        'Missing Provider Secret: add an API key in Studio Settings.',
        serverText('provider.secretMissing'),
      );
  }
  if (localRuntimeState === 'missing') {
    const sources = definition.localRuntimeEnvNames.join(' or ');
    const names = definition.localRuntimeEnvNames.join(', ');
    notes.add(
      definition.savedLocalRuntimeUrl
        ? `Missing local runtime endpoint: set a server URL in Studio Settings or set ${sources}.`
        : `Missing local runtime endpoint source: ${sources}.`,
      serverText(
        definition.savedLocalRuntimeUrl
          ? 'provider.endpointMissing'
          : 'provider.endpointSourceMissing',
        { names },
      ),
    );
  }
  if (localRuntimeState === 'invalid' && localRuntimeSource) {
    notes.add(
      `Invalid local runtime endpoint in ${localRuntimeSource}.`,
      serverText('provider.endpointInvalid', { source: localRuntimeSource }),
    );
  }
  if (missingRequiredConfig.length > 0) {
    notes.add(
      `Missing provider config source: ${missingRequiredConfig.join(' or ')}.`,
      serverText('provider.configMissing', { names: missingRequiredConfig.join(', ') }),
    );
  }

  return {
    providerId: definition.providerId,
    ...(definition.defaultModel ? { defaultModel: definition.defaultModel(env) } : {}),
    ...(definition.availableModels ? { availableModels: [...definition.availableModels] } : {}),
    runtimeKind: definition.runtimeKind,
    secretState,
    secretSource,
    localRuntimeState,
    localRuntimeSource,
    canAttemptExecution:
      secretState !== 'missing' &&
      localRuntimeState !== 'missing' &&
      localRuntimeState !== 'invalid' &&
      missingRequiredConfig.length === 0,
    ...notes.result(),
  };
}

export function readExternalProviderRuntimePreflights(
  env: Record<string, string | undefined> = process.env,
) {
  return [
    createGoogleRuntimePreflight(env),
    ...listEnvProviderRuntimes().map((definition) => createPreflight(definition, env)),
  ];
}

export function createGoogleRuntimePreflight(
  env: Record<string, string | undefined> = process.env,
): ProviderRuntimePreflight {
  const apiKeyEnvSource = firstConfiguredEnvName(env, [
    'GOOGLE_API_KEY',
    'GEMINI_API_KEY',
    'NANO_BANANA_API_KEY',
  ]);
  const storedCredentials = readStoredGoogleCredentialsSafe();
  const storedApiKeyReady = !apiKeyEnvSource && Boolean(storedCredentials.apiKey);
  const apiKeySource = apiKeyEnvSource ?? (storedApiKeyReady ? 'Studio Google API key' : null);
  let oauthConfigurationError: string | null = null;
  let oauthConfigurationText: ServerText | undefined;
  try {
    readGoogleOAuthConfig(env);
  } catch (error) {
    oauthConfigurationError =
      error instanceof Error ? error.message : 'Google OAuth configuration is invalid.';
    oauthConfigurationText = errorServerText(error);
  }
  const hasPartialOAuth = Boolean(
    env.GOOGLE_OAUTH_CLIENT_ID?.trim() ||
    env.GOOGLE_CLOUD_PROJECT_ID?.trim() ||
    storedCredentials.oauthClientId ||
    storedCredentials.cloudProjectId,
  );
  const storedAuthState = readStoredSubscriptionState('google');
  const oauthReady = !oauthConfigurationError && storedAuthState === 'logged_in';
  const credentialReady = Boolean(apiKeySource) || oauthReady;
  const notes = createDiagnostics();
  if (apiKeyEnvSource) {
    notes.add(
      `Google API key detected in ${apiKeyEnvSource}.`,
      serverText('provider.googleKeyInEnv', { source: apiKeyEnvSource }),
    );
  } else if (storedApiKeyReady) {
    notes.add('Google Gemini API key is saved in Studio.', serverText('provider.googleKeySaved'));
  } else if (oauthReady) {
    notes.add(
      'Google OAuth and Cloud billing project are ready.',
      serverText('provider.googleOauthReady'),
    );
  } else if (oauthConfigurationError && hasPartialOAuth) {
    notes.add(oauthConfigurationError, oauthConfigurationText);
  } else if (storedAuthState === 'refresh_failed') {
    notes.add(
      'Google OAuth refresh failed. Sign in to Google again in Studio Settings.',
      serverText('provider.googleOauthRefreshFailed'),
    );
  } else if (!oauthConfigurationError) {
    notes.add(
      'Google OAuth is configured but disconnected. Connect Google in Studio Settings.',
      serverText('provider.googleOauthDisconnected'),
    );
  } else {
    notes.add(
      'Add a Gemini API key in Studio Settings, or configure Google Cloud OAuth.',
      serverText('provider.googleNeedsKey'),
    );
  }
  return {
    providerId: 'google',
    runtimeKind: 'hosted_api',
    secretState: credentialReady ? 'configured' : 'missing',
    secretSource: apiKeySource ?? (oauthReady ? 'Studio Google OAuth' : null),
    subscriptionAuthReady: oauthReady,
    localRuntimeState: 'not_required',
    localRuntimeSource: null,
    canAttemptExecution: credentialReady,
    ...notes.result(),
    availableModels: [...GOOGLE_IMAGE_MODELS],
    availableModelOptions: GOOGLE_IMAGE_MODEL_OPTIONS.map(({ id, displayName }) => ({
      id,
      label: displayName,
    })),
    defaultModel: DEFAULT_GOOGLE_IMAGE_MODEL,
  };
}

export function createCodexRuntimePreflight(
  codexRuntime: CodexRuntimeDoctorReport,
): GenerationProviderRuntimePreflight {
  const unavailable = codexRuntime.issues.some((issue) => issue.code === 'codex_cli_unavailable');
  return {
    providerId: 'codex',
    runtimeKind: 'codex_app_server',
    availableRuntimeKinds: codexRuntime.canRunJobs ? ['codex_app_server'] : [],
    secretState: 'not_required',
    secretSource: null,
    localRuntimeState: codexRuntime.canRunJobs ? 'configured' : unavailable ? 'missing' : 'invalid',
    localRuntimeSource: codexRuntime.selectedExecutable,
    canAttemptExecution: codexRuntime.canRunJobs,
    ...(codexRuntime.canRunJobs
      ? {
          diagnostics: ['Codex app-server is ready. Live Codex models are available.'],
          diagnosticTexts: [[serverText('provider.codexReadyLive')]],
        }
      : {
          diagnostics: [
            ...codexRuntime.issues.map((issue) => issue.message),
            codexRuntime.recommendedAction,
          ],
          diagnosticTexts: [
            ...codexRuntime.issues.map((issue) => textParts(issue.messageText)),
            textParts(codexRuntime.recommendedActionText),
          ],
        }),
  };
}

export function createChatgptRuntimePreflight(
  httpReady = safeCodexHttpReady(),
): ProviderRuntimePreflight {
  return {
    providerId: 'chatgpt',
    runtimeKind: 'subscription_http',
    availableRuntimeKinds: httpReady ? ['subscription_http'] : [],
    secretState: httpReady ? 'configured' : 'missing',
    secretSource: null,
    subscriptionAuthReady: httpReady,
    localRuntimeState: 'not_required',
    localRuntimeSource: null,
    canAttemptExecution: httpReady,
    diagnostics: [
      httpReady
        ? 'ChatGPT session connected. Availability is checked when generating.'
        : 'Sign in with ChatGPT in Studio Settings.',
    ],
    diagnosticTexts: [[serverText(httpReady ? 'detail.chatgpt.active' : 'detail.chatgpt.missing')]],
  };
}

export function createGrokRuntimePreflight(
  grokRuntime: GrokRuntimeDoctorReport,
  options: { env?: Record<string, string | undefined>; httpReady?: boolean } = {},
): ProviderRuntimePreflight {
  const env = options.env ?? process.env;
  const unavailable = grokRuntime.issues.some((issue) => issue.code === 'grok_cli_unavailable');
  const httpReady = options.httpReady ?? safeGrokHttpReady(env);
  const cliReady = grokRuntime.canRunJobs;
  const notes = createDiagnostics();
  if (httpReady)
    notes.add(
      'xAI HTTP credentials are ready. Grok Build CLI stays as fallback.',
      serverText('detail.grok.subscription'),
    );
  if (grokRuntime.issues.length > 0) {
    for (const issue of grokRuntime.issues)
      notes.add(`${issue.message} ${issue.action}`, issue.messageText, issue.actionText);
  } else if (!httpReady) {
    notes.add(grokRuntime.recommendedAction, grokRuntime.recommendedActionText);
  }
  const availableModels = uniqueStrings([
    ...(httpReady ? GROK_IMAGINE_HTTP_MODELS : []),
    ...grokRuntime.availableModels,
  ]);
  return {
    providerId: 'grok',
    runtimeKind: httpReady ? 'subscription_http' : 'agent_cli',
    secretState: 'not_required',
    secretSource: null,
    subscriptionAuthReady: httpReady,
    localRuntimeState: cliReady ? 'configured' : unavailable ? 'missing' : 'invalid',
    localRuntimeSource: grokRuntime.selectedExecutable,
    canAttemptExecution: httpReady || cliReady,
    ...notes.result(),
    availableModels,
    defaultModel: httpReady ? DEFAULT_GROK_IMAGINE_HTTP_MODEL : grokRuntime.defaultModel,
  };
}

export function createAntigravityRuntimePreflight(
  runtime: AntigravityRuntimeDoctorReport,
): ProviderRuntimePreflight {
  const unavailable = runtime.issues.some((issue) => issue.code === 'antigravity_cli_unavailable');
  return {
    providerId: 'antigravity',
    runtimeKind: 'agent_cli',
    secretState: 'not_required',
    secretSource: null,
    localRuntimeState: runtime.canRunJobs ? 'configured' : unavailable ? 'missing' : 'invalid',
    localRuntimeSource: runtime.selectedExecutable,
    canAttemptExecution: runtime.canRunJobs,
    ...(runtime.issues.length > 0
      ? {
          diagnostics: runtime.issues.map((issue) => `${issue.message} ${issue.action}`),
          diagnosticTexts: runtime.issues.map((issue) =>
            textParts(issue.messageText, issue.actionText),
          ),
        }
      : {
          diagnostics: [runtime.recommendedAction],
          diagnosticTexts: [textParts(runtime.recommendedActionText)],
        }),
    availableModels: runtime.availableModels,
    availableModelOptions: runtime.availableModelOptions,
    defaultModel: runtime.defaultModel,
    cliVersion: runtime.selectedVersionNumber,
  };
}

export function createDryRunRuntimePreflight(): GenerationProviderRuntimePreflight {
  return {
    providerId: 'dry_run',
    runtimeKind: 'dry_run',
    availableRuntimeKinds: ['dry_run'],
    secretState: 'not_required',
    secretSource: null,
    localRuntimeState: 'not_required',
    localRuntimeSource: null,
    canAttemptExecution: true,
    diagnostics: ['Diagnostic local adapter is available.'],
    diagnosticTexts: [[serverText('detail.dry_run.active')]],
    availableModels: ['dry-run'],
    defaultModel: 'dry-run',
  };
}

/** A diagnostic has a code only when every one of its sentences has one. */
function textParts(...texts: Array<ServerText | undefined>) {
  return texts.every(Boolean) ? (texts as ServerText[]) : [];
}

function createDiagnostics() {
  const diagnostics: string[] = [];
  const diagnosticTexts: ServerText[][] = [];
  return {
    add(english: string, ...texts: Array<ServerText | undefined>) {
      diagnostics.push(english);
      diagnosticTexts.push(textParts(...texts));
    },
    result: () => ({ diagnostics, diagnosticTexts }),
  };
}

function uniqueStrings(values: readonly string[]) {
  return [...new Set(values.filter(Boolean))];
}

function safeCodexHttpReady() {
  try {
    return isCodexHttpCredentialReady();
  } catch {
    return false;
  }
}

function safeGrokHttpReady(env: Record<string, string | undefined>) {
  try {
    return isGrokHttpCredentialReady(undefined, env);
  } catch {
    return Boolean(readXaiApiKey(env));
  }
}

export function readGenerationProviderRuntimePreflights(
  env: Record<string, string | undefined> = process.env,
  codexRuntime: CodexRuntimeDoctorReport = readCodexRuntimeDoctor(),
  grokRuntime: GrokRuntimeDoctorReport = readGrokRuntimeDoctor(),
  antigravityRuntime: AntigravityRuntimeDoctorReport = readAntigravityRuntimeDoctor(),
) {
  return [
    createCodexRuntimePreflight(codexRuntime),
    createChatgptRuntimePreflight(),
    createGrokRuntimePreflight(grokRuntime, { env }),
    createAntigravityRuntimePreflight(antigravityRuntime),
    ...readExternalProviderRuntimePreflights(env),
    createDryRunRuntimePreflight(),
  ];
}

export function getExternalProviderRuntimePreflight(
  providerId: GenerationProviderId,
  env: Record<string, string | undefined> = process.env,
  grokRuntime?: GrokRuntimeDoctorReport,
) {
  if (providerId === 'chatgpt') return createChatgptRuntimePreflight();
  if (providerId === 'grok') {
    return createGrokRuntimePreflight(grokRuntime ?? readGrokRuntimeDoctor(), { env });
  }
  if (providerId === 'antigravity') {
    return createAntigravityRuntimePreflight(readAntigravityRuntimeDoctor());
  }
  return (
    readExternalProviderRuntimePreflights(env).find(
      (preflight) => preflight.providerId === providerId,
    ) ?? null
  );
}

export function getGenerationProviderRuntimePreflight(
  providerId: GenerationProviderId,
  env: Record<string, string | undefined> = process.env,
  grokRuntime?: GrokRuntimeDoctorReport,
): GenerationProviderRuntimePreflight | null {
  if (providerId === 'dry_run') return createDryRunRuntimePreflight();
  return getExternalProviderRuntimePreflight(providerId, env, grokRuntime);
}

export function createProviderReadinessMapsFromPreflights(
  preflights: readonly GenerationProviderRuntimePreflight[],
) {
  const secretConfigured: Partial<Record<GenerationProviderId, boolean>> = {};
  const localRuntimeConfigured: Partial<Record<GenerationProviderId, boolean>> = {};
  const subscriptionAuthConfigured: Partial<Record<GenerationProviderId, boolean>> = {};
  const subscriptionAuthState: Partial<
    Record<GenerationProviderId, ProviderSubscriptionAuthState>
  > = {
    google: readStoredSubscriptionState('google'),
    grok: readStoredSubscriptionState('xai'),
    chatgpt: readStoredSubscriptionState('codex'),
    codex: 'not_applicable',
    antigravity: 'not_applicable',
    fal: 'not_applicable',
    comfy: 'not_applicable',
    dry_run: 'not_applicable',
  };

  for (const preflight of preflights) {
    secretConfigured[preflight.providerId] = preflight.secretState !== 'missing';
    localRuntimeConfigured[preflight.providerId] =
      preflight.localRuntimeState === 'not_required' || preflight.canAttemptExecution;
  }
  const byId = new Map(preflights.map((preflight) => [preflight.providerId, preflight]));
  subscriptionAuthConfigured.chatgpt = byId.get('chatgpt')?.subscriptionAuthReady ?? false;
  subscriptionAuthConfigured.grok = byId.get('grok')?.subscriptionAuthReady ?? false;
  subscriptionAuthConfigured.google = byId.get('google')?.subscriptionAuthReady ?? false;

  return {
    secretConfigured,
    localRuntimeConfigured,
    subscriptionAuthConfigured,
    subscriptionAuthState,
  };
}

export function createProviderReadinessMaps(
  env: Record<string, string | undefined> = process.env,
  grokRuntime: GrokRuntimeDoctorReport = readGrokRuntimeDoctor(),
  options: {
    codexHttpReady?: boolean;
    grokHttpReady?: boolean;
    antigravityRuntime?: AntigravityRuntimeDoctorReport;
  } = {},
) {
  const secretConfigured: Partial<Record<GenerationProviderId, boolean>> = {};
  const localRuntimeConfigured: Partial<Record<GenerationProviderId, boolean>> = {};
  const subscriptionAuthConfigured: Partial<Record<GenerationProviderId, boolean>> = {};
  const subscriptionAuthState: Partial<
    Record<GenerationProviderId, ProviderSubscriptionAuthState>
  > = {
    google: 'logged_out',
    antigravity: 'not_applicable',
    fal: 'not_applicable',
    comfy: 'not_applicable',
    dry_run: 'not_applicable',
  };

  for (const preflight of readExternalProviderRuntimePreflights(env)) {
    secretConfigured[preflight.providerId] = preflight.secretState !== 'missing';
    localRuntimeConfigured[preflight.providerId] =
      preflight.localRuntimeState === 'not_required' || preflight.canAttemptExecution;
  }

  const googleOAuthReady = safeGoogleOAuthReady(env);
  subscriptionAuthConfigured.google = googleOAuthReady;
  subscriptionAuthState.google = readStoredSubscriptionState('google');
  localRuntimeConfigured.antigravity = Boolean(options.antigravityRuntime?.canRunJobs);
  secretConfigured.antigravity = true;

  const grokHttpReady = options.grokHttpReady ?? safeGrokHttpReady(env);
  const grokPreflight = createGrokRuntimePreflight(grokRuntime, { env, httpReady: grokHttpReady });
  secretConfigured.grok = true;
  localRuntimeConfigured.grok = grokPreflight.canAttemptExecution;
  subscriptionAuthConfigured.grok = grokHttpReady;
  subscriptionAuthState.grok = readStoredSubscriptionState('xai');
  const codexHttpReady = options.codexHttpReady ?? safeCodexHttpReady();
  subscriptionAuthConfigured.chatgpt = codexHttpReady;
  subscriptionAuthState.chatgpt = readStoredSubscriptionState('codex');
  subscriptionAuthState.codex = 'not_applicable';

  return {
    secretConfigured,
    localRuntimeConfigured,
    subscriptionAuthConfigured,
    subscriptionAuthState,
  };
}

function readStoredSubscriptionState(providerId: 'codex' | 'xai' | 'google') {
  try {
    const record = getSubscriptionAuthStore().readProvider(providerId);
    if (isSubscriptionLoggedIn(record)) return 'logged_in' as const;
    if (record.status === 'logged_in' && !record.accessToken) return 'logged_out' as const;
    return record.status;
  } catch {
    return 'logged_out' as const;
  }
}

function safeGoogleOAuthReady(env: Record<string, string | undefined>) {
  try {
    return isGoogleOAuthCredentialReady(undefined, env);
  } catch {
    return false;
  }
}
