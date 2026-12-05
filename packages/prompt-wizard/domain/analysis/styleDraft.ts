import {
  USER_STYLE_SUPPORTED_TASKS,
  USER_STYLE_VISUAL_DNA_KEYS,
  type UserStylePresetDraft,
  type UserStyleVisualDna,
  type UserStyleVisualDnaKey,
} from '../../../shared/src/userStyles';
import type { TransferableStyle } from '../../types/session';
import { TRANSFERABLE_STYLE_V2_FIELDS, TRANSFERABLE_STYLE_V3_FIELDS } from './schema';

export const STYLE_DRAFT_CATEGORY = 'Prompt Wizard';
export const STYLE_DRAFT_TAG = 'prompt-wizard';

/** The eight `transferableStyle` fields carry the names of the Cozy style fields they fill. */
export const TRANSFERABLE_STYLE_FIELDS = [
  ...TRANSFERABLE_STYLE_V2_FIELDS,
  ...TRANSFERABLE_STYLE_V3_FIELDS,
] as const satisfies readonly (keyof TransferableStyle & UserStyleVisualDnaKey)[];

export interface StyleDraftResult {
  draft: UserStylePresetDraft;
  /** Cozy fields the analysis did not fill. They stay empty and pending; never generic text. */
  missingVisualDna: UserStyleVisualDnaKey[];
  /**
   * The v3 fields (aesthetic, subject, mood, quality) the agent filled. The editor shows them
   * filled and editable, marked "suggested by the agent" until the user changes them.
   */
  suggestedFields: UserStyleVisualDnaKey[];
}

/**
 * Turns an analysis into a Cozy style draft for the style editor. Nothing is saved here.
 * Returns null for a report made before `transferableStyle`: the UI asks to analyze again.
 */
export function createStyleDraft(input: {
  sessionName: string;
  transferableStyle?: TransferableStyle;
  detectedTags?: readonly string[];
}): StyleDraftResult | null {
  const style = input.transferableStyle;
  if (!style) return null;
  const visualDna = Object.fromEntries(
    USER_STYLE_VISUAL_DNA_KEYS.map((key) => [key, '']),
  ) as UserStyleVisualDna;
  for (const field of TRANSFERABLE_STYLE_FIELDS) {
    const text = style[field];
    if (typeof text === 'string') visualDna[field] = text.trim();
  }
  const tags = [
    ...new Set(
      [
        ...(style.tags?.length ? style.tags : (input.detectedTags ?? []).slice(0, 6)),
        STYLE_DRAFT_TAG,
      ]
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean),
    ),
  ];
  return {
    draft: {
      name: (style.name?.trim() || input.sessionName.trim() || STYLE_DRAFT_CATEGORY).slice(0, 96),
      category: STYLE_DRAFT_CATEGORY,
      tags,
      supportedTasks: [...USER_STYLE_SUPPORTED_TASKS],
      visualDna,
      avoidRules: [],
      warnings: [],
    },
    missingVisualDna: USER_STYLE_VISUAL_DNA_KEYS.filter((key) => !visualDna[key]),
    suggestedFields: TRANSFERABLE_STYLE_V3_FIELDS.filter((key) => visualDna[key]),
  };
}
