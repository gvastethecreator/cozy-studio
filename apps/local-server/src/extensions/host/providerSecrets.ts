import type { ProviderSecretStatus } from '../../../../../packages/shared/src/providerSecrets';
import { maskSecretHint } from '../../auth/googleCredentials';
import { providerSecretName, type ProviderSecretStore } from '../../providers/secretStore';
import type { ExtensionHost } from './extensionHost';
import { sameSecret, type ExtensionSecretReceipt, type ExtensionTrustStore } from './trustStore';

type Slot = Omit<ExtensionSecretReceipt, 'source'>;
function namespace(slot: Slot) {
  return 'extension/' + slot.approvalId + '/' + slot.providerId;
}

export type ExtensionProviderSecrets = ReturnType<typeof createExtensionProviderSecrets>;

/** Only Settings can change these slots. Keep old receipts until explicit, verified deletion. */
export function createExtensionProviderSecrets(
  trust: ExtensionTrustStore,
  host: Pick<ExtensionHost, 'listApprovedProviders'>,
  store: ProviderSecretStore,
) {
  let queue = Promise.resolve();
  let changing: string | null = null;
  function exclusive<T>(operation: () => Promise<T>) {
    const next = queue.then(operation);
    queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
  async function active() {
    const policies = await host.listApprovedProviders();
    return policies.flatMap(({ approvalId, providers }) =>
      providers.flatMap(({ descriptor, credentials }) =>
        credentials.map(({ slot }) => ({ approvalId, providerId: descriptor.id, slot })),
      ),
    );
  }
  function read(entry: ExtensionSecretReceipt) {
    const key = store.read(namespace(entry), entry.slot);
    return key?.source === entry.source ? key : null;
  }
  const status = (
    entry: Slot,
    receipt: ExtensionSecretReceipt | undefined,
    retired: boolean,
  ): ProviderSecretStatus => {
    const key = receipt ? read(receipt) : null;
    return {
      providerId: entry.providerId,
      slot: entry.slot,
      approvalId: entry.approvalId,
      retired,
      ...(receipt && { receipt: true }),
      label: entry.slot,
      configured: !!key,
      source: key?.source ?? null,
      envName: null,
      envNames: [],
      hint: retired ? null : maskSecretHint(key?.value),
    };
  };
  return {
    executionId(providerId: string, policyId: string) {
      if (changing === providerId) return null;
      const decision = trust.get(providerId.split('/')[0]);
      return decision?.enabled && decision.providerApprovalId === policyId
        ? (decision.providerExecutionIds?.[providerId] ?? null)
        : null;
    },
    read(providerId: string, slot: string, approvalId?: string) {
      if (!approvalId || changing === providerId) return null;
      const receipt = trust
        .read()
        .providerSecrets.find((r) => sameSecret(r, { providerId, slot, approvalId }));
      return receipt ? read(receipt) : null;
    },
    load: () =>
      exclusive(async () => {
        const names = trust
          .read()
          .providerSecrets.map((entry) => providerSecretName(namespace(entry), entry.slot));
        if (names.length) await store.load(names);
      }),
    list: () =>
      exclusive(async () => {
        const slots = await active();
        const receipts = trust.read().providerSecrets;
        return [
          ...slots.map((slot) =>
            status(
              slot,
              receipts.find((r) => sameSecret(r, slot)),
              false,
            ),
          ),
          ...receipts
            .filter((r) => !slots.some((slot) => sameSecret(r, slot)))
            .map((r) => status(r, r, true)),
        ];
      }),
    change: (
      providerId: string,
      slot: string,
      ifMatch: string | undefined,
      value: string | null,
      retired = false,
    ) =>
      exclusive(async () => {
        if (!ifMatch || !/^"[a-f0-9]{64}"$/.test(ifMatch)) return false;
        const entry = { providerId, slot, approvalId: ifMatch.slice(1, -1) };
        const current = (await active()).some((s) => sameSecret(s, entry));
        const receipt = trust.read().providerSecrets.find((r) => sameSecret(r, entry));
        if (value === null) {
          if (current === retired) return false;
          if (!receipt) return current;
        } else if (!current) return false;
        const target = receipt ?? { ...entry, source: store.preferredSource };
        if (current) changing = providerId;
        try {
          if (current) trust.beginSecretChange(target);
          if (value === null) {
            await store.remove(namespace(entry), slot, target.source);
            trust.forgetSecret(target);
            return true;
          }
          await store.save(namespace(entry), slot, value, target.source);
          return (await active()).some((s) => sameSecret(s, entry));
        } finally {
          changing = null;
        }
      }),
  };
}
