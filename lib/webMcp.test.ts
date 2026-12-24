import { beforeEach, describe, expect, it, vi } from 'vitest';

import { webMcpRoute } from '../hooks/useStudioWebMcp';
import type { ModelContextTool, StudioWebMcpPage } from './webMcp';
import { registerStudioWebMcp } from './webMcp';

vi.mock('../services/studio-api/codeExtensions', () => ({
  listCodeExtensions: async () => ({
    extensions: [
      {
        id: 'example.notes',
        state: 'enabled',
        ui: { entry: 'index.js' },
        permissions: ['catalog.read'],
        workflows: [],
        mcpToolPrefix: 'notes_',
        viewActions: [
          {
            id: 'chat',
            placements: ['page'],
            labels: { en: 'Notes', es: 'Notas' },
            target: 'dock',
            intents: ['ask'],
          },
        ],
      },
    ],
    invalid: [],
    keptData: [],
  }),
}));
const callStudioMcpTool = vi.hoisted(() => vi.fn());
vi.mock('../services/studio-api/mcp', () => ({
  callStudioMcpTool,
  listPageExtensionTools: async () =>
    ['read', 'organize'].map((access) => ({
      name: 'example_' + access,
      access,
      description: 'Fixture',
      inputSchema: { type: 'object' },
    })),
}));

function fakeModelContext() {
  const tools = new Map<string, ModelContextTool>();
  return {
    tools,
    registerTool: (tool: ModelContextTool, options?: { signal?: AbortSignal }) => {
      tools.set(tool.name, tool);
      options?.signal?.addEventListener('abort', () => tools.delete(tool.name));
    },
  };
}

function fakePage(confirmed: boolean): StudioWebMcpPage {
  return {
    readState: () => ({ view: 'library', activeRecipeId: null, activeRecipeAliasId: null }),
    navigate: vi.fn(),
    showLibrary: () => null,
    selectImages: vi.fn(() => true),
    openImage: () => true,
    confirm: vi.fn(async () => confirmed),
  };
}

const generation = {
  requestId: 'batch-webmcp-1',
  prompt: 'A quiet forest',
  workspaceId: 'default',
  tags: ['forest'],
  collection: null,
};

describe('WebMCP page tools', () => {
  beforeEach(() => {
    callStudioMcpTool.mockReset();
    callStudioMcpTool.mockImplementation(async (name: string) =>
      name === 'studio_plan_generation'
        ? { ready: true, providerId: 'chatgpt', model: 'gpt-image-2', jobCount: 1 }
        : { queued: true },
    );
  });

  it('registers what Agent access allows and sends a generation only after the user confirms', async () => {
    const modelContext = fakeModelContext();
    const off = new AbortController();
    expect(
      await registerStudioWebMcp(modelContext, 'off', () => fakePage(true), off.signal),
    ).toEqual([]);

    const read = new AbortController();
    const browser = fakePage(true);
    await registerStudioWebMcp(modelContext, 'read', () => browser, read.signal);
    expect(modelContext.tools.has('studio_recent_styles')).toBe(true);
    expect(modelContext.tools.has('example_read')).toBe(true);
    expect(modelContext.tools.has('example_organize')).toBe(false);
    expect(modelContext.tools.has('studio_clear_recent_styles')).toBe(false);
    expect(modelContext.tools.has('studio_catalog')).toBe(true);
    expect(modelContext.tools.has('studio_library_health')).toBe(true);
    expect(modelContext.tools.get('studio_find_duplicates')?.annotations).toMatchObject({
      readOnlyHint: true,
      consequentialHint: false,
    });
    const navigate = modelContext.tools.get('page_navigate')!;
    const state = modelContext.tools.get('page_state')!;
    expect(await state.execute({})).toMatchObject({ view: 'library', activeRecipeId: null });
    const id = 'example.fixture-workflow/sketch';
    browser.navigate = (view, section) => {
      browser.readState = () => ({
        ...webMcpRoute(
          {
            view: 'recipe',
            activeRecipeId: id,
            activeRecipeAliasId: 'fixture-outline',
            overlay: 'none',
          },
          false,
        ),
        settingsOpen: view === 'settings' && section === 'extensions',
      });
    };
    expect(await navigate.execute({ view: 'create' })).toMatchObject({
      activeRecipeId: id,
      activeRecipeAliasId: 'fixture-outline',
    });
    expect(await state.execute({})).toMatchObject({ view: 'create', activeRecipeId: id });
    expect(
      await navigate.execute({ view: 'settings', settingsSection: 'extensions' }),
    ).toMatchObject({
      settingsOpen: true,
      activeRecipeId: id,
    });
    const recipes = modelContext.tools.get('studio_recipes')!;
    expect(recipes.annotations).toMatchObject({
      readOnlyHint: true,
      untrustedContentHint: true,
      consequentialHint: false,
    });
    callStudioMcpTool.mockResolvedValueOnce({ id, enabled: false, mcp: 'ui-only' });
    expect(await recipes.execute({ id })).toMatchObject({ id, enabled: false, mcp: 'ui-only' });
    expect(callStudioMcpTool).toHaveBeenCalledWith('studio_recipes', { id }, undefined);
    expect(browser.confirm).not.toHaveBeenCalled();
    callStudioMcpTool.mockClear();
    const open = modelContext.tools.get('page_open_notes_chat')!;
    expect(await open.execute({ intent: 'send' })).toHaveProperty('error');
    expect(await open.execute({ intent: 'ask', imageIds: ['ref'] })).not.toHaveProperty('error');
    expect(callStudioMcpTool).not.toHaveBeenCalled();
    expect(modelContext.tools.has('studio_plan_run')).toBe(true);
    expect(modelContext.tools.has('studio_run')).toBe(false);
    expect(modelContext.tools.has('studio_retry_batch')).toBe(false);
    expect(modelContext.tools.has('studio_generate')).toBe(false);
    expect(modelContext.tools.has('studio_save_wildcards')).toBe(false);
    read.abort();
    expect(await open.execute({})).toHaveProperty('error');
    expect(modelContext.tools.size).toBe(0);

    let page = fakePage(false);
    const organize = new AbortController();
    await registerStudioWebMcp(modelContext, 'organize', () => page, organize.signal);
    await modelContext.tools.get('example_organize')!.execute({ workspaceId: 'test' });
    expect(callStudioMcpTool).toHaveBeenCalledWith(
      'example_organize',
      { workspaceId: 'test' },
      undefined,
    );
    callStudioMcpTool.mockClear();
    const save = modelContext.tools.get('studio_save_wildcards')!;
    expect(save.annotations).toMatchObject({ readOnlyHint: false, consequentialHint: true });
    expect(modelContext.tools.has('studio_import_wildcards')).toBe(false);
    const list = {
      collection: 'user.example',
      path: 'sky',
      text: '# sky\n2::sun\nmoon',
      revision: 'a'.repeat(64),
    };
    expect(await save.execute(list)).toMatchObject({ cancelled: true });
    expect(callStudioMcpTool).not.toHaveBeenCalled();
    page = fakePage(true);
    await save.execute(list);
    expect(page.confirm).toHaveBeenCalledWith(expect.objectContaining({ note: list.text }));
    expect(callStudioMcpTool).toHaveBeenCalledWith('studio_save_wildcards', list, undefined);
    callStudioMcpTool.mockClear();
    organize.abort();
    page = fakePage(false);
    await registerStudioWebMcp(modelContext, 'write', () => page, new AbortController().signal);
    const clearRecent = modelContext.tools.get('studio_clear_recent_styles')!;
    expect(await clearRecent.execute({ workspaceId: 'default' })).toEqual({ cancelled: true });
    expect(callStudioMcpTool).not.toHaveBeenCalled();
    page = fakePage(false);
    const step = {
      workspaceId: 'default',
      recipeId: 'example',
      runId: 'run-one',
      action: 'continue',
      stepId: 'first',
      planId: 'a'.repeat(64),
    };
    callStudioMcpTool.mockResolvedValueOnce({
      ready: true,
      currentStep: 'first',
      planId: step.planId,
    });
    expect(await modelContext.tools.get('studio_run')!.execute(step)).toEqual({ cancelled: true });
    expect(callStudioMcpTool.mock.calls.map(([name]) => name)).toEqual(['studio_plan_run']);
    callStudioMcpTool.mockClear();
    page = fakePage(false);
    const generate = modelContext.tools.get('studio_generate')!;
    expect(generate.annotations).toMatchObject({ readOnlyHint: false, consequentialHint: true });

    const providerPrompt = 'forest '.repeat(48) + 'at sunset';
    callStudioMcpTool.mockResolvedValueOnce({ ready: true, providerPrompt });
    expect(await generate.execute(generation)).toMatchObject({ cancelled: true });
    expect(vi.mocked(page.confirm).mock.calls[0][0].review).toEqual({
      preview: 'Prompt: ' + providerPrompt.slice(0, 280) + '…',
      full: 'Prompt: ' + providerPrompt,
    });
    expect(callStudioMcpTool.mock.calls.map(([name]) => name)).toEqual(['studio_plan_generation']);

    const rows = ['a', 'b', 'c', 'd'].map((from) => ({
      from,
      to: from + '.png',
      status: 'rename',
    }));
    callStudioMcpTool.mockResolvedValueOnce({
      planToken: 'preview',
      renameCount: 4,
      skippedCount: 1,
      rows: [...rows, { status: 'skip' }],
    });
    const rename = modelContext.tools.get('studio_rename_images')!;
    expect(
      await rename.execute({ imageIds: ['demo'], template: { pattern: 'sky' } }),
    ).toMatchObject({ cancelled: true });
    expect(vi.mocked(page.confirm).mock.calls[1][0].review).toEqual({
      preview: 'a → a.png\nb → b.png\nc → c.png',
      full: 'a → a.png\nb → b.png\nc → c.png\nd → d.png',
    });
    expect(callStudioMcpTool.mock.calls.map(([name]) => name)).toEqual([
      'studio_plan_generation',
      'studio_preview_rename',
    ]);

    const original = 'mountain '.repeat(500) + 'in winter';
    callStudioMcpTool.mockResolvedValueOnce({
      ready: true,
      providerPrompt: original.slice(0, 4000),
      promptChars: original.length,
    });
    await generate.execute({ ...generation, prompt: original });
    const review = vi.mocked(page.confirm).mock.calls[2][0].review;
    expect(review?.full).toContain(original);
    expect(review?.full).toContain('first 4,000 of 4,509 characters');

    page = fakePage(true);
    expect(await generate.execute(generation)).toEqual({ queued: true });
    expect(callStudioMcpTool).toHaveBeenLastCalledWith(
      'studio_generate',
      expect.objectContaining(generation),
      undefined,
    );

    const extension = { ...generation, providerId: 'fixture.example/images' };
    const providerApprovalId = 'a'.repeat(64);
    const preview = {
      ready: true,
      providerId: extension.providerId,
      providerApprovalId,
      outputBackground: 'opaque',
    };
    callStudioMcpTool.mockResolvedValueOnce(preview);
    await generate.execute(extension);
    const submitted = callStudioMcpTool.mock.calls.at(-1)!;
    expect(submitted[0]).toBe('studio_generate');
    expect(submitted[1]).toMatchObject({
      ...extension,
      expectedProviderApprovalId: providerApprovalId,
      outputBackground: 'opaque',
    });
    expect(submitted[1]).not.toHaveProperty('imageSize');
    expect(submitted[1]).not.toHaveProperty('aspectRatio');
    callStudioMcpTool.mockResolvedValueOnce(preview);
    expect(
      await generate.execute({ ...extension, expectedProviderApprovalId: 'b'.repeat(64) }),
    ).toMatchObject({ ready: false, code: 'provider_approval_changed' });

    const plan = {
      ready: true,
      providerId: 'dry_run',
      model: 'mock',
      jobCount: 2,
      wildcards: { mode: 'everyCombination', seed: 0, confirmJobs: 2 },
    };
    callStudioMcpTool
      .mockResolvedValueOnce(plan)
      .mockResolvedValueOnce({ code: 'wildcard_unconfirmed', jobs: 3 })
      .mockResolvedValueOnce({
        ...plan,
        jobCount: 3,
        wildcards: { ...plan.wildcards, confirmJobs: 3 },
      });
    page = fakePage(true);
    vi.mocked(page.confirm).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(
      await generate.execute({
        ...generation,
        prompt: '@{subjects}',
        providerId: 'dry_run',
        wildcards: { mode: 'everyCombination', confirmJobs: 1 },
      }),
    ).toMatchObject({ cancelled: true });
    expect(callStudioMcpTool.mock.calls.at(-2)).toMatchObject([
      'studio_generate',
      { wildcards: plan.wildcards },
      undefined,
    ]);
    expect(vi.mocked(page.confirm).mock.calls.map(([request]) => request.details)).toEqual([
      ['Provider: dry_run, model mock', 'Images: 2', 'Workspace: '],
      ['Provider: dry_run, model mock', 'Images: 3', 'Workspace: '],
    ]);
  });
});
