import { CODEX_HTTP_EXECUTION_DEFAULTS } from '../../../../../packages/shared/src/codexExecutionContract';
import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import { createChatgptCreditMeter } from './chatgptCreditMeter';
import { checkChatgptCreditSpend } from './chatgptCreditPolicy';
import {
  readFreshChatgptUsageStatus,
  readStudioChatgptSession,
} from '../../codex/chatgptAccountHttp';
import { recordChatgptCreditCharge, updateChatgptCreditCharge } from '../../db/chatgptCredits';
import type { ProviderAdapter } from '../adapter';
import { createChatgptResponsesImageExecutor } from './chatgptResponsesImageExecutor';
import { compileChatgptImageInput } from '../openaiImageInput';
import { resolveCodexFamilyProviderOptions } from '../codex/transportIntake';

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
  intake: {
    supportsTransparentOutput: () => true,
    /** Applies the credits policy before a ChatGPT job is queued. */
    async checkSpend({ confirmed, services }) {
      if (!services.readChatgptUsageStatus) return null;
      const block = checkChatgptCreditSpend({
        usage: await services.readChatgptUsageStatus(),
        policy: services.readEditableSettings().chatgptCreditSpend,
        confirmed,
      });
      return block ? { status: 409, body: { ...block } } : null;
    },
    resolveProviderOptions: (input) => resolveCodexFamilyProviderOptions('chatgpt', input),
  },
  retry: { requiresStoredProviderOptions: true },
  catalogMetadata: (job) => ({
    codexImageModel: job.execution?.providerOptions?.chatgpt?.image?.model,
  }),
  stopClosesSubmission: true,
};
