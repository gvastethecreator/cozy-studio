import { describe, expect, it } from 'vitest';
import type { StyleRuntimePack } from '../components/recipes/styles/runtimeTypes';
import {
  buildStyleDefaultPresetIndex,
  createStyleDefaultEvidence,
  createStyleDefaultFailureEntry,
  createStyleDefaultJobRequest,
  createStyleDefaultManifestEntry,
  createStyleDefaultTargets,
  mergeStyleDefaultManifestEntries,
  resolveStyleDefaultPresetFromPrompt,
} from './styleDefaultAssetPipeline';

const pack: StyleRuntimePack = {
  id: 'fixture_pack',
  name: 'Test Pack',
  description: 'Test style pack',
  presets: [
    {
      id: 'SPZB-001',
      name: 'Ink Atmosphere',
      category: 'Ink & Print',
      style: {
        aesthetic: 'Ink',
        subject_treatment: 'Strong silhouette',
        color_and_tone: 'Black and ivory',
        lighting_and_shadow: 'High contrast',
        texture_and_material: 'Paper grain',
        camera_and_composition: 'Vertical card',
        atmosphere_and_mood: 'Quiet',
        rendering_and_quality: 'Finished',
      },
    },
  ],
};

describe('styleDefaultAssetPipeline', () => {
  it('resolves a preset from the structured prompt contract used by style-card jobs', () => {
    const index = buildStyleDefaultPresetIndex([pack]);

    const resolved = resolveStyleDefaultPresetFromPrompt(
      ['TARGET STYLE: Ink Atmosphere', 'PACK: Test Pack', 'CATEGORY: Ink & Print'].join('\n'),
      index,
    );

    expect(resolved?.preset.id).toBe('SPZB-001');
    expect(resolved?.category).toBe('Ink & Print');
  });

  it('creates manifest entries with exact repo paths and evidence fields', () => {
    const entry = createStyleDefaultManifestEntry({
      pack,
      preset: pack.presets[0],
      category: 'Ink & Print',
      file: 'assets/recipes/styles/defaults/SPZB-001.webp',
      jobId: 'job-1',
      sourceAsset: 'assets/recipes/styles/defaults/SPZB-001.webp',
      model: 'gpt-5.4-mini',
      reasoningEffort: 'low',
      generatedAt: '2026-05-24T00:00:00.000Z',
    });

    expect(entry).toMatchObject({
      presetId: 'SPZB-001',
      file: 'assets/recipes/styles/defaults/SPZB-001.webp',
      jobId: 'job-1',
      generationMode: 'text-to-image',
    });
    expect(createStyleDefaultEvidence(entry).exactLocalPath).toBe(
      'assets/recipes/styles/defaults/SPZB-001.webp',
    );
  });

  it('merges manifests by preset id with stable ordering', () => {
    const older = createStyleDefaultManifestEntry({
      pack,
      preset: pack.presets[0],
      category: 'Ink & Print',
      file: 'old.webp',
      jobId: 'old-job',
      sourceAsset: 'old.webp',
      model: 'old-model',
      reasoningEffort: 'low',
      generatedAt: '2026-05-23T00:00:00.000Z',
    });
    const newer = { ...older, file: 'new.webp', jobId: 'new-job' };

    expect(mergeStyleDefaultManifestEntries([older], [newer])).toEqual([newer]);
  });

  it('plans pending preset-card targets without losing category filters or exact destinations', () => {
    const targets = createStyleDefaultTargets({
      packs: [pack],
      existingFiles: new Set(),
      force: false,
      categoryFilters: new Set(['Ink & Print']),
      limit: 1,
      defaultsDir: 'assets/recipes/styles/defaults',
      assetExtension: '.webp',
    });

    expect(targets).toEqual([
      {
        pack,
        preset: pack.presets[0],
        category: 'Ink & Print',
        destination: 'assets/recipes/styles/defaults/SPZB-001.webp',
      },
    ]);
  });

  it('filters preset-card targets by preset id even when force regeneration is enabled', () => {
    const secondPreset = {
      ...pack.presets[0],
      id: 'SPZB-002',
      name: 'Skipped Style',
    };
    const packWithTwoPresets = {
      ...pack,
      presets: [pack.presets[0], secondPreset],
    };

    const targets = createStyleDefaultTargets({
      packs: [packWithTwoPresets],
      existingFiles: new Set(),
      force: true,
      presetFilters: new Set(['SPZB-002']),
      defaultsDir: 'assets/recipes/styles/defaults',
      assetExtension: '.webp',
    });

    expect(targets.map((target) => target.preset.id)).toEqual(['SPZB-002']);
  });

  it('creates failure evidence with preset identity preserved', () => {
    expect(
      createStyleDefaultFailureEntry({
        pack,
        preset: pack.presets[0],
        category: 'Ink & Print',
        error: 'needs_review',
        failedAt: '2026-05-24T00:00:00.000Z',
      }),
    ).toMatchObject({
      presetId: 'SPZB-001',
      packId: 'fixture_pack',
      category: 'Ink & Print',
      error: 'needs_review',
    });
  });

  it('creates the persistent job request used by CLI adapters', () => {
    expect(createStyleDefaultJobRequest({ workspaceId: 'default', prompt: 'prompt body' })).toEqual(
      {
        workspaceId: 'default',
        kind: 'codex_imagegen',
        prompt: 'prompt body',
      },
    );
  });

  it('creates a provider-aware Grok style-card job with one 3:4 output', () => {
    const request = createStyleDefaultJobRequest({
      workspaceId: 'default',
      prompt: 'prompt body',
      providerId: 'grok',
      presetId: 'SPZB-001',
    });

    expect(request).toMatchObject({
      workspaceId: 'default',
      kind: 'style_preset_card',
      providerId: 'grok',
      prompt: 'prompt body',
      sourceSpec: {
        task: 'style_preset_card',
        providerId: 'grok',
        stylePresetId: 'SPZB-001',
        output: {
          count: 1,
          aspectRatio: '3:4',
          imageSize: '1152x1536',
        },
        metadata: {
          assetRole: 'style-preset-provider-variant',
          variantProviderId: 'grok',
        },
      },
    });
  });

  it('routes a primary ChatGPT style card through the HTTP provider contract', () => {
    const request = createStyleDefaultJobRequest({
      workspaceId: 'workspace-1',
      prompt: 'portable visual style',
      providerId: 'chatgpt',
      presetId: 'SPXT-001',
    });

    expect(request).toMatchObject({
      workspaceId: 'workspace-1',
      kind: 'style_preset_card',
      providerId: 'chatgpt',
      prompt: 'portable visual style',
      sourceSpec: {
        task: 'style_preset_card',
        providerId: 'chatgpt',
        stylePresetId: 'SPXT-001',
        output: { count: 1, aspectRatio: '3:4', imageSize: '1152x1536' },
        metadata: { assetRole: 'style-preset-default' },
      },
    });

    const variant = createStyleDefaultJobRequest({
      workspaceId: 'workspace-1',
      prompt: 'portable visual style, second sample',
      providerId: 'chatgpt',
      presetId: 'SPXT-001',
      cardSlot: 2,
    });
    expect(variant.sourceSpec).toMatchObject({
      id: 'style-preset-card-chatgpt-spxt-001-02',
      stylePresetId: 'SPXT-001',
      metadata: { assetRole: 'style-preset-card-variant', styleCardSlot: 2 },
    });
  });
});
