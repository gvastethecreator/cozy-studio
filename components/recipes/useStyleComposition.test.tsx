/** @vitest-environment jsdom */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { useCallback, useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_GENERATION_CONFIG } from '../../constants';
import type { ImageGenerationConfig } from '../../types';
import { getGenerationRequirement } from '../../packages/shared/src/generationRequirements';
import { useStyleComposition } from './useStyleComposition';
import catalogJson from '../../packages/shared/src/styles/intentional-v1/catalog.fixture.json';
import type { EditableStudioSettings } from '../../packages/shared/src';
import type { StyleRuntimePreset } from './styles/runtimeTypes';

afterEach(cleanup);

const preset: StyleRuntimePreset = {
  id: 'glass',
  name: 'Glass',
  category: 'Materials',
  style: {
    aesthetic: 'clear glass',
    creative_brief: 'a transparent glass object',
    subject_treatment: 'simple silhouette',
    color_and_tone: 'cool blue',
    lighting_and_shadow: 'soft studio light',
    texture_and_material: 'polished glass',
    camera_and_composition: 'centered',
    atmosphere_and_mood: 'quiet',
    rendering_and_quality: 'sharp',
  },
};

function useComposer(
  intentionalStylesV1 = false,
  defaults: Partial<
    Pick<EditableStudioSettings, 'defaultStyleIntensity' | 'defaultStyleReferenceMode'>
  > = {},
  recipeParams?: ImageGenerationConfig['recipeParams'],
) {
  const [config, setConfig] = useState<ImageGenerationConfig>({
    ...DEFAULT_GENERATION_CONFIG,
    prompt: 'A lantern',
    attachments: [],
    recipeParams,
  });
  const updateConfig = useCallback(
    <K extends keyof ImageGenerationConfig>(key: K, value: ImageGenerationConfig[K]) =>
      setConfig((current) => ({ ...current, [key]: value })),
    [],
  );
  const onGenerate = useRef(vi.fn()).current;
  const composition = useStyleComposition({
    config,
    updateConfig,
    onGenerate,
    referenceImages: config.attachments,
    generationBlocked: false,
    maxSlots: 4,
    intentionalStylesV1,
    ...defaults,
  });
  return { config, updateConfig, ...composition, onGenerate };
}

describe('optional Default styles', () => {
  it('uses preferences for new layers and keeps saved intensity and reference mode', () => {
    const { result } = renderHook(() =>
      useComposer(false, { defaultStyleIntensity: 0.4, defaultStyleReferenceMode: 'reinterpret' }),
    );
    expect(result.current.intentionalMode).toBe('reinterpret');
    act(() => result.current.toggleStyle(preset, 'test-pack', 'Test pack'));
    expect(result.current.selectedStyles[0]?.strength).toBe(0.4);
    const saved = result.current.config.recipeParams;
    const restored = renderHook(() =>
      useComposer(
        false,
        { defaultStyleIntensity: 0.9, defaultStyleReferenceMode: 'preserve' },
        saved,
      ),
    );
    expect(restored.result.current.intentionalMode).toBe('reinterpret');
    expect(restored.result.current.selectedStyles[0]?.strength).toBe(0.4);
  });
  it.each([false, true])('allows a prompt without a style (intentional: %s)', (intentional) => {
    const { result } = renderHook(() => useComposer(intentional));
    expect(result.current.config.recipeId).toBeNull();
    expect(getGenerationRequirement({ ...result.current.config, referenceCount: 0 })).toBeNull();
    expect(result.current.compileIssues).toEqual([]);
  });

  it('uses normal generation after disabling or removing the last layer', () => {
    const { result } = renderHook(() => useComposer());
    act(() => result.current.toggleStyle(preset, 'test-pack', 'Test pack'));
    expect(result.current.config.recipeId).toBe('styles');
    expect(result.current.config.recipeParams?.selectedStyles).toEqual([
      expect.objectContaining({ presetId: 'glass', enabled: true }),
    ]);

    act(() => result.current.toggleSelectedStyleEnabled('glass'));
    expect(result.current.config.recipeId).toBeNull();
    expect(getGenerationRequirement({ ...result.current.config, referenceCount: 0 })).toBeNull();
    expect(result.current.config.recipeParams?.selectedStyleDraft).toHaveLength(1);

    act(() => result.current.toggleSelectedStyleEnabled('glass'));
    expect(result.current.config.recipeId).toBe('styles');
    act(() => result.current.removeSelectedStyle('glass'));
    expect(result.current.config.recipeId).toBeNull();
    expect(result.current.config.recipeParams?.selectedStyles).toEqual([]);
  });

  it('does not generate intentional styles until the current compile has settled', async () => {
    const entry = (
      catalogJson as Array<{
        id: string;
        name: string;
        packId: string;
        packName: string;
        snapshot: {
          dna: StyleRuntimePreset['style'];
          version: number;
          policy: NonNullable<StyleRuntimePreset['intentional']>['policy'];
        };
      }>
    )[0];
    const intentionalPreset: StyleRuntimePreset = {
      id: entry.id,
      name: entry.name,
      category: 'Fixture',
      style: entry.snapshot.dna,
      intentional: { policy: entry.snapshot.policy, presetVersion: entry.snapshot.version },
    };
    const { result, rerender } = renderHook((enabled) => useComposer(enabled), {
      initialProps: true,
    });

    act(() => result.current.toggleStyle(intentionalPreset, entry.packId, entry.packName));
    expect(result.current.isCompilingIntentionalStyles).toBe(true);
    act(() => result.current.handleGenerateSelectedStyles());
    expect(result.current.onGenerate).not.toHaveBeenCalled();

    await waitFor(() => expect(result.current.isCompilingIntentionalStyles).toBe(false));
    expect(result.current.compileIssues.filter((issue) => issue.severity === 'error')).toEqual([]);
    expect(getGenerationRequirement({ ...result.current.config, referenceCount: 0 })).toBeNull();
    act(() => result.current.handleGenerateSelectedStyles());
    expect(result.current.onGenerate).toHaveBeenCalledTimes(1);

    act(() => result.current.updateConfig('prompt', 'A lantern in rain'));
    expect(result.current.isCompilingIntentionalStyles).toBe(true);
    expect(getGenerationRequirement({ ...result.current.config, referenceCount: 0 })).toEqual({
      field: 'styles',
      message: 'Wait while the selected styles are prepared.',
    });
    act(() => result.current.handleGenerateSelectedStyles());
    expect(result.current.onGenerate).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(result.current.isCompilingIntentionalStyles).toBe(false));
    expect(getGenerationRequirement({ ...result.current.config, referenceCount: 0 })).toBeNull();
    act(() => result.current.handleGenerateSelectedStyles());
    expect(result.current.onGenerate).toHaveBeenCalledTimes(2);

    act(() => result.current.toggleStyle(preset, 'fixture', 'Fixture'));
    await waitFor(() => expect(result.current.isCompilingIntentionalStyles).toBe(false));
    expect(result.current.config.recipeParams?.intentionalCompileError).toBeTruthy();
    rerender(false);
    expect(getGenerationRequirement({ ...result.current.config, referenceCount: 0 })).toBeNull();
    expect(result.current.config.recipeParams?.selectedStyles).toHaveLength(2);
  });
});
