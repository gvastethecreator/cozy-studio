// Studio's ChatGPT access for Prompt Wizard chat turns. The credential, the usage read
// and the HTTP call stay in Studio; the Wizard gets these four functions and applies its usage rule
// before each turn.
import { CODEX_HTTP_CHAT_MODEL } from '../../../packages/shared/src/codexExecutionContract';
import type {
  ChatgptCreditSpendPolicy,
  ChatgptUsageStatus,
} from '../../../packages/shared/src/chatgptUsage';
import type { EditableStudioSettings } from '../../../packages/shared/src/studioSettings';
import type { ChatgptChatAccess } from '../../../packages/prompt-wizard/server/index';
import { getUsableAccessToken } from './auth/tokens';
import { createChatgptTextAuthoring } from './providers/chatgpt/chatgptTextAuthoring';

export function createPromptWizardChatgptAccess({
  readSettings,
  readUsageStatus,
  authoring = createChatgptTextAuthoring(),
  getAccessToken = () => getUsableAccessToken('codex'),
}: {
  readSettings: () => Pick<EditableStudioSettings, 'providerDefaults' | 'chatgptCreditSpend'>;
  readUsageStatus: () => Promise<ChatgptUsageStatus>;
  authoring?: Pick<ReturnType<typeof createChatgptTextAuthoring>, 'respond'>;
  getAccessToken?: () => Promise<string>;
}): ChatgptChatAccess {
  // The same model Studio's style authoring uses: the ChatGPT model from Settings, or the default.
  const model = () =>
    readSettings().providerDefaults.chatgpt?.model?.trim() || CODEX_HTTP_CHAT_MODEL;
  return {
    async signedIn(signal) {
      signal.throwIfAborted();
      try {
        return Boolean(await getAccessToken());
      } catch {
        return false;
      }
    },
    async usage(signal) {
      signal.throwIfAborted();
      const policy: ChatgptCreditSpendPolicy = readSettings().chatgptCreditSpend;
      return { usage: await readUsageStatus(), policy };
    },
    async respond(turn, signal) {
      const { text } = await authoring.respond(
        {
          instructions: turn.instructions,
          prompt: turn.prompt,
          schema: turn.schema,
          schemaName: 'prompt_wizard_chat',
          images: turn.images,
        },
        model(),
        signal,
      );
      return text;
    },
  };
}
