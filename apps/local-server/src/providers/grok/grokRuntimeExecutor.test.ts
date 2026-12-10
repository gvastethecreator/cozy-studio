import { Effect } from 'effect';
import { providerSync } from '../providerEffect';
import { describe, expect, it } from 'vitest';

import { createGenerationTaskSpec } from '../../../../../packages/shared/src/index';
import type { TurnResult } from '../../codex/turn';
import { createGrokImagineHttpExecutor } from './grokImagineHttpExecutor';
import { createGrokRuntimeExecutor } from './grokRuntimeExecutor';
import { compileGrokImagineInput } from './grokImagineInput';
import type { ProviderRuntimePreflight } from '../runtimeConfig';

const READY_PREFLIGHT: ProviderRuntimePreflight = {
  providerId: 'grok',
  runtimeKind: 'subscription_http',
  secretState: 'not_required',
  secretSource: null,
  localRuntimeState: 'configured',
  localRuntimeSource: 'grok',
  canAttemptExecution: true,
  diagnostics: [],
};

function turnResult(): TurnResult {
  return {
    assets: [{ type: 'file', sourcePath: 'out.png', mimeType: 'image/png' }],
    transcript: 't.json',
    turnId: null,
    threadId: null,
    durationMs: 5,
  };
}

function context() {
  const sourceSpec = createGenerationTaskSpec({
    id: 'spec-grok',
    task: 'image_generate',
    providerId: 'grok',
    prompt: 'banner',
  });
  const job = {
    id: 'job-grok',
    workspaceId: 'workspace-1',
    providerId: 'grok' as const,
    prompt: 'banner',
    execution: null,
    sourceSpec,
  };
  return {
    providerId: 'grok' as const,
    job,
    compiledInput: compileGrokImagineInput(job),
    preflight: READY_PREFLIGHT,
  };
}

describe('grok runtime executor fallback', () => {
  it('uses HTTP when ready and skips CLI', async () => {
    const calls: string[] = [];
    const executor = createGrokRuntimeExecutor({
      isHttpReady: () => true,
      canUseCli: () => true,
      http: () =>
        providerSync(() => {
          calls.push('http');
          return turnResult();
        }),
      cli: () =>
        providerSync(() => {
          calls.push('cli');
          return turnResult();
        }),
    });
    await Effect.runPromise(Effect.scoped(executor(context())));
    expect(calls).toEqual(['http']);
  });

  it('uses CLI only after a confirmed entitlement rejection', async () => {
    let cliCalls = 0;
    const run = (status: number, body: object) => {
      const executor = createGrokRuntimeExecutor({
        isHttpReady: () => true,
        canUseCli: () => true,
        http: createGrokImagineHttpExecutor({
          env: { XAI_API_KEY: 'test-key' },
          getAccessToken: async () => 'test-key',
          fetch: async () => new Response(JSON.stringify(body), { status }),
        }),
        cli: () =>
          providerSync(() => {
            cliCalls += 1;
            return turnResult();
          }),
      });
      return Effect.runPromise(Effect.scoped(executor(context())));
    };

    await expect(run(200, {})).rejects.toMatchObject({
      code: 'execution_uncertain',
      cause: { code: 'empty_response' },
    });
    await expect(run(401, {})).rejects.toMatchObject({ code: 'invalid_grant' });
    expect(cliCalls).toBe(0);

    await expect(run(403, { error: { code: 'entitlement_denied' } })).resolves.toEqual(
      turnResult(),
    );
    expect(cliCalls).toBe(1);
  });
});
