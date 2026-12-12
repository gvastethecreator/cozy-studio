import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useT } from '../../lib/i18n';
import type { CodeExtensionListItem } from '../../packages/shared/src/extensionApi/api';
import type { ProviderSecretStatus } from '../../packages/shared/src/providerSecrets';
import { getProviderSecretStatus, removeProviderSecret } from '../../services/studio-api/providers';
import { StudioApiError } from '../../services/studio-api/http';
import { ConfirmationModal } from '../ConfirmationModal';
import { ProviderApiKeyControls } from '../settings/ProviderApiKeyControls';

type ExtensionKey = ProviderSecretStatus & { approvalId: string };
function identity(key: ExtensionKey) {
  return JSON.stringify([key.providerId, key.slot, key.approvalId]);
}

// A provider id and slot may have several retired approvals. Re-read after a mutation
// instead of letting an out-of-order write response replace another slot's status.
export function useExtensionKeys(
  extensions: readonly CodeExtensionListItem[],
  onStale: () => void,
  onProviderChanged: () => void,
) {
  const [keys, setKeys] = useState<ExtensionKey[]>([]);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = () => {
    setRevision((current) => current + 1);
    onProviderChanged();
  };
  useEffect(() => {
    let live = true;
    getProviderSecretStatus()
      .then(({ secrets }) => {
        if (!live) return;
        setKeys(secrets.filter((s): s is ExtensionKey => Boolean(s.approvalId)));
        setFailed(false);
      })
      .catch(() => {
        if (!live) return;
        setKeys([]);
        setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [extensions, revision]);
  const invalidate = () => {
    setKeys([]);
    onStale();
    setRevision((current) => current + 1);
  };
  return { keys, failed, refresh, invalidate };
}

export type ExtensionKeyState = ReturnType<typeof useExtensionKeys>;

export function ActiveExtensionKey({
  state,
  providerId,
  slot,
  approvalId,
}: {
  state: ExtensionKeyState;
  providerId: string;
  slot: string;
  approvalId: string;
}) {
  const { t } = useT();
  const key = state.keys.find(
    (s) =>
      !s.retired && s.approvalId === approvalId && s.providerId === providerId && s.slot === slot,
  );
  if (!key)
    return <p className="text-[color:var(--wb-muted)]">{t('extensions.provider.noSlot')}</p>;
  return (
    <ProviderApiKeyControls
      key={identity(key)}
      status={key}
      onChanged={state.refresh}
      onApprovalChanged={state.invalidate}
      onUncertain={state.refresh}
    />
  );
}

export function RetiredExtensionKeys({ state }: { state: ExtensionKeyState }) {
  const { t } = useT();
  const [selected, setSelected] = useState<ExtensionKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const retired = state.keys.filter((key) => key.retired);
  const current = selected && retired.find((key) => identity(key) === identity(selected));
  if (state.failed)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-xs">
        {t('extensions.provider.readFailed')}
        <Button type="button" size="xs" variant="secondary" onClick={state.refresh}>
          {t('settings.providers.checkAgain')}
        </Button>
      </div>
    );
  if (!retired.length) return null;
  const remove = async () => {
    if (!current || busy) return;
    setSelected(null);
    setBusy(true);
    setFailed(false);
    try {
      await removeProviderSecret(current);
      state.refresh();
    } catch (error) {
      if (error instanceof StudioApiError && error.status === 412) state.invalidate();
      else {
        setFailed(true);
        state.refresh();
      }
    } finally {
      setBusy(false);
    }
  };
  const describe = (key: ExtensionKey) =>
    t('extensions.provider.keyIdentity', {
      provider: key.providerId,
      slot: key.slot,
      policy: key.approvalId.replace(/(.{12})(?=.)/g, '$1\u200b'),
    });
  return (
    <section className="grid gap-(--space-2) text-xs" aria-label={t('extensions.provider.retired')}>
      <h3 className="font-semibold">{t('extensions.provider.retired')}</h3>
      <p className="text-[color:var(--wb-muted)]">{t('extensions.provider.retiredHint')}</p>
      {retired.map((key) => (
        <div
          key={identity(key)}
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] p-(--space-3)"
        >
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <p className="font-medium">
              {key.providerId} · {key.slot} · {t('extensions.provider.noAccess')}
            </p>
            <details className="mt-1 text-[color:var(--wb-muted)]">
              <summary className="cursor-pointer">
                {t('extensions.provider.policy')}{' '}
                <code>
                  {key.approvalId.slice(0, 12)}…{key.approvalId.slice(-6)}
                </code>
              </summary>
              <code className="select-all">{key.approvalId}</code>
            </details>
          </div>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={busy}
            aria-label={t('extensions.provider.removeKey', { key: describe(key) })}
            onClick={() => setSelected(key)}
          >
            {t('settings.apiKey.remove')}
          </Button>
        </div>
      ))}
      {failed && (
        <p role="alert" className="text-[color:var(--wb-danger)]">
          {t('settings.apiKey.removeFailed')}
        </p>
      )}
      <ConfirmationModal
        isOpen={Boolean(current)}
        title={t('extensions.provider.removeTitle')}
        description={current ? describe(current) : ''}
        confirmLabel={t('settings.apiKey.remove')}
        cancelLabel={t('settings.apiKey.cancel')}
        onClose={() => setSelected(null)}
        onConfirm={remove}
      />
    </section>
  );
}
