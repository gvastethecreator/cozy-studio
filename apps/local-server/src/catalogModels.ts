import type { Database } from 'bun:sqlite';
import { getDb } from './db/connection';
import type { GlbStats } from './models/glbCheck';

/** A Catalog Entry's Model Attachment row (ADR 0023). The file is `.studio/models/<sha256>.glb`. */
export interface CatalogModel {
  catalogId: string;
  format: 'glb';
  sha256: string;
  sizeBytes: number;
  stats: GlbStats;
  sourceCatalogId: string | null;
  jobId: string | null;
  recipeId: string | null;
  createdAt: string;
}

export type CatalogModelInput = Omit<CatalogModel, 'catalogId' | 'format' | 'createdAt'>;

/** Call inside the transaction that writes the Catalog Entry. */
export function insertCatalogModel(
  database: Database,
  catalogId: string,
  model: CatalogModelInput,
  createdAt: string,
) {
  database
    .query(
      `INSERT INTO catalog_attachments (catalog_id, kind, format, sha256, size_bytes, stats_json,
         source_catalog_id, job_id, recipe_id, created_at)
       VALUES (?, 'model', 'glb', ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      catalogId,
      model.sha256,
      model.sizeBytes,
      JSON.stringify(model.stats),
      model.sourceCatalogId,
      model.jobId,
      model.recipeId,
      createdAt,
    );
}

export function getCatalogModel(catalogId: string, db?: Database): CatalogModel | null {
  const row = getDb(db)
    .query(
      `SELECT catalog_id, sha256, size_bytes, stats_json, source_catalog_id, job_id, recipe_id, created_at
       FROM catalog_attachments WHERE catalog_id = ? AND kind = 'model'`,
    )
    .get(catalogId) as Record<string, string | number | null> | null;
  if (!row) return null;
  return {
    catalogId: String(row.catalog_id),
    format: 'glb',
    sha256: String(row.sha256),
    sizeBytes: Number(row.size_bytes),
    stats: JSON.parse(String(row.stats_json)) as GlbStats,
    sourceCatalogId: row.source_catalog_id === null ? null : String(row.source_catalog_id),
    jobId: row.job_id === null ? null : String(row.job_id),
    recipeId: row.recipe_id === null ? null : String(row.recipe_id),
    createdAt: String(row.created_at),
  };
}

/** SQL for an entry's model hash, for queries over `catalog_images`. */
export const CATALOG_MODEL_SHA256 = `(SELECT attachment.sha256 FROM catalog_attachments attachment
  WHERE attachment.catalog_id = catalog_images.id AND attachment.kind = 'model')`;

/** Whether any entry, live or in the Trash, still names this model file. */
export function isModelFileUsed(sha256: string, db?: Database) {
  return Boolean(
    getDb(db)
      .query("SELECT 1 FROM catalog_attachments WHERE kind = 'model' AND sha256 = ? LIMIT 1")
      .get(sha256),
  );
}
