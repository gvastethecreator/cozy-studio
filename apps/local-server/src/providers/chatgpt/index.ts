import { CODEX_HTTP_EXECUTION_DEFAULTS } from '../../../../../packages/shared/src/codexExecutionContract';
import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import { createChatgptCreditMeter } from '../../chatgptCreditMeter';
import {
  readFreshChatgptUsageStatus,
  readStudioChatgptSession,
} from '../../codex/chatgptAccountHttp';
import { recordChatgptCreditCharge, updateChatgptCreditCharge } from '../../db/chatgptCredits';
import type { ProviderAdapter } from '../adapter';
import { createChatgptResponsesImageExecutor } from '../chatgptResponsesImageExecutor';
import { compileChatgptImageInput } from '../openaiImageInput';

/** One meter for the process: it splits balance drops across every ChatGPT job that runs. */
const chatgptCreditMeter = createChatgptCreditMeter({
  readUsage: async () => (await readStudioChatgptSession())?.usageStatus ?? null,
  record: (charge) => recordChatgptCreditCharge(charge),
  update: (id, credits, attribution) => updateChatgptCreditCharge(id, credits, attribution),
});

export const chatgptProviderAdapter: ProviderAdapter = {
  manifest: getBuiltInProviderManifest('chatgpt'),
  workerTarget: 'external',
  compile: compileChatgptImageInput,
  defaults: () => ({ ...CODEX_HTTP_EXECUTION_DEFAULTS }),
  createExecutor: () => {
    const execute = createChatgptResponsesImageExecutor({
      readUsageStatus: readFreshChatgptUsageStatus,
      creditMeter: chatgptCreditMeter,
    });
    return ({ job }) => execute(job);
  },
};
