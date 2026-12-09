import { getInstalledStylePackSummary } from '../../../../lib/installedStylePackRegistry';

// Display-only category labels come declaratively from each installed style pack (ADR 0011).
// Source category keys, hashes, thumbnails and saved IDs stay unchanged.
export function getStyleCategoryDisplayName(packId: string, sourceCategory: string) {
  return (
    getInstalledStylePackSummary(packId)?.categoryDisplayNames?.[sourceCategory] ?? sourceCategory
  );
}
