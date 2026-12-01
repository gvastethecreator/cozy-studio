import type { Database } from 'bun:sqlite';
import {
  CHATGPT_CREDIT_COST_WINDOW,
  summarizeChatgptCreditCharges,
  type ChatgptBatchCredits,
  type ChatgptCreditAttribution,
  type ChatgptJobCreditCharge,
  type ChatgptModelCreditCost,
} from '../../../../packages/shared/src/chatgptUsage';
import { getDb } from './connection';

type ChargeRow = {
  job_id: string;
  attempt: number;
  image_model: string;
  credits: number | null;
  attribution: ChatgptCreditAttribution;
  delivered: number;
  measured_at: string;
};

function mapCharge(row: ChargeRow): ChatgptJobCreditCharge {
  return {
    jobId: row.job_id,
    attempt: row.attempt,
    imageModel: row.image_model,
    credits: row.credits,
    attribution: row.attribution,
    delivered: row.delivered === 1,
  };
}

export interface ChatgptCreditChargeInput {
  jobId: string;
  imageModel: string;
  credits: number | null;
  attribution: ChatgptCreditAttribution;
  delivered: boolean;
}

/** Records a measured job; the attempt and batch come from the job row. Returns the row id. */
export function recordChatgptCreditCharge(charge: ChatgptCreditChargeInput, db?: Database) {
  const result = getDb(db)
    .query(
      `INSERT INTO chatgpt_credit_charges
        (job_id, attempt, batch_id, image_model, credits, attribution, delivered, measured_at)
       VALUES (?, COALESCE((SELECT attempt FROM jobs WHERE id = ?), 1),
        (SELECT batch_id FROM jobs WHERE id = ?), ?, ?, ?, ?, ?)`,
    )
    .run(
      charge.jobId,
      charge.jobId,
      charge.jobId,
      charge.imageModel,
      charge.credits,
      charge.attribution,
      charge.delivered ? 1 : 0,
      new Date().toISOString(),
    );
  return Number(result.lastInsertRowid);
}

/** A drop read after the job ended belongs to it too; this replaces its measured credits. */
export function updateChatgptCreditCharge(
  id: number,
  credits: number | null,
  attribution: ChatgptCreditAttribution,
  db?: Database,
) {
  getDb(db)
    .query('UPDATE chatgpt_credit_charges SET credits = ?, attribution = ? WHERE id = ?')
    .run(credits, attribution, id);
}

export function readChatgptBatchCredits(
  batchId: string,
  db?: Database,
): ChatgptBatchCredits | null {
  const rows = getDb(db)
    .query('SELECT * FROM chatgpt_credit_charges WHERE batch_id = ? ORDER BY id')
    .all(batchId) as ChargeRow[];
  if (!rows.length) return null;
  const charges = rows.map(mapCharge);
  return { ...summarizeChatgptCreditCharges(charges), charges };
}

/** The rolling cost per image model over its latest measured jobs, newest model first. */
export function readChatgptCreditCosts(db?: Database): ChatgptModelCreditCost[] {
  const rows = getDb(db)
    .query(
      `SELECT * FROM (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY image_model ORDER BY id DESC) AS position
        FROM chatgpt_credit_charges
      ) WHERE position <= ? ORDER BY id DESC`,
    )
    .all(CHATGPT_CREDIT_COST_WINDOW) as ChargeRow[];
  const byModel = new Map<string, ChargeRow[]>();
  for (const row of rows)
    byModel.set(row.image_model, [...(byModel.get(row.image_model) ?? []), row]);
  return [...byModel].map(([imageModel, modelRows]) => ({
    imageModel,
    jobs: modelRows.length,
    lastMeasuredAt: modelRows[0]?.measured_at ?? null,
    ...summarizeChatgptCreditCharges(modelRows.map(mapCharge)),
  }));
}
