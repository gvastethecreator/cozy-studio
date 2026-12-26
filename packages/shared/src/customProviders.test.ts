import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readComfyWorkflowFile } from './comfyWorkflowFile';
import {
  checkComfyControlValues,
  checkComfyWorkflow,
  customProviderIdFromLabel,
  customProviderManifest,
  customProviderPixelSize,
  suggestComfyControls,
  suggestComfyNodeMap,
  suggestComfyOutputNode,
  validateCustomProviderDescriptor,
} from './customProviders';

/** A PNG with only the text chunks a ComfyUI image carries; no pixels are needed here. */
function comfyPng(chunks: { type: 'tEXt' | 'zTXt'; key: string; text: string }[]) {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    return Buffer.concat([length, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
  };
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      ...chunks.map(({ type, key, text }) =>
        chunk(
          type,
          type === 'tEXt'
            ? Buffer.concat([Buffer.from(`${key}\0`, 'latin1'), Buffer.from(text, 'latin1')])
            : Buffer.concat([Buffer.from(`${key}\0\0`, 'latin1'), deflateSync(text)]),
        ),
      ),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

const base = {
  schemaVersion: 1,
  id: 'custom.fixture',
  kind: 'openai-images',
  label: 'Fixture server',
  baseUrl: 'http://127.0.0.1:8080/v1/',
  model: 'fixture-model',
  auth: { type: 'bearer' },
  tasks: ['image_generation'],
};

function issuesFor(patch: Record<string, unknown>) {
  const result = validateCustomProviderDescriptor({ ...base, ...patch });
  return result.ok ? [] : result.issues.map((issue) => issue.field);
}

describe('custom provider descriptor', () => {
  it('fills defaults and normalizes a loopback descriptor', () => {
    const result = validateCustomProviderDescriptor(base);
    expect(result).toMatchObject({
      ok: true,
      warnings: [],
      descriptor: {
        baseUrl: 'http://127.0.0.1:8080/v1',
        models: ['fixture-model'],
        capabilities: { maxOutputCount: 1, imageSizes: ['1K'], aspectRatios: ['1:1'] },
        request: { sizeMode: 'pixels', responseFormat: 'b64_json', extraInput: {} },
        limits: { concurrency: 1, timeoutSeconds: 180 },
      },
    });

    const fixed = validateCustomProviderDescriptor({
      ...base,
      capabilities: { imageSizes: ['1K', '2K'], aspectRatios: ['3:2', '2:3'] },
      request: { sizeMode: 'none' },
    });
    if (!fixed.ok) throw new Error(JSON.stringify(fixed.issues));
    const manifest = customProviderManifest({
      descriptor: fixed.descriptor,
      createdAt: '',
      updatedAt: '',
      lastSuccessAt: null,
    });
    expect(manifest.facts.controls).toEqual([]);
  });

  it('keeps keys out of URLs and plain http off the internet', () => {
    expect(issuesFor({ baseUrl: 'http://images.example.com/v1' })).toEqual(['baseUrl']);
    expect(issuesFor({ baseUrl: 'https://user:key@images.example.com/v1' })).toEqual(['baseUrl']);
    expect(issuesFor({ baseUrl: 'https://images.example.com/v1?key=1' })).toEqual(['baseUrl']);
    const lan = validateCustomProviderDescriptor({ ...base, baseUrl: 'http://192.168.1.20:8080' });
    expect(lan.ok && lan.warnings.map((warning) => warning.field)).toEqual(['baseUrl']);
    // Another JSON file gets one sentence, with a code for the language of the UI.
    expect(validateCustomProviderDescriptor({ name: 'package' })).toMatchObject({
      issues: [{ text: { code: 'custom.issue.notFile' } }],
    });
  });

  it('rejects mapping-owned input, executor headers and bad ids', () => {
    expect(issuesFor({ request: { extraInput: { prompt: 'x', steps: 4 } } })).toEqual([
      'request.extraInput',
    ]);
    expect(issuesFor({ auth: { type: 'header', headerName: 'Content-Type' } })).toEqual([
      'auth.headerName',
    ]);
    expect(issuesFor({ id: 'openai' })).toEqual(['id']);
    expect(customProviderIdFromLabel('  Local Flux Server! ')).toBe('custom.local-flux-server');
  });

  it('maps a ComfyUI workflow by node input and checks the map against it', () => {
    const workflow = {
      '3': {
        class_type: 'KSampler',
        inputs: { seed: 5, positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] },
      },
      '5': { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: 'a', clip: ['4', 1] } },
      '7': { class_type: 'CLIPTextEncode', inputs: { text: 'b', clip: ['4', 1] } },
    };
    const sharedText = suggestComfyNodeMap({
      ...workflow,
      '3': {
        ...workflow['3'],
        inputs: { ...workflow['3'].inputs, negative: workflow['3'].inputs.positive },
      },
    });
    expect(sharedText.prompt).toBe('6.text');
    expect(sharedText.negativePrompt).toBeUndefined();

    const nodeMap = suggestComfyNodeMap(workflow);
    expect(nodeMap).toEqual({
      prompt: '6.text',
      negativePrompt: '7.text',
      seed: '3.seed',
      width: '5.width',
      height: '5.height',
      batchSize: '5.batch_size',
    });
    const comfy = {
      schemaVersion: 1,
      id: 'custom.comfy',
      kind: 'comfy-workflow',
      label: 'Comfy fixture',
      baseUrl: 'http://127.0.0.1:8188',
      auth: { type: 'none' },
      nodeMap,
      capabilities: { aspectRatios: ['1:1', '16:9'] },
    };
    const result = validateCustomProviderDescriptor(comfy, { workflow });
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(result.descriptor).toMatchObject({
      model: 'workflow',
      tasks: ['image_generation'],
      capabilities: { negativePrompt: true, maxInputImages: 0 },
    });
    const manifest = customProviderManifest({
      descriptor: result.descriptor,
      createdAt: '',
      updatedAt: '',
      lastSuccessAt: null,
    });
    expect(manifest).toMatchObject({ runtimeKind: 'local_workflow' });
    expect(manifest.facts.controls).toEqual(['ratio', 'negative']);

    const linked = validateCustomProviderDescriptor(
      { ...comfy, nodeMap: { prompt: '3.positive' } },
      { workflow },
    );
    expect(!linked.ok && linked.issues.map((issue) => issue.field)).toEqual(['nodeMap.prompt']);
    expect(checkComfyWorkflow({ nodes: [], links: [] })).toMatch(/Export \(API\)/);
  });

  it('reads a ComfyUI PNG: API workflow without keys, App Mode choices, output and controls', async () => {
    const api = {
      '3': {
        class_type: 'KSampler',
        inputs: { seed: 5, steps: 20, cfg: 7, positive: ['6', 0], latent_image: ['5', 0] },
      },
      '5': { class_type: 'EmptyLatentImage', inputs: { width: 512, height: 512, batch_size: 1 } },
      '6': { class_type: 'CLIPTextEncode', inputs: { text: 'a cat', clip: ['4', 1] } },
      '8': { class_type: 'FixtureLoraNode', inputs: { strength: 0.5, api_key: 'fixture-key-1' } },
      '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'cozy', images: ['3', 0] } },
      '10': { class_type: 'PreviewImage', inputs: { images: ['3', 0] } },
    };
    // Current tuples, a legacy widget id, and entries that must be dropped.
    const linearData = {
      inputs: [
        [6, 'text'],
        ['3:steps', 'steps'],
        [8, 'strength'],
        [99, 'gone'],
        'junk',
        [3, 'positive'],
      ],
      outputs: [10, 'missing'],
    };
    const png = comfyPng([
      { type: 'tEXt', key: 'prompt', text: JSON.stringify(api) },
      { type: 'zTXt', key: 'workflow', text: JSON.stringify({ nodes: [], extra: { linearData } }) },
    ]);
    const file = await readComfyWorkflowFile(png);
    if (!file.ok) throw new Error(file.reason);
    expect(file.stripped).toBe(1);
    expect((file.workflow as typeof api)['8'].inputs).toEqual({ strength: 0.5, api_key: '' });
    expect(file.app).toEqual({ inputs: ['6.text', '3.steps', '8.strength'], outputs: ['10'] });

    const nodeMap = suggestComfyNodeMap(file.workflow, file.app);
    expect(nodeMap).toMatchObject({ prompt: '6.text', seed: '3.seed' });
    expect(suggestComfyOutputNode(file.workflow, file.app)).toBe('10');
    const controls = suggestComfyControls(file.workflow, file.app, nodeMap);
    expect(controls.map(({ key, type, default: value }) => [key, type, value])).toEqual([
      ['steps', 'number', 20],
      ['strength', 'number', 0.5],
    ]);

    const comfy = {
      schemaVersion: 1,
      id: 'custom.comfy',
      kind: 'comfy-workflow',
      label: 'Comfy fixture',
      baseUrl: 'http://127.0.0.1:8188',
      auth: { type: 'none' },
      nodeMap,
      outputNode: '10',
      controls,
    };
    const result = validateCustomProviderDescriptor(comfy, { workflow: file.workflow });
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    const manifest = customProviderManifest({
      descriptor: result.descriptor,
      createdAt: '',
      updatedAt: '',
      lastSuccessAt: null,
    });
    expect(manifest.facts.controls).toContain('workflow');
    expect(manifest.workflowControls?.[0]).toEqual({
      key: 'steps',
      label: 'Steps',
      type: 'number',
      default: 20,
    });
    // A control cannot reuse a mapped input or show a key; the output must exist.
    const bad = validateCustomProviderDescriptor(
      {
        ...comfy,
        outputNode: '77',
        controls: [
          { key: 'seed', ref: '3.seed', label: 'Seed', type: 'number', default: 5 },
          { key: 'key', ref: '8.api_key', label: 'Key', type: 'text', default: '' },
        ],
      },
      { workflow: file.workflow },
    );
    expect(!bad.ok && bad.issues.map((issue) => issue.field)).toEqual([
      'outputNode',
      'controls.0',
      'controls.1',
    ]);
    expect(checkComfyControlValues(controls, { steps: 30 })).toEqual({
      ok: true,
      values: { steps: 30 },
    });
    expect(checkComfyControlValues(controls, { steps: 'many' }).ok).toBe(false);
    expect(checkComfyControlValues(controls, { cfg: 3 }).ok).toBe(false);
    const choices = [{ key: 'model', label: 'Model', type: 'choice' as const }];
    expect(checkComfyControlValues(choices, { model: 'subfolder/model.safetensors' }).ok).toBe(
      true,
    );
    for (const value of ['../other', 'C:\\outside', '/absolute', 'http://example.test/model', 4])
      expect(checkComfyControlValues(choices, { model: value }).ok).toBe(false);
    // A PNG without a workflow and an editor-only file are refused.
    expect(await readComfyWorkflowFile(comfyPng([]))).toEqual({
      ok: false,
      reason: 'png_without_workflow',
    });
    expect(
      await readComfyWorkflowFile(new TextEncoder().encode(JSON.stringify({ nodes: [] }))),
    ).toEqual({ ok: false, reason: 'editor_only' });
  });

  it('maps ratio and size to pixels', () => {
    expect(customProviderPixelSize('16:9', '1K')).toBe('1024x576');
    expect(customProviderPixelSize('2:3', '2K')).toBe('1344x2048');
  });
});
