import { z } from 'zod';

/** A workspace's local ranked search. Only explicit activation can start a download. */
export const RANKED_RESULT_LIMIT = 100;
export const RANKED_ACTIONS = [
  'activate',
  'pause',
  'resume',
  'rebuild',
  'disable',
  'purge',
] as const;
export type RankedAction = (typeof RANKED_ACTIONS)[number];
export const rankedQuerySchema = z.union([
  z.strictObject({ text: z.string().trim().min(1).max(512) }),
  z.strictObject({ imageId: z.string().trim().min(1).max(200) }),
]);
export type RankedQuery = z.infer<typeof rankedQuerySchema>;
const count = z.number().int().nonnegative();
export const rankedStatusSchema = z.object({
  supported: z.boolean(),
  phase: z.enum([
    'unavailable',
    'cancelled',
    'off',
    'downloading',
    'checking',
    'indexing',
    'paused',
    'ready',
    'error',
  ]),
  downloadBytes: count,
  downloadedBytes: count,
  installedBytes: count,
  total: count,
  indexed: count,
  failed: count,
  downloads: z
    .array(z.object({ name: z.string().max(80), source: z.string().max(120), bytes: count }))
    .max(16)
    .optional(),
  modelId: z.string().max(64).optional(),
  error: z.enum(['space', 'network', 'integrity', 'runtime', 'index']).nullable(),
});
export type RankedStatus = z.infer<typeof rankedStatusSchema>;

export interface LibraryRanker {
  rank(
    workspaceId: string,
    query: RankedQuery,
    candidateIds: readonly string[],
    limit: number,
  ): Promise<string[]>;
  status(workspaceId: string): Promise<RankedStatus>;
}
