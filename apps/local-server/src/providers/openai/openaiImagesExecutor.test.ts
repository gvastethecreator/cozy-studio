import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';

import { buildFiledSourceSpec } from '../../../../../lib/filedBatchItems';
import { buildJobRecipe } from '../../cozyRecipeBuilder';
import { createSelectedStylesGenerationPlan } from '../../../../../components/recipes/styleLayerComposer';
import { createGenerationTaskSpec } from '../../../../../packages/shared/src';
import { compileOpenaiImageApiInput } from '../externalProviderInputs';
import { createOpenaiImagesExecutor } from './openaiImagesExecutor';
import { getExternalProviderRuntimePreflight } from '../runtimeConfig';

const PNG_BYTES = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

describe('OpenAI Images executor', () => {
  it('posts a text-to-image request and stores the returned image without leaking the key', async () => {
    const env = { OPENAI_API_KEY: 'secret-openai-value' };
    const prompt = 'small brass key engraved with Nira Velun';
    const style = {
      aesthetic: 'Nira Velun strokes',
      color_and_tone: 'Nira Velun palette',
      subject_treatment: '',
      lighting_and_shadow: '',
      texture_and_material: '',
      camera_and_composition: '',
      atmosphere_and_mood: '',
      rendering_and_quality: '',
    };
    const plan = createSelectedStylesGenerationPlan({
      hasReferenceImages: false,
      slots: [
        {
          packId: 'fixture_a',
          packName: 'Example',
          strength: 1,
          preset: {
            id: 'ink',
            name: 'Ink',
            style,
            artistDescriptions: [{ name: 'Nira Velun', description: 'fine ink' }],
          },
        },
        {
          packId: 'user_styles',
          packName: 'Personal',
          strength: 1,
          preset: {
            id: 'mine',
            name: 'My style',
            style: { ...style, aesthetic: 'Nira Velun personal', color_and_tone: '' },
          },
        },
      ],
    })!;
    const job = {
      id: 'job-openai',
      workspaceId: 'workspace-1',
      providerId: 'openai' as const,
      prompt: 'fallback prompt',
      sourceSpec: buildFiledSourceSpec({
        requestId: 'spec-openai',
        providerId: 'openai',
        libraryOrganization: null,
        config: {
          prompt,
          attachments: [],
          recipeId: 'styles',
          recipeParams: plan.recipeParams,
          aspectRatio: '9:16',
        },
      }),
    };
    const { authoringSharp } = await import('../../sharpAuthoringAdapter');
    const pixels = await authoringSharp(Buffer.from([255, 0, 0, 255]), {
      raw: { width: 2, height: 2, channels: 1 },
    })
      .png()
      .toBuffer();
    const calls: Array<{ input: string; init?: RequestInit }> = [];
    const writes: string[] = [];
    let declined = false;
    const executor = createOpenaiImagesExecutor({
      env,
      readFile: () => pixels,
      fetch: async (input, init) => {
        calls.push({ input: input as string, init });
        if (declined)
          return Response.json({ error: { code: 'moderation_blocked' } }, { status: 400 });
        return new Response(JSON.stringify({ data: [{ b64_json: PNG_BYTES.toString('base64') }] }));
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
          providerId: 'openai',
          job,
          compiledInput: compileOpenaiImageApiInput(job),
          preflight: getExternalProviderRuntimePreflight('openai', env)!,
        }),
      ),
    );

    expect(calls).toHaveLength(1);
    expect(calls[0].input).toBe('https://api.openai.com/v1/images/generations');
    expect(calls[0].init?.headers).toMatchObject({ Authorization: 'Bearer secret-openai-value' });
    expect(JSON.parse(calls[0].init?.body as string)).toEqual({
      model: 'gpt-image-2.6-flare',
      prompt: expect.stringContaining('small brass key'),
      size: '864x1536',
    });
    const sent = JSON.parse(calls[0].init?.body as string).prompt;
    expect(sent).toContain(prompt);
    expect(sent).toContain('Nira Velun personal');
    expect(sent).toContain('fine ink strokes');
    expect(sent).not.toMatch(/Nira Velun (strokes|palette)/);
    const recipe = buildJobRecipe(
      {
        ...job,
        kind: 'image_generate',
        status: 'completed',
        execution: null,
        originalPrompt: prompt,
        expandedPrompt: null,
        finalPromptUsed: prompt,
        error: null,
        createdAt: '',
        updatedAt: '',
        completedAt: null,
      },
      {
        prompt,
        negativePrompt: null,
        aspectRatio: '9:16',
        imageSize: null,
        recipeId: 'styles',
        batchId: null,
        generatedAt: '',
        libraryId: null,
        context: { workspaceName: null, packVersions: {}, workflow: null },
      },
    );
    expect(recipe.providerPrompt).toBe(sent);
    expect(recipe.prompt).toBe(prompt);
    expect(result.assets).toEqual([
      {
        type: 'file',
        sourcePath: 'D:/studio-library/assets/job-openai-openai-1000.png',
        mimeType: 'image/png',
      },
    ]);
    expect(writes.join('\n')).not.toContain('secret-openai-value');
    job.sourceSpec.assets.push(
      { role: 'reference', name: 'ref', localPath: 'ref.webp' },
      { role: 'mask', name: 'mask', localPath: 'mask.png' },
      { role: 'input', name: 'base', localPath: 'base.png' },
    );
    await Effect.runPromise(
      Effect.scoped(
        executor({
          providerId: 'openai',
          job,
          compiledInput: compileOpenaiImageApiInput(job),
          preflight: getExternalProviderRuntimePreflight('openai', env)!,
        }),
      ),
    );
    expect(calls[1].input).toBe('https://api.openai.com/v1/images/edits');
    expect(new Headers(calls[1].init?.headers).has('Content-Type')).toBe(false);
    const form = calls[1].init?.body as FormData;
    expect(form.getAll('image[]').map((file) => (file as File).type)).toEqual([
      'image/png',
      'image/webp',
    ]);
    const mask = await authoringSharp(Buffer.from(await (form.get('mask') as File).arrayBuffer()))
      .extractChannel('alpha')
      .raw()
      .toBuffer();
    expect([...mask]).toEqual([0, 255, 255, 0]);
    declined = true;
    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor({
            providerId: 'openai',
            job,
            compiledInput: compileOpenaiImageApiInput(job),
            preflight: getExternalProviderRuntimePreflight('openai', env)!,
          }),
        ),
      ),
    ).rejects.toThrow(/OpenAI declined the text.*artist.*ChatGPT/);
    const retired = compileOpenaiImageApiInput(job);
    retired.payload.model = 'gpt-image-1.5';
    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor({
            providerId: 'openai',
            job,
            compiledInput: retired,
            preflight: getExternalProviderRuntimePreflight('openai', env)!,
          }),
        ),
      ),
    ).rejects.toThrow('retired');
    expect(calls).toHaveLength(3);
  });

  it('preserves direct animated GIFs and rejects static images before saving', async () => {
    const env = { OPENAI_API_KEY: 'secret-openai-value' };
    const gifBytes = Buffer.from(
      'R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAFAAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQBFAABACwAAAAAAgACAIEAAP8AAAAAAAAAAAAIBgABCAQQEAA7',
      'base64',
    );
    let responseBytes = gifBytes;
    const job = {
      id: 'job-gif',
      workspaceId: 'workspace-1',
      providerId: 'openai' as const,
      prompt: 'a lantern sways in a seamless loop',
      execution: { model: 'gpt-image-2.6-sunburst', reasoningEffort: 'minimal' as const },
      sourceSpec: createGenerationTaskSpec({
        id: 'spec-gif',
        task: 'image_generate',
        providerId: 'openai',
        prompt: 'a lantern sways in a seamless loop',
        output: { mimeType: 'image/gif', aspectRatio: '16:9' },
      }),
    };
    const requests: unknown[] = [];
    const writes: Array<{ path: string; bytes: unknown }> = [];
    const executor = createOpenaiImagesExecutor({
      env,
      fetch: async (_input, init) => {
        requests.push(JSON.parse(init?.body as string));
        return new Response(
          JSON.stringify({ data: [{ b64_json: responseBytes.toString('base64') }] }),
        );
      },
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: ((filePath, bytes) => {
        writes.push({ path: String(filePath), bytes });
      }) as typeof import('node:fs').writeFileSync,
      now: () => 1000,
    });
    const execute = () =>
      Effect.runPromise(
        Effect.scoped(
          executor({
            providerId: 'openai',
            job,
            compiledInput: compileOpenaiImageApiInput(job),
            preflight: getExternalProviderRuntimePreflight('openai', env)!,
          }),
        ),
      );

    const result = await execute();
    expect(requests[0]).toEqual({
      model: 'gpt-image-2.6-sunburst',
      prompt: expect.stringMatching(/seamless loop[\s\S]*Aspect ratio: 16:9/),
      size: 'auto',
      output_format: 'gif',
      n: 1,
    });
    expect(result.assets).toEqual([
      {
        type: 'file',
        sourcePath: 'D:/studio-library/assets/job-gif-openai-1000.gif',
        mimeType: 'image/gif',
      },
    ]);
    expect(writes[0].bytes).toEqual(gifBytes);
    const writeCount = writes.length;
    responseBytes = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
    await expect(execute()).rejects.toThrow('single-frame GIF');
    expect(writes).toHaveLength(writeCount);
    responseBytes = PNG_BYTES;
    await expect(execute()).rejects.toThrow('declared image/gif, received image/png');
    expect(writes).toHaveLength(writeCount);
    const requestCount = requests.length;
    job.execution.model = 'gpt-image-2';
    await expect(execute()).rejects.toThrow('requires GPT Image 2.6');
    expect(requests).toHaveLength(requestCount);
    expect(writes).toHaveLength(writeCount);
  });
});
