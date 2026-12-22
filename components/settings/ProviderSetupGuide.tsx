import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useT } from '../../lib/i18n';
import { providerGuides } from '../../lib/providerSetup';
import { localizedServerText } from '../../lib/serverText';
import type {
  ProviderSecretStatus,
  ProviderSecretStatusResponse,
} from '../../packages/shared/src/providerSecrets';
import type { ServerText } from '../../packages/shared/src/serverMessages';
import { testProviderConnection, saveProviderSecret } from '../../services/studio-api/providers';

export function ProviderSetupGuide({
  providerId,
  status,
  onChanged,
  onChecked,
  initialResult,
}: {
  providerId: string;
  status?: ProviderSecretStatus;
  onChanged?: (next: ProviderSecretStatusResponse) => void;
  onChecked?: () => void;
  initialResult?: ServerText;
}) {
  const { t } = useT();
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState<{
    status: ProviderSecretStatus;
    message: ServerText;
  } | null>(null);
  const guide = providerGuides[providerId];
  if (!guide) return null;
  const address = status?.address;
  const complete = !!(status?.configured && address?.hint);
  const result = complete
    ? checked?.status === status
      ? checked.message
      : initialResult
    : undefined;
  const success = !!result && result.code === guide.connected;
  const card = !!result && result.code === guide.requiresCard;
  const needsKey = !!result && guide.replaceKey?.includes(result.code);
  const showSteps = !success;
  const done = {
    project: !!address?.hint || !!status?.configured,
    address: !!address?.hint,
    key: !!status?.configured && !needsKey,
    country: complete && !!result && !card && !needsKey,
    check: success,
    paste: false,
  };
  const current = guide.steps.findIndex((s) => !done[s.needs] && (s.needs !== 'country' || card));
  const fix = result && !success && guide.fix?.(result.code);
  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(
        t(guide.prompt, { name: guide.name, docs: guide.docs, step: t(guide.steps[0].label) }),
      );
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
  };
  const connect = async (raw?: string) => {
    if (!status || !address || busy || !onChanged) return;
    setError('');
    setChecked(null);
    let target = status;
    let saved: ProviderSecretStatusResponse | undefined;
    setBusy(true);
    try {
      if (raw !== undefined) {
        setValue('');
        const parts = guide.parse?.(raw);
        if (!parts) {
          setError(t('setup.invalid'));
          return;
        }
        if (
          (parts.base_url && address.source === 'env') ||
          (parts.api_key && status.source === 'env')
        ) {
          setError(t('setup.env'));
          return;
        }
        if (parts.base_url) saved = await saveProviderSecret(address, parts.base_url);
        if (parts.api_key) saved = await saveProviderSecret(status, parts.api_key);
        target = saved?.secrets.find((s) => s.providerId === providerId) ?? status;
      }
      if (target.configured && target.address?.hint) {
        const { message } = await testProviderConnection(providerId);
        setChecked({ status: target, message });
        if (!saved) onChecked?.();
      }
    } catch {
      setError(
        t(
          raw === undefined || (saved && target.configured && target.address?.hint)
            ? 'server.neon.failed'
            : 'settings.apiKey.saveFailed',
        ),
      );
    } finally {
      if (saved) onChanged(saved);
      setBusy(false);
    }
  };
  return (
    <div className="grid min-w-0 gap-3 text-xs leading-relaxed" data-setup={providerId}>
      {showSteps && (
        <>
          <ol className="grid gap-1">
            {guide.steps.map(({ label, href, needs }, index) => {
              const state = done[needs] ? 'ready' : current === index ? 'current' : 'next';
              const description = t(
                state === 'ready'
                  ? 'setup.ready'
                  : state === 'current'
                    ? 'setup.current'
                    : 'setup.next',
              );
              return (
                <li key={needs} className="flex items-baseline gap-2" data-state={state}>
                  <span
                    aria-label={description}
                    data-tooltip={description}
                    className={`inline-flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] tabular-nums ${state === 'current' ? 'bg-[var(--wb-ink)] text-[var(--wb-panel)]' : 'border-[var(--wb-line)] text-[var(--wb-muted)]'}`}
                  >
                    {state === 'ready' ? '✓' : index + 1}
                  </span>
                  {href ? (
                    <a
                      className="min-w-0 hover:underline underline-offset-2 [overflow-wrap:anywhere]"
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t(label)}{' '}
                      <span aria-hidden="true" className="text-[var(--wb-muted)]">
                        ↗
                      </span>
                    </a>
                  ) : (
                    <span>{t(label)}</span>
                  )}
                </li>
              );
            })}
          </ol>
          <div>
            <Button
              type="button"
              size="sm"
              className="h-auto max-w-full whitespace-normal"
              variant="outline"
              onClick={() => void copyPrompt()}
            >
              {t(copy === 'copied' ? 'setup.copied' : 'setup.copy')}
            </Button>
          </div>
          {copy === 'failed' && (
            <span role="alert" className="settings-field-error">
              {t('setup.failed')}
            </span>
          )}
        </>
      )}
      {address && status && (
        <>
          {(!complete || needsKey) && (address.source !== 'env' || status.source !== 'env') && (
            <form
              className="grid min-w-0 gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                void connect(value);
              }}
            >
              <label className="grid gap-1">
                {t('setup.paste')}
                <Input
                  className="border-[var(--wb-muted)]"
                  type="password"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={busy}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  onPaste={(e) => {
                    e.preventDefault();
                    void connect(e.clipboardData.getData('text/plain'));
                  }}
                />
              </label>
              {value && (
                <div>
                  <Button disabled={busy} size="sm" type="submit">
                    {t('setup.save')}
                  </Button>
                </div>
              )}
            </form>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {complete && (
              <Button
                variant="outline"
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => void connect()}
              >
                {t(busy ? 'neon.testing' : 'neon.test')}
              </Button>
            )}
            <span
              role="status"
              className={
                error || (!busy && result && !success)
                  ? 'settings-field-error'
                  : 'settings-google-meta'
              }
            >
              {error ||
                (busy
                  ? complete
                    ? null
                    : t('neon.testing')
                  : result
                    ? localizedServerText(result, t('server.neon.failed'))
                    : !status.configured
                      ? t('server.neon.key')
                      : !address.hint
                        ? t('server.neon.address')
                        : '')}
            </span>
            {!busy && !error && fix && (
              <a className="underline" href={fix} target="_blank" rel="noopener noreferrer">
                {t('setup.help')}
              </a>
            )}
          </div>
        </>
      )}
    </div>
  );
}
