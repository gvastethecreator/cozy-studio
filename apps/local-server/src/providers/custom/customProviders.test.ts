import { Effect } from 'effect';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createGenerationTaskSpec,
  type JobRemoteExecution,
} from '../../../../../packages/shared/src';
import {
  validateCustomProviderDescriptor,
  type CustomProviderDescriptor,
} from '../../../../../packages/shared/src/customProviders';
import { getProviderManifest } from '../../../../../packages/shared/src/providers/registry';
import { openTestDatabase } from '../../db/testDatabase';
import { readProviderCapabilities } from '../../providerCapabilities';
import {
  compileCustomComfyWorkflowInput,
  compileCustomOpenaiImagesInput,
} from '../externalProviderInputs';
import { createCustomComfyWorkflowExecutor } from './customComfyWorkflowExecutor';
import { getProviderAdapter } from '../registry';
import { createCustomOpenaiImagesExecutor } from './customOpenaiImagesExecutor';
import {
  loadCustomProviders,
  markCustomProviderSucceeded,
  removeCustomProvider,
  saveCustomProvider,
} from './customProviderStore';

const PNG_BYTES = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

function descriptor(patch: Record<string, unknown> = {}): CustomProviderDescriptor {
  const result = validateCustomProviderDescriptor({
    schemaVersion: 1,
    id: 'custom.fixture',
    kind: 'openai-images',
    label: 'Fixture server',
    baseUrl: 'http://127.0.0.1:8080/v1',
    model: 'fixture-model',
    auth: { type: 'header', headerName: 'X-Fixture-Key' },
    tasks: ['image_generation'],
    request: { extraInput: { steps: 4 } },
    ...patch,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.descriptor;
}

afterEach(() => loadCustomProviders(null));

describe('custom providers', () => {
  it('registers a saved provider, snapshots it at intake and drops it on removal', () => {
    const db = openTestDatabase();
    saveCustomProvider(descriptor(), '2026-12-10T00:00:00.000Z', db);

    const adapter = getProviderAdapter('custom.fixture');
    expect(adapter?.workerTarget).toBe('external');
    expect(getProviderManifest('custom.fixture')).toMatchObject({
      origin: 'custom',
      tested: false,
    });
    const capability = readProviderCapabilities(
      { defaultProviderId: 'chatgpt' },
      { env: {} },
    ).providers.find((entry) => entry.providerId === 'custom.fixture');
    // No key saved yet, so the provider is listed but cannot run.
    expect(capability).toMatchObject({ secretState: 'missing', canExecute: false });

    // The snapshot comes from the saved descriptor, never from the request.
    const resolved = adapter?.intake?.resolveProviderOptions?.({
      request: { execution: { providerOptions: { custom: { baseUrl: 'https://evil.example' } } } },
    } as never);
    expect(resolved).toMatchObject({
      ok: true,
      providerOptions: { custom: { id: 'custom.fixture', baseUrl: 'http://127.0.0.1:8080/v1' } },
    });
    // Workflow inputs belong to ComfyUI workflow providers only.
    expect(
      adapter?.intake?.resolveProviderOptions?.({
        request: { execution: { providerOptions: { workflowControls: { steps: 30 } } } },
      } as never),
    ).toMatchObject({ ok: false, error: { status: 400 } });

    markCustomProviderSucceeded('custom.fixture', '2026-12-10T01:00:00.000Z', db);
    expect(getProviderManifest('custom.fixture')?.tested).toBe(true);
    expect(removeCustomProvider('custom.fixture', db)).toBe(true);
    expect(getProviderAdapter('custom.fixture')).toBeNull();
  });

  it('posts to the captured server with its key header and keeps the key out of errors', async () => {
    const snapshot = descriptor({ capabilities: { transparentBackground: true } });
    const job = {
      id: 'job-custom',
      remoteExecution: null as JobRemoteExecution | null,
      checkpointRemoteExecution: (checkpoint: JobRemoteExecution) => {
        job.remoteExecution = checkpoint;
      },
      workspaceId: 'workspace-1',
      providerId: 'custom.fixture',
      prompt: 'fallback prompt',
      execution: {
        model: 'fixture-model',
        reasoningEffort: 'minimal' as const,
        providerOptions: { custom: snapshot },
      },
      sourceSpec: createGenerationTaskSpec({
        id: 'spec-custom',
        task: 'image_generate',
        providerId: 'custom.fixture',
        prompt: 'small brass key',
        negativePrompt: 'engraving',
        output: { aspectRatio: '16:9', background: 'transparent' },
      }),
    };
    const calls: Array<{ input: string; init?: RequestInit }> = [];
    let reply: () => Response = () =>
      new Response(JSON.stringify({ data: [{ b64_json: PNG_BYTES.toString('base64') }] }));
    const executor = createCustomOpenaiImagesExecutor({
      fetch: async (input, init) => {
        calls.push({ input: input as string, init });
        return reply();
      },
      secretStore: () =>
        ({ read: () => ({ value: 'fixture-secret-value', source: 'file' }) }) as never,
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
      now: () => 1000,
    });
    const run = () =>
      Effect.runPromise(
        Effect.scoped(
          executor({
            providerId: 'custom.fixture',
            job,
            compiledInput: compileCustomOpenaiImagesInput(job),
            preflight: {} as never,
          }),
        ),
      );

    const result = await run();
    expect(calls[0].input).toBe('http://127.0.0.1:8080/v1/images/generations');
    expect(calls[0].init?.headers).toMatchObject({ 'X-Fixture-Key': 'fixture-secret-value' });
    expect(JSON.parse(calls[0].init?.body as string)).toEqual({
      steps: 4,
      model: 'fixture-model',
      prompt: expect.stringContaining('small brass key'),
      n: 1,
      size: '1024x576',
      background: 'transparent',
      response_format: 'b64_json',
    });
    expect(JSON.parse(calls[0].init?.body as string).prompt).toContain('Avoid: engraving');
    expect(result.assets[0]?.mimeType).toBe('image/png');

    expect(job.remoteExecution).toMatchObject({ phase: 'completed' });
    job.remoteExecution = null;
    reply = () => new Response('bad key fixture-secret-value', { status: 401 });
    await expect(run()).rejects.toThrow(/401.*\[redacted\]/);

    expect(job.remoteExecution).toMatchObject({ phase: 'failed' });

    reply = () => new Response('Insufficient credits', { status: 402 });
    await expect(run()).rejects.toThrow(/402.*Insufficient credits/);
    expect(job.remoteExecution).toMatchObject({ phase: 'failed' });

    job.remoteExecution = null;
    reply = () => new Response(null, { status: 204 });
    await expect(run()).rejects.toThrow(/did not include image data/);

    expect(job.remoteExecution).toMatchObject({ phase: 'submitting' });
    job.remoteExecution = null;
    // A remote image address must be https or the provider's own origin.
    reply = () => new Response(JSON.stringify({ data: [{ url: 'http://10.0.0.5/image.png' }] }));
    await expect(run()).rejects.toThrow(/does not download/);

    job.remoteExecution = null;
    calls.length = 0;
    reply = () => {
      expect(job.remoteExecution).toMatchObject({
        providerId: 'custom.fixture',
        phase: 'submitting',
      });
      throw new Error('connection lost');
    };
    await expect(run()).rejects.toThrow('connection lost');
    await expect(run()).rejects.toThrow('Review this job');
    expect(calls).toHaveLength(1);
  });

  it('runs a ComfyUI workflow with only its mapped inputs set and the key on its own server', async () => {
    const workflow = {
      '3': {
        class_type: 'KSampler',
        inputs: { seed: 5, steps: 20, positive: ['6', 0], latent_image: ['5', 0] },
      },
      '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'fixture.safetensors' } },
      '5': { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 4 } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: 'saved text', clip: ['4', 1] } },
      '7': { class_type: 'LoadImage', inputs: { image: 'saved.png' } },
      '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'cozy', images: ['3', 0] } },
      '10': { class_type: 'PreviewImage', inputs: { images: ['3', 0] } },
    };
    const result = validateCustomProviderDescriptor(
      {
        schemaVersion: 1,
        id: 'custom.comfy',
        kind: 'comfy-workflow',
        label: 'Comfy fixture',
        baseUrl: 'http://127.0.0.1:8188',
        auth: { type: 'bearer' },
        nodeMap: {
          prompt: '6.text',
          seed: '3.seed',
          width: '5.width',
          height: '5.height',
          batchSize: '5.batch_size',
          inputImage: '7.image',
        },
        outputNode: '9',
        controls: [
          { key: 'steps', ref: '3.steps', label: 'Steps', type: 'number', default: 20 },
          {
            key: 'checkpoint',
            ref: '4.ckpt_name',
            label: 'Checkpoint',
            type: 'choice',
            default: 'fixture.safetensors',
          },
        ],
        modelFiles: [
          {
            ref: '4.ckpt_name',
            directory: 'checkpoints',
            files: [{ name: 'fixture.safetensors' }],
          },
        ],
        capabilities: { aspectRatios: ['16:9'] },
      },
      { workflow },
    );
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    const job = {
      id: 'job-comfy',
      workspaceId: 'workspace-1',
      providerId: 'custom.comfy',
      prompt: 'fallback prompt',
      execution: {
        model: 'workflow',
        reasoningEffort: 'minimal' as const,
        providerOptions: {
          custom: result.descriptor,
          workflowControls: { steps: 30 } as Record<string, string | number>,
        },
      },
      sourceSpec: createGenerationTaskSpec({
        id: 'spec-comfy',
        task: 'image_edit',
        providerId: 'custom.comfy',
        prompt: 'small brass key',
        negativePrompt: 'scratches',
        assets: [{ role: 'input', name: 'source.png', localPath: 'D:/inputs/source.png' }],
        output: { aspectRatio: '16:9' },
      }),
      remoteExecution: null as unknown,
      checkpointRemoteExecution: (checkpoint: unknown) => {
        job.remoteExecution = checkpoint;
      },
    };
    const authorization = new Set<string | null>();
    let submitted: Record<string, { inputs: Record<string, unknown> }> = {};
    const viewed: string[] = [];
    const uploads: string[] = [];
    let temporaryImage: string | null = null;
    const alternative = 'fine-tunes/example.safetensors';
    let checkpoints = ['linked/fixture.safetensors', alternative];
    const executor = createCustomComfyWorkflowExecutor({
      readImage: () => PNG_BYTES,
      fetch: async (input, init) => {
        const url = input as string;
        authorization.add(new Headers(init?.headers).get('authorization'));
        if (url.endsWith('/api/system_stats')) return Response.json({ system: {} });
        // Some loaders see files the general models folder omits, e.g. a GGUF loader.
        if (url.endsWith('/api/models/checkpoints')) return Response.json([alternative]);
        if (url.includes('/api/object_info/')) {
          const name = decodeURIComponent(url.split('/').pop()!);
          if (name === 'CheckpointLoaderSimple')
            return Response.json({
              [name]: { input: { required: { ckpt_name: ['COMBO', { options: checkpoints }] } } },
            });
          return Response.json({ [name]: { input: { required: {} }, api_node: false } });
        }
        if (url.includes('/api/view?') && init?.method === 'HEAD') {
          const params = new URL(url).searchParams;
          expect(params.get('type')).toBe('temp');
          expect(init.redirect).toBe('error');
          return new Response(null, {
            status: temporaryImage === params.get('filename') ? 200 : 404,
          });
        }
        if (url.endsWith('/api/upload/image')) {
          const form = init?.body as FormData;
          temporaryImage = (form.get('image') as File).name;
          uploads.push(temporaryImage);
          return Response.json({ name: temporaryImage });
        }
        if (url.endsWith('/api/prompt')) {
          submitted = JSON.parse(init?.body as string).prompt;
          return Response.json({ prompt_id: 'prompt-1' });
        }
        if (url.endsWith('/api/history/prompt-1'))
          return Response.json({
            'prompt-1': {
              outputs: {
                '9': { images: [{ filename: 'front.png', type: 'output' }] },
                '10': { '3d': [{ filename: 'fixture.glb', subfolder: 'models', type: 'output' }] },
              },
            },
          });
        if (url.endsWith('/api/jobs/prompt-1'))
          return Response.json({
            status: 'completed',
            // The preview node answers first; the chosen output node is 9.
            outputs: {
              '10': { images: [{ filename: 'preview.png', type: 'temp' }] },
              '9': { images: [{ filename: 'out.png', type: 'output' }] },
            },
          });
        if (url.includes('/api/view?')) {
          viewed.push(new URL(url).searchParams.get('filename')!);
          return new Response(PNG_BYTES, { headers: { 'content-type': 'image/png' } });
        }
        return new Response('not found', { status: 404 });
      },
      secretStore: () =>
        ({ read: () => ({ value: 'fixture-comfy-key', source: 'file' }) }) as never,
      readWorkflow: () => workflow,
      files: {
        resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
        mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
        writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
        now: () => 1000,
      },
      sleep: () => Effect.void,
      pollIntervalMs: 1,
    });
    const run = () =>
      Effect.runPromise(
        Effect.scoped(
          executor({
            providerId: 'custom.comfy',
            job: job as never,
            compiledInput: compileCustomComfyWorkflowInput(job as never),
            preflight: {} as never,
          }),
        ),
      );

    const output = await run();
    expect(output.assets[0]?.mimeType).toBe('image/png');
    expect(submitted['6']!.inputs.text).toEqual('small brass key\n\nAvoid: scratches');
    // The Create value goes into its input; the image comes from the chosen output node.
    expect(submitted['3']!.inputs).toMatchObject({ seed: 2624085953, steps: 30 });
    expect(viewed).toEqual(['out.png']);
    expect(submitted['5']!.inputs).toEqual({ width: 1024, height: 576, batch_size: 1 });
    expect(submitted['4']!.inputs).toEqual({ ckpt_name: 'linked/fixture.safetensors' });
    // The saved workflow is not changed by a run.
    expect(workflow['6'].inputs.text).toBe('saved text');
    expect([...authorization]).toEqual(['Bearer fixture-comfy-key']);
    expect(job.remoteExecution).toMatchObject({ providerId: 'custom.comfy', phase: 'completed' });
    expect(uploads).toHaveLength(1);
    expect(submitted['7']!.inputs.image).toBe(`${uploads[0]} [temp]`);
    job.id = 'job-reuse';
    job.remoteExecution = null;
    // The selected file replaces just this loader, even when the pinned model has disappeared.
    checkpoints = [alternative];
    job.execution.providerOptions.workflowControls.checkpoint = alternative;
    await run();
    expect(submitted['4']!.inputs.ckpt_name).toBe(alternative);
    expect(workflow['4'].inputs.ckpt_name).toBe('fixture.safetensors');
    expect(uploads).toHaveLength(1);
    temporaryImage = null;
    job.id = 'job-after-temp-clear';
    job.remoteExecution = null;
    await run();
    expect(uploads).toEqual([uploads[0], uploads[0]]);
    // A saved selection that the same server no longer lists must fail before another upload.
    checkpoints = ['fixture.safetensors'];
    job.remoteExecution = null;
    temporaryImage = null;
    await expect(run()).rejects.toThrow('Checkpoint is unavailable');
    expect(uploads).toHaveLength(2);

    // A bad GLB keeps the mapped preview. No prompt input or loader choice is needed.
    const mesh = validateCustomProviderDescriptor(
      {
        ...result.descriptor,
        nodeMap: { inputImage: '7.image' },
        modelOutputNode: '10',
        controls: [],
        modelFiles: [],
        requires: { files: ['weights/example.safetensors'] },
      },
      { workflow },
    );
    if (!mesh.ok) throw new Error(JSON.stringify(mesh.issues));
    job.execution.providerOptions.custom = mesh.descriptor;
    job.execution.providerOptions.workflowControls = {};
    job.sourceSpec = createGenerationTaskSpec({
      id: 'spec-model',
      task: 'model_generate',
      providerId: 'custom.comfy',
      prompt: '',
      assets: job.sourceSpec.assets,
    });
    await expect(run()).rejects.toThrow('example.safetensors');
    expect(uploads).toHaveLength(2);
    if (mesh.descriptor.kind !== 'comfy-workflow') throw new Error('Expected ComfyUI');
    delete mesh.descriptor.requires;
    const preview = await run();
    expect(preview.modelRejection).toBe('not_glb');
    expect(preview.assets[0]?.mimeType).toBe('image/png');
    expect(viewed.slice(-2)).toEqual(['front.png', 'fixture.glb']);
    expect(submitted['6']!.inputs.text).toBe('saved text');
  });
});
