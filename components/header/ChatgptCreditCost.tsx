import { useEffect, useState } from 'react';
import type { ChatgptModelCreditCost } from '../../packages/shared/src/chatgptUsage';
import { getChatgptUsage } from '../../services/studio-api/providers';

/** The measured credits per image, null while it loads; read when a surface that shows it opens. */
export function useChatgptCreditCost(enabled: boolean) {
  const [costs, setCosts] = useState<ChatgptModelCreditCost[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    getChatgptUsage({ signal: controller.signal }).then(
      (usage) => setCosts(usage.creditCost ?? []),
      () => setCosts([]),
    );
    return () => controller.abort();
  }, [enabled]);
  return costs;
}
