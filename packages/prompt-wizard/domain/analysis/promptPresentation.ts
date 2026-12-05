import { PromptFormat } from '../../types/ai';
import type { PromptResult } from '../../types/session';

/** Variants whose prompt is a motion idea, not a still image. */
const MOTION_VARIANTS = ['action', 'loop', 'time_lapse'];

/** A video alternative belongs to every complete report; it is not a media-kind flag. */
export function isVideoGenerationPrompt(prompt: PromptResult): boolean {
  return (
    prompt.origin?.format === PromptFormat.VIDEO ||
    MOTION_VARIANTS.includes(prompt.trace?.variant) ||
    // Results stored before v3 carry a DSL intent or a Spanish variant title instead.
    ['T2V', 'I2V', 'VIDEO_ANALYSIS'].includes(prompt.trace?.templateId) ||
    /(?:ACCIÓN|BUCLE|LAPSO)/u.test(prompt.title.toUpperCase())
  );
}
