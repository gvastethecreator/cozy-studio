import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  IconCheck,
  IconCircleCheckFilled,
  IconClipboard,
  IconCopy,
  IconExternalLink,
  IconLoader2,
} from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useT } from '../../lib/i18n';
import { providerGuides } from '../../lib/providerSetup';
import { localizedServerText } from '../../lib/serverText';
import type {
  ProviderSecretStatus,
  ProviderSecretStatusResponse,
} from '../../packages/shared/src/providerSecrets';
import type { ServerText } from '../../packages/shared/src/serverMessages';
import { testProviderConnection, saveProviderSecret } from '../../services/studio-api/providers';
import { WidgetNotice } from '../shell/widgetParts';
import { SettingsInfo } from './SettingsLayout';

const STEP_LABELS = {
  ready: 'setup.ready',
  current: 'setup.current',
  next: 'setup.next',
} as const;
const PASTE_LABELS = {
  both: 'setup.paste',
  address: 'setup.pasteAddress',
  key: 'setup.pasteToken',
} as const;
const PASTE_EXAMPLES = {
  both: 'https://br-…neon.tech  nt_live_…',
  address: 'https://br-…neon.tech',
  key: 'nt_live_…',
} as const;
const UNDER_WHEN_NARROW =
  'col-span-2 col-start-2 mt-2 justify-self-start @md:col-span-1 @md:col-start-3 @md:row-start-1 @md:mt-0 @md:justify-self-end';

/**
 * How to connect a provider, step by step. The current step stands out and holds what to do now:
 * its link, the field to paste in, or the check with its answer.
 */
export function ProviderSetupGuide({
  providerId,
  status,
  onChanged,
  onChecked,
  initialResult,
  pasteInfo,
  children,
}: {
  providerId: string;
  status?: ProviderSecretStatus;
  onChanged?: (next: ProviderSecretStatusResponse) => void;
  onChecked?: () => void;
  initialResult?: ServerText;
  /** Where the credential goes, beside the step that asks for it. */
  pasteInfo?: ReactNode;
  /** The key form, for a provider with one key; it sits in the step that asks for it. */
  children?: ReactNode;
}) {
  const { t } = useT();
  const input = useRef<HTMLInputElement>(null);
  const test = useRef<HTMLButtonElement>(null);
  const [refocus, setRefocus] = useState(false);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState<{
    status: ProviderSecretStatus;
    message: ServerText;
  } | null>(null);
  // A paste turns the field off while it saves. Then focus goes back to it, for the other value,
  // or on to the check when nothing is missing.
  useEffect(() => {
    if (busy || !refocus) return;
    (input.current ?? test.current)?.focus();
    setRefocus(false);
  }, [busy, refocus]);
  const guide = providerGuides[providerId];
  if (!guide) return null;
  const address = status?.address;
  const complete = !!(status?.configured && address?.hint);
  const known = checked && checked.status === status ? checked.message : initialResult;
  const result = complete && known?.code !== guide.noKey ? known : undefined;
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
    setRefocus(raw !== undefined);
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
  const fieldOpen =
    address &&
    status &&
    (!complete || needsKey) &&
    (address.source !== 'env' || status.source !== 'env');
  // The field sits in the step whose value is missing; one paste can hold both.
  const fieldAt = done.key && !done.address ? 'address' : 'key';
  const missing = !done.address && !done.key ? 'both' : fieldAt;
  const problem =
    error ||
    (result && !success
      ? // Its text sends the user to Settings, and this is Settings.
        result.code === 'neon.expired'
        ? t('setup.expired')
        : localizedServerText(result, t('server.neon.failed'))
      : '');
  const problemAt = error
    ? fieldOpen
      ? fieldAt
      : 'check'
    : needsKey
      ? 'key'
      : card
        ? 'country'
        : 'check';
  const testButton = complete && (
    <Button
      ref={test}
      type="button"
      size="sm"
      variant={success || needsKey ? 'secondary' : 'default'}
      className={success ? undefined : UNDER_WHEN_NARROW}
      disabled={busy}
      onClick={() => void connect()}
    >
      {busy ? (
        <IconLoader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
      ) : null}
      {t(busy ? 'neon.testing' : 'neon.test')}
    </Button>
  );
  const notice = (href?: string) =>
    problem && !busy ? (
      <WidgetNotice tone={card && !error ? 'warning' : 'danger'}>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="min-w-0 flex-1 basis-48">{problem}</span>
          {!error && fix && fix !== href ? (
            <a
              className="shrink-0 underline underline-offset-2"
              href={fix}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('setup.help')}
            </a>
          ) : null}
        </span>
      </WidgetNotice>
    ) : null;
  const field = fieldOpen ? (
    <form
      className="grid min-w-0 gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        void connect(value);
      }}
    >
      <span className="flex items-center gap-1 font-medium text-[color:var(--wb-ink)]">
        <label htmlFor={`setup-${providerId}`}>{t(PASTE_LABELS[missing])}</label>
        <SettingsInfo label={guide.name} text={t('settings.apiKey.hint')} />
      </span>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Input
          ref={input}
          id={`setup-${providerId}`}
          containerClassName="min-w-0 flex-1 basis-56"
          className="font-mono"
          leading={
            busy ? (
              <IconLoader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            ) : (
              <IconClipboard aria-hidden="true" />
            )
          }
          type="password"
          placeholder={busy ? t('neon.testing') : PASTE_EXAMPLES[missing]}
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
        {value && (
          <Button disabled={busy} size="sm" type="submit">
            {t('setup.save')}
          </Button>
        )}
      </div>
    </form>
  ) : null;
  return (
    <div
      className="@container grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 text-xs leading-relaxed"
      data-setup={providerId}
    >
      <span role="status" className="sr-only">
        {busy ? t('neon.testing') : problem || (success ? localizedServerText(result, '') : '')}
      </span>
      {showSteps ? (
        <>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="min-w-0 flex-1 basis-32 text-sm font-semibold text-[color:var(--wb-ink)]">
              {t('setup.title', { name: guide.name })}
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              data-tooltip={t('setup.copyNote')}
              onClick={() => void copyPrompt()}
            >
              {copy === 'copied' ? (
                <IconCheck aria-hidden="true" />
              ) : (
                <IconCopy aria-hidden="true" />
              )}
              {t(copy === 'copied' ? 'setup.copied' : 'setup.copy')}
            </Button>
          </div>
          {copy === 'failed' && (
            <span role="alert" className="settings-field-error">
              {t('setup.failed')}
            </span>
          )}
          <ol className="grid min-w-0 gap-1">
            {guide.steps.map(({ label, href, needs }, index) => {
              const state = done[needs] ? 'ready' : current === index ? 'current' : 'next';
              const isCurrent = state === 'current';
              const body = (
                <>
                  {needs === problemAt ? notice(href) : null}
                  {needs === fieldAt ? field : needs === 'paste' ? children : null}
                </>
              );
              return (
                <li
                  key={needs}
                  data-state={state}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={cn(
                    'grid min-w-0 grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-2 rounded-[var(--wb-radius)] px-2.5 py-2 @md:items-center @md:gap-x-3',
                    isCurrent && 'bg-[color:var(--accent-tint)]',
                  )}
                >
                  <span
                    className={cn(
                      'grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums',
                      state === 'ready'
                        ? 'text-[color:var(--wb-success)]'
                        : isCurrent
                          ? 'bg-[var(--signal)] text-[var(--signal-foreground)]'
                          : 'text-[color:var(--wb-muted)] shadow-[inset_0_0_0_1px_var(--wb-control-border)]',
                    )}
                  >
                    {state === 'ready' ? (
                      <IconCircleCheckFilled aria-hidden="true" className="size-5" />
                    ) : (
                      <span aria-hidden="true">{index + 1}</span>
                    )}
                    <span className="sr-only">{t(STEP_LABELS[state])}</span>
                  </span>
                  <span
                    className={cn(
                      'flex min-w-0 items-center gap-1 [overflow-wrap:anywhere]',
                      (isCurrent || !href) && 'col-span-2 @md:col-span-1',
                      isCurrent
                        ? 'font-medium text-[color:var(--wb-ink)]'
                        : 'text-[color:var(--wb-muted)]',
                    )}
                  >
                    <span className="min-w-0">{t(label)}</span>
                    {needs === 'paste' ? pasteInfo : null}
                  </span>
                  {href ? (
                    <Button
                      variant={isCurrent ? 'secondary' : 'ghost'}
                      size="sm"
                      // Narrow: a button with words goes under the step, so the step stays readable.
                      className={isCurrent ? UNDER_WHEN_NARROW : '-my-1 @md:my-0'}
                      asChild
                    >
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${t('setup.open')}: ${t(label)}`}
                        data-tooltip={isCurrent ? undefined : t('setup.open')}
                      >
                        {isCurrent ? t('setup.open') : null}
                        <IconExternalLink aria-hidden="true" />
                      </a>
                    </Button>
                  ) : needs === 'check' ? (
                    testButton
                  ) : null}
                  <div className="col-span-full mt-2 grid min-w-0 gap-2 empty:hidden @md:col-span-2 @md:col-start-2">
                    {body}
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="flex min-w-0 flex-1 basis-48 items-center gap-2 text-[color:var(--wb-ink)]">
            <IconCircleCheckFilled
              aria-hidden="true"
              className="size-4 shrink-0 text-[color:var(--wb-success)]"
            />
            {localizedServerText(result, '')}
          </span>
          {testButton}
        </div>
      )}
    </div>
  );
}
