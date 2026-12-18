/**
 * Codes for the server texts that the web client shows in the UI language: provider status,
 * sign-in, first setup and settings. The server keeps its English text for agents and logs and
 * adds a `ServerText` next to it; the client renders the `server.<code>` dictionary entry, so
 * typecheck fails while a code has no entry. Params hold names, numbers and paths, never a
 * secret, an account email or a sign-in URL.
 */
export type ServerMessageCode =
  // Readiness detail of each provider
  | 'detail.chatgpt.active'
  | 'detail.chatgpt.planned'
  | 'detail.chatgpt.missing'
  | 'detail.codex.active'
  | 'detail.codex.planned'
  | 'detail.codex.missing'
  | 'detail.grok.active'
  | 'detail.grok.subscription'
  | 'detail.grok.planned'
  | 'detail.grok.missing'
  | 'detail.antigravity.active'
  | 'detail.antigravity.planned'
  | 'detail.antigravity.missing'
  | 'detail.google.active'
  | 'detail.google.subscription'
  | 'detail.google.planned'
  | 'detail.google.missing'
  | 'detail.openai.active'
  | 'detail.openai.planned'
  | 'detail.openai.missing'
  | 'detail.fal.active'
  | 'detail.fal.planned'
  | 'detail.fal.missing'
  | 'detail.replicate.active'
  | 'detail.replicate.planned'
  | 'detail.replicate.missing'
  | 'detail.comfy.active'
  | 'detail.comfy.planned'
  | 'detail.comfy.missing'
  | 'detail.comfy.off'
  | 'detail.comfy.incomplete'
  | 'detail.dry_run.active'
  | 'detail.customComfy.ready'
  | 'detail.custom.ready'
  | 'detail.custom.missing'
  | 'detail.extension.active'
  | 'detail.extension.planned'
  | 'detail.extension.missing'
  // Preflight diagnostics and provider routes
  | 'provider.secretMissing'
  | 'provider.secretMissingEnv'
  | 'provider.endpointMissing'
  | 'provider.endpointSourceMissing'
  | 'provider.endpointInvalid'
  | 'provider.configMissing'
  | 'provider.googleKeyInEnv'
  | 'provider.googleKeySaved'
  | 'provider.googleOauthReady'
  | 'provider.googleOauthRefreshFailed'
  | 'provider.googleOauthDisconnected'
  | 'provider.googleNeedsKey'
  | 'provider.codexReadyLive'
  | 'provider.notRegistered'
  | 'provider.blocked'
  | 'provider.blockedNotRegisteredDetail'
  | 'provider.noUsage'
  | 'provider.approvalChanged'
  | 'provider.noKeyToSave'
  | 'provider.noKeyToRemove'
  | 'provider.jsonContentType'
  | 'provider.invalidJson'
  | 'provider.keySaveFailed'
  | 'provider.keyRemoveFailed'
  | 'provider.antigravityConsentBody'
  | 'provider.antigravityConsent'
  | 'provider.antigravityTerminalFailed'
  | 'secret.empty'
  | 'secret.tooLong'
  | 'secret.spaces'
  // Codex, Grok and Antigravity runtime doctors
  | 'codex.ready'
  | 'codex.checking'
  | 'codex.legacy'
  | 'codex.legacyAction'
  | 'codex.unavailable'
  | 'codex.unavailableDetail'
  | 'codex.unavailableAction'
  | 'codex.unsupported'
  | 'codex.unsupportedAction'
  | 'grok.ready'
  | 'grok.checking'
  | 'grok.installAndLogin'
  | 'grok.unavailable'
  | 'grok.unavailableAction'
  | 'grok.unverified'
  | 'grok.unverifiedAction'
  | 'grok.imagineMissing'
  | 'grok.imagineMissingAction'
  | 'grok.outdated'
  | 'grok.outdatedAction'
  | 'grok.headless'
  | 'grok.headlessAction'
  | 'grok.loginRequired'
  | 'grok.loginRequiredAction'
  | 'grok.noModel'
  | 'grok.noModelAction'
  | 'antigravity.ready'
  | 'antigravity.checking'
  | 'antigravity.installAndLogin'
  | 'antigravity.unavailable'
  | 'antigravity.unavailableAction'
  | 'antigravity.outdated'
  | 'antigravity.outdatedAction'
  | 'antigravity.headless'
  | 'antigravity.headlessAction'
  | 'antigravity.loginRequired'
  | 'antigravity.loginRequiredAction'
  | 'antigravity.noModel'
  | 'antigravity.noModelAction'
  // Custom provider connection test and editor
  | 'custom.missingKey'
  | 'custom.unauthorized'
  | 'custom.noModelList'
  | 'custom.httpError'
  | 'custom.connected'
  | 'custom.connectedMissingModel'
  | 'custom.comfyConnected'
  | 'custom.comfyConnectedModels'
  | 'custom.timeout'
  | 'custom.unreachable'
  | 'custom.workflowMissing'
  | 'custom.comfyMissingNodes'
  | 'custom.comfyTooOld'
  | 'custom.comfyNotRunning'
  | 'custom.comfyReady'
  | 'custom.comfyMissingModels'
  | 'custom.workflowNotExport'
  | 'custom.workflowEditorFile'
  | 'custom.workflowNodes'
  | 'custom.comfyApiWorkflow'
  | 'custom.comfyNodeMissing'
  | 'custom.comfyPartnerNode'
  | 'custom.comfyNodeInput'
  | 'custom.comfyInputUnavailable'
  | 'custom.workflowTooLarge'
  | 'custom.chooseWorkflow'
  | 'custom.presetIds'
  | 'custom.presetUnavailable'
  | 'custom.chooseName'
  | 'custom.invalid'
  | 'custom.sendJson'
  | 'custom.exists'
  | 'custom.notFound'
  | 'custom.comfyNotFound'
  // Sign-in
  | 'auth.jsonContentType'
  | 'auth.invalidJson'
  | 'auth.invalidGooglePayload'
  | 'auth.unknownProvider'
  | 'auth.failed'
  | 'auth.storeNotWritable'
  | 'auth.alreadySignedIn'
  | 'auth.signInFailed'
  | 'auth.chatgptRateLimited'
  | 'auth.chatgptCodeFailed'
  | 'auth.chatgptCodeIncomplete'
  | 'auth.chatgptPollFailed'
  | 'auth.chatgptPollIncomplete'
  | 'auth.chatgptExchangeFailed'
  | 'auth.chatgptTimeout'
  | 'auth.xaiCodeFailed'
  | 'auth.xaiCodeIncomplete'
  | 'auth.xaiTimeout'
  | 'auth.xaiPollFailed'
  | 'auth.xaiFailed'
  | 'auth.googleTimeout'
  | 'auth.googleCallbackTooLong'
  | 'auth.googleCallbackState'
  | 'auth.googleDenied'
  | 'auth.googleCallbackCode'
  | 'auth.googleExchangeFailed'
  | 'auth.googleExchangeStatus'
  | 'auth.googleListenerFailed'
  | 'auth.responseTooLarge'
  | 'auth.googleConfigField'
  | 'auth.googleEndpointInvalid'
  | 'auth.googleEndpointInsecure'
  | 'auth.refreshInvalid'
  | 'auth.noAccessToken'
  | 'auth.unsupportedTokenType'
  | 'auth.invalidRefreshToken'
  | 'auth.refreshTimeout'
  | 'auth.refreshUnreachable'
  | 'auth.codexRefreshRateLimited'
  | 'auth.codexRefreshFailed'
  | 'auth.xaiRefreshFailed'
  | 'auth.googleRefreshFailed'
  | 'auth.signInRequired'
  | 'auth.missingRefreshToken'
  | 'auth.signInCancelled'
  | 'auth.tokenRejected'
  | 'auth.storeInvalidField'
  | 'auth.storeInvalidRecord'
  | 'auth.storeCorrupted'
  | 'auth.storeUnsupported'
  | 'google.fieldNotString'
  | 'google.fieldInvalid'
  | 'google.storeCorrupted'
  | 'google.storeUnsupported'
  | 'google.storeNotWritable'
  | 'google.enterKey'
  | 'google.unreachable'
  | 'google.keyRejected'
  | 'google.keyRejectedStatus'
  | 'google.verifyFailed'
  // First setup and Settings
  | 'setup.pathNotAbsolute'
  | 'setup.consentRequired'
  | 'setup.cloudSync'
  | 'setup.writingBootstrap'
  | 'setup.wroteEnv'
  | 'setup.initializing'
  | 'setup.initialized'
  | 'setup.installing'
  | 'setup.installed'
  | 'setup.depsPresent'
  | 'setup.failed'
  | 'setup.refreshing'
  | 'setup.finished'
  | 'settings.invalidBody'
  | 'settings.saveFailed'
  | 'settings.outputNotAbsolute'
  | 'settings.templateEmpty'
  | 'settings.templateTooLong'
  | 'settings.templateCharacters'
  | 'settings.templateUnknownToken'
  | 'settings.templateBraces'
  // Wildcard lists: import and save
  | 'wildcard.tooLarge'
  | 'wildcard.depth'
  | 'wildcard.plainYaml'
  | 'wildcard.syntax'
  | 'wildcard.entryLine'
  | 'wildcard.weight'
  | 'wildcard.duplicate'
  | 'wildcard.structure'
  | 'wildcard.entries'
  | 'wildcard.noLists'
  | 'wildcard.zip'
  | 'wildcard.name'
  | 'wildcard.collectionName'
  | 'wildcard.encoding'
  | 'wildcard.totals'
  // Why the update window cannot install or restart
  | 'update.busy'
  | 'update.launcher'
  | 'update.dataFolder'
  | 'update.noGit'
  | 'update.offline'
  // The ComfyUI launcher: a start that did not work, and a stop that needs a yes
  | 'comfyLaunch.noAnswer'
  | 'comfyLaunch.exited'
  | 'comfyLaunch.noPython'
  | 'comfyLaunch.failed'
  | 'comfyLaunch.queueBusy'
  | 'comfyLaunch.logGone'
  | 'comfyLaunch.logOpenFailed';

export interface ServerText {
  code: ServerMessageCode;
  params?: Record<string, string | number>;
}

export function serverText(
  code: ServerMessageCode,
  params?: Record<string, string | number>,
): ServerText {
  return params ? { code, params } : { code };
}

/** An error that keeps its English message and names the text the client shows for it. */
export function withServerText<E extends Error>(error: E, text: ServerText): E {
  return Object.assign(error, { text });
}

export function errorServerText(error: unknown): ServerText | undefined {
  return error instanceof Error ? (error as Error & { text?: ServerText }).text : undefined;
}

export type ReadinessTexts = Partial<
  Record<'active' | 'subscription' | 'planned' | 'missing', ServerText>
>;

/** The texts of a built-in provider's readiness details, keyed by the provider id. */
export function builtInReadinessTexts(providerId: string): ReadinessTexts | undefined {
  const codes = BUILT_IN_DETAIL_CODES[providerId];
  if (!codes) return undefined;
  return Object.fromEntries(
    Object.entries(codes).map(([variant, code]) => [variant, { code }]),
  ) as ReadinessTexts;
}

const BUILT_IN_DETAIL_CODES: Record<
  string,
  Partial<Record<keyof ReadinessTexts, ServerMessageCode>>
> = {
  chatgpt: {
    active: 'detail.chatgpt.active',
    planned: 'detail.chatgpt.planned',
    missing: 'detail.chatgpt.missing',
  },
  codex: {
    active: 'detail.codex.active',
    planned: 'detail.codex.planned',
    missing: 'detail.codex.missing',
  },
  grok: {
    active: 'detail.grok.active',
    subscription: 'detail.grok.subscription',
    planned: 'detail.grok.planned',
    missing: 'detail.grok.missing',
  },
  antigravity: {
    active: 'detail.antigravity.active',
    planned: 'detail.antigravity.planned',
    missing: 'detail.antigravity.missing',
  },
  google: {
    active: 'detail.google.active',
    subscription: 'detail.google.subscription',
    planned: 'detail.google.planned',
    missing: 'detail.google.missing',
  },
  openai: {
    active: 'detail.openai.active',
    planned: 'detail.openai.planned',
    missing: 'detail.openai.missing',
  },
  fal: {
    active: 'detail.fal.active',
    planned: 'detail.fal.planned',
    missing: 'detail.fal.missing',
  },
  replicate: {
    active: 'detail.replicate.active',
    planned: 'detail.replicate.planned',
    missing: 'detail.replicate.missing',
  },
  comfy: {
    active: 'detail.comfy.active',
    planned: 'detail.comfy.planned',
    missing: 'detail.comfy.missing',
  },
  dry_run: {
    active: 'detail.dry_run.active',
    planned: 'detail.dry_run.active',
    missing: 'detail.dry_run.active',
  },
};
