import { Effect } from 'effect';
import type { JobRemoteExecution } from '../../../../../packages/shared/src/types';
import { describe, expect, it } from 'vitest';

import { createGenerationTaskSpec } from '../../../../../packages/shared/src';
import { compileReplicateImageApiInput } from '../externalProviderInputs';
import { createReplicateImageExecutor } from './replicateExecutor';
import { getExternalProviderRuntimePreflight } from '../runtimeConfig';

const WEBP_BYTES = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]);

describe('Replicate executor', () => {
  it('runs a synchronous prediction and downloads its first output', async () => {
    const env = { REPLICATE_API_TOKEN: 'secret-replicate-value' };
    const job = {
      id: 'job-replicate',
      workspaceId: 'workspace-1',
      providerId: 'replicate' as const,
      prompt: 'fallback prompt',
      sourceSpec: createGenerationTaskSpec({
        id: 'spec-replicate',
        task: 'image_generate',
        providerId: 'replicate',
        prompt: 'small brass key',
        negativePrompt: 'blur',
        output: { aspectRatio: '16:9' },
      }),
    };
    const calls: Array<{ input: string; init?: RequestInit }> = [];
    const writes: string[] = [];
    let properties: Record<string, unknown> = {
      image_input: { type: 'array', maxItems: 2 },
      mask: { type: 'string' },
      prompt: { type: 'string' },
    };
    let pending = false;
    const executor = createReplicateImageExecutor({
      sleep: () => Effect.void,
      env,
      readFile: () => WEBP_BYTES,
      fetch: async (input, init) => {
        calls.push({ input: input as string, init });
        if ((input as string).endsWith('/fixture/edit'))
          return Response.json({
            latest_version: {
              id: 'fixture-version',
              openapi_schema: { components: { schemas: { Input: { properties } } } },
            },
          });
        if (pending && (input as string).endsWith('/predictions'))
          return Response.json({ id: 'slow', status: 'starting', output: null }, { status: 201 });
        if ((input as string).endsWith('/predictions/slow'))
          return Response.json({
            id: 'slow',
            status: 'succeeded',
            output: ['https://replicate.delivery/out.webp'],
          });
        if ((input as string).endsWith('/predictions')) {
          return new Response(
            JSON.stringify({
              status: 'succeeded',
              output: ['https://replicate.delivery/out.webp'],
            }),
          );
        }
        return new Response(WEBP_BYTES, { headers: { 'content-type': 'image/webp' } });
      },
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: ((filePath, content) => {
        writes.push(`${String(filePath)} ${typeof content === 'string' ? content : ''}`);
      }) as typeof import('node:fs').writeFileSync,
      now: () => 1000,
    });

    const result = await Effect.runPromise(
      Effect.scoped(
        executor({
          providerId: 'replicate',
          job,
          compiledInput: compileReplicateImageApiInput(job),
          preflight: getExternalProviderRuntimePreflight('replicate', env)!,
        }),
      ),
    );

    expect(calls.map((call) => call.input)).toEqual([
      'https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions',
      'https://replicate.delivery/out.webp',
    ]);
    expect(calls[0].init?.headers).toMatchObject({
      Authorization: 'Bearer secret-replicate-value',
      Prefer: 'wait',
    });
    expect(JSON.parse(calls[0].init?.body as string)).toEqual({
      input: { prompt: 'small brass key\n\nAvoid: blur', aspect_ratio: '16:9' },
    });
    expect(result.assets).toEqual([
      {
        type: 'file',
        sourcePath: 'D:/studio-library/assets/job-replicate-replicate-1000.webp',
        mimeType: 'image/webp',
      },
    ]);
    expect(writes.join('\n')).not.toContain('secret-replicate-value');
    const compiledInput = compileReplicateImageApiInput(job);
    compiledInput.payload.model = 'fixture/edit';
    const asset = {
      role: 'input' as const,
      name: 'base',
      localPath: 'base.webp',
      sourceUrl: null,
      catalogId: null,
      strength: null,
      hasInlineData: false,
    };
    compiledInput.payload.assets.push(
      asset,
      { ...asset, role: 'reference' },
      { ...asset, role: 'mask' },
    );
    let saved: JobRemoteExecution | undefined;
    const run = () =>
      Effect.runPromise(
        Effect.scoped(
          executor({
            providerId: 'replicate',
            job: {
              ...job,
              remoteExecution: saved,
              checkpointRemoteExecution: (value) => {
                saved = value;
              },
            },
            compiledInput,
            preflight: getExternalProviderRuntimePreflight('replicate', env)!,
          }),
        ),
      );
    await run();
    const uri = 'data:image/webp;base64,' + Buffer.from(WEBP_BYTES).toString('base64');
    expect(calls[3].input).toBe('https://api.replicate.com/v1/predictions');
    expect(JSON.parse(calls[3].init?.body as string).version).toBe('fixture-version');
    expect(JSON.parse(calls[3].init?.body as string).input).toEqual({
      prompt: 'small brass key\n\nAspect ratio: 16:9\n\nAvoid: blur',
      image_input: [uri, uri],
      mask: uri,
    });
    properties.negative_prompt = { type: 'string' };
    properties.aspect_ratio = { type: 'string' };
    await run();
    expect(JSON.parse(calls.at(-2)?.init?.body as string).input).toEqual({
      prompt: 'small brass key',
      negative_prompt: 'blur',
      aspect_ratio: '16:9',
      image_input: [uri, uri],
      mask: uri,
    });
    properties = { image: { type: 'string' } };
    await expect(run()).rejects.toThrow('Remove extra');
    compiledInput.payload.assets.length = 1;
    await expect(run()).rejects.toThrow('no prompt field');
    compiledInput.payload.prompt = '';
    compiledInput.payload.negativePrompt = null;
    compiledInput.payload.output.aspectRatio = null;
    await run();
    expect(JSON.parse(calls.at(-2)?.init?.body as string).input).toEqual({ image: uri });
    properties = { prompt: { type: 'string' } };
    await expect(run()).rejects.toThrow('no image input');
    expect(calls.at(-1)?.input).toMatch(/fixture\/edit$/);
    pending = true;
    compiledInput.payload.model = 'black-forest-labs/flux-schnell';
    compiledInput.payload.assets.length = 0;
    compiledInput.payload.prompt = 'small brass key';
    await run();
    expect(calls.slice(-3).map((call) => call.input)).toEqual([
      calls[0].input,
      'https://api.replicate.com/v1/predictions/slow',
      'https://replicate.delivery/out.webp',
    ]);
    expect(saved).toMatchObject({
      providerId: 'replicate',
      predictionId: 'slow',
      phase: 'accepted',
    });
    const beforeResume = calls.length;
    await run();
    expect(calls.slice(beforeResume).map((call) => call.input)).toEqual([
      'https://api.replicate.com/v1/predictions/slow',
      'https://replicate.delivery/out.webp',
    ]);
  });
});
