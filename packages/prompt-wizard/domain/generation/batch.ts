import type { CozyGenerationLink } from '../integrations/cozy';

/**
 * Batch contract. It is implemented in `store/cozyStore.ts` (`planBatch`, `generateBatch`)
 * and called from the report and the prompt cards. A plan never spends: it goes through Cozy's
 * `/api/jobs/batches/plan`. A batch goes to Cozy's Jobs queue.
 */
export type BatchTarget =
  | { kind: 'result'; resultId: string }
  | { kind: 'element'; elementId: string };

export interface BatchGenerationItem {
  /** Stable per item, such as `result:<id>` or `element:<id>`. */
  key: string;
  sessionId: string;
  prompt: string;
  /** Where each image is recorded once it exists (`cozyGenerations` or `recordElementGeneration`). */
  target: BatchTarget;
  /** Catalog image used as reference, by id. */
  referenceCatalogId?: string;
  /** Images for this item, 1–16 ("Generar N de cada"). */
  count: number;
  /** Optional per item. Defaults: Cozy's provider choice, 1:1 and 1K. */
  providerId?: string;
  aspectRatio?: string;
  imageSize?: string;
}

export interface BatchGenerationPlan {
  items: { key: string; providerId: string; imageCount: number }[];
  totalImages: number;
  /** Cozy's own plan response, shown as it comes. */
  cozyPlan: unknown;
}

/** One receipt per item, already saved before the request was sent. */
export interface BatchGenerationReceipt {
  items: { key: string; target: BatchTarget; link: CozyGenerationLink }[];
}

export interface BatchGenerationApi {
  planBatch: (items: readonly BatchGenerationItem[]) => Promise<BatchGenerationPlan>;
  generateBatch: (items: readonly BatchGenerationItem[]) => Promise<BatchGenerationReceipt>;
}

export const MAX_BATCH_ITEMS = 16;
export const MAX_IMAGES_PER_ITEM = 16;

export class BatchNotReadyError extends Error {
  constructor() {
    super('La generación en lote todavía no está disponible.');
    this.name = 'BatchNotReadyError';
  }
}
