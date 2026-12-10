import {
  getInstalledStylePacksVersion,
  INSTALLED_STYLE_PACK_SUMMARIES,
} from '../../../../lib/installedStylePacks';
import { loadStylePresetCatalogSearchIndex } from '../../../../components/recipes/stylePresetCatalogSearchData';
import type { StylePresetCatalogSearchResult } from '../../../../components/recipes/stylePresetManifests';
import { measureImage } from '../../lib/measure/measure';
import type { MeasuredImage, Session } from '../../types';
import { comparePalettes, FULL_BAR_DELTA_E } from './charts/comparePalettes';

export interface ClosestStyleMatch {
  preset: StylePresetCatalogSearchResult;
  score: number;
  matchedTerms: string[];
  /** Area-weighted ΔE (OKLab) between the measured palette and the preset's card image. */
  paletteDeltaE?: number;
}

/** The index of the installed packs, read again when the installed pack list changes. */
let cachedIndex: { version: number; presets: Promise<StylePresetCatalogSearchResult[]> } | null =
  null;
/** Card palettes by card URL; a card that fails to load is remembered as null. */
const cardPalettes = new Map<string, Promise<MeasuredImage['palette'] | null>>();
const MAX_CARD_PALETTES = 200;
/** Text matches whose card palettes are measured, best first. */
const PALETTE_CANDIDATES = 12;
/** Points a perfect palette match adds; a word match is worth 10. */
const PALETTE_WEIGHT = 20;

/** Words that carry no style: DNA prose repeats them in every preset. */
const STOP_WORDS = new Set(
  (
    'the and with for from into onto over under that this these those their its are was were ' +
    'has have had but not all any each few more most other some such only own same than too very ' +
    'can will just one two per via use used using made make like look looks feel feels style ' +
    'styles image images picture scene subject subjects soft light lights tone tones color ' +
    'colors colour colours overall general high low quality detail details detailed rendering ' +
    'rendered natural rich deep strong subtle slight gentle mood visual visuals'
  ).split(' '),
);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

async function readInstalledStylePresets(): Promise<StylePresetCatalogSearchResult[]> {
  const version = getInstalledStylePacksVersion();
  if (!cachedIndex || cachedIndex.version !== version) {
    const packIds = INSTALLED_STYLE_PACK_SUMMARIES.map((pack) => pack.id);
    if (packIds.length === 0) return [];
    cachedIndex = {
      version,
      presets: loadStylePresetCatalogSearchIndex(packIds)
        .then((index) => index.presets)
        .catch(() => []),
    };
  }
  return cachedIndex.presets;
}

function readCardPalette(url: string): Promise<MeasuredImage['palette'] | null> {
  let palette = cardPalettes.get(url);
  if (!palette) {
    if (cardPalettes.size >= MAX_CARD_PALETTES) cardPalettes.clear();
    palette = fetch(url)
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error('card'))))
      .then((blob) => measureImage(blob))
      .then((measured) => (measured.palette.length ? measured.palette : null))
      .catch(() => null);
    cardPalettes.set(url, palette);
  }
  return palette;
}

/**
 * Ranks installed Style Pack presets against the analyzed session using declarative extension
 * metadata only (tags, anchors, style DNA keywords), preserving catalog agnosticism (ADR 0011).
 * The best text matches are then scored by palette ΔE between the session's measured palette and
 * each preset's card image.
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
  scored.sort((a, b) => b.score - a.score);

  const palette = session.measured?.palette;
  if (palette?.length) {
    const candidates = scored.slice(0, PALETTE_CANDIDATES);
    await Promise.all(
      candidates.map(async (match) => {
        if (!match.preset.defaultImage) return;
        const card = await readCardPalette(match.preset.defaultImage);
        if (!card) return;
        const deltaE = comparePalettes(palette, card).overall;
        match.paletteDeltaE = deltaE;
        match.score += Math.max(0, 1 - deltaE / FULL_BAR_DELTA_E) * PALETTE_WEIGHT;
      }),
    );
    candidates.sort((a, b) => b.score - a.score);
    return candidates.slice(0, limit);
  }
  return scored.slice(0, limit);
}
