/** @vitest-environment jsdom */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CatalogImage, CatalogPage } from '../packages/shared/src';
import { useCatalogPage } from './useCatalogPage';
import { useStudioCatalogController } from './useCatalog';
import { useCatalogWorkspaceSummaries } from './useCatalogWorkspaceSummaries';
import { useStudioActionConfirmations } from './useStudioActionConfirmations';
import { CATALOG_RENDER_BUDGET } from '../lib/catalogRenderBudget';

const api = vi.hoisted(() => ({
  query: vi.fn(),
  detail: vi.fn(),
  summaries: vi.fn(),
  trashFacets: vi.fn(),
}));
vi.mock('../services/studio-api/catalog', () => ({
  queryCatalog: api.query,
  getCatalogImageDetail: api.detail,
  getCatalogTrashFacets: api.trashFacets,
  queryCatalogWorkspaceSummaries: api.summaries,
  deleteCatalogImage: vi.fn(),
  archiveCatalogByFilter: vi.fn(),
  purgeCatalogByFilter: vi.fn(),
  restoreCatalogByFilter: vi.fn(),
  updateCatalogImage: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const emptyPage = {
  images: [],
  total: 0,
  hasMore: false,
} satisfies CatalogPage;

it('keeps the API sort across pages and passes favorites before pagination', async () => {
  const images = [
    { id: 'old', createdAt: '2026-01-01' },
    { id: 'new', createdAt: '2026-03-01' },
  ] as CatalogImage[];
  api.query.mockImplementation(async ({ offset = 0, limit = 1 }) => ({
    images: images.slice(offset, offset + limit),
    total: 2,
    hasMore: offset === 0,
  }));
  const { result } = renderHook(() =>
    useCatalogPage({ workspaceId: 'default', favorite: true, sort: 'asc', pageSize: 1 }),
  );
  await waitFor(() => expect(result.current.entries).toHaveLength(1));
  await act(() => result.current.loadMore());
  expect(result.current.view.entries.map((image) => image.id)).toEqual(['old', 'new']);
  expect(api.query.mock.calls.map(([params]) => params)).toEqual([
    { workspaceId: 'default', favorite: true, sort: 'asc', offset: 0, limit: 1 },
    { workspaceId: 'default', favorite: true, sort: 'asc', offset: 1, limit: 1 },
  ]);
});

it('counts the entire active workspace before confirming archive and refuses an unknown count', async () => {
  api.query.mockResolvedValue({ ...emptyPage, total: 6840 });
  const clearWorkspace = vi.fn();
  const emptyTrash = vi.fn();
  const addToast = vi.fn();
  const { result } = renderHook(() =>
    useStudioActionConfirmations({
      clearWorkspace,
      addToast,
      deleteWorkspace: vi.fn(),
      onDeleted: vi.fn(),
      resetStudio: vi.fn(),
      emptyTrash,
    }),
  );
  await act(() => result.current.requestClearWorkspace('default'));
  expect(api.query).toHaveBeenCalledWith({ workspaceId: 'default', deleted: false, limit: 1 });
  expect(result.current.pendingConfirmation?.details).toContain('6840 images will move to Trash.');
  expect(result.current.pendingConfirmation?.description).toBe(
    'Includes all active images, even those hidden by filters.',
  );
  expect(clearWorkspace).not.toHaveBeenCalled();
  await act(() => result.current.confirmPendingAction());
  expect(clearWorkspace).toHaveBeenCalledWith('default');
  api.query.mockRejectedValue(new Error('Catalog unavailable'));
  await act(() => result.current.requestClearWorkspace('default'));
  expect(result.current.pendingConfirmation).toBeNull();
  expect(addToast).toHaveBeenCalledTimes(1);
  expect(addToast).toHaveBeenCalledWith('Could not count the images. Try again.', 'error');
  // Emptying a Trash filtered to one workspace purges only that workspace.
  act(() => result.current.requestEmptyTrash(3, { id: 'ws-a', name: 'Sprites' }));
  expect(result.current.pendingConfirmation?.title).toContain('Sprites');
  await act(() => result.current.confirmPendingAction());
  expect(emptyTrash).toHaveBeenCalledWith('ws-a');
});

it('keeps loaded pages and their tail when a refresh prepends a new image', async () => {
  const images = Array.from(
    { length: 171 },
    (_, index) =>
      ({
        id: `image-${index}`,
        createdAt: '2026-09-21',
        workspaceId: 'a',
        recipeId: index % 2 ? 'styles' : null,
      }) as CatalogImage,
  );
  api.query.mockImplementation(
    async ({ id, cursor, offset = Number(cursor ?? 0), limit = 160 }) => {
      const rows = id ? images.filter((image) => image.id === id) : images;
      return {
        images: rows.slice(offset, offset + limit),
        total: rows.length,
        hasMore: offset + limit < rows.length,
        nextCursor: offset + limit < rows.length ? String(offset + limit) : null,
      };
    },
  );
  const { result } = renderHook(() =>
    useCatalogPage({ workspaceId: 'a', pageSize: 160, preserveLoadedPages: true }),
  );
  await waitFor(() => expect(result.current.entries).toHaveLength(160));
  // The tail moves one place without a change in total. Only keep that one extra row.
  images.splice(1, 0, ...images.splice(160, 1));
  await act(() => result.current.refresh());
  expect(result.current.entries).toEqual(images.slice(0, 161));
  expect(result.current.hasMore).toBe(true);
  await act(() => result.current.loadMore());
  expect(result.current.entries).toEqual(images);
  expect(result.current.entries).toHaveLength(171);
  images.unshift({ id: 'just-created', createdAt: '2026-09-22', workspaceId: 'a' } as CatalogImage);
  await act(() => result.current.refresh());
  expect(result.current.entries[0]?.id).toBe('just-created');
  expect(result.current.entries.at(-1)?.id).toBe('image-170');
  expect(result.current.entries).toHaveLength(172);
  expect(result.current.hasMore).toBe(false);
  await act(() => result.current.refresh());
  expect(result.current.entries.at(-1)?.id).toBe('image-170');
  expect(result.current.entries).toHaveLength(172);
  expect(
    api.query.mock.calls.every(([params]) => params.workspaceId === 'a' && params.q === undefined),
  ).toBe(true);
  // A refreshed summary keeps the loaded detail, and a title that was removed goes away.
  const prompt = 'long '.repeat(60);
  Object.assign(images[1], { prompt: `${prompt.slice(0, 240)}…`, detailLevel: 'summary' });
  api.detail.mockResolvedValue({ ...images[1], prompt, title: 'Old', detailLevel: 'detail' });
  await act(() => result.current.hydrateDetail('image-0'));
  await act(() => result.current.refresh());
  expect(result.current.entries[1]).toMatchObject({ prompt, detailLevel: 'detail' });
  expect(result.current.entries[1]?.title).toBeUndefined();
  const unavailable = new Error('Catalog unavailable');
  api.query.mockRejectedValueOnce(unavailable);
  await act(async () => {
    await expect(result.current.refresh()).rejects.toBe(unavailable);
  });
  expect(result.current.entries).toHaveLength(172);
  expect(result.current.error).toBe(unavailable);
});

it('retains a selected image beyond the first page only while it belongs to the new scope', async () => {
  const selected = {
    id: 'old',
    createdAt: '2025-01-01',
    workspaceId: 'a',
    recipeId: 'styles',
  } as CatalogImage;
  const newest = { id: 'new', createdAt: '2026-01-01', workspaceId: 'a' } as CatalogImage;
  api.query.mockImplementation(async ({ workspaceId, id, recipeId }) => ({
    images: workspaceId !== 'a' ? [] : id ? (recipeId === null ? [] : [selected]) : [newest],
    total: workspaceId === 'a' ? 200 : 0,
    hasMore: !id && workspaceId === 'a',
  }));
  const { result, rerender } = renderHook(
    ({ workspaceId, recipeId }: { workspaceId: string; recipeId?: string | null }) =>
      useCatalogPage({
        workspaceId,
        recipeId,
        selectedId: 'old',
        pageSize: 160,
        preserveLoadedPages: true,
      }),
    { initialProps: { workspaceId: 'a', recipeId: undefined as string | null | undefined } },
  );
  await waitFor(() =>
    expect(result.current.entries.map((entry) => entry.id)).toEqual(['new', 'old']),
  );
  rerender({ workspaceId: 'a', recipeId: 'styles' });
  await waitFor(() =>
    expect(result.current.entries.map((entry) => entry.id)).toEqual(['new', 'old']),
  );
  rerender({ workspaceId: 'a', recipeId: null });
  await waitFor(() => expect(result.current.entries.map((entry) => entry.id)).toEqual(['new']));
  rerender({ workspaceId: 'b', recipeId: undefined });
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  expect(result.current.entries).toEqual([]);
  expect(api.query.mock.calls.some(([params]) => params.id === 'old' && params.limit === 1)).toBe(
    true,
  );
});

it('shares detail reads and rejects detail responses from a previous filter generation', async () => {
  const entry = { id: 'one', createdAt: '2026-09-01', batchId: 'batch' } as CatalogImage;
  api.query.mockResolvedValue({ ...emptyPage, images: [entry], total: 1 });
  let resolve!: (value: CatalogImage) => void;
  api.detail.mockImplementation(
    () =>
      new Promise<CatalogImage>((done) => {
        resolve = done;
      }),
  );
  const { result, rerender } = renderHook(({ workspaceId }) => useCatalogPage({ workspaceId }), {
    initialProps: { workspaceId: 'a' },
  });
  await waitFor(() => expect(result.current.entries).toHaveLength(1));
  let first!: Promise<void>;
  act(() => {
    first = result.current.hydrateDetail('one');
    void result.current.hydrateDetail('one');
  });
  expect(api.detail).toHaveBeenCalledTimes(1);
  api.query.mockResolvedValue(emptyPage);
  rerender({ workspaceId: 'b' });
  await waitFor(() => expect(result.current.entries).toHaveLength(0));
  await act(async () => {
    resolve(entry);
    await first;
  });
  expect(result.current.entries).toHaveLength(0);
});

it('keeps queue results recent across Library filters and reuses the existing history page', async () => {
  const recent = [
    {
      id: 'newest',
      createdAt: '2026-10-01',
      publicUrl: '/library/newest.png',
      jobId: 'recent-job',
    },
  ] as CatalogImage[];
  const filtered = [
    {
      id: 'oldest-favorite',
      createdAt: '2026-01-01',
      publicUrl: '/library/oldest.png',
      jobId: 'old-job',
    },
  ] as CatalogImage[];
  api.query.mockImplementation(async (params) => ({
    images: params.favorite || params.sort === 'asc' || params.q ? filtered : recent,
    total: 1,
    hasMore: false,
  }));
  api.summaries.mockResolvedValue([]);
  api.trashFacets.mockResolvedValue({
    trash: { totalCount: 0, totalFileSizeBytes: 0, workspaces: [] },
  });
  const addToast = vi.fn();
  const { result, rerender } = renderHook(
    ({ favorites, sort, query }) =>
      useStudioCatalogController({
        activeWorkspaceId: 'default',
        isTrashOpen: false,
        historyRecipeId: 'remaster',
        historySelectedId: 'workflow-image',
        addToast,
        favorites,
        sort,
        query,
      }),
    { initialProps: { favorites: false, sort: 'desc' as 'desc' | 'asc', query: '' } },
  );
  await waitFor(() =>
    expect(result.current.queueResults.map((image) => image.id)).toEqual(['newest']),
  );
  expect(api.query).toHaveBeenCalledTimes(1);
  rerender({ favorites: true, sort: 'asc', query: 'gallows' });
  await waitFor(() =>
    expect(result.current.activeCatalog.entries.map((image) => image.id)).toEqual([
      'oldest-favorite',
    ]),
  );
  await waitFor(() =>
    expect(result.current.queueResults.map((image) => image.id)).toEqual(['newest']),
  );
  rerender({ favorites: false, sort: 'asc', query: 'another search' });
  await waitFor(() => expect(result.current.activeCatalog.isLoading).toBe(false));
  expect(result.current.queueResults.map((image) => image.id)).toEqual(['newest']);
  const recentCalls = () =>
    api.query.mock.calls.filter(
      ([params]) => params.limit === CATALOG_RENDER_BUDGET.queuePreviewLimit,
    );
  expect(recentCalls()).toHaveLength(1);
  expect(recentCalls()[0][0]).toMatchObject({ workspaceId: 'default', deleted: false, offset: 0 });
  expect(recentCalls()[0][0].q).toBeUndefined();
  expect(recentCalls()[0][0].favorite).toBeUndefined();
  expect(recentCalls()[0][0].sort).toBeUndefined();
  expect(recentCalls()[0][0].recipeId).toBeUndefined();
  expect(recentCalls()[0][0].id).toBeUndefined();
  await act(() => result.current.refreshCatalogs());
  expect(recentCalls()).toHaveLength(2);
});

it('queries trash only when it opens, including after an all-catalog refresh', async () => {
  api.query.mockResolvedValue(emptyPage);
  api.summaries.mockResolvedValue([]);
  api.trashFacets.mockResolvedValue({
    trash: { totalCount: 0, totalFileSizeBytes: 0, workspaces: [] },
  });
  const addToast = vi.fn();
  const { result, rerender } = renderHook(
    ({ isTrashOpen, scope }: { isTrashOpen: boolean; scope: 'workspace' | 'trash' }) =>
      useStudioCatalogController({ activeWorkspaceId: 'default', isTrashOpen, scope, addToast }),
    { initialProps: { isTrashOpen: false, scope: 'workspace' as 'workspace' | 'trash' } },
  );
  await waitFor(() => expect(api.query).toHaveBeenCalledTimes(1));
  await act(async () => {
    await result.current.refreshCatalogs();
  });
  expect(api.query.mock.calls.filter(([query]) => query.deleted)).toHaveLength(0);
  const queryCount = api.query.mock.calls.length;
  await act(() => result.current.refreshCatalogs({ kind: 'workspace', workspaceId: 'other' }));
  expect(api.query.mock.calls).toHaveLength(queryCount);
  await act(() => result.current.refreshCatalogs({ kind: 'workspace', workspaceId: null }));
  expect(api.query.mock.calls).toHaveLength(queryCount + 1);
  rerender({ isTrashOpen: true, scope: 'trash' });
  await waitFor(() =>
    expect(
      api.query.mock.calls.filter(([query]) => query.deleted && query.scope === 'trash'),
    ).toHaveLength(1),
  );
});

it('ignores a workspace summary response older than the latest refresh', async () => {
  let resolveOld!: (value: never[]) => void;
  api.summaries
    .mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolveOld = done;
        }),
    )
    .mockResolvedValue([{ workspaceId: 'new' }]);
  const { result } = renderHook(() => useCatalogWorkspaceSummaries());
  await act(async () => {
    await result.current.refresh();
  });
  await act(async () => {
    resolveOld([]);
  });
  expect(result.current.summaries).toEqual([{ workspaceId: 'new' }]);
  await act(async () => {
    const pending = result.current.refresh();
    result.current.forgetWorkspace('new');
    await pending;
  });
  expect(result.current.summaries).toEqual([]);
});
