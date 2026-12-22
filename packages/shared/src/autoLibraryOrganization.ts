import type { StudioLanguage } from './studioSettings';
import { MAX_CATALOG_COLLECTION_NAME } from './catalogCollections';
import { normalizeImageHashtag, toImageHashtag } from './catalogTags';
import type { GenerationTaskSpec } from './generationContracts';
import { isRecord } from './types';

/**
 * Organize while generating: when a job carries no Library organization of its own, Studio files
 * its images with tags from facts the job already has (workflow, task, styles, opted-in picks and
 * the existing workspace tags its prompt names), and a batch of two or more jobs gets one
 * collection. No model is called. The `autoTagGenerated` setting turns the tags off.
 */
type JobFacts = {
  kind: string;
  sourceSpec?: Pick<GenerationTaskSpec, 'recipeId' | 'recipeParams' | 'stylePresetId'> | null;
};

const MAX_AUTO_TAGS = 8;

// Plain image generation is the default task, so it adds no tag.
const TASK_TAGS: Record<string, string> = {
  image_edit: 'edit',
  style_preset_card: 'style-preview',
  sprite_sheet: 'sprite-sheet',
  texture_generate: 'texture',
  model_generate: '3d-model',
};

const TASK_LABELS: Record<StudioLanguage, Record<string, string>> = {
  en: {
    image_generate: 'Images',
    image_edit: 'Edits',
    style_preset_card: 'Style previews',
    sprite_sheet: 'Sprite sheets',
    texture_generate: 'Textures',
    model_generate: '3D models',
  },
  es: {
    image_generate: 'Imágenes',
    image_edit: 'Ediciones',
    style_preset_card: 'Vistas previas de estilo',
    sprite_sheet: 'Hojas de sprites',
    texture_generate: 'Texturas',
    model_generate: 'Modelos 3D',
  },
};

function toTag(value: unknown) {
  if (typeof value !== 'string') return null;
  const slug = value
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  try {
    return slug ? normalizeImageHashtag(slug) : null;
  } catch {
    return null;
  }
}

function selectedStyles(facts: JobFacts) {
  const params = facts.sourceSpec?.recipeParams;
  const styles = Array.isArray(params?.selectedStyles)
    ? params.selectedStyles.filter(isRecord)
    : [];
  if (styles.length) return styles;
  // A style preview card names only its preset. Numbered preset ids carry their pack prefix.
  const presetId = facts.sourceSpec?.stylePresetId;
  if (!presetId) return [];
  const pack = /^SP(\d{2})-/i.exec(presetId)?.[1];
  return [{ presetId, ...(pack && { packId: `pack_${pack}` }) }];
}

export function deriveLibraryTags(
  facts: JobFacts,
  vocabulary?: {
    prompt: string;
    workspaceTags: readonly string[];
    wildcardValues?: readonly string[];
  },
): string[] {
  const recipeId = facts.sourceSpec?.recipeId;
  const candidates = [
    // The styles workflow adds its pack and preset tags below.
    recipeId === 'styles' ? null : recipeId,
    TASK_TAGS[facts.kind],
    ...selectedStyles(facts).flatMap((style) => [style.packId, style.presetId]),
  ];
  const tags = candidates.flatMap((value) => toTag(value) ?? []);
  for (const value of vocabulary?.wildcardValues ?? []) {
    const tag = toImageHashtag(value);
    if (tag) tags.push(tag);
  }
  if (vocabulary) tags.push(...matchVocabularyTags(vocabulary.prompt, vocabulary.workspaceTags));
  return [...new Set(tags)].slice(0, MAX_AUTO_TAGS);
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The workspace tags that the prompt names, in vocabulary order. A tag matches as whole words
 * (`red-umbrella` matches "red umbrella"), its last word also in a plural form. Nothing outside the
 * vocabulary is returned, so no new tag is invented and the workspace's spelling is kept.
 */
export function matchVocabularyTags(
  prompt: string,
  workspaceTags: readonly string[],
  limit = MAX_AUTO_TAGS,
): string[] {
  const source = prompt.normalize('NFKC');
  if (!source.trim()) return [];
  const matched: string[] = [];
  const matchedSet = new Set<string>();
  for (const tag of workspaceTags) {
    if (matched.length >= limit) break;
    const words = tag
      .normalize('NFKC')
      .split(/[\s_-]+/)
      .filter(Boolean)
      .map(escapeRegExp);
    if (words.length === 0 || matchedSet.has(tag)) continue;
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${words.join('[\\s_-]+')}(?:s|es)?(?![\\p{L}\\p{N}])`,
      'iu',
    );
    if (pattern.test(source)) {
      matchedSet.add(tag);
      matched.push(tag);
    }
  }
  return matched;
}

function pad(value: number) {
  return String(value).padStart(2, '0');
}

/** "Akira - Otomo Light-Trail Collapse · 2026-11-22 14:05", in local time. */
export function deriveBatchCollectionName(
  facts: JobFacts,
  createdAt: Date,
  language: StudioLanguage = 'en',
) {
  const styleNames = selectedStyles(facts).flatMap((style) =>
    typeof style.presetName === 'string' && style.presetName.trim()
      ? [style.presetName.trim()]
      : [],
  );
  const recipeId = facts.sourceSpec?.recipeId;
  const label =
    styleNames.join(' + ') ||
    (recipeId && recipeId !== 'styles'
      ? recipeId.replace(/[-_]+/g, ' ').replace(/^\w/, (letter) => letter.toUpperCase())
      : (TASK_LABELS[language][facts.kind] ?? TASK_LABELS[language].image_generate));
  const stamp = `${createdAt.getFullYear()}-${pad(createdAt.getMonth() + 1)}-${pad(createdAt.getDate())} ${pad(createdAt.getHours())}:${pad(createdAt.getMinutes())}`;
  const room = MAX_CATALOG_COLLECTION_NAME - stamp.length - 3;
  const shortLabel = label.length > room ? `${label.slice(0, room - 1).trimEnd()}…` : label;
  return `${shortLabel} · ${stamp}`;
}
