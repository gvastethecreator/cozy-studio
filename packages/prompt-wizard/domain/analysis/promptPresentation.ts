import { PromptFormat } from '../../types/ai';
import type { PromptResult } from '../../types/session';

/** A video alternative belongs to every complete report; it is not a media-kind flag. */
export function isVideoGenerationPrompt(prompt: PromptResult): boolean {
  return (
    prompt.origin?.format === PromptFormat.VIDEO_DIRECTOR ||
    ['T2V', 'I2V', 'VIDEO_ANALYSIS'].includes(prompt.trace?.templateId) ||
    /(?:ACCIÓN|BUCLE|LAPSO)/u.test(prompt.title.toUpperCase())
  );
}
