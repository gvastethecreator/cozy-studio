import { Effect } from 'effect';
import { describe, expect, it, vi } from 'vitest';

import {
  createGenerationTaskSpec,
  type GoogleImageExecutionOptions,
} from '../../../../../packages/shared/src/index';
import { compileGoogleImageApiInput } from '../externalProviderInputs';
import {
  createGeminiContentBody,
  createGoogleImageExecutor,
  createGoogleInteractionsRequestBody,
} from './googleExecutor';
import { uploadGoogleInteractionFile } from './googleFilesApi';
import { googleIntakeHooks } from './intake';
import { authoringSharp } from '../../sharpAuthoringAdapter';
import { getExternalProviderRuntimePreflight } from '../runtimeConfig';

const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function inputToUrl(input: string | URL | Request) {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

interface GoogleRequestBody {
  contents: Array<{
    role?: string;
    parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>;
  }>;
  generationConfig: {
    responseModalities?: string[];
    imageConfig?: {
      aspectRatio?: string;
      imageSize?: string;
    };
  };
}

function parseJsonBody(body: BodyInit | null | undefined): GoogleRequestBody {
  if (typeof body !== 'string') throw new Error('Expected string request body.');
  return JSON.parse(body) as GoogleRequestBody;
}

function createGoogleContext(
  overrides: {
    env?: Record<string, string | undefined>;
    model?: string;
    googleOptions?: GoogleImageExecutionOptions;
    sourceSpec?: Partial<Parameters<typeof createGenerationTaskSpec>[0]>;
  } = {},
) {
  const sourceSpec = createGenerationTaskSpec({
    id: 'spec-google',
    task: 'image_generate',
    providerId: 'google',
    prompt: 'small brass key',
    negativePrompt: 'blur',
    output: { imageSize: '1024x1536', count: 1 },
    ...overrides.sourceSpec,
  });
  const env = overrides.env ?? { GOOGLE_API_KEY: 'secret-google-value' };
  const model = overrides.model ?? 'gemini-nano-banana-2.1';
  const execution = {
    model,
    reasoningEffort: 'minimal' as const,
    serviceTier: null,
    ...(overrides.googleOptions ? { providerOptions: { google: overrides.googleOptions } } : {}),
  };

  return {
    providerId: 'google' as const,
    job: {
      id: 'job-google',
      workspaceId: 'workspace-1',
      providerId: 'google' as const,
      prompt: 'fallback prompt',
      execution,
      sourceSpec,
      checkpointRemoteExecution: vi.fn(),
    },
    compiledInput: compileGoogleImageApiInput({
      id: 'job-google',
      workspaceId: 'workspace-1',
      providerId: 'google',
      prompt: 'fallback prompt',
      execution,
      sourceSpec,
    }),
    preflight: getExternalProviderRuntimePreflight('google', env)!,
  };
}

describe('google executor', () => {
  it('runs Gemini generateContent, stores output image, and avoids secret leaks', async () => {
    const calls: Array<{ input: string; init?: RequestInit }> = [];
    const writes: Array<{ filePath: string; content: unknown; encoding?: unknown }> = [];
    const fetchMock = async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ input: inputToUrl(input), init });
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, inlineData: { mimeType: 'image/png', data: 'draft' } },
                  { inlineData: { mimeType: 'image/png', data: PNG_B64 } },
                ],
              },
            },
          ],
        }),
        { headers: { 'content-type': 'application/json' } },
      );
    };
    const executor = createGoogleImageExecutor({
      env: { GOOGLE_API_KEY: 'secret-google-value' },
      fetch: fetchMock,
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: ((filePath, content, encoding) => {
        writes.push({ filePath: String(filePath), content, encoding });
      }) as typeof import('node:fs').writeFileSync,
      now: () => 1000,
    });

    const result = await Effect.runPromise(Effect.scoped(executor(createGoogleContext())));
    const requestBody = parseJsonBody(calls[0].init?.body);
    const transcriptWrite = writes.find((write) =>
      write.filePath.replaceAll('\\', '/').endsWith('/transcripts/job-google/google.json'),
    );
    const transcript = JSON.parse(String(transcriptWrite?.content));

    expect(calls).toHaveLength(1);
    expect(calls[0].input).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-2.1:generateContent',
    );
    expect(calls[0].init?.headers).toMatchObject({
      'Content-Type': 'application/json',
      'x-goog-api-key': 'secret-google-value',
    });
    expect(requestBody).toMatchObject({
      contents: [{ role: 'user', parts: [{ text: 'small brass key\n\nAvoid: blur' }] }],
      generationConfig: {
        responseModalities: ['IMAGE'],
        imageConfig: { imageSize: '1K' },
      },
    });
    expect(result.assets).toEqual([
      {
        type: 'file',
        sourcePath: 'D:/studio-library/assets/job-google-google-1000.png',
        mimeType: 'image/png',
      },
    ]);
    expect(transcript).toMatchObject({
      providerId: 'google',
      requestAttempts: 1,
      imageAttempts: 0,
      diagnostics: {
        assetCount: 0,
        inlineImagePartCount: 0,
        requestFieldNames: ['contents', 'generationConfig'],
      },
    });
    expect(JSON.stringify(writes)).not.toContain('secret-google-value');
  });

  it('inlines local image assets for image_edit without storing input bytes in transcript', async () => {
    const calls: Array<{ input: string; init?: RequestInit }> = [];
    const writes: Array<{ filePath: string; content: unknown; encoding?: unknown }> = [];
    const executor = createGoogleImageExecutor({
      env: { GEMINI_API_KEY: 'secret-google-value' },
      fetch: async (input, init) => {
        calls.push({ input: inputToUrl(input), init });
        return new Response(
          JSON.stringify({
            outputs: [{ type: 'image', mime_type: 'image/jpeg', data: '/9j/4A==' }],
          }),
        );
      },
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: ((filePath, content, encoding) => {
        writes.push({ filePath: String(filePath), content, encoding });
      }) as typeof import('node:fs').writeFileSync,
      readFile: (filePath) => {
        expect(filePath).toBe('D:/inputs/source.png');
        return new Uint8Array([1, 2, 3]);
      },
      now: () => 2000,
    });

    await Effect.runPromise(
      Effect.scoped(
        executor(
          createGoogleContext({
            sourceSpec: {
              task: 'image_edit',
              assets: [{ role: 'input', name: 'source.png', localPath: 'D:/inputs/source.png' }],
            },
          }),
        ),
      ),
    );

    const requestBody = parseJsonBody(calls[0].init?.body);
    const transcriptText = String(
      writes.find((write) =>
        write.filePath.replaceAll('\\', '/').endsWith('/transcripts/job-google/google.json'),
      )?.content,
    );
    const transcript = JSON.parse(transcriptText);

    expect(requestBody.contents[0]?.parts).toEqual([
      { inlineData: { mimeType: 'image/png', data: 'AQID' } },
      {
        text: 'small brass key\n\nAvoid: blur Edit the input image following the instructions above. Preserve the original composition, subject identity, and overall structure while applying the requested changes.',
      },
    ]);
    expect(transcript.diagnostics).toMatchObject({
      assetCount: 1,
      assetRoles: ['input'],
      inlineImagePartCount: 1,
    });
    expect(transcriptText).not.toContain('AQID');
    expect(transcriptText).not.toContain('secret-google-value');
  });

  it('blocks unsupported image_edit and sourceUrl asset cases before network', async () => {
    const calls: string[] = [];
    const executor = createGoogleImageExecutor({
      env: { GOOGLE_API_KEY: 'secret-google-value' },
      fetch: async (input) => {
        calls.push(inputToUrl(input));
        return new Response('{}');
      },
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
      now: () => 1000,
    });

    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor(
            createGoogleContext({
              sourceSpec: {
                task: 'image_edit',
                assets: [{ role: 'reference', name: 'ref.png', localPath: 'D:/inputs/ref.png' }],
              },
            }),
          ),
        ),
      ),
    ).rejects.toThrow('Google image_edit task requires an input or external_output asset');
    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor(
            createGoogleContext({
              sourceSpec: {
                assets: [
                  { role: 'input', name: 'source.png', sourceUrl: 'https://cdn.example/a.png' },
                ],
              },
            }),
          ),
        ),
      ),
    ).rejects.toThrow('must be imported as a localPath asset');

    // Two one-byte inputs take eight bytes once each is padded for base64.
    const { compiledInput } = createGoogleContext({
      sourceSpec: {
        assets: ['a.png', 'b.png', 'c.png'].map((name) => ({
          role: 'reference' as const,
          name,
          localPath: name,
        })),
      },
    });
    const read = vi.fn(() => new Uint8Array([1]));
    expect(() =>
      createGeminiContentBody(
        compiledInput.payload,
        compiledInput.task,
        read,
        '1K',
        ['IMAGE'],
        'Google',
        {
          bytes: 8,
          error: () => new Error('Request too large'),
        },
      ),
    ).toThrow('Request too large');
    expect(read).toHaveBeenCalledTimes(2);
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['gemini-3.1-flash-lite-image', '4K'],
    ['gemini-nano-banana-2.1', '512px'],
  ])('rejects unsupported %s image size %s', async (model, imageSize) => {
    const executor = createGoogleImageExecutor({
      env: { GOOGLE_API_KEY: 'secret-google-value' },
      fetch: async () => new Response('{}'),
    });

    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor(
            createGoogleContext({
              model,
              sourceSpec: { output: { count: 1, imageSize } },
            }),
          ),
        ),
      ),
    ).rejects.toThrow(`does not support ${imageSize} output`);
  });

  it('sends 512px and aspectRatio cleanly for gemini-3.1-flash-image', async () => {
    const execution = createGoogleContext({ model: 'gemini-3.1-flash-image' }).job.execution;
    expect(googleIntakeHooks.referenceOptions?.(execution)).toEqual({
      preserveOriginals: false,
      maxCount: 14,
    });
    expect(
      googleIntakeHooks.referenceOptions?.({ ...execution, model: 'gemini-3.1-flash-lite-image' }),
    ).toEqual({ preserveOriginals: false, maxCount: 10 });
    const bodies: GoogleRequestBody[] = [];
    const executor = createGoogleImageExecutor({
      env: { GOOGLE_API_KEY: 'secret-google-value' },
      fetch: async (_input, init) => {
        bodies.push(parseJsonBody(init?.body));
        return new Response(
          JSON.stringify({
            candidates: [
              { content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG_B64 } }] } },
            ],
          }),
        );
      },
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
    });

    await Effect.runPromise(
      Effect.scoped(
        executor(
          createGoogleContext({
            model: 'gemini-3.1-flash-image',
            sourceSpec: {
              task: 'sprite_sheet',
              recipeId: 'spritesheet',
              output: { count: 1, aspectRatio: '16:9', imageSize: '512px' },
            },
          }),
        ),
      ),
    );

    expect(bodies[0]?.generationConfig).toEqual({
      responseModalities: ['IMAGE'],
      imageConfig: { aspectRatio: '16:9', imageSize: '512px' },
    });
  });

  it('uses Nano Banana 3 Interactions with native 8K PNG options and keeps only final output images', async () => {
    const calls: Array<{ input: string; init?: RequestInit }> = [];
    const writes: Array<{ filePath: string; content: unknown }> = [];
    const png = await authoringSharp({
      create: {
        width: 2,
        height: 2,
        channels: 4,
        background: { r: 30, g: 50, b: 100, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer();
    const outputBlock = { type: 'image', mime_type: 'image/png', data: png.toString('base64') };
    const executor = createGoogleImageExecutor({
      env: { GOOGLE_API_KEY: 'secret-google-value' },
      fetch: async (input, init) => {
        calls.push({ input: inputToUrl(input), init });
        return new Response(
          JSON.stringify({
            id: 'v1_mock-interaction=',
            status: 'completed',
            steps: [
              {
                type: 'thought',
                content: [{ type: 'image', mime_type: 'image/png', data: 'do not import' }],
              },
              {
                type: 'model_output',
                content: [{ type: 'text', text: 'Done' }, outputBlock, outputBlock],
              },
            ],
          }),
        );
      },
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: ((filePath, content) =>
        writes.push({
          filePath: String(filePath),
          content,
        })) as typeof import('node:fs').writeFileSync,
      now: () => 1000,
    });
    const result = await Effect.runPromise(
      Effect.scoped(
        executor(
          createGoogleContext({
            model: 'gemini-nano-banana-3',
            googleOptions: { thinkingLevel: 'high' },
            sourceSpec: {
              output: { background: 'transparent', imageSize: '8K', aspectRatio: '8:1', count: 1 },
            },
          }),
        ),
      ),
    );

    expect(calls).toHaveLength(1);
    expect(calls[0].input).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(calls[0].init?.headers).toMatchObject({
      'Api-Revision': '2026-05-20',
      'x-goog-api-key': 'secret-google-value',
    });
    expect(parseJsonBody(calls[0].init?.body)).toEqual({
      model: 'gemini-nano-banana-3',
      input: [{ type: 'text', text: 'small brass key\n\nAvoid: blur' }],
      store: true,
      generation_config: { thinking_level: 'high' },
      response_format: {
        type: 'image',
        background: 'transparent',
        mime_type: 'image/png',
        aspect_ratio: '8:1',
        image_size: '8K',
      },
    });
    expect(result.assets.map((asset) => asset.mimeType)).toEqual(['image/png', 'image/png']);
    expect(result.googleInteractionId).toBe('v1_mock-interaction=');
    expect(new Set(result.assets.map((asset) => asset.sourcePath)).size).toBe(2);
    expect(
      writes.filter(({ filePath }) => filePath.endsWith('.png')).map(({ content }) => content),
    ).toEqual([png, png]);
    expect(JSON.stringify(writes)).not.toContain('do not import');
    expect(JSON.stringify(writes)).not.toContain('secret-google-value');
  });

  it('constructs hard-mask, upsampling and SVG requests using their documented native contracts', async () => {
    const png = await authoringSharp({
      create: { width: 512, height: 512, channels: 3, background: 'white' },
    })
      .png()
      .toBuffer();
    const readFile = () => png;
    const base = { role: 'input' as const, name: 'base.png', localPath: 'D:/inputs/base.png' };
    const mask = { role: 'mask' as const, name: 'mask.png', localPath: 'D:/inputs/mask.png' };
    const model = 'gemini-nano-banana-3';
    const masked = createGoogleContext({
      model,
      sourceSpec: { task: 'image_edit', assets: [mask, base] },
    }).compiledInput;
    const maskRequest = await createGoogleInteractionsRequestBody(
      masked.payload,
      masked.task,
      readFile,
      model,
    );
    expect(maskRequest.input?.slice(0, 2)).toMatchObject([
      {
        type: 'image',
        mime_type: 'image/png',
        annotations: [{ type: 'image_metadata', reference_type: 'base_image' }],
      },
      {
        type: 'image',
        mime_type: 'image/png',
        annotations: [{ type: 'image_metadata', reference_type: 'mask' }],
      },
    ]);
    expect(maskRequest.response_format.mime_type).toBe('image/png');
    const wrongSize = await authoringSharp({
      create: { width: 16, height: 16, channels: 3, background: 'white' },
    })
      .png()
      .toBuffer();
    await expect(
      createGoogleInteractionsRequestBody(
        masked.payload,
        masked.task,
        (path) => (path.includes('mask') ? wrongSize : png),
        model,
      ),
    ).rejects.toThrow('matching the oriented base image dimensions');
    await expect(
      createGoogleInteractionsRequestBody(masked.payload, masked.task, () => wrongSize, model),
    ).rejects.toThrow('Resize the base image');
    const transparentBase = await authoringSharp({
      create: {
        width: 32,
        height: 32,
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 0 },
      },
    })
      .png()
      .toBuffer();
    await expect(
      createGoogleInteractionsRequestBody(
        masked.payload,
        masked.task,
        (path) => (path.includes('mask') ? png : transparentBase),
        model,
      ),
    ).rejects.toThrow('requires an opaque base image');

    const upscale = createGoogleContext({
      model,
      googleOptions: { operation: 'upscale', thinkingLevel: 'high' },
      sourceSpec: {
        task: 'image_edit',
        // Upscaling is order-sensitive, even with mixed input/reference roles.
        assets: [{ role: 'reference', name: 'ref.png', localPath: 'D:/inputs/ref.png' }, base],
        output: { aspectRatio: '1:1', imageSize: '4K', mimeType: 'image/png' },
      },
    }).compiledInput;
    const upscaleRequest = await createGoogleInteractionsRequestBody(
      upscale.payload,
      upscale.task,
      (path) => (path.includes('ref') ? wrongSize : png),
      model,
    );
    expect(upscaleRequest).toEqual({
      model,
      input: [
        { type: 'image', mime_type: 'image/png', data: wrongSize.toString('base64') },
        { type: 'image', mime_type: 'image/png', data: png.toString('base64') },
      ],
      store: true,
      generation_config: { image_config: { task: 'upscale' } },
      response_format: { type: 'image', mime_type: 'image/png', image_size: '4K' },
    });
    await expect(
      createGoogleInteractionsRequestBody(
        { ...upscale.payload, output: { ...upscale.payload.output, imageSize: '8K' } },
        upscale.task,
        readFile,
        model,
      ),
    ).rejects.toThrow('requires a 2K-tier input');
    await expect(
      createGoogleInteractionsRequestBody(
        upscale.payload,
        upscale.task,
        () => new Uint8Array(),
        model,
      ),
    ).rejects.toThrow('is empty');

    const svg = createGoogleContext({
      model,
      googleOptions: { operation: 'svg_layering', thinkingLevel: 'medium' },
    }).compiledInput;
    expect(
      await createGoogleInteractionsRequestBody(svg.payload, svg.task, readFile, model),
    ).toMatchObject({
      response_modalities: ['text', 'image'],
      generation_config: { image_config: { task: 'svg_layering' }, thinking_level: 'medium' },
    });

    const continued = createGoogleContext({
      model,
      googleOptions: { previousInteractionId: 'v1_prev=' },
      sourceSpec: { task: 'image_edit', assets: [] },
    }).compiledInput;
    expect(
      await createGoogleInteractionsRequestBody(continued.payload, continued.task, readFile, model),
    ).toMatchObject({
      previous_interaction_id: 'v1_prev=',
      store: true,
      input: [{ type: 'text' }],
    });
    const priorUpscale = createGoogleContext({
      model,
      googleOptions: { operation: 'upscale', previousInteractionId: 'v1_prev=' },
      sourceSpec: { task: 'image_edit', assets: [], output: { imageSize: '8K' } },
    }).compiledInput;
    expect(
      await createGoogleInteractionsRequestBody(
        priorUpscale.payload,
        priorUpscale.task,
        readFile,
        model,
      ),
    ).toEqual({
      model,
      previous_interaction_id: 'v1_prev=',
      store: true,
      generation_config: { image_config: { task: 'upscale' } },
      response_format: { type: 'image', image_size: '8K' },
    });
    await expect(
      createGoogleInteractionsRequestBody(
        {
          ...svg.payload,
          googleOptions: { operation: 'svg_layering', previousInteractionId: 'v1_prev=' },
        },
        svg.task,
        readFile,
        model,
      ),
    ).rejects.toThrow('does not support previous interactions');
  });

  it('uploads large Nano Banana 3 inputs through Gemini Files before one interaction request', async () => {
    const png = await authoringSharp({
      create: { width: 2304, height: 2304, channels: 3, background: 'white' },
    })
      .png({ compressionLevel: 0 })
      .toBuffer();
    expect((png.byteLength * 4) / 3).toBeGreaterThan(20_000_000);
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const writes: unknown[] = [];
    const uploadUrl =
      'https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=sensitive-upload-session';
    const remoteUri = 'https://generativelanguage.googleapis.com/v1beta/files/mock-file';
    const executor = createGoogleImageExecutor({
      env: { GOOGLE_API_KEY: 'secret-google-value' },
      readFile: () => png,
      fetch: async (input, init) => {
        const url = inputToUrl(input);
        calls.push({ url, init });
        if (url.endsWith('/upload/v1beta/files'))
          return new Response(null, { headers: { 'X-Goog-Upload-URL': uploadUrl } });
        if (url === uploadUrl)
          return new Response(
            JSON.stringify({
              file: { name: 'files/mock-file', mimeType: 'image/png', state: 'PROCESSING' },
            }),
          );
        if (url === remoteUri)
          return new Response(
            JSON.stringify({
              name: 'files/mock-file',
              uri: remoteUri,
              mimeType: 'image/png',
              state: 'ACTIVE',
            }),
          );
        return new Response(
          JSON.stringify({
            id: 'v1_uploaded',
            status: 'completed',
            steps: [
              {
                type: 'model_output',
                content: [{ type: 'image', mime_type: 'image/png', data: PNG_B64 }],
              },
            ],
          }),
        );
      },
      sleep: () => Effect.void,
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: ((_path, content) =>
        writes.push(content)) as typeof import('node:fs').writeFileSync,
    });
    const context = createGoogleContext({
      model: 'gemini-nano-banana-3',
      sourceSpec: {
        task: 'image_edit',
        assets: [{ role: 'input', name: 'large.png', localPath: 'D:/inputs/large.png' }],
      },
    });
    const result = await Effect.runPromise(Effect.scoped(executor(context)));
    expect(calls.map(({ url }) => url)).toEqual([
      'https://generativelanguage.googleapis.com/upload/v1beta/files',
      uploadUrl,
      remoteUri,
      'https://generativelanguage.googleapis.com/v1beta/interactions',
    ]);
    expect(calls[0].init?.headers).toMatchObject({
      'x-goog-api-key': 'secret-google-value',
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(png.byteLength),
    });
    expect(new Headers(calls[1].init?.headers).has('x-goog-api-key')).toBe(false);
    const uploadBody = calls[1].init?.body;
    expect(uploadBody).toBeInstanceOf(Blob);
    if (!(uploadBody instanceof Blob)) throw new Error('Missing uploaded body.');
    expect(uploadBody.size).toBe(png.byteLength);
    expect(calls[2].init?.headers).toMatchObject({ 'x-goog-api-key': 'secret-google-value' });
    expect(parseJsonBody(calls[3].init?.body)).toMatchObject({
      input: [{ type: 'image', mime_type: 'image/png', uri: remoteUri }, { type: 'text' }],
    });
    expect(result.googleInteractionId).toBe('v1_uploaded');
    expect(JSON.stringify(writes)).not.toContain('sensitive-upload-session');
    expect(JSON.stringify(writes)).not.toContain('secret-google-value');

    // Check the same file before another interaction. A missing file, an expiring file
    // or a different credential requires a fresh upload session.
    const apiBase = 'https://generativelanguage.googleapis.com/v1beta';
    const checked: string[] = [];
    let state: 'live' | 'missing' | 'expiring' = 'live';
    const resolveUpload = (key = 'secret-google-value') =>
      Effect.runPromise(
        Effect.scoped(
          uploadGoogleInteractionFile(
            {
              apiBase,
              authHeaders: { 'x-goog-api-key': key },
              sleep: () => Effect.void,
              fetch: async (input, init) => {
                const url = inputToUrl(input);
                expect(init?.redirect).toBe('error');
                const file = {
                  name: 'files/mock-file',
                  uri: remoteUri,
                  state: 'ACTIVE',
                  mimeType: 'image/png',
                };
                if (url === remoteUri) {
                  checked.push('verify');
                  if (state === 'missing') return new Response(null, { status: 404 });
                  return Response.json({
                    ...file,
                    expirationTime: new Date(
                      Date.now() + (state === 'expiring' ? 1000 : 3600000),
                    ).toISOString(),
                  });
                }
                if (url === uploadUrl) {
                  checked.push('finalize');
                  return Response.json({ file });
                }
                checked.push('start');
                return new Response(null, { headers: { 'X-Goog-Upload-URL': uploadUrl } });
              },
            },
            'image/png',
            png,
          ),
        ),
      );
    expect(await resolveUpload()).toBe(remoteUri);
    expect(checked.splice(0)).toEqual(['verify']);
    state = 'missing';
    await resolveUpload();
    expect(checked.splice(0)).toEqual(['verify', 'start', 'finalize']);
    state = 'expiring';
    await resolveUpload();
    expect(checked.splice(0)).toEqual(['verify', 'start', 'finalize']);
    await resolveUpload('fixture-other-account');
    expect(checked).toEqual(['start', 'finalize']);
  });

  it('rejects a Files upload session URL off the configured API origin before sending any image bytes', async () => {
    const endpoints: string[] = [];
    const upload = uploadGoogleInteractionFile(
      {
        apiBase: 'https://generativelanguage.googleapis.com/v1beta',
        authHeaders: { 'x-goog-api-key': 'secret-key' },
        fetch: async (input) => {
          endpoints.push(inputToUrl(input));
          return new Response(null, {
            headers: {
              'X-Goog-Upload-URL': 'https://untrusted.example/upload/v1beta/files?upload_id=x',
            },
          });
        },
        sleep: () => Effect.void,
      },
      'image/png',
      Buffer.from(PNG_B64, 'base64'),
    );
    await expect(Effect.runPromise(Effect.scoped(upload))).rejects.toThrow(
      'unsafe upload session URL',
    );
    expect(endpoints).toEqual(['https://generativelanguage.googleapis.com/upload/v1beta/files']);
  });

  it('does not retry a Google generation when the reply is lost', async () => {
    let attempts = 0;
    const executor = createGoogleImageExecutor({
      env: { GOOGLE_API_KEY: 'secret-google-value' },
      fetch: async () => {
        attempts++;
        throw new Error('connection lost');
      },
      maxAttempts: 3,
    });
    const context = createGoogleContext({ model: 'gemini-nano-banana-3' });
    await expect(Effect.runPromise(Effect.scoped(executor(context)))).rejects.toThrow(
      'connection lost',
    );
    expect(context.job.checkpointRemoteExecution).toHaveBeenCalledWith(
      expect.objectContaining({ providerId: 'google', phase: 'submitting' }),
    );
    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor({
            ...context,
            job: {
              ...context.job,
              remoteExecution: { providerId: 'google', phase: 'submitting', startedAt: 1 },
            },
          }),
        ),
      ),
    ).rejects.toThrow('earlier Google submission');
    expect(attempts).toBe(1);
    await expect(
      Effect.runPromise(Effect.scoped(executor(createGoogleContext()))),
    ).rejects.toMatchObject({ code: 'execution_uncertain' });
    expect(attempts).toBe(2);
  });

  it('throws SubscriptionHttpError on OAuth 401 so the worker pauses instead of failing jobs', async () => {
    const executor = createGoogleImageExecutor({
      env: {
        GOOGLE_OAUTH_CLIENT_ID: 'desktop.apps.googleusercontent.com',
        GOOGLE_CLOUD_PROJECT_ID: 'studio-billing-project',
      },
      getAccessToken: async () => 'oauth-access-secret',
      fetch: async () => new Response('unauthorized', { status: 401 }),
    });

    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor(
            createGoogleContext({
              env: {
                GOOGLE_OAUTH_CLIENT_ID: 'desktop.apps.googleusercontent.com',
                GOOGLE_CLOUD_PROJECT_ID: 'studio-billing-project',
              },
            }),
          ),
        ),
      ),
    ).rejects.toMatchObject({ name: 'SubscriptionHttpError', code: 'invalid_grant' });
  });

  it('uses Studio-owned OAuth with the billing project when no API key exists', async () => {
    const calls: Array<{ input: string; init?: RequestInit }> = [];
    let accessTokenCalls = 0;
    const executor = createGoogleImageExecutor({
      env: {
        GOOGLE_OAUTH_CLIENT_ID: 'desktop.apps.googleusercontent.com',
        GOOGLE_CLOUD_PROJECT_ID: 'studio-billing-project',
      },
      getAccessToken: async () => {
        accessTokenCalls += 1;
        return 'oauth-access-secret';
      },
      fetch: async (input, init) => {
        calls.push({ input: inputToUrl(input), init });
        return new Response(
          JSON.stringify({ output_image: { mime_type: 'image/png', data: PNG_B64 } }),
        );
      },
      resolveLibraryPath: (...segments) => `D:/studio-library/${segments.join('/')}`,
      mkdir: (() => undefined) as typeof import('node:fs').mkdirSync,
      writeFile: (() => undefined) as typeof import('node:fs').writeFileSync,
      now: () => 3000,
    });

    await Effect.runPromise(
      Effect.scoped(
        executor(
          createGoogleContext({
            env: {
              GOOGLE_OAUTH_CLIENT_ID: 'desktop.apps.googleusercontent.com',
              GOOGLE_CLOUD_PROJECT_ID: 'studio-billing-project',
            },
          }),
        ),
      ),
    );

    expect(accessTokenCalls).toBe(1);
    expect(calls[0]?.init?.headers).toMatchObject({
      Authorization: 'Bearer oauth-access-secret',
      'x-goog-user-project': 'studio-billing-project',
    });
    expect(calls[0]?.input).not.toContain('oauth-access-secret');
  });

  it('rejects unsafe custom API bases before network access', async () => {
    const calls: string[] = [];
    const executor = createGoogleImageExecutor({
      env: {
        GOOGLE_API_KEY: 'secret-google-value',
        GOOGLE_API_BASE: 'https://user:pass@example.com/v1beta?key=secret-google-value',
      },
      fetch: async (input) => {
        calls.push(inputToUrl(input));
        return new Response('{}');
      },
    });

    await expect(
      Effect.runPromise(
        Effect.scoped(
          executor(
            createGoogleContext({
              env: {
                GOOGLE_API_KEY: 'secret-google-value',
                GOOGLE_API_BASE: 'https://user:pass@example.com/v1beta?key=secret-google-value',
              },
            }),
          ),
        ),
      ),
    ).rejects.toThrow('credential-free loopback URL');
    expect(calls).toHaveLength(0);
  });

  it('enforces lossless PNG and rejects JPEG for visual-perception requests on Nano Banana 3', async () => {
    const readFile = () => Buffer.from(PNG_B64, 'base64');
    const makePayload = (mimeType: string | null) =>
      compileGoogleImageApiInput({
        id: 'job-vp',
        workspaceId: 'ws-1',
        prompt: 'Normals map',
        execution: {
          model: 'gemini-nano-banana-3',
          reasoningEffort: 'low',
          providerOptions: { google: { thinkingLevel: 'high' } },
        },
        sourceSpec: createGenerationTaskSpec({
          id: 'job-vp',
          task: 'image_edit',
          providerId: 'google',
          recipeId: 'visual-perception',
          prompt: 'Normals map',
          assets: [{ role: 'input', name: 'source.png', localPath: '/tmp/source.png' }],
          output: { imageSize: '2K', mimeType },
        }),
      }).payload;

    const autoBody = await createGoogleInteractionsRequestBody(
      makePayload(null),
      'image_edit',
      readFile,
      'gemini-nano-banana-3',
    );
    expect(autoBody.response_format).toMatchObject({
      type: 'image',
      image_size: '2K',
      mime_type: 'image/png',
    });
    expect(autoBody.generation_config).toMatchObject({ thinking_level: 'high' });

    await expect(
      createGoogleInteractionsRequestBody(
        makePayload('image/jpeg'),
        'image_edit',
        readFile,
        'gemini-nano-banana-3',
      ),
    ).rejects.toThrow('visual perception output requires lossless PNG');
  });
});
