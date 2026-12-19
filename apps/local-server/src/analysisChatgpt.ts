// Studio owns sign-in, usage and ChatGPT HTTP for analysis jobs.
import { CODEX_HTTP_CHAT_MODEL } from '../../../packages/shared/src/codexExecutionContract';
import type {
  ChatgptCreditSpendPolicy,
  ChatgptUsageStatus,
} from '../../../packages/shared/src/chatgptUsage';
import type { EditableStudioSettings } from '../../../packages/shared/src/studioSettings';
import type { ChatgptChatAccess } from '../../../packages/analysis/chatgptVisual';
import { STUDIO_REFERENCE_IMPORT_MAX_PIXELS } from '../../../packages/shared/src/studioMcp';
import { authoringSharp } from './sharpAuthoringAdapter';
import { getUsableAccessToken } from './auth/tokens';
import { createChatgptTextAuthoring } from './providers/chatgpt/chatgptTextAuthoring';

export function createAnalysisChatgptAccess({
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
      let instructions = turn.instructions;
      const image = turn.images[0];
      if (image && image.mimeType !== 'image/jpeg') {
        // A vision preview may show transparent pixels against a solid matte.
        const source = authoringSharp(Buffer.from(image.base64, 'base64'), {
          limitInputPixels: STUDIO_REFERENCE_IMPORT_MAX_PIXELS,
        });
        if ((await source.metadata()).hasAlpha && !(await source.stats()).isOpaque) {
          instructions +=
            ' The source contains transparent pixels. Preserve transparency unless the user requests a different background. Do not treat a preview matte as part of the image.';
        }
        signal.throwIfAborted();
      }
      const { text } = await authoring.respond(
        {
          instructions,
          prompt: turn.prompt,
          schema: turn.schema,
          schemaName: 'analysis_chat',
          images: turn.images,
        },
        model(),
        signal,
      );
      return text;
    },
  };
}
