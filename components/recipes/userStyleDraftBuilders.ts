import type { TranslationKey } from '../../lib/i18n';
import type {
  CreateUserStylePresetInput,
  CodexStyleReferenceImage,
  UserStyleDraftFieldId,
  UserStylePreset,
  UserStylePresetAssets,
  UserStylePresetDraft,
  UserStylePresetSource,
  UserStyleVisualDna,
  UserStyleVisualDnaKey,
} from '../../packages/shared/src';
import {
  describeStyleValue,
  formatStyleStrength,
  joinSelectedStyleCreativeBrief,
  mergeSelectedStyleNegativePrompts,
  type SelectedStyleLayer,
  type SelectedStyleSlot,
  type StyleLayerFieldId,
} from './styleLayerComposer';
import { getStyleRuntimePresetDisplayName, type StyleRuntimePreset } from './styles/runtimeTypes';
import { isRecord } from '../../packages/shared/src/types';

export const USER_STYLE_DNA_FIELDS: Array<{
  key: UserStyleVisualDnaKey;
  fieldId: StyleLayerFieldId;
  labelKey: TranslationKey;
  hintKey: TranslationKey;
}> = [
  {
    key: 'aesthetic',
    fieldId: 'aesthetic',
    labelKey: 'styleEditor.dna.aesthetic',
    hintKey: 'styleEditor.dna.aestheticHint',
  },
  {
    key: 'subject_treatment',
    fieldId: 'subjectTreatment',
    labelKey: 'styleEditor.dna.subject',
    hintKey: 'styleEditor.dna.subjectHint',
  },
  {
    key: 'color_and_tone',
    fieldId: 'colorTone',
    labelKey: 'styleEditor.dna.color',
    hintKey: 'styleEditor.dna.colorHint',
  },
  {
    key: 'lighting_and_shadow',
    fieldId: 'lightingShadow',
    labelKey: 'styleEditor.dna.lighting',
    hintKey: 'styleEditor.dna.lightingHint',
  },
  {
    key: 'texture_and_material',
    fieldId: 'textureMaterial',
    labelKey: 'styleEditor.dna.texture',
    hintKey: 'styleEditor.dna.textureHint',
  },
  {
    key: 'camera_and_composition',
    fieldId: 'cameraComposition',
    labelKey: 'styleEditor.dna.camera',
    hintKey: 'styleEditor.dna.cameraHint',
  },
  {
    key: 'atmosphere_and_mood',
    fieldId: 'atmosphereMood',
    labelKey: 'styleEditor.dna.mood',
    hintKey: 'styleEditor.dna.moodHint',
  },
  {
    key: 'rendering_and_quality',
    fieldId: 'renderingQuality',
    labelKey: 'styleEditor.dna.quality',
    hintKey: 'styleEditor.dna.qualityHint',
  },
];

const DEFAULT_SUPPORTED_TASKS = ['image_generate', 'image_edit', 'style_preset_card'] as const;
const DEFAULT_AVOID_RULES = ['watermark', 'readable text', 'logo', 'signature'];
const MAX_REFERENCE_SUMMARY_ITEMS = 12;

const DEFAULT_VISUAL_DNA: Record<UserStyleVisualDnaKey, string> = {
  aesthetic: 'Reusable custom art direction with a clear visual thesis.',
  subject_treatment:
    'Transferable subject treatment that adapts across characters, objects, and scenes.',
  color_and_tone: 'Controlled palette logic with readable values and intentional accents.',
  lighting_and_shadow: 'Purposeful lighting, legible shadows, and restrained highlights.',
  texture_and_material: 'Consistent material response and surface texture.',
  camera_and_composition: 'Stable composition with clear focal hierarchy and flexible framing.',
  atmosphere_and_mood: 'Consistent mood without locking the style to one fixed story beat.',
  rendering_and_quality:
    'Polished finish with clean edges, intentional detail density, and no artifacts.',
};

function cleanText(value: unknown, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const normalized = value.trim().replace(/\s+/g, ' ');
  return normalized || fallback;
}

function limitText(value: string, maxLength = 860) {
  const clean = cleanText(value);
  return clean.length > maxLength ? clean.slice(0, maxLength).trim() : clean;
}

function uniqueList(values: string[]) {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const value of values) {
    const clean = cleanText(value);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(clean);
  }
  return unique;
}

function splitList(value: string | string[] | null | undefined) {
  if (Array.isArray(value)) return uniqueList(value);
  return uniqueList((value ?? '').split(/[,;\n]/g));
}

function readableFileStem(name: string) {
  return cleanText(
    name
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' '),
  );
}

function titleFromReferenceImages(referenceImages: CodexStyleReferenceImage[]) {
  const first = referenceImages.map((image) => readableFileStem(image.name)).find(Boolean);
  return first ? `${first} Style Study` : 'Reference Style Study';
}

function referenceTags(referenceImages: CodexStyleReferenceImage[]) {
  return uniqueList([
    'reference-derived',
    'custom-style',
    ...referenceImages.flatMap((image) => readableFileStem(image.name).split(/\s+/g).slice(0, 3)),
  ]).slice(0, 12);
}

function readPresetTags(preset: StyleRuntimePreset) {
  const ui = preset.ui;
  if (!isRecord(ui) || !Array.isArray(ui.tags)) return [];
  return uniqueList(ui.tags.flatMap((tag) => (typeof tag === 'string' ? [tag] : [])));
}

function readPresetDna(preset: StyleRuntimePreset, key: UserStyleVisualDnaKey, fallback: string) {
  return limitText(describeStyleValue(preset.style[key], fallback));
}

export function createUserStyleVisualDna(
  value: Partial<UserStyleVisualDna> = {},
): UserStyleVisualDna {
  const visualDna = USER_STYLE_DNA_FIELDS.reduce((acc, field) => {
    acc[field.key] = limitText(cleanText(value[field.key], DEFAULT_VISUAL_DNA[field.key]));
    return acc;
  }, {} as UserStyleVisualDna);

  const creativeBrief = cleanText(value.creative_brief);
  if (creativeBrief) visualDna.creative_brief = limitText(creativeBrief);

  return visualDna;
}

/** The fields as a person sees them: a generic text that Studio filled in counts as empty. */
function writtenVisualDna(visualDna: Partial<UserStyleVisualDna> = {}): UserStyleVisualDna {
  const written = { ...visualDna } as UserStyleVisualDna;
  for (const { key } of USER_STYLE_DNA_FIELDS)
    written[key] = visualDna[key] === DEFAULT_VISUAL_DNA[key] ? '' : (visualDna[key] ?? '');
  return written;
}

/** Nothing is written for the user; the editor says what each field is for. */
export function createEmptyUserStyleDraft(): UserStylePresetDraft {
  return {
    name: '',
    category: '',
    tags: [],
    supportedTasks: [...DEFAULT_SUPPORTED_TASKS],
    visualDna: writtenVisualDna(),
    avoidRules: DEFAULT_AVOID_RULES,
    warnings: [],
  };
}

export function createUserStyleReferenceImageSummary(
  referenceImages: CodexStyleReferenceImage[] = [],
) {
  const lines = referenceImages.slice(0, MAX_REFERENCE_SUMMARY_ITEMS).map((image, index) => {
    const name = cleanText(image.name, `reference ${index + 1}`);
    const notes = cleanText(image.notes);
    const role = image.role === 'avoid_reference' ? 'avoid' : 'style';
    return notes ? `${index + 1}. ${name} (${role}): ${notes}` : `${index + 1}. ${name} (${role})`;
  });

  if (lines.length === 0) return '';

  return [
    `Reference image set: ${lines.length} item${lines.length === 1 ? '' : 's'}.`,
    ...lines,
    'Distill only transferable visual DNA: mark-making, palette, lighting, material behavior, composition grammar, mood, and finish. Do not preserve pose, exact framing, camera angle, source characters, logos, readable text, or the original scene composition.',
  ].join('\n');
}

export function createUserStyleDraftFromReferenceImages(
  referenceImages: CodexStyleReferenceImage[],
  description = '',
): UserStylePresetDraft {
  const cleanDescription = cleanText(description);
  const summary = createUserStyleReferenceImageSummary(referenceImages);
  const concept = cleanDescription || titleFromReferenceImages(referenceImages);

  return {
    name: titleFromReferenceImages(referenceImages),
    category: 'Reference-Derived Styles',
    tags: referenceTags(referenceImages),
    supportedTasks: [...DEFAULT_SUPPORTED_TASKS],
    visualDna: createUserStyleVisualDna({
      aesthetic: `${concept} translated into a reusable style system instead of a fixed image remake.`,
      subject_treatment:
        'Preserve the requested prompt subject while borrowing only transferable silhouette rhythm, anatomy simplification, shape language, and stylization rules from the references.',
      color_and_tone:
        'Extract palette relationships, contrast logic, value grouping, and accent behavior from the reference set without copying one exact source color layout.',
      lighting_and_shadow:
        'Translate the reference light grammar into portable shadow structure, edge emphasis, and highlight discipline.',
      texture_and_material:
        'Extract mark texture, material finish, grain, ink, paint, pixel, print, or render surface behavior as style evidence.',
      camera_and_composition:
        'Use composition grammar from the references as flexible staging logic, not as locked framing or pose replication.',
      atmosphere_and_mood:
        'Carry mood, pressure, restraint, theatricality, or unease as a style lens while allowing new scenes and subjects.',
      rendering_and_quality:
        'Keep the result polished, deliberate, artifact-free, and denoised where appropriate; avoid generic filters and noisy texture pasted over the image.',
      creative_brief: cleanText(
        [summary, cleanDescription ? `Creator note: ${cleanDescription}` : '']
          .filter(Boolean)
          .join('\n\n'),
        'Reference-driven reusable custom style system.',
      ),
    }),
    avoidRules: [
      ...DEFAULT_AVOID_RULES,
      'source pose lock',
      'source composition lock',
      'source character likeness',
      'prompt literal card reuse',
    ],
    warnings:
      referenceImages.length > 0
        ? [
            'Review reference extraction before saving; references should define style, not content.',
          ]
        : [],
  };
}

export function mergeUserStyleDraftWithDisabledFields(
  current: UserStylePresetDraft,
  incoming: UserStylePresetDraft,
  disabledFields: UserStyleDraftFieldId[] = [],
): UserStylePresetDraft {
  const disabled = new Set(disabledFields);
  const visualDna = createUserStyleVisualDna(current.visualDna);

  for (const field of USER_STYLE_DNA_FIELDS) {
    if (!disabled.has(field.key)) visualDna[field.key] = incoming.visualDna[field.key];
  }

  if (!disabled.has('creative_brief')) {
    visualDna.creative_brief = incoming.visualDna.creative_brief;
  }

  return {
    name: disabled.has('name') ? current.name : incoming.name,
    category: disabled.has('category') ? current.category : incoming.category,
    tags: disabled.has('tags') ? [...current.tags] : [...incoming.tags],
    supportedTasks: disabled.has('supportedTasks')
      ? [...current.supportedTasks]
      : [...incoming.supportedTasks],
    visualDna: writtenVisualDna(visualDna),
    avoidRules: disabled.has('avoidRules') ? [...current.avoidRules] : [...incoming.avoidRules],
    warnings: uniqueList([...current.warnings, ...incoming.warnings]),
  };
}

export function createUserStyleDraftFromRuntimePreset(
  preset: StyleRuntimePreset,
  packId: string,
  packName: string,
): UserStylePresetDraft {
  const presetName = getStyleRuntimePresetDisplayName(preset);
  return {
    name: `${presetName} Remix`,
    category: preset.category || packName || 'Custom Styles',
    tags: uniqueList(['clone', packId, packName, ...readPresetTags(preset)]),
    supportedTasks: [...DEFAULT_SUPPORTED_TASKS],
    visualDna: createUserStyleVisualDna({
      aesthetic: readPresetDna(preset, 'aesthetic', `${presetName} visual language.`),
      subject_treatment: readPresetDna(
        preset,
        'subject_treatment',
        'Transfer the subject treatment across varied image subjects.',
      ),
      color_and_tone: readPresetDna(preset, 'color_and_tone', DEFAULT_VISUAL_DNA.color_and_tone),
      lighting_and_shadow: readPresetDna(
        preset,
        'lighting_and_shadow',
        DEFAULT_VISUAL_DNA.lighting_and_shadow,
      ),
      texture_and_material: readPresetDna(
        preset,
        'texture_and_material',
        DEFAULT_VISUAL_DNA.texture_and_material,
      ),
      camera_and_composition: readPresetDna(
        preset,
        'camera_and_composition',
        DEFAULT_VISUAL_DNA.camera_and_composition,
      ),
      atmosphere_and_mood: readPresetDna(
        preset,
        'atmosphere_and_mood',
        DEFAULT_VISUAL_DNA.atmosphere_and_mood,
      ),
      rendering_and_quality: readPresetDna(
        preset,
        'rendering_and_quality',
        DEFAULT_VISUAL_DNA.rendering_and_quality,
      ),
      creative_brief: describeStyleValue(
        preset.style.creative_brief,
        `Reusable custom version of ${presetName}.`,
      ),
    }),
    avoidRules: splitList(preset.negativePrompt),
    warnings: [],
  };
}

export function createUserStyleDraftFromBlend(
  slots: SelectedStyleSlot[],
  layers: SelectedStyleLayer[],
): UserStylePresetDraft {
  const activeLayers = layers.filter((layer) => layer.enabled);
  const activeSlots = slots.filter((slot) => slot.enabled ?? true);
  const names = activeLayers.map((layer) => layer.presetName);
  const displayNames = names.slice(0, 2).join(' + ');
  const extraCount = Math.max(0, names.length - 2);
  const name =
    displayNames.length > 0
      ? `Blend: ${displayNames}${extraCount > 0 ? ` + ${extraCount}` : ''}`
      : 'Saved Style Blend';

  const visualDna = USER_STYLE_DNA_FIELDS.reduce((acc, field) => {
    const fieldValue = activeLayers
      .flatMap((layer) => {
        const layerField = layer.fields[field.fieldId];
        if (!layerField.enabled) return [];
        const value = cleanText(layerField.value);
        if (!value) return [];
        return [`Style layer ${layer.slot} ${formatStyleStrength(layer.strength)}: ${value}`];
      })
      .join(' | ');
    acc[field.key] = limitText(fieldValue || DEFAULT_VISUAL_DNA[field.key]);
    return acc;
  }, {} as UserStyleVisualDna);

  visualDna.creative_brief = limitText(
    joinSelectedStyleCreativeBrief(activeSlots) ||
      `Reusable blend built from ${names.join(', ') || 'selected style layers'}.`,
  );

  return {
    name,
    category: activeLayers[0]?.category || 'Saved Blends',
    tags: uniqueList([
      'blend',
      ...activeLayers.map((layer) => layer.packName),
      ...activeLayers.map((layer) => layer.category),
    ]),
    supportedTasks: [...DEFAULT_SUPPORTED_TASKS],
    visualDna,
    avoidRules: splitList(mergeSelectedStyleNegativePrompts({ slots: activeSlots })),
    warnings: [],
  };
}

export function createUserStyleDraftFromUserStyle(style: UserStylePreset): UserStylePresetDraft {
  return {
    name: style.name,
    category: style.category,
    tags: style.tags,
    supportedTasks: style.supportedTasks,
    visualDna: writtenVisualDna(createUserStyleVisualDna(style.visualDna)),
    avoidRules: style.avoidRules,
    warnings: [],
  };
}

export function createUserStyleInputFromDraft(
  draft: UserStylePresetDraft,
  source: UserStylePresetSource | null,
  assets?: UserStylePresetAssets,
): CreateUserStylePresetInput {
  return {
    name: draft.name,
    category: draft.category,
    tags: draft.tags,
    supportedTasks: draft.supportedTasks,
    visualDna: createUserStyleVisualDna(draft.visualDna),
    avoidRules: draft.avoidRules,
    ...(assets ? { assets } : {}),
    source,
  };
}

export type UserStyleEditorIntent =
  | { kind: 'create' }
  | { kind: 'edit'; styleId: string }
  | { kind: 'clone'; preset: StyleRuntimePreset; packId: string; packName: string }
  | { kind: 'blend'; slots: SelectedStyleSlot[]; layers: SelectedStyleLayer[] }
  /** A draft made by an extension, reviewed and saved in the editor. */
  | {
      kind: 'draft';
      draft: UserStylePresetDraft;
      source: UserStylePresetSource;
      assets: UserStylePresetAssets;
      pendingFields: UserStyleVisualDnaKey[];
      suggestedFields?: UserStyleVisualDnaKey[];
      requestFields?: UserStyleFieldRequest;
    };

export interface PreparedUserStyleEditorSession {
  mode: 'create' | 'edit';
  draft: UserStylePresetDraft;
  source: UserStylePresetSource | null;
  editingStyleId?: string;
  /** Saved with a new style. */
  assets?: UserStylePresetAssets;
  /** Empty visual DNA fields the user must write or ask for before saving. */
  pendingFields?: UserStyleVisualDnaKey[];
  /** Fields the agent filled: marked «suggested» until the user changes them. */
  suggestedFields?: UserStyleVisualDnaKey[];
  /** «Pedir solo esa parte»: the agent writes the missing fields. */
  requestFields?: UserStyleFieldRequest;
}

export type UserStyleFieldRequest = (
  fields: UserStyleVisualDnaKey[],
) => Promise<Partial<Record<UserStyleVisualDnaKey, string>>>;

/** Prepare a draft only when the user opens the editor. */
export function prepareUserStyleEditorSession(
  intent: UserStyleEditorIntent,
  presets: UserStylePreset[],
): PreparedUserStyleEditorSession | null {
  let next: PreparedUserStyleEditorSession;
  switch (intent.kind) {
    case 'create':
      next = {
        mode: 'create',
        draft: createEmptyUserStyleDraft(),
        source: { kind: 'manual', note: 'Created manually in Style Editor.' },
      };
      break;
    case 'edit': {
      const style = presets.find((candidate) => candidate.id === intent.styleId);
      if (!style) return null;
      next = {
        mode: 'edit',
        draft: createUserStyleDraftFromUserStyle(style),
        source: style.source,
        editingStyleId: style.id,
      };
      break;
    }
    case 'clone':
      next = {
        mode: 'create',
        draft: createUserStyleDraftFromRuntimePreset(intent.preset, intent.packId, intent.packName),
        source: {
          kind: 'clone',
          presetId: intent.preset.id,
          packId: intent.packId,
          note: `Cloned from ${intent.packName}.`,
          data: {
            presetName: getStyleRuntimePresetDisplayName(intent.preset),
            packName: intent.packName,
          },
        },
      };
      break;
    case 'blend':
      if (!intent.layers.some((layer) => layer.enabled)) return null;
      next = {
        mode: 'create',
        draft: createUserStyleDraftFromBlend(intent.slots, intent.layers),
        source: {
          kind: 'blend',
          note: 'Saved from selected style slots.',
          data: {
            styles: intent.layers
              .filter((layer) => layer.enabled)
              .map((layer) => ({
                presetId: layer.presetId,
                presetName: layer.presetName,
                packId: layer.packId,
                packName: layer.packName,
                strength: layer.strength,
              })),
          },
        },
      };
      break;
    case 'draft':
      next = {
        mode: 'create',
        draft: intent.draft,
        source: intent.source,
        assets: intent.assets,
        pendingFields: intent.pendingFields,
        suggestedFields: intent.suggestedFields,
        requestFields: intent.requestFields,
      };
      break;
  }
  return next;
}
