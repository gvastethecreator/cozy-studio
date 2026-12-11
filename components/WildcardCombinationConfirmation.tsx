import React, { useCallback, useEffect, useRef, useState } from 'react';
import { formatChatgptCredits } from '../packages/shared/src/chatgptUsage';
import { useT } from '../lib/i18n';
import { registerWildcardCombinationConfirmer } from '../services/wildcardConfirmation';
import { ConfirmationModal } from './ConfirmationModal';
import { useChatgptCreditCost } from './header/ChatgptCreditCost';

/**
 * Asks once before an every-combination batch runs: how many jobs it makes and, for ChatGPT, what
 * they would cost if the usage window is used up. Studio refuses the batch until this count is sent.
 */
export function WildcardCombinationConfirmation() {
  const { t } = useT();
  const [jobs, setJobs] = useState<number | null>(null);
  const resolveRef = useRef<((confirmed: boolean) => void) | null>(null);

  const settle = useCallback((confirmed: boolean) => {
    resolveRef.current?.(confirmed);
    resolveRef.current = null;
    setJobs(null);
  }, []);

  useEffect(
    () =>
      registerWildcardCombinationConfirmer(
        (request) =>
          new Promise<boolean>((resolve) => {
            resolveRef.current?.(false);
            resolveRef.current = resolve;
            setJobs(request.jobs);
          }),
      ),
    [],
  );
  useEffect(() => () => resolveRef.current?.(false), []);

  const perImage = useChatgptCreditCost(jobs !== null)?.find(
    (cost) => cost.perImage !== null,
  )?.perImage;
  return (
    <ConfirmationModal
      isOpen={jobs !== null}
      title={t('wildcards.combinations.title', { count: jobs ?? 0 })}
      description={t('wildcards.combinations.description', { count: jobs ?? 0 })}
      details={
        perImage != null && jobs
          ? [
              t('wildcards.combinations.cost', {
                credits: formatChatgptCredits(perImage * jobs),
              }),
            ]
          : undefined
      }
      confirmLabel={t('wildcards.combinations.confirm', { count: jobs ?? 0 })}
      tone="accent"
      onClose={() => settle(false)}
      onConfirm={() => settle(true)}
    />
  );
}
