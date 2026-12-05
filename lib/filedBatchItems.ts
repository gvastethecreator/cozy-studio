import { DEFAULT_GENERATION_CONFIG } from '../constants';
import type { LibraryOrganization } from '../packages/shared/src/catalogCollections';
import type {
  GenerationProviderId,
  GenerationTaskKind,
} from '../packages/shared/src/generationContracts';
import type { CreateJobRequest } from '../packages/shared/src/types';
import type { ImageGenerationConfig } from '../types';
import { buildGenerationTaskSpecFromRecipe } from './recipeModules/taskSpec';

export type FiledSourceSpec = ReturnType<typeof buildGenerationTaskSpecFromRecipe>;

/**
 * The source spec of a batch sent by an agent (MCP) or by Prompt Wizard: Studio's default
 * config, one image per item, execution defaults from Studio Settings and the given filing.
 * Throws when the workflow or its references are invalid.
 */
export function buildFiledSourceSpec({
  requestId,
  providerId,
  task,
  config,
  libraryOrganization,
}: {
  requestId: string;
  providerId: GenerationProviderId;
  task?: GenerationTaskKind;
  config: Partial<ImageGenerationConfig> & Pick<ImageGenerationConfig, 'prompt' | 'attachments'>;
  libraryOrganization: LibraryOrganization | null;
}): FiledSourceSpec {
  const sourceSpec = buildGenerationTaskSpecFromRecipe({
    id: requestId,
    providerId,
    task,
    config: { ...DEFAULT_GENERATION_CONFIG, ...config, batchCount: 1 },
  });
  // The normal intake resolves execution defaults from Studio Settings.
  delete sourceSpec.metadata.execution;
  // Always set, also when empty: the caller's filing, even none, replaces Studio's automatic filing.
  sourceSpec.metadata.libraryOrganization = libraryOrganization;
  return sourceSpec;
}

/** `count` identical items for `POST /api/jobs/batches`. The same input gives the same items. */
export function filedBatchItems(
  sourceSpec: FiledSourceSpec,
  {
    workspaceId,
    providerId,
    count,
  }: { workspaceId: string; providerId: GenerationProviderId; count: number },
) {
  return Array.from({ length: count }, (): CreateJobRequest => ({
    workspaceId,
    providerId,
    kind: sourceSpec.task,
    prompt: sourceSpec.prompt,
    sourceSpec,
  }));
}
