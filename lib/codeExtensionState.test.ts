import { beforeEach, expect, it, vi } from 'vitest';
import type {
  CodeExtensionListItem,
  CodeExtensionsResponse,
} from '../packages/shared/src/extensionApi/api';
import { listCodeExtensions } from '../services/studio-api/codeExtensions';

vi.mock('../services/studio-api/codeExtensions', () => ({
  listCodeExtensions: vi.fn(),
}));

function extension(id: string, title: string): CodeExtensionListItem {
  return {
    id,
    title,
    description: null,
    publisher: 'fixture',
    version: '1.0.0',
    origin: 'installed',
    official: true,
    sourceLabel: 'fixture',
    state: 'enabled',
    reason: null,
    process: 'none',
    lastError: null,
    permissions: [],
    newPermissions: [],
    hasServer: false,
    hasRuntime: false,
    comfyLauncher: false,
    ui: null,
    rail: null,
    libraryActions: [],
    imageNames: null,
    tools: [],
    workflows: [],
    dataBytes: 0,
  };
}

function response(items: CodeExtensionListItem[]): CodeExtensionsResponse {
  return { apiVersion: 'fixture', extensions: items, keptData: [], invalid: [] };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  vi.resetModules();
  vi.mocked(listCodeExtensions).mockReset();
});

it('ignores a stale list answer that finishes after a newer refresh', async () => {
  const first = deferred<CodeExtensionsResponse>();
  const second = deferred<CodeExtensionsResponse>();
  vi.mocked(listCodeExtensions)
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const state = await import('./codeExtensionState');

  const firstRefresh = state.refreshCodeExtensions();
  const secondRefresh = state.refreshCodeExtensions();
  second.resolve(response([extension('example.new', 'New')]));
  await secondRefresh;
  first.resolve(response([extension('example.old', 'Old')]));
  await firstRefresh;

  expect((await state.currentCodeExtensions()).map((item) => item.id)).toEqual(['example.new']);
});
