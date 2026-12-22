import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import React, { useState } from 'react';

import { describeSubscriptionHttpDiagnostic } from '../lib/subscriptionHttpDiagnosticView';
import { t } from '../lib/i18n';

export function SubscriptionHttpDiagnosticNotice({ value }: { value: unknown }) {
  const view = describeSubscriptionHttpDiagnostic(value);
  const [status, setStatus] = useState<string | null>(null);
  const [manualCopy, setManualCopy] = useState(false);
  const copyText = view?.copyText ?? '';
  if (!view) return null;

  async function copyDiagnostic() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard_unavailable');
      await navigator.clipboard.writeText(copyText);
      setManualCopy(false);
      setStatus(t('subscriptionDiagnostic.copied'));
    } catch {
      setManualCopy(true);
      setStatus(t('subscriptionDiagnostic.copyByHand'));
    }
  }

  const rows = [
    [t('subscriptionDiagnostic.classification'), view.classification],
    [t('subscriptionDiagnostic.basis'), view.basis],
    [t('subscriptionDiagnostic.httpStatus'), view.httpStatus],
    [t('subscriptionDiagnostic.minimumWait'), view.minimumWait],
    [t('subscriptionDiagnostic.reset'), view.reset],
    [t('subscriptionDiagnostic.scope'), view.scope],
  ] as const;

  return (
    <div className="mt-3 space-y-3 rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-3 py-2.5">
      <dl className="space-y-2">
        {rows.map(([label, text]) => (
          <div key={label}>
            <dt className="text-[length:var(--wbp-label)] font-semibold tracking-normal text-[color:var(--wb-muted)]">
              {label}
            </dt>
            <dd className="mt-0.5 text-[12px] leading-5 text-[color:var(--wb-ink)] [overflow-wrap:anywhere]">
              {text}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-[12px] leading-5 text-[color:var(--wb-muted)]">
        {t('subscriptionDiagnostic.noRecovery')}
      </p>
      <Button
        variant="ghost"
        type="button"
        onClick={() => void copyDiagnostic()}
        className="rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] px-3 py-1.5 text-[12px] font-semibold text-[color:var(--wb-ink)]"
      >
        {t('subscriptionDiagnostic.copy')}
      </Button>
      <p
        role="status"
        aria-live="polite"
        className={status ? 'text-[12px] leading-5 text-[color:var(--wb-ink)]' : 'sr-only'}
      >
        {status ?? ''}
      </p>
      {manualCopy ? (
        <Textarea
          readOnly
          value={view.copyText}
          aria-label={t('subscriptionDiagnostic.aria')}
          rows={8}
          className="w-full rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-panel)] p-2 font-mono text-[11px] leading-5 text-[color:var(--wb-ink)]"
        />
      ) : null}
    </div>
  );
}
