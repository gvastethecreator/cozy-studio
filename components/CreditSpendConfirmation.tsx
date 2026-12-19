import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatgptUsageStatus } from '../packages/shared/src/chatgptUsage';
import {
  registerCreditSpendConfirmer,
  type CreditSpendBatch,
} from '../services/creditSpendConfirmation';
import { ConfirmationModal } from './ConfirmationModal';
import { useChatgptCreditCost } from './header/ChatgptCreditCost';
import { WidgetRow, WidgetRows } from './shell/widgetParts';
import {
  chatgptCreditBalanceLabel,
  chatgptResetLabel,
  formatCredits,
} from '../lib/chatgptUsageCopy';
import { useT } from '../lib/i18n';

interface PendingCreditSpend {
  usage: ChatgptUsageStatus | null;
  batch?: CreditSpendBatch;
}

/**
 * Asks once per batch before ChatGPT jobs spend credits (credits policy `ask`). The server sends
 * the usage it read when it refused the batch, so the balance here is fresh.
 */
export function CreditSpendConfirmation() {
  const { t } = useT();
  const [pending, setPending] = useState<PendingCreditSpend | null>(null);
  const resolveRef = useRef<((confirmed: boolean) => void) | null>(null);

  const settle = useCallback((confirmed: boolean) => {
    resolveRef.current?.(confirmed);
    resolveRef.current = null;
    setPending(null);
  }, []);

  useEffect(
    () =>
      registerCreditSpendConfirmer(
        ({ usage, batch }) =>
          new Promise<boolean>((resolve) => {
            // A newer request replaces an open one; the older batch is not sent.
            resolveRef.current?.(false);
            resolveRef.current = resolve;
            setPending({ usage, batch });
          }),
      ),
    [],
  );
  useEffect(() => () => resolveRef.current?.(false), []);

  const usage = pending?.usage ?? null;
  const batch = pending?.batch;
  const costs = useChatgptCreditCost(pending !== null);
  const measured = costs?.filter((cost) => cost.perImage !== null);
  const batchCost = measured?.find((cost) => cost.imageModel === batch?.imageModel);
  // Without a measurement of the batch's model, the newest one; its name says which it is.
  const cost = batchCost ?? measured?.[0];
  const balance = usage ? chatgptCreditBalanceLabel(usage) : null;
  const reset = usage ? chatgptResetLabel(usage) : null;
  return (
    <ConfirmationModal
      isOpen={pending !== null}
      title={t('credits.confirm.title')}
      description={t('credits.confirm.description')}
      note={t('credits.confirm.change', {
        section: t('settings.nav.providers'),
        setting: t('settings.providers.creditPolicy.title'),
      })}
      confirmLabel={t('credits.confirm.spend')}
      cancelLabel={t('credits.confirm.keep')}
      tone="warning"
      onClose={() => settle(false)}
      onConfirm={() => settle(true)}
    >
      <WidgetRows>
        {batch ? (
          <WidgetRow label={t('credits.confirm.batch')} className="tabular-nums">
            {t('credits.confirm.images', { count: batch.images })}
            {batchCost
              ? ` · ${t('credits.confirm.about', {
                  credits: formatCredits((batchCost.perImage ?? 0) * batch.images),
                })}`
              : null}
          </WidgetRow>
        ) : null}
        <WidgetRow
          label={t('credits.confirm.perImage')}
          note={t('credits.confirm.note')}
          className="tabular-nums"
        >
          {cost ? (
            <>
              {t('header.usage.imageCostValue', { credits: formatCredits(cost.perImage ?? 0) })}
              <span className="block text-[color:var(--wb-muted)]">
                {t('credits.confirm.sample', { model: cost.imageModel, count: cost.images })}
              </span>
            </>
          ) : costs ? (
            t('credits.confirm.notMeasured')
          ) : (
            t('credits.confirm.loading')
          )}
        </WidgetRow>
        <WidgetRow label={t('credits.confirm.balance')} className="tabular-nums">
          {!balance
            ? t('credits.confirm.noBalance')
            : usage?.creditsUnlimited
              ? balance
              : t('statusBar.provider.credits', { balance })}
        </WidgetRow>
        {reset ? (
          <WidgetRow label={t('credits.confirm.window')} className="tabular-nums">
            {t('credits.confirm.resets', { time: reset })}
          </WidgetRow>
        ) : null}
      </WidgetRows>
    </ConfirmationModal>
  );
}
