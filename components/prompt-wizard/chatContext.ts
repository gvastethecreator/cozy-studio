// What each Cozy entry point hands the Wizard Chat. Plain data from what is on screen; no
// Wizard code loads until the chat opens.
import type {
  WizardChatIntent,
  WizardChatOpenRequest,
} from '../../packages/prompt-wizard/types/chat';

/** A chat takes at most this many images along as chips. */
export const MAX_CHAT_CONTEXT_IMAGES = 8;

/**
 * One Library image (viewer, image menu): the image and the prompt it was made with. An imported
 * input keeps its file name as its prompt, so it brings no prompt.
 */
export function imageChatRequest(
  image: { id: string; origin?: string; config: { prompt?: string } },
  intent?: WizardChatIntent,
): WizardChatOpenRequest {
  const prompt = image.origin === 'input' ? undefined : image.config.prompt?.trim();
  return { context: { imageIds: [image.id], ...(prompt ? { prompt } : {}) }, intent };
}

/** The Library selection. */
export function selectionChatRequest(
  imageIds: readonly string[],
  intent?: WizardChatIntent,
): WizardChatOpenRequest {
  return { context: { imageIds: imageIds.slice(0, MAX_CHAT_CONTEXT_IMAGES) }, intent };
}

/** Create's composer: its prompt and its reference images. */
export function createChatRequest(
  prompt: string,
  referenceIds: readonly string[],
): WizardChatOpenRequest {
  const text = prompt.trim();
  return {
    context: {
      imageIds: referenceIds.slice(0, MAX_CHAT_CONTEXT_IMAGES),
      ...(text ? { prompt: text } : {}),
    },
    intent: 'prompts',
  };
}
