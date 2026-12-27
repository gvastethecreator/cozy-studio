import { readNeonCatalog } from './providers/neon/catalog';
import { Hono } from 'hono';
import type { ReadProviderRuntimeSnapshot } from './providerRuntimeSnapshot';
import type {
  ChatgptCreditSpendPolicy,
  ChatgptModelCreditCost,
  ChatgptUsageStatus,
} from '../../../packages/shared/src/chatgptUsage';
import {
  projectAntigravityUsage,
  projectChatgptUsage,
  type ProviderUsageStatus,
} from '../../../packages/shared/src/providerUsage';
import {
  getProviderManifest,
  listCustomProviderManifests,
  listExtensionProviderManifests,
} from '../../../packages/shared/src/providers/registry';
import {
  UNKNOWN_ANTIGRAVITY_USAGE,
  type AntigravityUsageStatus,
} from '../../../packages/shared/src/antigravityUsage';
import type { OnboardingHostActionResult } from '../../../packages/shared/src/onboardingContracts';
import { applyOnboardingHostAction, OnboardingHostActionError } from './hostTerminal';
import {
  providerSecretInputText,
  validateProviderSecretInput,
} from '../../../packages/shared/src/providerSecrets';
import { getProviderSecretStore, type ProviderSecretStore } from './providers/secretStore';
import type { ExtensionProviderSecrets } from './extensions/host/providerSecrets';
import { findProviderApiKeySlot, listProviderSecretStatus } from './providers/providerSecretStatus';
import { createCustomProviderRoutes, type ProviderPresetSource } from './customProviderRoutes';
import { serverText } from '../../../packages/shared/src/serverMessages';
import { publishEvent } from './events';

/** Provider status waits for each CLI's first probe, so it never reports a checking state. */
const SETTLED_PROVIDERS = ['codex', 'grok', 'antigravity'] as const;

export function createProviderRoutes({
  readProviderRuntimeSnapshot,
  readChatgptUsageStatus,
  readChatgptCreditSpend,
  readChatgptCreditCosts = () => [],
  readAntigravityUsageStatus = async () => UNKNOWN_ANTIGRAVITY_USAGE,
  onConnected,
  refreshAntigravityRuntime,
  launchAntigravityLogin = () =>
    applyOnboardingHostAction({ action: 'antigravity_login', consent: true }),
  secretStore = getProviderSecretStore(),
  extensionSecrets,
  env = process.env,
  providerPresets,
  readComfyServerUrl,
  publish = publishEvent,
}: {
  readProviderRuntimeSnapshot: ReadProviderRuntimeSnapshot;
  readChatgptUsageStatus: () => Promise<ChatgptUsageStatus>;
  readChatgptCreditSpend: () => ChatgptCreditSpendPolicy;
  readChatgptCreditCosts?: () => ChatgptModelCreditCost[];
  readAntigravityUsageStatus?: (options?: { force?: boolean }) => Promise<AntigravityUsageStatus>;
  onConnected?: (providerId: string) => void;
  refreshAntigravityRuntime?: () => Promise<unknown>;
  launchAntigravityLogin?: () => OnboardingHostActionResult;
  secretStore?: ProviderSecretStore;
  extensionSecrets?: ExtensionProviderSecrets;
  env?: Record<string, string | undefined>;
  providerPresets?: ProviderPresetSource;
  readComfyServerUrl?: () => Promise<string | null>;
  publish?: (type: string, payload: unknown) => unknown;
}) {
  const routes = new Hono();

  routes.get('/', async (c) => {
    const snapshot = await readProviderRuntimeSnapshot({ settledFor: SETTLED_PROVIDERS });
    return c.json({
      ...snapshot.capabilities,
      customProviders: listCustomProviderManifests(),
      extensionProviders: listExtensionProviderManifests(),
    });
  });

  routes.route(
    '/custom',
    createCustomProviderRoutes({
      secretStore: () => secretStore,
      presets: providerPresets,
      onConnected,
      readComfyServerUrl,
    }),
  );

  routes.get('/preflight', async (c) => {
    const snapshot = await readProviderRuntimeSnapshot({ settledFor: SETTLED_PROVIDERS });
    const { catalog, message } = await readNeonCatalog(env, secretStore);
    const enabled = catalog.images.filter((m) => !m.locked);
    return c.json({
      providers: snapshot.preflights.map((p) =>
        p.providerId !== 'neon'
          ? p
          : {
              ...p,
              connectionMessage: message,
              neonCatalog: catalog,
              canAttemptExecution: p.canAttemptExecution && enabled.length > 0,
              defaultModel:
                enabled.find((m) => m.id === p.defaultModel)?.id ?? enabled[0]?.id ?? null,
              availableModels: enabled.map((m) => m.id),
              availableModelOptions: enabled.map(({ id, short }) => ({ id, label: short })),
            },
      ),
    });
  });

  const usageReaders: Record<string, (force: boolean) => Promise<ProviderUsageStatus>> = {
    // A fresh read of the ChatGPT window and credits, with the policy intake applies to it and
    // the measured credits per image of each image model.
    chatgpt: async () =>
      projectChatgptUsage(
        await readChatgptUsageStatus(),
        readChatgptCreditSpend(),
        readChatgptCreditCosts(),
      ),
    // Zero-quota read of Antigravity CLI usage windows and G1 credits.
    antigravity: async (force) =>
      projectAntigravityUsage(await readAntigravityUsageStatus({ force })),
  };

  // One usage shape for every provider whose manifest reports usage.
  routes.get('/:id/usage', async (c) => {
    c.header('Cache-Control', 'no-store');
    const providerId = c.req.param('id');
    const read = getProviderManifest(providerId)?.reportsUsage
      ? usageReaders[providerId]
      : undefined;
    if (!read)
      return c.json(
        {
          error: 'This provider reports no usage.',
          code: 'provider_usage_unavailable',
          errorText: serverText('provider.noUsage'),
        },
        404,
      );
    return c.json(await read(c.req.query('force') === '1'));
  });

  // Provider Secrets: status with source and masked hint. Only the Settings UI writes them.
  const listSecrets = async () => [
    ...listProviderSecretStatus(env, secretStore),
    ...((await extensionSecrets?.list()) ?? []),
  ];
  const changed = {
    error: 'Review the provider permissions again.',
    code: 'provider_approval_changed',
    errorText: serverText('provider.approvalChanged'),
  };
  routes.post('/:id/test', async (c) => {
    const slot = findProviderApiKeySlot(c.req.param('id'), 'api_key');
    if (!slot || !('test' in slot) || !slot.test) return c.notFound();
    const result = await slot.test(env, secretStore);
    if (result.ok) onConnected?.(c.req.param('id'));
    return c.json(result);
  });
  routes.get('/secrets', async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ secrets: await listSecrets() });
  });

  routes.put('/:id/secrets/:slot', async (c) => {
    c.header('Cache-Control', 'no-store');
    const providerId = c.req.param('id');
    const slot = c.req.param('slot');
    const extension = providerId.includes('/') ? extensionSecrets : null;
    if (!extension && !findProviderApiKeySlot(providerId, slot))
      return c.json(
        {
          error: 'This provider has no key to save.',
          code: 'unknown_secret',
          errorText: serverText('provider.noKeyToSave'),
        },
        404,
      );
    const contentType = c.req.header('content-type')?.toLowerCase() ?? '';
    if (!contentType.includes('application/json'))
      return c.json(
        {
          error: 'Key updates require Content-Type: application/json.',
          code: 'unsupported_media_type',
          errorText: serverText('provider.jsonContentType'),
        },
        415,
      );
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(
        {
          error: 'Invalid JSON request body.',
          code: 'invalid_json',
          errorText: serverText('provider.invalidJson'),
        },
        400,
      );
    }
    const value = (body as { value?: unknown } | null)?.value;
    const issue = typeof value === 'string' ? validateProviderSecretInput(value) : 'Enter a key.';
    const issueText =
      typeof value === 'string' ? providerSecretInputText(value) : serverText('secret.empty');
    if (issue || typeof value !== 'string' || (extension && /[^\x21-\x7e]/.test(value.trim())))
      return c.json(
        {
          error: issue ?? 'Enter a key.',
          code: 'invalid_secret',
          errorText: issue ? issueText : serverText('secret.empty'),
        },
        400,
      );
    try {
      if (extension) {
        if (!(await extension.change(providerId, slot, c.req.header('If-Match'), value.trim())))
          return c.json(changed, 412);
      } else {
        const field = findProviderApiKeySlot(providerId, slot);
        const normalized =
          field && 'normalize' in field ? field.normalize(value.trim()) : value.trim();
        if (!normalized)
          return c.json(
            { error: 'Invalid gateway address.', errorText: serverText('neon.address') },
            400,
          );
        await secretStore.save(providerId, slot, normalized);
      }
    } catch {
      return c.json(
        {
          error: 'Studio could not save the key.',
          code: 'secret_store_unavailable',
          errorText: serverText('provider.keySaveFailed'),
        },
        503,
      );
    }
    const secrets = await listSecrets();
    const providerSecrets = secrets.filter((secret) => secret.providerId === providerId);
    const ready =
      providerSecrets.length > 0 && providerSecrets.every((secret) => secret.configured);
    publish('provider.credentials_updated', { providerId, ready });
    return c.json({ secrets });
  });

  routes.delete('/:id/secrets/:slot', async (c) => {
    c.header('Cache-Control', 'no-store');
    const providerId = c.req.param('id');
    const slot = c.req.param('slot');
    const extension = providerId.includes('/') ? extensionSecrets : null;
    if (!extension && !findProviderApiKeySlot(providerId, slot))
      return c.json(
        {
          error: 'This provider has no key to remove.',
          code: 'unknown_secret',
          errorText: serverText('provider.noKeyToRemove'),
        },
        404,
      );
    try {
      if (extension) {
        if (
          !(await extension.change(
            providerId,
            slot,
            c.req.header('If-Match'),
            null,
            c.req.query('retired') === 'true',
          ))
        )
          return c.json(changed, 412);
      } else await secretStore.remove(providerId, slot);
    } catch {
      return c.json(
        {
          error: 'Studio could not remove the key.',
          code: 'secret_store_unavailable',
          errorText: serverText('provider.keyRemoveFailed'),
        },
        503,
      );
    }
    const secrets = await listSecrets();
    publish('provider.credentials_updated', { providerId, ready: false });
    return c.json({ secrets });
  });

  routes.post('/antigravity/refresh', async (c) => {
    c.header('Cache-Control', 'no-store');
    await refreshAntigravityRuntime?.();
    const [snapshot, usage] = await Promise.all([
      readProviderRuntimeSnapshot({ settledFor: SETTLED_PROVIDERS }),
      readAntigravityUsageStatus({ force: true }),
    ]);
    if (snapshot.capabilities.providers.some((p) => p.providerId === 'antigravity' && p.canExecute))
      onConnected?.('antigravity');
    return c.json({
      capabilities: snapshot.capabilities,
      preflights: snapshot.preflights,
      usage,
    });
  });

  routes.post('/antigravity/login', async (c) => {
    c.header('Cache-Control', 'no-store');
    const contentType = c.req.header('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return c.json(
        {
          error: 'Antigravity login requires a JSON request body with consent.',
          errorText: serverText('provider.antigravityConsentBody'),
        },
        415,
      );
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json(
        { error: 'Invalid JSON request body.', errorText: serverText('provider.invalidJson') },
        400,
      );
    }
    if (!body || typeof body !== 'object' || (body as { consent?: unknown }).consent !== true) {
      return c.json(
        {
          error: 'Explicit user consent is required to open the Antigravity login terminal.',
          errorText: serverText('provider.antigravityConsent'),
        },
        400,
      );
    }
    try {
      return c.json(launchAntigravityLogin());
    } catch (error) {
      if (error instanceof OnboardingHostActionError) {
        return c.json(error.body, error.status as 400 | 500);
      }
      return c.json(
        {
          error:
            error instanceof Error
              ? error.message
              : 'Could not open a terminal for Antigravity login.',
          errorText:
            error instanceof Error ? undefined : serverText('provider.antigravityTerminalFailed'),
        },
        500,
      );
    }
  });

  return routes;
}
