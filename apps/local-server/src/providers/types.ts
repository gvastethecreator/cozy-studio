import type { ProviderEffect } from './providerEffect';
import type {
  GenerationProviderId,
  GenerationTaskSpec,
  JobExecutionOptions,
  JobLibraryContext,
  JobRemoteExecution,
} from '../../../../packages/shared/src';
import type { TurnResult } from '../codex/turn';

export interface GenerationProviderJob {
  id: string;
  attempt?: number;
  workspaceId: string;
  libraryContext?: JobLibraryContext | null;
  providerId?: GenerationProviderId | null;
  sourceSpec?: GenerationTaskSpec | null;
  prompt: string;
  execution?: JobExecutionOptions | null;
  remoteExecution?: JobRemoteExecution | null;
  checkpointRemoteExecution?: (checkpoint: JobRemoteExecution) => void;
  signal?: AbortSignal;
}

export interface GenerationProvider {
  readonly id: string;
  run(job: GenerationProviderJob): ProviderEffect<TurnResult>;
}
