import {
  PROVIDER_API_KEY_SLOT,
  type ProviderSecretStatus,
} from '../../../../packages/shared/src/providerSecrets';
import { maskSecretHint } from '../auth/googleCredentials';
import { listProviderAdapters, getProviderAdapter } from './registry';
import {
  getProviderSecretStore,
  providerSecretName,
  resolveProviderSecret,
  type ProviderSecretStore,
} from './secretStore';

/** The API key slot a built-in provider lets the user save, or null. */
export function findProviderApiKeySlot(providerId: string, slot: string) {
  const apiKey = getProviderAdapter(providerId)?.apiKey;
  return slot === 'base_url'
    ? apiKey?.address
    : apiKey && slot === PROVIDER_API_KEY_SLOT
      ? apiKey
      : null;
}

/** Store names of every slot Studio can save, for the startup load. */
export function listProviderSecretNames() {
  return listProviderAdapters().flatMap((adapter) =>
    adapter.apiKey
      ? [
          providerSecretName(adapter.manifest.id, PROVIDER_API_KEY_SLOT),
          ...(adapter.apiKey.address ? [providerSecretName(adapter.manifest.id, 'base_url')] : []),
        ]
      : [],
  );
}

/** Store names of the custom providers' key slots, loaded once the database is open. */
export function listCustomProviderSecretNames() {
  return listProviderAdapters().flatMap((adapter) =>
    adapter.manifest.origin === 'custom' && adapter.apiKey
      ? [providerSecretName(adapter.manifest.id, PROVIDER_API_KEY_SLOT)]
      : [],
  );
}

/** Public status of each saved-key slot: source and masked hint, never the value. */
export function listProviderSecretStatus(
  env: Record<string, string | undefined> = process.env,
  store: ProviderSecretStore = getProviderSecretStore(),
): ProviderSecretStatus[] {
  return listProviderAdapters().flatMap((adapter) => {
    if (!adapter.apiKey) return [];
    const providerId = adapter.manifest.id;
    const secret = resolveProviderSecret(
      providerId,
      PROVIDER_API_KEY_SLOT,
      adapter.apiKey.envNames,
      env,
      store,
    );
    const field = adapter.apiKey.address;
    const address =
      field && resolveProviderSecret(providerId, 'base_url', field.envNames, env, store);
    return [
      {
        providerId,
        ...(field && {
          address: {
            providerId,
            slot: 'base_url',
            label: 'Branch address',
            configured: !!address,
            source: address?.source ?? null,
            envName: address?.envName ?? null,
            envNames: field.envNames,
            hint: address ? field.normalize(address.value) : null,
          },
        }),
        slot: PROVIDER_API_KEY_SLOT,
        label: adapter.apiKey.label,
        configured: Boolean(secret),
        source: secret?.source ?? null,
        envName: secret?.envName ?? null,
        envNames: adapter.apiKey.envNames,
        hint: field ? null : maskSecretHint(secret?.value),
      },
    ];
  });
}
