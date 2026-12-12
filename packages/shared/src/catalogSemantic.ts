import { z } from 'zod';

/** A workspace's local semantic search. Only explicit activation can start a download. */
export const SEMANTIC_RESULT_LIMIT = 100;
export const SEMANTIC_ACTIONS = [
  'activate',
  'pause',
  'resume',
  'rebuild',
  'disable',
  'purge',
] as const;
export type SemanticAction = (typeof SEMANTIC_ACTIONS)[number];
export const semanticQuerySchema = z.union([
  z.strictObject({ text: z.string().trim().min(1).max(512) }),
  z.strictObject({ imageId: z.string().trim().min(1).max(200) }),
]);
export type SemanticQuery = z.infer<typeof semanticQuerySchema>;
export interface SemanticStatus {
  supported: boolean;
  phase:
    | 'unavailable'
    | 'off'
    | 'downloading'
    | 'checking'
    | 'indexing'
    | 'paused'
    | 'ready'
    | 'error';
  downloadBytes: number;
  downloadedBytes: number;
  installedBytes: number;
  total: number;
  indexed: number;
  failed: number;
  error: 'network' | 'integrity' | 'runtime' | 'index' | null;
}
