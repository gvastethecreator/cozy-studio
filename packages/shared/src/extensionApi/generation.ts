import { z } from 'zod';
import { GOOGLE_EXTENDED_IMAGE_RATIOS, GOOGLE_IMAGE_MODELS } from '../googleImageContract';
import type { JobBatchStatus } from '../jobBatches';
import type { JobStatus } from '../types';

// UI only. Never accept raw jobs, URLs, paths, execution flags or credit consent from a bundle.
export const generationId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/);
export const generationInput = z.strictObject({
  workspaceId: generationId,
  providerId: z.string().min(1).max(160),
  neonModel: z.string().max(100).optional(),
  googleImageModel: z.enum(GOOGLE_IMAGE_MODELS).optional(),
  task: z.enum(['image_generate', 'image_edit']),
  prompt: z.string().trim().min(1).max(64000),
  negativePrompt: z.string().max(64000).optional(),
  referenceIds: z.array(generationId).max(16),
  aspectRatio: z.enum([
    '1:1',
    '2:3',
    '3:2',
    '3:4',
    '4:3',
    '4:5',
    '5:4',
    '9:16',
    '16:9',
    '21:9',
    ...GOOGLE_EXTENDED_IMAGE_RATIOS,
  ]),
  imageSize: z.enum(['512px', '1K', '2K', '4K', '8K']),
  count: z.int().min(1).max(16),
  tags: z.array(z.string()).max(100).optional(),
  collection: z.string().nullable().optional(),
});
export const generationRequest = generationInput.extend({ requestId: generationId });
export type GenerationInput = z.infer<typeof generationInput>;
export type GenerationRequest = z.infer<typeof generationRequest>;
export type GenerationReceipt = Pick<GenerationRequest, 'requestId' | 'workspaceId'>;
export interface ExtensionJobBatch {
  id: string;
  workspaceId: string;
  status: JobBatchStatus;
  jobs: { id: string; providerId: string; status: JobStatus }[];
}
export interface GenerationPreview {
  request: GenerationRequest;
  /** A credit challenge interrupts planning. Studio asks separately on submit. */
  creditConfirmationRequired: boolean;
  items: { prompt: string; model: string }[];
}

export interface ExtensionGeneration {
  providers(): Promise<{
    defaultProviderId: string | null;
    providers: {
      providerId: string;
      label: string;
      state: 'ready' | 'sign_in' | 'setup';
      neonModel?: string;
      neonModels?: readonly import('../providers/neon').NeonModel[];
      googleImageModel?: GenerationInput['googleImageModel'];
    }[];
  }>;
  workspaces(): Promise<{ id: string; name: string }[]>;
  ensureWorkspace(event: object, name: string): Promise<{ id: string; name: string }>;
  importReference(
    event: object,
    workspaceId: string,
    file: object,
  ): Promise<{
    catalogImageId: string;
    mimeType: string;
    width: number | null;
    height: number | null;
  }>;
  /** Save the returned request before submitting. Reuse it unchanged if the response is lost. */
  plan(input: GenerationInput): Promise<GenerationPreview>;
  /** Studio shows the user the batch. Null means the user declined. */
  submit(request: GenerationRequest): Promise<ExtensionJobBatch | null>;
  batch(receipt: GenerationReceipt): Promise<ExtensionJobBatch>;
  results(receipt: GenerationReceipt): Promise<{
    images: { id: string; publicUrl: string; thumbnailUrl: string | null }[];
    hasMore: boolean;
  }>;
  cancel(event: object, receipt: GenerationReceipt): Promise<void>;
  /** Refresh on subscribe, reconnect and gaps. Job and image events carry only matching ids. */
  subscribe(
    receipts: readonly GenerationReceipt[],
    refresh: (requestIds: string[]) => void,
  ): () => void;
}
