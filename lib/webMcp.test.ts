import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ModelContextTool, StudioWebMcpPage } from './webMcp';
import { registerStudioWebMcp } from './webMcp';

const callStudioMcpTool = vi.hoisted(() => vi.fn());
vi.mock('../services/studio-api/mcp', () => ({ callStudioMcpTool }));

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
    readState: () => ({ view: 'library' }),
    navigate: vi.fn(),
    showLibrary: () => null,
    selectImages: vi.fn(),
    openImage: () => true,
    openWizardChat: () => null,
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
    await registerStudioWebMcp(modelContext, 'read', () => fakePage(true), read.signal);
    expect(modelContext.tools.has('studio_catalog')).toBe(true);
    expect(modelContext.tools.has('page_navigate')).toBe(true);
    expect(modelContext.tools.has('studio_generate')).toBe(false);
    read.abort();
    expect(modelContext.tools.size).toBe(0);

    let page = fakePage(false);
    await registerStudioWebMcp(modelContext, 'write', () => page, new AbortController().signal);
    const generate = modelContext.tools.get('studio_generate')!;
    expect(generate.annotations).toMatchObject({ readOnlyHint: false, consequentialHint: true });

    expect(await generate.execute(generation)).toMatchObject({ cancelled: true });
    expect(callStudioMcpTool.mock.calls.map(([name]) => name)).toEqual(['studio_plan_generation']);

    page = fakePage(true);
    expect(await generate.execute(generation)).toEqual({ queued: true });
    expect(callStudioMcpTool).toHaveBeenLastCalledWith(
      'studio_generate',
      expect.objectContaining(generation),
      undefined,
    );
  });
});
