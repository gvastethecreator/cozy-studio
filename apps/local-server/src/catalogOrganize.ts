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
import { fileNameWord, groupFileNames, groupPromptStarts } from './catalogPromptGroups';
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
      kind: 'start' as const,
      detail: start.name,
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
        kind: ({ style: 'style', recipe: 'workflow', word: 'word' } as const)[token.kind],
        detail: token.name,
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

type SuggestedGroup = CatalogOrganizeSuggestion['groups'][number];
type VisualResult = {
  state: 'off' | 'indexing' | 'ready' | 'unavailable';
  groups: string[][];
  pending: number;
};
/** Groups imported references by look. `ids` is oldest first; it reads stored vectors only. */
export type VisualGrouper = (workspaceId: string, ids: string[]) => Promise<VisualResult>;
// The newest references that the visual pass reads; older ones keep their file-name groups.
const VISUAL_LIMIT = 2000;

/** References group by the first word of their file name; prompt words would name "Png". */
function groupReferenceImages(
  images: readonly SuggestionImage[],
  collections: readonly Pick<CatalogCollection, 'name' | 'kind'>[],
) {
  const known = new Map(collections.map((collection) => [fold(collection.name), collection]));
  const byName = groupFileNames(images.map((image) => image.prompt));
  const starts = byName.flatMap((start) => {
    const existing = known.get(fold(start.name));
    return existing?.kind === 'smart' ? [] : [{ ...start, name: existing?.name ?? start.name }];
  });
  const named = new Set(byName.flatMap((start) => start.indices));
  const group = (kind: 'fileName' | 'visual', name: string, indices: number[]): SuggestedGroup => ({
    reason: `${kind === 'fileName' ? 'File name' : 'Looks alike'}: ${name}`,
    kind,
    detail: name,
    collection: name,
    tags: [],
    imageIds: indices.map((index) => images[index].id),
    previewUrls: spread(indices, PREVIEWS).flatMap((index) =>
      images[index].thumbnailUrl ? [images[index].thumbnailUrl!] : [],
    ),
  });
  return {
    fileGroups: starts.map((start) => group('fileName', start.name, start.indices)),
    // A smart collection's name drops its group, but those images are not offered a second time.
    left: images.flatMap((_, index) => (named.has(index) ? [] : [index])),
    visualGroup: (indices: number[]) => {
      const counts = new Map<string, number>();
      for (const index of indices) {
        const word = fileNameWord(images[index].prompt);
        if (word) counts.set(word, (counts.get(word) ?? 0) + 1);
      }
      const top = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
      const label = top && top[0].toUpperCase() + top.slice(1);
      const existing = label && known.get(fold(label));
      return group('visual', existing ? existing.name : (label ?? ''), indices);
    },
    known,
  };
}

/** Imported references in no collection: file-name groups first, then groups by look. */
export async function suggestReferenceOrganization(
  workspaceId: string,
  visual?: VisualGrouper,
): Promise<CatalogOrganizeSuggestion> {
  const { images, total } = listSuggestionImages(workspaceId, SCAN_LIMIT, 'references');
  const collections = listCatalogCollections(workspaceId);
  const { fileGroups, left, visualGroup, known } = groupReferenceImages(images, collections);
  const toGroup = left.slice(0, VISUAL_LIMIT);
  const looked: VisualResult = visual
    ? await visual(workspaceId, toGroup.map((index) => images[index].id).reverse()).catch(() => ({
        state: 'off' as const,
        groups: [],
        pending: toGroup.length,
      }))
    : { state: 'off', groups: [], pending: toGroup.length };
  const position = new Map(images.map((image, index) => [image.id, index]));
  const used = new Set(fileGroups.map((item) => fold(item.collection)));
  let unnamed = 0;
  const visualGroups = looked.groups
    .map((ids) => ids.flatMap((id) => (position.has(id) ? [position.get(id)!] : [])))
    .filter((indices) => indices.length >= 3)
    .map((indices) => {
      const item = visualGroup(indices);
      // A smart collection or an earlier name cannot take a second group: number it instead.
      let name = item.collection;
      const smart = name && known.get(fold(name))?.kind === 'smart';
      if (!name || smart || used.has(fold(name))) {
        // Skip numbers that an earlier run already turned into a collection.
        do name = `References ${++unnamed}`;
        while (used.has(fold(name)) || known.has(fold(name)));
      }
      used.add(fold(name));
      return { ...item, reason: `Looks alike: ${name}`, collection: name, detail: name };
    });
  const all = [...fileGroups, ...visualGroups];
  const groups = all.slice(0, MAX_GROUPS);
  const grouped = groups.reduce((sum, item) => sum + item.imageIds.length, 0);
  return {
    total,
    scanned: images.length,
    ungrouped: total - grouped,
    moreGroups: all.length - groups.length,
    references: total,
    visual: { state: looked.state, pending: looked.pending, left: left.length },
    groups,
  };
}

export function suggestCatalogOrganization(workspaceId: string): CatalogOrganizeSuggestion {
  const { images, total } = listSuggestionImages(workspaceId, SCAN_LIMIT);
  const suggestion = groupUnorganizedImages(images, {
    tagNames: listCatalogTags(workspaceId).map((tag) => tag.name),
    collections: listCatalogCollections(workspaceId),
  });
  return {
    ...suggestion,
    total,
    ungrouped: total - images.length + suggestion.ungrouped,
    references: countSuggestionReferences(workspaceId),
  };
}
