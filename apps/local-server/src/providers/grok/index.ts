import { collectGrokImagineJobIssues } from '../../../../../packages/shared/src/grokImagineContract';
import { getBuiltInProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import { readGrokRuntimeDoctor } from './grokRuntimeDoctor';
import type { ProviderAdapter } from '../adapter';
import type { ProviderIntakeError } from '../adapter';
import { compileGrokImagineInput } from './grokImagineInput';
import { createGrokRuntimeExecutor } from './grokRuntimeExecutor';
import { XAI_KEY_ENV_NAMES } from '../../auth/tokens';

function grokIssueError(
  input: Parameters<typeof collectGrokImagineJobIssues>[0],
): ProviderIntakeError | null {
  const issues = collectGrokImagineJobIssues(input);
  if (issues.length === 0) return null;
  return {
    status: 400,
    body: {
      error: issues[0]!.message,
      code: issues[0]!.code,
      field: issues[0]!.field,
      reason: issues[0]!.message,
      issues,
    },
  };
}

export const grokProviderAdapter: ProviderAdapter = {
  manifest: getBuiltInProviderManifest('grok'),
  workerTarget: 'external',
  compile: compileGrokImagineInput,
  defaults: ({ env, grokRuntime }) => {
    const override = env.GROK_IMAGE_MODEL?.trim() || null;
    const runtime = grokRuntime ?? readGrokRuntimeDoctor();
    return {
      model: override || runtime.defaultModel || '',
      reasoningEffort: 'low',
      serviceTier: null,
    };
  },
  createExecutor: () => createGrokRuntimeExecutor(),
  apiKey: { label: 'xAI API key', envNames: XAI_KEY_ENV_NAMES },
  intake: {
    checkPreparedExecution: ({ execution, sourceSpec, services }) =>
      grokIssueError({
        sourceSpec,
        execution,
        availableModels:
          services.readLiveModels?.('grok') ?? readGrokRuntimeDoctor().availableModels,
      }),
  },
  retry: {
    checkRetry: ({ job, readLiveModels }) =>
      grokIssueError({
        sourceSpec: job.sourceSpec,
        execution: job.execution,
        availableModels: readLiveModels('grok') ?? [],
      }),
  },
};
