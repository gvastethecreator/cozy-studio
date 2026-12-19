import { describe, expect, it } from 'vitest';

import {
  createCompiledProviderInput,
  composeGenerationQualityPromptSections,
  createProviderInputMetrics,
  createGenerationTaskSpec,
  createProviderSessionContract,
  isGenerationTaskKind,
  resolveOutputFidelity,
  validateGenerationTaskSpec,
} from './generationContracts';
import { getGenerationRequirement } from './generationRequirements';

describe('generationContracts', () => {
  it('creates a provider-independent Generation Task Spec with durable output defaults', () => {
    const spec = createGenerationTaskSpec({
      id: 'spec-1',
      task: 'style_preset_card',
      prompt: 'museum pedestal with carved glass object',
      negativePrompt: 'text, watermark',
      recipeId: 'styles',
      recipeParams: { presetId: 'SPXI-006' },
      stylePresetId: 'SPXI-006',
      output: {
        aspectRatio: '2:3',
        imageSize: '1024x1536',
      },
    });

    expect(spec).toMatchObject({
      id: 'spec-1',
      version: 'generation-task-spec/v1',
      task: 'style_preset_card',
      prompt: 'museum pedestal with carved glass object',
      negativePrompt: 'text, watermark',
      recipeId: 'styles',
      recipeParams: { presetId: 'SPXI-006' },
      stylePresetId: 'SPXI-006',
      output: {
        count: 1,
        aspectRatio: '2:3',
        imageSize: '1024x1536',
        requiresLocalAsset: true,
        requiresCatalogEntry: true,
        requiresExactPath: true,
      },
    });
  });

  it('reads output fidelity from the spec, and from the workflow id of older specs', () => {
    expect(resolveOutputFidelity({ fidelity: 'standard' }, 'remaster')).toBe('standard');
    expect(resolveOutputFidelity({ fidelity: 'registered' }, null)).toBe('registered');
    expect(resolveOutputFidelity({}, 'remaster')).toBe('source');
    expect(resolveOutputFidelity({}, 'visual-perception')).toBe('registered');
    expect(resolveOutputFidelity({}, 'camera')).toBe('standard');
    expect(resolveOutputFidelity(null, 'toString')).toBe('standard');
  });

  it('keeps stable provider rules in Provider Session Contract and job delta in Compiled Provider Input', () => {
    const spec = createGenerationTaskSpec({
      id: 'spec-2',
      task: 'image_generate',
      prompt: 'small brass key on velvet cloth',
    });
    const contract = createProviderSessionContract({
      id: 'codex-imagegen-v1',
      providerId: 'codex',
      stableInstructions: [
        'Generate exactly one image.',
        'Expose exact local file path for import.',
      ],
      outputRules: ['No text, labels, logos, or watermark.'],
    });

    const input = createCompiledProviderInput({
      providerId: 'codex',
      contract,
      sourceSpec: spec,
      payloadKind: 'codex_prompt',
      payload: {
        text: 'Task: image_generate\nPrompt: small brass key on velvet cloth',
      },
      estimatedPromptChars: 62,
    });

    expect(input).toMatchObject({
      providerId: 'codex',
      contractId: 'codex-imagegen-v1',
      sourceSpecId: 'spec-2',
      task: 'image_generate',
      payloadKind: 'codex_prompt',
      audit: {
        compact: true,
        omittedStableInstructions: true,
        estimatedPromptChars: 62,
      },
    });
    expect(input.payload).toEqual({
      text: 'Task: image_generate\nPrompt: small brass key on velvet cloth',
    });
  });

  it('normalizes quality intent and composes compact quality prompt sections', () => {
    const spec = createGenerationTaskSpec({
      id: 'spec-quality',
      task: 'image_generate',
      prompt: 'editorial product image of a glass owl',
      quality: {
        qualityPresetId: 'product_or_ui_asset',
        subject: 'glass owl',
        composition: 'centered three-quarter view',
        constraints: ['clean silhouette', 'clean silhouette', '  '],
        negative: ['watermark'],
        referenceRoles: [
          {
            role: 'reference',
            assetName: 'mood.png',
            instruction: 'Use for cool color mood only.',
          },
        ],
      },
    });

    expect(spec.quality).toMatchObject({
      qualityPresetId: 'product_or_ui_asset',
      subject: 'glass owl',
      composition: 'centered three-quarter view',
      constraints: ['clean silhouette', 'clean silhouette'],
      negative: ['watermark'],
    });
    expect(composeGenerationQualityPromptSections(spec)).toEqual([
      'Quality preset:',
      'product_or_ui_asset',
      'Quality intent:',
      '- Preset guidance: Centered inspectable asset, clean edges, readable materials, minimal background clutter.',
      '- Subject: glass owl',
      '- Composition: centered three-quarter view',
      '- Constraint: clean silhouette',
      '- Avoid: watermark',
      '- Reference role: mood.png (reference): Use for cool color mood only.',
    ]);
  });

  it('recognizes supported Generation Task kinds for worker routing', () => {
    expect(isGenerationTaskKind('image_generate')).toBe(true);
    expect(isGenerationTaskKind('image_edit')).toBe(true);
    expect(isGenerationTaskKind('style_preset_card')).toBe(true);
    expect(isGenerationTaskKind('sprite_sheet')).toBe(true);
    expect(isGenerationTaskKind('texture_generate')).toBe(true);
    expect(isGenerationTaskKind('model_generate')).toBe(true);
    expect(isGenerationTaskKind('codex_imagegen')).toBe(false);
    expect(isGenerationTaskKind('future_vendor_task')).toBe(false);

    // A 3D model task takes one input image, may have no prompt and asks for a GLB (ADR 0023).
    const input = {
      role: 'input' as const,
      name: 'chair.png',
      catalogId: 'img-1',
      localPath: 'C:/i.png',
    };
    const model = createGenerationTaskSpec({
      id: 's',
      task: 'model_generate',
      prompt: ' ',
      assets: [input],
    });
    expect(model.output.model).toEqual({ format: 'glb' });
    expect(validateGenerationTaskSpec(model)).toEqual([]);
    expect(
      validateGenerationTaskSpec({
        ...model,
        assets: [input, { ...input, role: 'reference' }],
      }).map((issue) => issue.code),
    ).toEqual(['invalid_asset']);
    const image = createGenerationTaskSpec({
      id: 's',
      task: 'image_generate',
      prompt: 'a chair',
      output: { model: { format: 'glb' } },
    });
    expect(image.output.model).toBeUndefined();
  });

  it('validates local queued Generation Task Spec ids and hydrated assets', () => {
    const validSpec = createGenerationTaskSpec({
      id: 'spec-batch-1234-abcd-0-5678',
      task: 'image_generate',
      providerId: 'codex',
      prompt: 'small brass key on velvet cloth',
      assets: [
        {
          role: 'reference',
          name: 'reference.png',
          localPath: 'D:/AI-Studio-Library/.studio/references/job-1/reference.png',
        },
      ],
      metadata: {
        batchId: 'batch-1234-abcd',
      },
    });

    expect(
      validateGenerationTaskSpec(validSpec, {
        requireLocalRunIds: true,
        requireHydratedAssets: true,
      }),
    ).toEqual([]);

    expect(
      validateGenerationTaskSpec({
        ...validSpec,
        output: { ...validSpec.output, dimensions: { width: 8192, height: 8192 } },
      }),
    ).toMatchObject([{ field: 'sourceSpec.output.dimensions' }]);

    const invalidSpec = {
      ...validSpec,
      id: '1234-abcd',
      metadata: { batchId: '1234-abcd' },
      assets: [
        {
          role: 'reference' as const,
          name: 'inline.png',
          dataUrl: 'data:image/png;base64,AAAA',
        },
      ],
    };

    expect(
      validateGenerationTaskSpec(invalidSpec, {
        requireLocalRunIds: true,
        requireHydratedAssets: true,
      }).map((issue) => issue.code),
    ).toEqual(['invalid_spec_id', 'invalid_batch_id', 'inline_asset_not_hydrated']);
  });

  it('rejects source specs routed through a different provider id', () => {
    const spec = createGenerationTaskSpec({
      id: 'spec-1',
      task: 'image_generate',
      providerId: 'codex',
      prompt: 'small brass key on velvet cloth',
    });

    expect(
      validateGenerationTaskSpec(spec, { expectedProviderId: 'google' }).map((issue) => issue.code),
    ).toEqual(['invalid_provider']);
  });

  it('summarizes safe provider input metrics without reading payload internals', () => {
    const spec = createGenerationTaskSpec({
      id: 'spec-metrics',
      task: 'image_generate',
      prompt: 'small brass key on velvet cloth',
      assets: [{ role: 'reference', name: 'ref.png', localPath: 'D:/ref.png' }],
    });
    const contract = createProviderSessionContract({
      id: 'codex-imagegen-v1',
      providerId: 'codex',
    });
    const compiled = createCompiledProviderInput({
      providerId: 'codex',
      contract,
      sourceSpec: spec,
      payloadKind: 'codex_prompt',
      payload: { text: 'Prompt: small brass key on velvet cloth' },
      estimatedPromptChars: 39,
    });

    expect(createProviderInputMetrics(spec, compiled)).toMatchObject({
      sourceSpecChars: expect.any(Number),
      compiledInputChars: expect.any(Number),
      compiledPayloadChars: expect.any(Number),
      estimatedPromptChars: 39,
      assetRefCount: 1,
      inlineAssetBytesPresent: false,
      providerSessionContractId: 'codex-imagegen-v1',
    });
  });

  it('asks for an image only when a Styles preserve request has no reference', () => {
    const promptOnly = getGenerationRequirement({
      recipeId: 'styles',
      prompt: 'a glass owl',
      referenceCount: 0,
      recipeParams: {
        presetId: 'SPXI-006',
        mode: 'DIRECT_STYLE_SYNTHESIS',
        styleReferenceMode: 'preserve',
      },
    });
    const preserveWithoutImage = getGenerationRequirement({
      recipeId: 'styles',
      prompt: 'a glass owl',
      referenceCount: 0,
      recipeParams: {
        presetId: 'SPXI-006',
        mode: 'PRESERVE_REFERENCE',
        styleReferenceMode: 'preserve',
      },
    });
    const presetCard = getGenerationRequirement({
      recipeId: 'styles',
      task: 'style_preset_card',
      prompt: 'a glass owl',
      referenceCount: 0,
      recipeParams: { presetId: 'SPXI-006', styleReferenceMode: 'preserve' },
    });

    expect(promptOnly).toBeNull();
    expect(preserveWithoutImage).toEqual({
      field: 'source',
      message: 'Add an image to preserve.',
    });
    expect(presetCard).toBeNull();
  });

  it('asks for a source image before a Character Lab transform', () => {
    const input = {
      recipeId: 'character-lab',
      prompt: 'a courier',
      recipeParams: { mode: 'effects' },
    };
    expect(getGenerationRequirement({ ...input, referenceCount: 0 })).toEqual({
      field: 'source',
      message: 'Add a source image to apply this transform.',
    });
    expect(getGenerationRequirement({ ...input, referenceCount: 1 })).toBeNull();
  });
});
