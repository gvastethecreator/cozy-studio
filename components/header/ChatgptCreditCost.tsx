import { useEffect, useState } from 'react';
import {
  formatChatgptCredits,
  type ChatgptModelCreditCost,
} from '../../packages/shared/src/chatgptUsage';
import { getChatgptUsage } from '../../services/studio-api/providers';

/** The measured credits per image, read when a surface that shows it opens. */
export function useChatgptCreditCost(enabled: boolean) {
  const [costs, setCosts] = useState<ChatgptModelCreditCost[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    getChatgptUsage({ signal: controller.signal }).then(
      (usage) => setCosts(usage.creditCost ?? []),
      () => setCosts(null),
    );
    return () => controller.abort();
  }, [enabled]);
  return costs;
}

export function describeChatgptCreditCost(cost: ChatgptModelCreditCost) {
  if (cost.perImage === null) return null;
  const images = `${cost.images} image${cost.images === 1 ? '' : 's'}`;
  return `${cost.imageModel}: about ${formatChatgptCredits(cost.perImage)} credits per image (last ${images})`;
}

/** Lines for the ChatGPT usage popover; nothing while the read is pending or failed. */
export function ChatgptCreditCost({ className }: { className?: string }) {
  const costs = useChatgptCreditCost(true);
  if (costs === null) return null;
  const lines = costs.map(describeChatgptCreditCost).filter(Boolean).slice(0, 3);
  return (
    <div className={className}>
      <p className="my-1 text-sm text-[color:var(--wb-ink)]">
        {lines.length ? 'Measured credit cost' : 'No credit cost measured yet.'}
      </p>
      {lines.map((line) => (
        <p key={line} className="my-1 text-sm text-[color:var(--wb-muted)]">
          {line}
        </p>
      ))}
      <p className="my-1 text-xs text-[color:var(--wb-muted)]">
        Studio reads the credit balance around each ChatGPT job that spends credits.
      </p>
    </div>
  );
}
