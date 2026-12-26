/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_GENERATION_CONFIG } from '../constants';
import {
  buildGeneratedImageContextAttachment,
  normalizeGenerationConfigForCodexModels,
  prepareGenerationConfigForPersist,
  useGenerationConfig,
} from './useGenerationConfig';
import { createContextImageDataUrl } from '../utils/imageUtils';
import { createReferenceHandoff } from '../services/studio-api/jobs';
import manifest from '../apps/local-server/test-fixtures/extensions/example.fixture-workflow/extension.json';
import type { CodeExtensionListWorkflow } from '../packages/shared/src/extensionApi/api';
import { setExtensionRecipes } from '../lib/recipeIds';
import { workflowDraft } from '../lib/workflowDraft';
import { prepareStudioGenerationRequest } from '../lib/studioGenerationRequest';
import type { GeneratedImageWithConfig, ImageGenerationConfig } from '../types';
import { get, set } from '../utils/idb';
import { getCodexModelCatalog } from '../services/studio-api/codex';

vi.mock('../utils/idb', () => ({
  get: vi.fn(async () => undefined),
  set: vi.fn(async () => undefined),
  nextDraftRevision: vi.fn(async () => null),
}));
vi.mock('../services/studio-api/codex', () => ({
  getCodexModelCatalog: vi.fn(async () => ({ models: [] })),
}));
vi.mock('../services/studio-api/jobs', () => ({ createReferenceHandoff: vi.fn() }));
vi.mock('../utils/imageUtils', () => ({
  createContextImageDataUrl: vi.fn(async () => ({
    dataUrl: 'data:image/webp;base64,AAAA',
    width: 1,
    height: 1,
    fileSizeBytes: 3,
  })),
}));

afterEach(() => vi.unstubAllGlobals());

describe('reference upload lifecycle', () => {
  it('keeps a browser-only reference and its error until a successful handoff retry', async () => {
    vi.mocked(get).mockResolvedValue(undefined);
    vi.mocked(createReferenceHandoff)
      .mockReset()
      .mockRejectedValueOnce(new Error('The local Studio server is not responding.'));
    const { result } = renderHook(() => useGenerationConfig({ log: vi.fn() }));
    await waitFor(() => expect(result.current.isDraftReady).toBe(true));
    const reference = {
      id: 'browser-only',
      name: 'large.png',
      dataUrl: `data:image/png;base64,${'A'.repeat(600 * 1024)}`,
      strength: 0.3,
    };
    act(() => result.current.updateGenerationConfig('attachments', [reference]));
    await act(async () => result.current.retryReferencePersistence(reference.id));
    expect(result.current.referencePersistenceErrors[reference.id]).toContain(
      'The local Studio server is not responding',
    );
    // The server error already ends with a period: the joined sentence must not double it.
    expect(result.current.referencePersistenceErrors[reference.id]).not.toContain('..');
    expect(result.current.generationConfig.attachments[0]?.dataUrl).toBe(reference.dataUrl);
    expect(prepareGenerationConfigForPersist(result.current.generationConfig).attachments).toEqual(
      [],
    );
    vi.mocked(createReferenceHandoff).mockResolvedValueOnce({
      handoffId: 'saved',
      references: [
        {
          name: reference.name,
          localPath: 'D:/library/large.png',
          publicUrl: '/library/large.png',
          strength: reference.strength,
          mimeType: 'image/webp',
          fileSizeBytes: 1024,
          width: 1,
          height: 1,
        },
      ],
    });
    await act(async () => result.current.retryReferencePersistence(reference.id));
    expect(result.current.referencePersistenceErrors).toEqual({});
    expect(result.current.generationConfig.attachments[0]).toMatchObject({
      id: reference.id,
      strength: 0.3,
      localPath: 'D:/library/large.png',
    });
  });

  it('sets the source first without duplicating it and keeps Add reference separate', async () => {
    vi.mocked(get).mockResolvedValue(undefined);
    const { result } = renderHook(() => useGenerationConfig({ log: vi.fn() }));
    await waitFor(() => expect(result.current.isDraftReady).toBe(true));
    const old = { id: 'old', name: 'old.png', dataUrl: '/old.png', strength: 0.4 };
    const image: GeneratedImageWithConfig = {
      id: 'new',
      src: '/library/new.png',
      config: DEFAULT_GENERATION_CONFIG,
      batchId: 'batch',
      createdAt: 1,
    };
    act(() => result.current.updateGenerationConfig('attachments', [old]));
    act(() => result.current.handleAddToContext(image));
    expect(result.current.generationConfig.attachments[0]).toEqual(old);
    act(() => result.current.handleUseAsSource(image));
    act(() => result.current.handleUseAsSource(image));
    expect(result.current.generationConfig.attachments.map(({ id }) => id)).toEqual([
      'gen-new',
      'old',
    ]);
  });

  it('replaces an uploading source in place, preserves detail references and blocks pending generation', async () => {
    const revoke = vi.fn();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL(file: File) {
          return `blob:${file.name}`;
        }
        static override revokeObjectURL = revoke;
      },
    );
    const first = Promise.withResolvers<Awaited<ReturnType<typeof createReferenceHandoff>>>();
    const replacement = Promise.withResolvers<Awaited<ReturnType<typeof createReferenceHandoff>>>();
    vi.mocked(createReferenceHandoff)
      .mockReset()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(replacement.promise);
    const notify = vi.fn();
    const { result, unmount } = renderHook(() => useGenerationConfig({ log: vi.fn(), notify }));
    await act(async () => {});

    act(() =>
      result.current.handlePastedFiles(
        [
          new File(['first'], 'first.png', { type: 'image/png' }),
          new File(['extra'], 'extra.png', { type: 'image/png' }),
        ],
        undefined,
        { strength: 1, limit: 1 },
      ),
    );
    expect(notify).toHaveBeenCalledWith('One image was skipped. The limit is 1. Try fewer images.');
    expect(result.current.generationConfig.attachments).toHaveLength(1);
    expect(result.current.generationConfig.attachments[0]).toMatchObject({
      name: 'first.png',
      isProcessing: true,
      strength: 1,
    });
    await waitFor(() => expect(createReferenceHandoff).toHaveBeenCalledTimes(1));
    expect(vi.mocked(createReferenceHandoff).mock.calls[0]![0].references[0]!.strength).toBe(1);
    const firstId = result.current.generationConfig.attachments[0]!.id;
    const detail = { id: 'detail', name: 'detail.webp', dataUrl: '/detail.webp', strength: 0.3 };
    act(() =>
      result.current.updateGenerationConfig('attachments', [
        { ...result.current.generationConfig.attachments[0]!, strength: 0.8 },
        detail,
      ]),
    );
    act(() =>
      result.current.handlePastedFiles(
        [new File(['replacement'], 'replacement.png', { type: 'image/png' })],
        firstId,
      ),
    );
    await waitFor(() => expect(createReferenceHandoff).toHaveBeenCalledTimes(2));
    expect(vi.mocked(createReferenceHandoff).mock.calls[1]![0].references[0]!.name).toBe(
      'replacement.webp',
    );
    act(() =>
      result.current.updateAttachment(result.current.generationConfig.attachments[0]!.id, {
        name: 'Frame 0 (Anchor)',
      }),
    );
    expect(result.current.generationConfig.attachments).toHaveLength(2);
    expect(prepareGenerationConfigForPersist(result.current.generationConfig).attachments).toEqual([
      detail,
    ]);
    expect(
      prepareStudioGenerationRequest({ generationConfig: result.current.generationConfig }),
    ).toEqual({
      ok: false,
      message: 'Wait for reference images to finish loading before generating.',
    });

    const handoff = (name: string) => ({
      handoffId: name,
      references: [
        {
          name: `${name}.webp`,
          localPath: `D:/library/${name}.webp`,
          publicUrl: `/library/${name}.webp`,
          strength: 0.5,
          mimeType: 'image/webp' as const,
          fileSizeBytes: 3,
          width: 1,
          height: 1,
        },
      ],
    });
    await act(async () => {
      replacement.resolve(handoff('replacement'));
    });
    await act(async () => {
      first.resolve(handoff('first'));
    });
    expect(result.current.generationConfig.attachments).toEqual([
      expect.objectContaining({
        name: 'Frame 0 (Anchor)',
        strength: 0.8,
        localPath: 'D:/library/replacement.webp',
        sourceUrl: expect.stringContaining('/library/replacement.webp'),
        width: 1,
        height: 1,
      }),
      detail,
    ]);
    expect(result.current.generationConfig.attachments[0]).not.toHaveProperty('isProcessing');
    expect(
      prepareStudioGenerationRequest({ generationConfig: result.current.generationConfig }).ok,
    ).toBe(true);
    expect(
      revoke.mock.calls.map(([url]) => url).sort((a, b) => String(a).localeCompare(String(b))),
    ).toEqual(['blob:first.png', 'blob:replacement.png']);
    const deleted = Promise.withResolvers<Awaited<ReturnType<typeof createReferenceHandoff>>>();
    vi.mocked(createReferenceHandoff).mockReturnValueOnce(deleted.promise);
    act(() =>
      result.current.handlePastedFiles([
        new File(['deleted'], 'deleted.png', { type: 'image/png' }),
      ]),
    );
    await waitFor(() => expect(createReferenceHandoff).toHaveBeenCalledTimes(3));
    const deletedId = result.current.generationConfig.attachments.at(-1)!.id;
    act(() => result.current.handleRemoveAttachment(deletedId));
    await act(async () => {
      deleted.resolve(handoff('deleted'));
    });
    expect(
      result.current.generationConfig.attachments.map((attachment) => attachment.name),
    ).toEqual(['Frame 0 (Anchor)', 'detail.webp']);
    vi.mocked(createReferenceHandoff).mockRejectedValueOnce(new Error('Invalid image'));
    vi.mocked(createContextImageDataUrl).mockRejectedValueOnce(new Error('Decode failed'));
    act(() =>
      result.current.handlePastedFiles(
        [new File([], 'broken.png', { type: 'image/png' })],
        detail.id,
      ),
    );
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        'Could not read broken.png. Check the image or choose another file.',
      ),
    );
    expect(result.current.generationConfig.attachments[1]).toEqual(detail);

    const png = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      ),
      (c) => c.charCodeAt(0),
    );
    vi.mocked(createReferenceHandoff)
      .mockRejectedValueOnce(new Error('Incomplete PNG'))
      .mockRejectedValueOnce(new Error('Trailing data'))
      .mockResolvedValueOnce(handoff('complete'));
    act(() => {
      result.current.handlePastedFiles(
        [new File([png.slice(0, -12)], 'cut.png', { type: 'image/png' })],
        detail.id,
      );
    });
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        'Could not read cut.png. Check the image or choose another file.',
      ),
    );
    expect(result.current.generationConfig.attachments[1]).toEqual(detail);
    act(() => {
      result.current.handlePastedFiles(
        [new File([png, 'extra data'], 'complete.png', { type: 'image/png' })],
        detail.id,
      );
    });
    await waitFor(() =>
      expect(result.current.generationConfig.attachments[1]?.localPath).toBe(
        'D:/library/complete.webp',
      ),
    );
    unmount();
  });
});

describe('codex model catalog', () => {
  it('fetches the catalog once across prompt edits', async () => {
    vi.mocked(get).mockResolvedValue(undefined);
    vi.mocked(getCodexModelCatalog).mockClear();
    const { result } = renderHook(() => useGenerationConfig({ log: vi.fn() }));
    await waitFor(() => expect(result.current.isDraftReady).toBe(true));
    await waitFor(() => expect(getCodexModelCatalog).toHaveBeenCalledTimes(1));
    for (const prompt of ['a', 'ab', 'abc']) {
      act(() => result.current.updateGenerationConfig('prompt', prompt));
    }
    await act(async () => {});
    expect(getCodexModelCatalog).toHaveBeenCalledTimes(1);
  });
});

describe('buildGeneratedImageContextAttachment', () => {
  it('keeps a catalog library path so Grok can use the image as a reference', () => {
    expect(
      buildGeneratedImageContextAttachment(
        {
          id: 'img-1',
          src: 'http://127.0.0.1:17223/library/outputs/boat.png',
          localPath: 'D:/AI-Studio-Library/outputs/boat.png',
          sourceUrl: 'http://127.0.0.1:17223/library/outputs/boat.png',
          width: 1536,
          height: 1024,
        },
        () => 100,
      ),
    ).toEqual({
      id: 'gen-img-1-100',
      catalogImageId: 'img-1',
      name: 'Generated Image',
      dataUrl: 'http://127.0.0.1:17223/library/outputs/boat.png',
      localPath: 'D:/AI-Studio-Library/outputs/boat.png',
      sourceUrl: 'http://127.0.0.1:17223/library/outputs/boat.png',
      strength: 0.5,
      width: 1536,
      height: 1024,
    });
  });
});

describe('prepareGenerationConfigForPersist', () => {
  it('drops oversized inline attachments from composer recovery', () => {
    const prepared = prepareGenerationConfigForPersist({
      ...DEFAULT_GENERATION_CONFIG,
      attachments: [
        {
          id: 'large-ref',
          name: 'large.png',
          dataUrl: `data:image/png;base64,${'A'.repeat(600 * 1024)}`,
          strength: 1,
        },
      ],
    });

    expect(prepared.attachments).toEqual([]);
  });

  it('keeps handoff-backed attachments without persisting oversized inline bytes', () => {
    const prepared = prepareGenerationConfigForPersist({
      ...DEFAULT_GENERATION_CONFIG,
      attachments: [
        {
          id: 'large-ref',
          name: 'large.png',
          dataUrl: `data:image/png;base64,${'A'.repeat(600 * 1024)}`,
          localPath: 'D:/AI-Studio-Library/.studio/references/handoff-1/large.png',
          sourceUrl: 'http://127.0.0.1:4317/library/.studio/references/handoff-1/large.png',
          strength: 1,
        },
      ],
    });

    expect(prepared.attachments).toEqual([
      {
        id: 'large-ref',
        name: 'large.png',
        dataUrl: 'http://127.0.0.1:4317/library/.studio/references/handoff-1/large.png',
        localPath: 'D:/AI-Studio-Library/.studio/references/handoff-1/large.png',
        sourceUrl: 'http://127.0.0.1:4317/library/.studio/references/handoff-1/large.png',
        strength: 1,
      },
    ]);
  });

  it('drops blob previews and never persists the processing flag', () => {
    const prepared = prepareGenerationConfigForPersist({
      ...DEFAULT_GENERATION_CONFIG,
      attachments: [
        {
          id: 'uploading-ref',
          name: 'uploading.png',
          dataUrl: 'data:image/png;base64,AAAA',
          strength: 1,
          isProcessing: true,
        },
        {
          id: 'blob-ref',
          name: 'blob.png',
          dataUrl: 'blob:http://127.0.0.1/some-object-url',
          sourceUrl: 'http://127.0.0.1:4317/library/.studio/references/handoff-2/blob.png',
          strength: 1,
        },
      ],
    });

    expect(prepared.attachments).toHaveLength(1);
    expect(prepared.attachments[0]?.id).toBe('uploading-ref');
    expect(prepared.attachments[0]).not.toHaveProperty('isProcessing');
  });
});

describe('normalizeGenerationConfigForCodexModels', () => {
  it('uses the preferred available model and clamps unsupported execution options', () => {
    const normalized = normalizeGenerationConfigForCodexModels(
      {
        ...DEFAULT_GENERATION_CONFIG,
        executionModel: 'missing-model',
        executionReasoningEffort: 'xhigh',
        executionSpeed: 'fast',
      },
      [
        {
          id: 'gpt-5.4-mini',
          model: 'gpt-5.4-mini',
          displayName: 'GPT-5.4 mini',
          description: 'Mini',
          hidden: false,
          defaultReasoningEffort: 'medium',
          supportedReasoningEfforts: [
            { reasoningEffort: 'low', description: null },
            { reasoningEffort: 'medium', description: null },
          ],
          additionalSpeedTiers: [],
          inputModalities: ['text', 'image'],
          supportsPersonality: false,
          isDefault: true,
        },
      ],
    );

    expect(normalized.executionModel).toBe('gpt-5.4-mini');
    expect(normalized.executionReasoningEffort).toBe('medium');
    expect(normalized.executionSpeed).toBe('standard');
  });

  it('upgrades the old image defaults to GPT-5.4 medium when the catalog supports it', () => {
    const normalized = normalizeGenerationConfigForCodexModels(
      {
        ...DEFAULT_GENERATION_CONFIG,
        executionModel: 'gpt-5.4-mini',
        executionReasoningEffort: 'low',
        executionSpeed: 'standard',
      },
      [
        {
          id: 'gpt-5.4',
          model: 'gpt-5.4',
          displayName: 'GPT-5.4',
          description: 'Default image task model',
          hidden: false,
          defaultReasoningEffort: 'medium',
          supportedReasoningEfforts: [
            { reasoningEffort: 'low', description: null },
            { reasoningEffort: 'medium', description: null },
            { reasoningEffort: 'high', description: null },
          ],
          additionalSpeedTiers: [],
          inputModalities: ['text', 'image'],
          supportsPersonality: false,
          isDefault: true,
        },
        {
          id: 'gpt-5.4-mini',
          model: 'gpt-5.4-mini',
          displayName: 'GPT-5.4 mini',
          description: 'Old default',
          hidden: false,
          defaultReasoningEffort: 'low',
          supportedReasoningEfforts: [
            { reasoningEffort: 'low', description: null },
            { reasoningEffort: 'medium', description: null },
          ],
          additionalSpeedTiers: [],
          inputModalities: ['text', 'image'],
          supportsPersonality: false,
          isDefault: false,
        },
      ],
    );

    expect(normalized.executionModel).toBe('gpt-5.4');
    expect(normalized.executionReasoningEffort).toBe('medium');
    expect(normalized.executionSpeed).toBe('standard');
  });
});

describe('workspace recipe drafts', () => {
  it('hydrates, restores and persists Character views without mixing workspaces or losing identity', async ({
    onTestFinished,
  }) => {
    // Persisted identifiers are part of the old browser storage format.
    const workflow: CodeExtensionListWorkflow = {
      recipeId: 'character-lab',
      labels: { en: { title: 'Example', description: '' } },
      paramsVersion: 1,
      parameters: 'schema.json',
      tasks: { default: 'image_generate', supported: ['image_generate'] },
      mcp: 'generate',
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          mode: { type: 'string' },
          actionId: { type: 'string' },
          subject: { type: 'string' },
          expression: { type: 'string' },
          style: { type: 'string' },
          labAspectRatio: { type: 'string' },
          additionalPrompt: { type: 'string' },
          clothing: { type: 'string' },
          bodyType: { type: 'string' },
        },
      },
      views: [
        {
          mode: 'poses',
          actions: ['poses:front', 'poses:expressions'],
          aspectParam: 'labAspectRatio',
          defaults: { actionId: 'poses:front', labAspectRatio: '2:3', subject: '', expression: '' },
        },
        {
          mode: 'scenes',
          actions: ['scenes:char_home', 'scenes:char_workplace'],
          aspectParam: 'labAspectRatio',
        },
        {
          mode: 'effects',
          actions: ['effects:bg_remove'],
          requiresSource: true,
          defaults: { subject: '' },
        },
        { mode: 'special', actions: ['special:transform_child'] },
      ],
    };
    setExtensionRecipes([{ state: 'enabled', workflows: [workflow] }]);
    onTestFinished(() => setExtensionRecipes([]));
    const draft = workflowDraft(workflow)!;
    const saved = {
      actionId: 'scenes:char_workplace',
      prompt: 'Rain outside',
      style: 'Watercolor',
      labAspectRatio: '16:9',
      batchCount: 2,
      outputBackground: 'workflow' as const,
      expression: '',
      clothing: '',
      bodyType: '',
      backgroundColor: '',
    };
    const oldDraft: ImageGenerationConfig = {
      ...DEFAULT_GENERATION_CONFIG,
      recipeId: 'character-lab',
      characterLabDraft: {
        subject: 'A traveler',
        activeMode: 'scenes',
        views: {
          scenes: saved,
          poses: {
            ...saved,
            actionId: 'poses:retired',
            labAspectRatio: '2:3',
            prompt: 'Pose instructions',
          },
          special: {
            ...saved,
            actionId: 'special:transform_child',
            clothing: 'Wizard Robes',
            bodyType: 'Thinner',
          },
        },
      },
      attachments: [
        {
          id: 'source',
          name: 'character.webp',
          dataUrl: 'data:image/webp;base64,AAAA',
          strength: 0.5,
        },
      ],
    };
    const restored = draft.restore(oldDraft, {
      ...DEFAULT_GENERATION_CONFIG,
      recipeId: 'character-lab',
      recipeParams: {
        mode: 'special',
        actionId: 'special:transform_child',
        clothing: '',
        bodyType: '',
      },
    });
    expect(restored.workflowViews?.special.recipeParams).toMatchObject({
      actionId: 'special:transform_child',
      clothing: 'Wizard Robes',
      bodyType: 'Thinner',
    });
    const stored = new Map<IDBValidKey, unknown>([
      ['generation-drafts', { 'workspace:character-lab': oldDraft }],
    ]);
    vi.mocked(get).mockImplementation(async (key) => structuredClone(stored.get(key)) as never);
    vi.mocked(set).mockImplementation(async (key, value) => {
      stored.set(key, structuredClone(value));
    });
    const { result, rerender, unmount } = renderHook(
      ({ scopeKey }) => useGenerationConfig({ log: vi.fn(), scopeKey }),
      { initialProps: { scopeKey: 'workspace:character-lab' } },
    );
    expect(result.current.isDraftReady).toBe(false);
    act(() => result.current.setGenerationConfig((current) => draft.activate(current, 'poses')));
    await waitFor(() => expect(result.current.isDraftReady).toBe(true));
    expect(result.current.generationConfig).toMatchObject({
      prompt: 'Rain outside',
      aspectRatio: '16:9',
      batchCount: 2,
      recipeParams: {
        actionId: 'scenes:char_workplace',
        subject: 'A traveler',
        style: 'Watercolor',
      },
    });
    expect(result.current.generationConfig).not.toHaveProperty('characterLabDraft');
    act(() => result.current.setGenerationConfig((current) => draft.activate(current, 'poses')));
    expect(result.current.generationConfig).toMatchObject({
      prompt: 'Pose instructions',
      aspectRatio: '2:3',
      recipeParams: { actionId: 'poses:front' },
    });
    act(() =>
      result.current.setGenerationConfig((current) =>
        draft.actions!.edit(current, {
          ...current.recipeParams,
          expression: 'Happy',
          subject: 'A traveler with a red scarf',
        }),
      ),
    );
    act(() => result.current.updateGenerationConfig('prompt', 'Warm colors'));
    act(() => result.current.setGenerationConfig((current) => draft.activate(current, 'scenes')));
    expect(result.current.generationConfig).toMatchObject({
      prompt: 'Rain outside',
      recipeParams: { style: 'Watercolor', subject: 'A traveler with a red scarf' },
    });
    act(() =>
      result.current.setRecipeDraft('character-lab', {
        ...oldDraft,
        prompt: 'Compiled image prompt',
        recipeParams: {
          mode: 'scenes',
          subject: 'A traveler',
          labAspectRatio: '16:9',
          actionId: 'scenes:char_home',
          additionalPrompt: 'Evening light',
        },
      }),
    );
    expect(result.current.generationConfig.prompt).toBe('Evening light');
    act(() => result.current.setGenerationConfig((current) => draft.activate(current, 'poses')));
    expect(result.current.generationConfig).toMatchObject({
      prompt: 'Warm colors',
      recipeParams: { expression: 'Happy' },
    });
    expect(result.current.generationConfig.attachments[0]?.id).toBe('source');
    rerender({ scopeKey: 'another:character-lab' });
    expect(result.current.generationConfig).toMatchObject({
      prompt: '',
      recipeParams: { subject: '', expression: '' },
      workflowViews: { poses: { prompt: '', recipeParams: { expression: '' } } },
    });
    expect(result.current.generationConfig.workflowViews?.scenes).toBeUndefined();
    expect(result.current.generationConfig.attachments).toEqual([]);
    act(() => result.current.setGenerationConfig((current) => draft.activate(current, 'effects')));
    expect(result.current.generationConfig.recipeParams?.subject).toBe('');
    expect(draft.actions!.project(result.current.generationConfig, 'effects:bg_remove')).toBeNull();
    rerender({ scopeKey: 'workspace:character-lab' });
    await waitFor(() => {
      const drafts = stored.get('generation-drafts') as Record<string, ImageGenerationConfig>;
      expect(drafts['workspace:character-lab'].workflowViews?.poses?.prompt).toBe('Warm colors');
    });
    unmount();
    const reloaded = renderHook(() =>
      useGenerationConfig({ log: vi.fn(), scopeKey: 'workspace:character-lab' }),
    );
    await waitFor(() => expect(reloaded.result.current.isDraftReady).toBe(true));
    expect(reloaded.result.current.generationConfig).toMatchObject({
      prompt: 'Warm colors',
      recipeParams: { expression: 'Happy' },
    });
    expect(reloaded.result.current.generationConfig.workflowViews?.scenes?.prompt).toBe(
      'Evening light',
    );
    const scenes = draft.activate(reloaded.result.current.generationConfig, 'scenes');
    expect(scenes).toMatchObject({
      prompt: 'Evening light',
      aspectRatio: '16:9',
      recipeParams: { subject: oldDraft.characterLabDraft!.subject },
    });
    expect(scenes).not.toHaveProperty('characterLabDraft');
    expect(draft.activate(scenes, 'poses')).toMatchObject({
      prompt: 'Warm colors',
      recipeParams: { expression: 'Happy' },
    });
    reloaded.unmount();
    vi.mocked(get).mockImplementation(async () => undefined);
    vi.mocked(set).mockImplementation(async () => undefined);
  });

  it('restores each prompt while sharing references across workspace recipes', async () => {
    const { result, rerender } = renderHook(
      ({ scopeKey }) => useGenerationConfig({ log: vi.fn(), scopeKey }),
      { initialProps: { scopeKey: 'workspace:styles' } },
    );
    await act(async () => {});
    act(() => result.current.updateGenerationConfig('prompt', 'Watercolor scene'));
    act(() =>
      result.current.updateGenerationConfig('attachments', [
        {
          id: 'reference',
          name: 'source.webp',
          dataUrl: 'data:image/webp;base64,AAAA',
          strength: 0.5,
        },
      ]),
    );
    rerender({ scopeKey: 'workspace:camera' });
    expect(result.current.generationConfig.prompt).toBe('');
    expect(result.current.generationConfig.attachments[0]?.id).toBe('reference');
    act(() => result.current.updateGenerationConfig('prompt', 'Overhead view'));
    act(() => result.current.updateAttachment('reference', { strength: 0.75 }));
    rerender({ scopeKey: 'workspace:styles' });
    expect(result.current.generationConfig.prompt).toBe('Watercolor scene');
    expect(result.current.generationConfig.attachments[0]?.id).toBe('reference');
    expect(result.current.generationConfig.attachments[0]?.strength).toBe(0.75);
    act(() => result.current.handleRemoveAttachment('reference'));
    rerender({ scopeKey: 'workspace:camera' });
    expect(result.current.generationConfig.attachments).toEqual([]);
  });
});

describe('Extension source ratio ownership', () => {
  it('matches a new source after dimensions arrive and preserves a manual ratio across workflow and reload', async ({
    onTestFinished,
  }) => {
    const workflow = {
      ...manifest.code.contributes.workflows[0],
      schema: null,
      composer: { sourceFirst: true, aspectFromSource: true },
    } as CodeExtensionListWorkflow;
    setExtensionRecipes([{ state: 'enabled', workflows: [workflow] }]);
    onTestFinished(() => setExtensionRecipes([]));
    const stored = new Map<IDBValidKey, unknown>();
    vi.mocked(get).mockImplementation(async (key) => structuredClone(stored.get(key)) as never);
    vi.mocked(set).mockImplementation(async (key, value) => {
      stored.set(key, structuredClone(value));
    });
    const { result, rerender, unmount } = renderHook(
      ({ scopeKey }) => useGenerationConfig({ log: vi.fn(), scopeKey }),
      { initialProps: { scopeKey: 'ratio:studio' } },
    );
    await waitFor(() => expect(result.current.isDraftReady).toBe(true));
    act(() =>
      result.current.updateGenerationConfig('attachments', [
        { id: 'ratio-source', name: 'photo.webp', dataUrl: '/photo.webp', strength: 1 },
      ]),
    );
    rerender({ scopeKey: `ratio:${workflow.recipeId}` });
    act(() => result.current.updateAttachment('ratio-source', { width: 1536, height: 1024 }));
    expect(result.current.generationConfig.aspectRatio).toBe('3:2');
    act(() => result.current.updateGenerationConfig('aspectRatio', '1:1'));
    rerender({ scopeKey: 'ratio:studio' });
    rerender({ scopeKey: `ratio:${workflow.recipeId}` });
    expect(result.current.generationConfig.aspectRatio).toBe('1:1');
    await waitFor(() =>
      expect(
        (stored.get('generation-drafts') as Record<string, ImageGenerationConfig>)?.[
          `ratio:${workflow.recipeId}`
        ].aspectRatio,
      ).toBe('1:1'),
    );
    unmount();
    const reloaded = renderHook(() =>
      useGenerationConfig({ log: vi.fn(), scopeKey: `ratio:${workflow.recipeId}` }),
    );
    await waitFor(() => expect(reloaded.result.current.isDraftReady).toBe(true));
    expect(reloaded.result.current.generationConfig.aspectRatio).toBe('1:1');
    act(() =>
      reloaded.result.current.updateGenerationConfig('attachments', [
        {
          id: 'portrait-source',
          name: 'portrait.webp',
          dataUrl: '/portrait.webp',
          strength: 1,
          width: 1024,
          height: 1536,
        },
      ]),
    );
    expect(reloaded.result.current.generationConfig.aspectRatio).toBe('2:3');
    reloaded.unmount();
    vi.mocked(get).mockImplementation(async () => undefined);
    vi.mocked(set).mockImplementation(async () => undefined);
  });
});
