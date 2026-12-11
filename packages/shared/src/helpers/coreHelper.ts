// The one helper Studio ships (ADR 0021). It names no pack: it is the generic fallback the matcher
// offers only when nothing else applies. It is written as a SKILL.md and read by the same parser.
import { parseHelperSkill } from './skillFile';
import type { Helper } from './types';

export const CORE_HELPER_SOURCE = 'core';
export const CORE_HELPER_NAME = 'writing-image-prompts';
export const CORE_HELPER_ID = `${CORE_HELPER_SOURCE}:${CORE_HELPER_NAME}`;

export const CORE_HELPER_SKILL = `---
name: ${CORE_HELPER_NAME}
description: General rules for writing an image prompt in Cozy Studio. Use when no style, pack or workflow helper applies.
metadata:
  cozy-title: Writing image prompts
---

## Brief
- Start with the subject: who or what, doing what, in a few concrete words.
- Add one shot: framing (close-up, full body, wide) and camera height.
- Add one light: time of day, light source or mood light.
- Name the setting in one short phrase, or leave it plain on purpose.
- Leave rendering, medium and palette to the applied style: do not repeat them.
- Prefer visible facts over adjectives ("rain on the window", not "moody").
- One idea per image; split a long wish into several prompts.
- Put the part that should change per image in a wildcard list token.

## Recipes
- \`A close-up of a heron at dawn, soft side light\`
- \`Full-body shot of a traveller in a narrow street, warm evening light\`
- \`Wide shot of an empty room, one window, morning light on the floor\`

## Mistakes
- Repeating the style's medium or palette in the prompt fights the style.
- Lists of ten adjectives make flat images; pick the one that matters.
- Asking for text in the image works only with providers that render text well.
`;

let cached: Helper | null = null;

/** The core helper, parsed once. */
export function coreHelper(): Helper {
  if (cached) return cached;
  const parsed = parseHelperSkill(CORE_HELPER_SKILL, CORE_HELPER_NAME, {
    id: CORE_HELPER_SOURCE,
    kind: 'core',
    version: null,
  });
  if ('reason' in parsed) throw new Error(`The core helper is invalid: ${parsed.reason}`);
  return (cached = parsed);
}
