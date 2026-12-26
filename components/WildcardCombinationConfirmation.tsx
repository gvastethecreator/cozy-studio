import React, { useCallback, useEffect, useRef, useState } from 'react';
import { formatCredits } from '../lib/chatgptUsageCopy';
import { providerBrandChipLabel } from '../lib/providerBrand';
import { useT } from '../lib/i18n';
import {
  registerWildcardCombinationConfirmer,
  type WildcardCombinationRequest,
} from '../services/wildcardConfirmation';
import { ConfirmationModal } from './ConfirmationModal';
import { useChatgptCreditCost } from './header/ChatgptCreditCost';

/**
 * Asks once before an every-combination batch runs: how many jobs it makes and, for ChatGPT, what
 * they would cost if the usage window is used up. Studio refuses the batch until this count is sent.
 */
export function WildcardCombinationConfirmation() {
  const { t } = useT();
  const [plan, setPlan] = useState<WildcardCombinationRequest | null>(null);
  const jobs = plan?.jobs ?? 0;
  const resolveRef = useRef<((confirmed: boolean) => void) | null>(null);

  const settle = useCallback((confirmed: boolean) => {
    resolveRef.current?.(confirmed);
    resolveRef.current = null;
    setPlan(null);
  }, []);

  useEffect(
    () =>
      registerWildcardCombinationConfirmer(
        (request) =>
          new Promise<boolean>((resolve) => {
            resolveRef.current?.(false);
            resolveRef.current = resolve;
            setPlan(request);
          }),
      ),
    [],
  );
  useEffect(() => () => resolveRef.current?.(false), []);

  const perImage = useChatgptCreditCost(plan?.providerId === 'chatgpt')?.find(
    (cost) => cost.imageModel === plan?.model,
  )?.perImage;
  const details = plan
    ? [[providerBrandChipLabel(plan.providerId), plan.model].filter(Boolean).join(' · ')]
    : [];
  if (plan && plan.providerId !== 'dry_run')
    details.push(
      plan.providerId === 'chatgpt' && perImage != null
        ? t('wildcards.combinations.cost', { credits: formatCredits(perImage * jobs) })
        : plan.cost
          ? t('wildcards.combinations.estimate', {
              total: Math.round(plan.cost.perImage * jobs * 10_000) / 10_000,
              currency: plan.cost.currency,
            })
          : t('wildcards.combinations.unknownCost'),
    );
  return (
    <ConfirmationModal
      isOpen={plan !== null}
      title={t('wildcards.combinations.title', { count: jobs })}
      description={t('wildcards.combinations.description', { count: jobs })}
      details={details}
      confirmLabel={t('wildcards.combinations.confirm', { count: jobs })}
      tone="accent"
      onClose={() => settle(false)}
      onConfirm={() => settle(true)}
    />
  );
}
