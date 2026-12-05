import {
  USER_STYLE_SUPPORTED_TASKS,
  USER_STYLE_VISUAL_DNA_KEYS,
  type UserStylePresetDraft,
  type UserStyleVisualDna,
  type UserStyleVisualDnaKey,
} from '../../../shared/src/userStyles';
import type { TransferableStyle } from '../../types/session';

export const STYLE_DRAFT_CATEGORY = 'Prompt Wizard';
export const STYLE_DRAFT_TAG = 'prompt-wizard';

/** The four transferable fields and the Cozy style field each one fills. */
export const TRANSFERABLE_STYLE_FIELDS = {
  color_and_tone: 'color_and_tone',
  lighting_and_shadow: 'lighting_and_shadow',
  camera_and_composition: 'camera_and_composition',
  texture_and_material: 'texture_and_material',
} as const satisfies Record<keyof Omit<TransferableStyle, 'name' | 'tags'>, UserStyleVisualDnaKey>;

export interface StyleDraftResult {
  draft: UserStylePresetDraft;
  /** Cozy fields the analysis does not fill. Cozy needs them before it saves; the editor asks. */
  missingVisualDna: UserStyleVisualDnaKey[];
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
  for (const [field, key] of Object.entries(TRANSFERABLE_STYLE_FIELDS)) {
    visualDna[key] = style[field as keyof typeof TRANSFERABLE_STYLE_FIELDS].trim();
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
  };
}
