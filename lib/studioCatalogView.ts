import type { CatalogImage } from '../packages/shared/src';

export interface StudioCatalogView {
  entries: CatalogImage[];
  byId: Map<string, CatalogImage>;
  byBatchId: Map<string, CatalogImage[]>;
}

function createdAtMs(entry: Pick<CatalogImage, 'createdAt'>) {
  return Date.parse(entry.createdAt) || 0;
}

export function resolveCatalogEntryBatchId(entry: Pick<CatalogImage, 'batchId' | 'jobId' | 'id'>) {
  return entry.batchId || `studio-${entry.jobId ?? entry.id}`;
}

export function createCatalogView(
  entries: CatalogImage[],
  { preserveOrder = false }: { preserveOrder?: boolean } = {},
): StudioCatalogView {
  let sortedEntries = entries;
  if (!preserveOrder) {
    const timestamps = new Map(entries.map((entry) => [entry, createdAtMs(entry)]));
    sortedEntries = entries.toSorted(
      (a, b) => timestamps.get(b)! - timestamps.get(a)! || a.id.localeCompare(b.id),
    );
  }
  const byId = new Map<string, CatalogImage>();
  const byBatchId = new Map<string, CatalogImage[]>();

  for (const entry of sortedEntries) {
    byId.set(entry.id, entry);
    const batchId = resolveCatalogEntryBatchId(entry);
    const batchEntries = byBatchId.get(batchId);
    if (batchEntries) batchEntries.push(entry);
    else byBatchId.set(batchId, [entry]);
  }

  return {
    entries: sortedEntries,
    byId,
    byBatchId,
  };
}
