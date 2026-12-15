import {
  isRecord,
  normalizeImageHashtag,
  validateCatalogCollectionName,
  type CatalogCollection,
  type CatalogOrganizeSuggestion,
} from '../../../packages/shared/src';
import {
  countSuggestionReferences,
  listSuggestionImages,
  type CatalogSuggestionImage,
} from './catalog';
import { groupFileNames, groupPromptStarts } from './catalogPromptGroups';
import { listCatalogCollections } from './catalogCollections';
import { listCatalogTags } from './catalogTags';

// ponytail: fixed stopword list; tune from real prompts.
const STOPWORDS = new Set(
  'the and for with from that this into image create make style render illustration detailed high quality ultra una uno unos unas los las del con para por como desde este esta esto que sin imagen crear estilo'.split(
    ' ',
  ),
);
type SuggestionImage = CatalogSuggestionImage;
// Groups shown at most, and the newest images read; the rest wait for the next Suggest.
const MAX_GROUPS = 20;
const SCAN_LIMIT = 5000;
// Single words from a long prompt describe its pose or reference, not the image.
const MAX_WORD_PROMPT = 400;
const PREVIEWS = 4;
type Token = { key: string; name: string; kind: 'style' | 'recipe' | 'word' };
const priority = { style: 0, recipe: 1, word: 2 };
const fold = (value: string) => value.normalize('NFC').toLowerCase();
/** Evenly spread positions of a group, so a mixed group shows before Apply. */
const spread = (indices: readonly number[], count: number) =>
  indices.length <= count
    ? indices
    : Array.from({ length: count }, (_, k) => indices[Math.floor((k * indices.length) / count)]);

/** Greedy, disjoint groups: metadata is read locally and never sent to a provider. */
export function groupUnorganizedImages(
  images: readonly SuggestionImage[],
  {
    tagNames,
    collections,
  }: {
    tagNames: readonly string[];
    collections: readonly Pick<CatalogCollection, 'name' | 'kind'>[];
  },
): CatalogOrganizeSuggestion {
  const knownTags = new Map(tagNames.map((name) => [fold(name), name]));
  const knownCollections = new Map(
    collections.map((collection) => [fold(collection.name), collection]),
  );
  const tokens = new Map<string, Token>();
  const members = images.map((image) => {
    const keys = new Set<string>();
    const add = (kind: Token['kind'], value: unknown) => {
      if (typeof value !== 'string' || !value.trim()) return;
      let name: string;
      try {
        name = validateCatalogCollectionName(value);
      } catch {
        return;
      }
      const key = `${kind}:${fold(name)}`;
      if (!tokens.has(key)) tokens.set(key, { key, name, kind });
      keys.add(key);
    };
    const params = image.generationConfig?.recipeParams;
    if (isRecord(params)) {
      if (Array.isArray(params.selectedStyles)) {
        for (const style of params.selectedStyles) {
          if (isRecord(style) && style.enabled !== false) add('style', style.presetName);
        }
      } else {
        add('style', params.presetName);
      }
    }
    // Imports without a prompt or style do not have enough context for a proposal.
    if (!image.prompt?.trim() && !keys.size) return keys;
    if (image.recipeId && !['default', 'styles'].includes(image.recipeId))
      add('recipe', image.recipeId);
    if ((image.prompt?.length ?? 0) > MAX_WORD_PROMPT) return keys;
    for (const word of fold(image.prompt ?? '').split(/[^\p{L}\p{N}]+/u)) {
      if (word.length >= 3 && !STOPWORDS.has(word)) add('word', word);
    }
    return keys;
  });
  const frequency = new Map<string, number>();
  for (const keys of members) {
    for (const key of keys) frequency.set(key, (frequency.get(key) ?? 0) + 1);
  }
  const remaining = new Set(images.map((_, index) => index));
  const groups: CatalogOrganizeSuggestion['groups'] = [];
  // Prompt starts come first. Every group takes its images, shown or not, so the later types
  // only see what is left and the groups that do not fit wait for the next Suggest.
  const starts = groupPromptStarts(images.map((image) => image.prompt)).flatMap((start) => {
    const existing = knownCollections.get(fold(start.name));
    return existing?.kind === 'smart' ? [] : [{ ...start, name: existing?.name ?? start.name }];
  });
  for (const start of starts) {
    for (const index of start.indices) remaining.delete(index);
    if (groups.length >= MAX_GROUPS) continue;
    groups.push({
      reason: `Prompt start: ${start.name}`,
      collection: start.name,
      tags: [],
      imageIds: start.indices.map((index) => images[index].id),
      previewUrls: spread(start.indices, PREVIEWS).flatMap((index) =>
        images[index].thumbnailUrl ? [images[index].thumbnailUrl!] : [],
      ),
    });
  }
  const moreGroups = starts.length - groups.length;
  // Style and workflow groups, then single words; each sees only the images that are left.
  for (const kinds of [['style', 'recipe'], ['word']]) {
    while (groups.length < MAX_GROUPS) {
      const candidates = new Map<string, number[]>();
      for (const index of remaining) {
        for (const key of members[index]) {
          const indices = candidates.get(key);
          if (indices) indices.push(index);
          else candidates.set(key, [index]);
        }
      }
      let best: { token: Token; indices: number[]; name: string } | undefined;
      for (const token of tokens.values()) {
        if (!kinds.includes(token.kind)) continue;
        if (token.kind === 'word' && (frequency.get(token.key) ?? 0) > images.length * 0.8)
          continue;
        const existing = knownCollections.get(fold(token.name));
        if (existing?.kind === 'smart') continue;
        const indices = candidates.get(token.key);
        if (!indices || indices.length < 2) continue;
        if (
          best &&
          (indices.length < best.indices.length ||
            (indices.length === best.indices.length &&
              priority[token.kind] >= priority[best.token.kind]))
        )
          continue;
        best = {
          token,
          indices,
          name:
            existing?.name ??
            (token.kind === 'word'
              ? token.name[0].toUpperCase() + token.name.slice(1)
              : token.name),
        };
      }
      if (!best) break;
      const { token, indices, name } = best;
      const wordCounts = new Map<string, number>();
      for (const index of indices) {
        for (const key of members[index]) {
          if (key.startsWith('word:')) wordCounts.set(key, (wordCounts.get(key) ?? 0) + 1);
        }
      }
      const words = [...tokens.values()]
        .filter((item) => item.kind === 'word' && item.key !== token.key)
        .map((item) => ({ ...item, count: wordCounts.get(item.key) ?? 0 }))
        .filter((item) => item.count >= indices.length * 0.6)
        .sort((a, b) => b.count - a.count);
      const tags = new Set<string>();
      for (const value of [token.name, ...words.slice(0, 2).map((word) => word.name)]) {
        try {
          const tag = normalizeImageHashtag(
            value.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, ''),
          );
          tags.add(knownTags.get(fold(value)) ?? knownTags.get(fold(tag)) ?? tag);
        } catch {
          continue;
        }
        if (tags.size === 3) break;
      }
      groups.push({
        reason: `${{ style: 'Style', recipe: 'Workflow', word: 'Prompt' }[token.kind]}: ${token.name}`,
        collection: name,
        tags: [...tags],
        imageIds: indices.map((index) => images[index].id),
        previewUrls: spread(indices, PREVIEWS).flatMap((index) =>
          images[index].thumbnailUrl ? [images[index].thumbnailUrl!] : [],
        ),
      });
      for (const index of indices) remaining.delete(index);
    }
  }
  const grouped = groups.reduce((sum, group) => sum + group.imageIds.length, 0);
  return {
    total: images.length,
    scanned: images.length,
    ungrouped: images.length - grouped,
    moreGroups,
    references: 0,
    groups,
  };
}

/** References group only by the first word of their file name: prompt words would name "Png". */
function groupReferenceImages(
  images: readonly SuggestionImage[],
  collections: readonly Pick<CatalogCollection, 'name' | 'kind'>[],
): CatalogOrganizeSuggestion {
  const known = new Map(collections.map((collection) => [fold(collection.name), collection]));
  const starts = groupFileNames(images.map((image) => image.prompt)).flatMap((start) => {
    const existing = known.get(fold(start.name));
    return existing?.kind === 'smart' ? [] : [{ ...start, name: existing?.name ?? start.name }];
  });
  const groups = starts.slice(0, MAX_GROUPS).map((start) => ({
    reason: `File name: ${start.name}`,
    collection: start.name,
    tags: [],
    imageIds: start.indices.map((index) => images[index].id),
    previewUrls: spread(start.indices, PREVIEWS).flatMap((index) =>
      images[index].thumbnailUrl ? [images[index].thumbnailUrl!] : [],
    ),
  }));
  const grouped = groups.reduce((sum, group) => sum + group.imageIds.length, 0);
  return {
    total: images.length,
    scanned: images.length,
    ungrouped: images.length - grouped,
    moreGroups: starts.length - groups.length,
    references: 0,
    groups,
  };
}

export function suggestCatalogOrganization(
  workspaceId: string,
  source: 'outputs' | 'references' = 'outputs',
): CatalogOrganizeSuggestion {
  const { images, total } = listSuggestionImages(workspaceId, SCAN_LIMIT, source);
  const collections = listCatalogCollections(workspaceId);
  const suggestion =
    source === 'references'
      ? groupReferenceImages(images, collections)
      : groupUnorganizedImages(images, {
          tagNames: listCatalogTags(workspaceId).map((tag) => tag.name),
          collections,
        });
  return {
    ...suggestion,
    total,
    ungrouped: total - images.length + suggestion.ungrouped,
    references: source === 'references' ? total : countSuggestionReferences(workspaceId),
  };
}
