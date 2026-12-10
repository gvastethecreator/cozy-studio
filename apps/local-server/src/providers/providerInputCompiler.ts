import type {
  BuiltInGenerationProvider,
  CompiledProviderInput,
  GenerationProviderId,
} from '../../../../packages/shared/src';
import type { GenerationProviderJob } from './types';
import { collectDirectGifJobIssues } from '../../../../packages/shared/src/openaiImageContract';
import { getProviderAdapter } from './registry';

export type ProviderInputCompiler = (job: GenerationProviderJob) => CompiledProviderInput;

export type CompilableProviderId = BuiltInGenerationProvider;

export function hasProviderInputCompiler(
  providerId: GenerationProviderId,
): providerId is CompilableProviderId {
  return getProviderAdapter(providerId) !== null;
}

export function compileProviderInputForJob(
  providerId: GenerationProviderId,
  job: GenerationProviderJob,
): CompiledProviderInput {
  const compiler = getProviderAdapter(providerId)?.compile;

  if (!compiler) {
    throw new Error(`No provider input compiler registered for "${providerId}".`);
  }

  const gifIssues = collectDirectGifJobIssues({
    providerId,
    imageModel: job.execution?.model,
    sourceSpec: job.sourceSpec,
  });
  if (gifIssues.length > 0) throw new Error(gifIssues[0]!.message);

  return compiler(job);
}
