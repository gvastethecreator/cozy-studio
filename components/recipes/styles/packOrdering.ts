import type { StylePackSummary } from '../../../packages/shared/src/extensions';

function parseTrailingNumber(packId: string) {
  const match = /(\d+)$/.exec(packId);
  return match ? Number(match[1]) : null;
}

export function compareStylePackIdsForDisplay(
  aId: string,
  bId: string,
  orderByPackId?: ReadonlyMap<string, number>,
) {
  const aRank = orderByPackId?.get(aId) ?? null;
  const bRank = orderByPackId?.get(bId) ?? null;

  if (aRank !== null && bRank !== null && aRank !== bRank) return aRank - bRank;
  if (aRank !== null && bRank === null) return -1;
  if (aRank === null && bRank !== null) return 1;

  const aNumeric = parseTrailingNumber(aId);
  const bNumeric = parseTrailingNumber(bId);
  if (aNumeric !== null && bNumeric !== null && aNumeric !== bNumeric) {
    return aNumeric - bNumeric;
  }

  return aId.localeCompare(bId);
}

export function compareStylePackSummariesForDisplay(
  a: Pick<StylePackSummary, 'id' | 'displayOrder'>,
  b: Pick<StylePackSummary, 'id' | 'displayOrder'>,
) {
  const aRank = a.displayOrder ?? null;
  const bRank = b.displayOrder ?? null;
  if (aRank !== null && bRank !== null && aRank !== bRank) return aRank - bRank;
  if (aRank !== null && bRank === null) return -1;
  if (aRank === null && bRank !== null) return 1;
  return compareStylePackIdsForDisplay(a.id, b.id);
}

export function getStylePackDisplayName(_packId: string, packName: string, displayTitle?: string) {
  return displayTitle?.trim() || packName;
}
