import { INSTALLED_STYLE_PACK_SUMMARIES } from '../../../../lib/installedStylePacks';
import { loadStylePresetCatalogSearchIndex } from '../../../../components/recipes/stylePresetCatalogSearchData';
import type { StylePresetCatalogSearchResult } from '../../../../components/recipes/stylePresetManifests';
import type { Session } from '../../types';

export interface ClosestStyleMatch {
  preset: StylePresetCatalogSearchResult;
  score: number;
  matchedTerms: string[];
}

let cachedIndex: Promise<StylePresetCatalogSearchResult[]> | null = null;

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((token) => token.length >= 3);
}

async function readInstalledStylePresets(): Promise<StylePresetCatalogSearchResult[]> {
  if (!cachedIndex) {
    const packIds = INSTALLED_STYLE_PACK_SUMMARIES.map((pack) => pack.id);
    if (packIds.length === 0) return [];
    cachedIndex = loadStylePresetCatalogSearchIndex(packIds)
      .then((index) => index.presets)
      .catch(() => []);
  }
  return cachedIndex;
}

/**
 * Ranks installed Style Pack presets against the analyzed session using declarative extension
 * metadata only (tags, anchors, style DNA keywords), preserving catalog agnosticism (ADR 0011).
 */
export async function findClosestInstalledStyles(
  session: Session,
  limit = 6,
): Promise<ClosestStyleMatch[]> {
  const va = session.visualAnalysis;
  const dna = va?.transferableStyle;
  const queryTerms = new Set<string>([
    ...(session.detectedTags ?? []).flatMap(tokenize),
    ...(va?.aesthetic?.influences ?? []).flatMap(tokenize),
    ...tokenize(va?.aesthetic?.primary_style ?? ''),
    ...tokenize(va?.aesthetic?.fusion_technique ?? ''),
    ...tokenize(dna?.aesthetic ?? ''),
    ...tokenize(dna?.color_and_tone ?? ''),
    ...tokenize(dna?.lighting_and_shadow ?? ''),
    ...tokenize(dna?.texture_and_material ?? ''),
    ...tokenize(dna?.rendering_and_quality ?? ''),
    ...tokenize(dna?.atmosphere_and_mood ?? ''),
  ]);
  if (queryTerms.size === 0) return [];

  const presets = await readInstalledStylePresets();
  const scored: ClosestStyleMatch[] = [];

  for (const preset of presets) {
    const presetTerms = new Set<string>([
      ...preset.tags.flatMap(tokenize),
      ...(preset.styleAnchors ?? []).flatMap(tokenize),
      ...tokenize(preset.name),
      ...tokenize(preset.categoryName),
      ...tokenize(preset.domain ?? ''),
    ]);
    const matchedTerms: string[] = [];
    for (const term of queryTerms) {
      if (presetTerms.has(term)) matchedTerms.push(term);
    }
    if (matchedTerms.length === 0) continue;
    // Slightly reward concise direct tag/anchor matches.
    const score = matchedTerms.length * 10 - Math.min(4, Math.floor(presetTerms.size / 12));
    scored.push({ preset, score, matchedTerms: matchedTerms.slice(0, 4) });
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}
