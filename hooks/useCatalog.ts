import { addToastToStore, removeToastFromStore } from '../contexts/toastStore';
import { MAX_CATALOG_SELECT_IDS } from '../packages/shared/src';
import { useCatalogWorkspaceSummaries } from './useCatalogWorkspaceSummaries';
import { useCatalogPage, type UseCatalogResult } from './useCatalogPage';
import { RANKED_RESULT_LIMIT, type RankedQuery } from '../packages/shared/src/catalogRanked';
import { formatCatalogSearchTag, parseCatalogSearch } from '../packages/shared/src/catalogTags';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CatalogBatchCommandResult,
  CatalogColorName,
  CatalogImage,
  CatalogOriginFilter,
  CatalogScope,
  CatalogSortOption,
  CatalogTrashSummaryFacet,
  CatalogWorkspaceSummary,
} from '../packages/shared/src';
import {
  describeCatalogOperationResult,
  type CatalogRefreshScope,
} from '../lib/catalogOperationResult';
import { CATALOG_RENDER_BUDGET } from '../lib/catalogRenderBudget';
import { buildStudioQueueResultPreviews } from '../lib/studioQueueResults';
import {
  createCatalogMutationReconciliationPolicy,
  type CatalogMutationReconciliationPolicy,
} from './catalogMutationReconciliationPolicy';
import {
  deleteCatalogImage as deleteCatalogImageRequest,
  archiveCatalogByFilter,
  getCatalogTrashFacets,
  purgeCatalogByFilter,
  restoreCatalogByFilter,
  updateCatalogImage as updateCatalogImageRequest,
} from '../services/studio-api/catalog';
import { toStudioAssetUrl } from '../services/studio-api/assetUrls';
import { t } from '../lib/i18n';
import type { ToastMessage } from './useToasts';

/** Restore and purge move files one by one on the server, so a large selection goes in chunks. */
const CATALOG_COMMAND_CHUNK_SIZE = 200;
/** Long enough to notice the image left and press Undo. */
const TRASH_UNDO_TOAST_MS = 8000;

/**
 * Runs one batch command over the ids in chunks and adds up the results. A failed chunk stops the
 * run; its ids and the ids not sent yet are reported as failed, so the toast stays accurate.
 */
async function runCatalogCommandInChunks(
  action: CatalogBatchCommandResult['action'],
  imageIds: string[],
  run: (ids: string[]) => Promise<CatalogBatchCommandResult>,
): Promise<CatalogBatchCommandResult> {
  const total: CatalogBatchCommandResult = {
    ok: true,
    action,
    matchedCount: 0,
    changedCount: 0,
    failed: [],
  };
  for (let start = 0; start < imageIds.length; start += CATALOG_COMMAND_CHUNK_SIZE) {
    try {
      const result = await run(imageIds.slice(start, start + CATALOG_COMMAND_CHUNK_SIZE));
      total.matchedCount += result.matchedCount;
      total.changedCount += result.changedCount;
      total.failed.push(...result.failed);
      if (result.restoredIds) (total.restoredIds ??= []).push(...result.restoredIds);
      if (result.rehomedCount) total.rehomedCount = (total.rehomedCount ?? 0) + result.rehomedCount;
      if (result.skipped?.length) total.skipped = [...(total.skipped ?? []), ...result.skipped];
    } catch (error) {
      if (total.changedCount === 0) throw error;
      const message = error instanceof Error ? error.message : String(error);
      total.failed.push(
        ...imageIds
          .slice(start)
          .map((id) => ({ id, reason: 'operation_failed' as const, message })),
      );
      break;
    }
  }
  return total;
}

export interface UseStudioCatalogControllerOptions {
  ranked?: RankedQuery;
  query?: string;
  favorites?: boolean;
  unorganized?: boolean;
  /** Only images that keep a 3D model. */
  models?: boolean;
  color?: CatalogColorName | null;
  collectionId?: string;
  sort?: CatalogSortOption;
  scope?: CatalogScope;
  trashWorkspaceId?: string | null;
  origin?: CatalogOriginFilter;
  historyEnabled?: boolean;
  historyRecipeId?: string | null;
  historySelectedId?: string | null;
  activeWorkspaceId: string;
  isTrashOpen: boolean;
  addToast: (
    message: string,
    type: 'success' | 'error' | 'info',
    duration?: number,
    action?: ToastMessage['action'],
  ) => void;
}

export interface UseStudioCatalogControllerResult {
  activeCatalog: UseCatalogResult;
  similarCatalog: UseCatalogResult;
  historyCatalog: UseCatalogResult;
  workspaceSummaries: CatalogWorkspaceSummary[];
  areWorkspaceSummariesLoaded: boolean;
  trashSummary: CatalogTrashSummaryFacet | null;
  catalogVisualGroupCount: number;
  queueResults: ReturnType<typeof buildStudioQueueResultPreviews>;
  queueResultPreviews: Array<{ id: string; src: string }>;
  refreshCatalogs: (scope?: CatalogRefreshScope) => Promise<void>;
  deleteCatalogImage: (imageId: string) => void;
  /** Resolves true when the archive call succeeded. */
  deleteCatalogImages: (imageIds: string[]) => Promise<boolean>;
  /** Only entries restored by this request can be archived again by Undo. */
  restoreCatalogImages: (imageIds: string[]) => Promise<string[] | null>;
  purgeCatalogImages: (imageIds: string[]) => Promise<boolean>;
  toggleCatalogFavorite: (imageId: string) => void;
  clearCatalogWorkspace: (workspaceId: string) => Promise<void>;
  emptyCatalogTrash: (workspaceId?: string | null) => Promise<boolean>;
  hydrateCatalogDetail: (imageId: string) => Promise<void>;
}

function belongsToWorkspace(workspaceId: string, entryWorkspaceId?: string | null) {
  return entryWorkspaceId === workspaceId || (!entryWorkspaceId && workspaceId === 'default');
}

function resolveCatalogMutationError(error: unknown, fallbackMessage: string) {
  return error instanceof Error ? error.message : fallbackMessage;
}

export function useStudioCatalogController({
  ranked,
  query = '',
  favorites = false,
  unorganized = false,
  models = false,
  color = null,
  collectionId,
  sort = 'desc',
  scope = 'workspace',
  trashWorkspaceId = null,
  origin = 'outputs',
  historyEnabled = false,
  historyRecipeId,
  historySelectedId,
  activeWorkspaceId,
  isTrashOpen,
  addToast,
}: UseStudioCatalogControllerOptions): UseStudioCatalogControllerResult {
  const isAllScope = scope === 'all';
  const isTrashScope = scope === 'trash';
  const filters = {
    favorite: favorites ? true : undefined,
    unorganized: isTrashScope || !unorganized ? undefined : true,
    hasModel: isTrashScope || !models ? undefined : true,
    color: isTrashScope || !color ? undefined : color,
    // Trash lists every origin, so its grid, counts and Empty trash cover the same images.
    origin: isTrashScope ? ('all' as const) : origin,
    workspaceId: isTrashScope
      ? trashWorkspaceId || undefined
      : isAllScope
        ? undefined
        : activeWorkspaceId,
    collectionId: isTrashScope || isAllScope ? undefined : collectionId,
    deleted: isTrashScope,
  };
  const similarCatalog = useCatalogPage({
    ...filters,
    enabled: !!ranked,
    ranked,
    // Literal words belong to the Library. Tags still constrain the candidate set.
    q: ranked ? parseCatalogSearch(query).tags.map(formatCatalogSearchTag).join(' ') : '',
    pageSize: RANKED_RESULT_LIMIT,
  });
  const activeCatalog = useCatalogPage({
    ...filters,
    scope: isTrashScope ? 'trash' : isAllScope ? 'all' : undefined,
    q: query,
    sort,
    pageSize: CATALOG_RENDER_BUDGET.activePageSize,
    preserveLoadedPages: true,
  });
  const hasLibraryFilters =
    Boolean(query) ||
    favorites ||
    unorganized ||
    models ||
    Boolean(color) ||
    sort !== 'desc' ||
    Boolean(collectionId) ||
    isAllScope ||
    isTrashScope ||
    origin !== 'outputs';
  const historyCatalogEnabled = historyEnabled || hasLibraryFilters;
  const historyCatalog = useCatalogPage({
    selectedId: historyEnabled ? historySelectedId : undefined,
    workspaceId: activeWorkspaceId,
    recipeId: historyEnabled ? historyRecipeId : undefined,
    deleted: false,
    enabled: historyCatalogEnabled,
    pageSize: historyEnabled
      ? CATALOG_RENDER_BUDGET.activePageSize
      : CATALOG_RENDER_BUDGET.queuePreviewLimit,
    preserveLoadedPages: historyEnabled,
  });
  const refreshHistory = historyCatalog.refresh;
  const workspaceSummaryCatalog = useCatalogWorkspaceSummaries();
  const [trashSummary, setTrashSummary] = useState<CatalogTrashSummaryFacet | null>(null);
  const refreshTrashSummary = useCallback(async () => {
    try {
      const facets = await getCatalogTrashFacets();
      setTrashSummary(facets.trash ?? { totalCount: 0, totalFileSizeBytes: 0, workspaces: [] });
    } catch {
      /* Preserve last known trash summary while offline or restarting. */
    }
  }, []);
  useEffect(() => {
    void refreshTrashSummary();
  }, [refreshTrashSummary]);

  const catalogVisualGroupCount = activeCatalog.view.byBatchId.size;
  const queueEntries = hasLibraryFilters ? historyCatalog.entries : activeCatalog.entries;
  const stableQueueHeadRef = useRef<CatalogImage[]>([]);
  const queueHead = useMemo(() => {
    const limit = CATALOG_RENDER_BUDGET.queuePreviewLimit;
    const prev = stableQueueHeadRef.current;
    const nextLen = Math.min(limit, queueEntries.length);
    let same = prev.length === nextLen;
    if (same) {
      for (let i = 0; i < nextLen; i += 1) {
        if (prev[i] !== queueEntries[i]) {
          same = false;
          break;
        }
      }
    }
    if (same) return prev;
    const next = queueEntries.slice(0, nextLen);
    stableQueueHeadRef.current = next;
    return next;
  }, [queueEntries]);
  const queueResults = useMemo(
    () =>
      buildStudioQueueResultPreviews(queueHead, {
        limit: CATALOG_RENDER_BUDGET.queuePreviewLimit,
        alreadySorted: true,
        toAssetUrl: toStudioAssetUrl,
      }),
    [queueHead],
  );
  const queueResultPreviews = useMemo(
    () => queueResults.slice(0, 3).map(({ id, src }) => ({ id, src })),
    [queueResults],
  );

  const refreshSimilar = ranked ? similarCatalog.refresh : undefined;
  const refreshActiveCatalog = useCallback(async () => {
    // A stale example must not fail an otherwise successful Library mutation.
    void refreshSimilar?.().catch(() => undefined);
    await activeCatalog.refresh();
  }, [activeCatalog.refresh, refreshSimilar]);
  const { refresh: refreshWorkspaceSummaries, forgetWorkspace } = workspaceSummaryCatalog;
  const mutationReconciliationRef = useRef<CatalogMutationReconciliationPolicy | null>(null);
  const refreshCatalogs = useCallback(
    async (scope: CatalogRefreshScope = { kind: 'all' }) => {
      const affectsActiveWorkspace =
        scope.kind !== 'workspace' || belongsToWorkspace(activeWorkspaceId, scope.workspaceId);
      if (historyCatalogEnabled && affectsActiveWorkspace)
        await refreshHistory().catch(() => undefined);
      const reconciliationPolicy = mutationReconciliationRef.current;
      const reconciliationGeneration = reconciliationPolicy?.getGeneration();
      if (scope.kind === 'active') {
        await refreshActiveCatalog();
        reconciliationPolicy?.acknowledge(scope, reconciliationGeneration);
        return;
      }

      if (scope.kind === 'workspace') {
        await Promise.all([
          ...(affectsActiveWorkspace ? [refreshActiveCatalog()] : []),
          refreshWorkspaceSummaries(),
          refreshTrashSummary(),
        ]);
        reconciliationPolicy?.acknowledge(scope, reconciliationGeneration);
        return;
      }

      if (scope.kind === 'trash') {
        await Promise.all([
          ...(isTrashOpen ? [refreshActiveCatalog()] : []),
          refreshTrashSummary(),
        ]);
        reconciliationPolicy?.acknowledge(scope, reconciliationGeneration);
        return;
      }

      await Promise.all([
        refreshActiveCatalog(),
        refreshWorkspaceSummaries(),
        refreshTrashSummary(),
      ]);
      reconciliationPolicy?.acknowledge(scope, reconciliationGeneration);
    },
    [
      refreshActiveCatalog,
      refreshWorkspaceSummaries,
      refreshTrashSummary,
      isTrashOpen,
      historyCatalogEnabled,
      refreshHistory,
      activeWorkspaceId,
    ],
  );

  const refreshCatalogsRef = useRef(refreshCatalogs);
  refreshCatalogsRef.current = refreshCatalogs;

  useEffect(() => {
    const policy = createCatalogMutationReconciliationPolicy({
      reconcile: (scope) => refreshCatalogsRef.current(scope),
    });
    mutationReconciliationRef.current = policy;
    return () => {
      policy.dispose();
      if (mutationReconciliationRef.current === policy) {
        mutationReconciliationRef.current = null;
      }
    };
  }, []);

  const runCatalogMutation = useCallback(
    async (
      operation: Promise<unknown>,
      fallbackMessage: string,
      // The Library selection bar already says what moved and offers Undo.
      { quietSuccess = false }: { quietSuccess?: boolean } = {},
    ) => {
      try {
        const result = await operation;
        const toast = describeCatalogOperationResult(result);
        if (toast && !(quietSuccess && toast.type === 'success'))
          addToast(toast.message, toast.type);
        mutationReconciliationRef.current?.request({ kind: 'all' });
        return toast?.type !== 'error';
      } catch (error) {
        addToast(resolveCatalogMutationError(error, fallbackMessage), 'error');
        return false;
      }
    },
    [addToast],
  );

  const pendingDeletes = useRef(new Set<string>());
  const deleteCatalogImage = useCallback(
    (imageId: string) => {
      if (pendingDeletes.current.has(imageId)) return;
      pendingDeletes.current.add(imageId);
      let notice: string | undefined;
      const timer = setTimeout(() => {
        notice = addToastToStore(t('library.trash.waiting'), 'info', 0);
      }, 350);
      void runCatalogMutation(
        deleteCatalogImageRequest(imageId),
        t('library.trash.error.moveImage'),
      ).then((moved) => {
        clearTimeout(timer);
        if (notice) removeToastFromStore(notice);
        pendingDeletes.current.delete(imageId);
        // A single image leaves the view at once, so say where it went and offer the way back.
        if (!moved) return;
        addToast(t('library.batch.archived', { count: '1' }), 'success', TRASH_UNDO_TOAST_MS, {
          label: t('library.batch.undo'),
          run: () =>
            // Undo always brings the image back, even when the Library holds the same bytes.
            restoreCatalogByFilter({ ids: [imageId], isDeleted: true, keepDuplicates: true }).then(
              () => {
                mutationReconciliationRef.current?.request({ kind: 'all' });
                addToast(t('library.batch.undone'), 'info');
              },
              () => addToast(t('library.batch.undoFailed'), 'error'),
            ),
        });
      });
    },
    [addToast, runCatalogMutation],
  );

  const deleteCatalogImages = useCallback(
    (imageIds: string[]) => {
      if (imageIds.length === 0) {
        return Promise.resolve(false);
      }

      return runCatalogMutation(
        imageIds.length > MAX_CATALOG_SELECT_IDS
          ? runCatalogCommandInChunks('archive', imageIds, (ids) =>
              archiveCatalogByFilter({ ids, isDeleted: false }),
            )
          : archiveCatalogByFilter({ ids: imageIds, isDeleted: false }),
        t('library.trash.error.moveSelected'),
        { quietSuccess: true },
      );
    },
    [runCatalogMutation],
  );

  const restoreCatalogImages = useCallback(
    async (imageIds: string[]) => {
      if (imageIds.length === 0) return [];
      let restoredIds: string[] = [];
      const succeeded = await runCatalogMutation(
        runCatalogCommandInChunks('restore', imageIds, (ids) =>
          restoreCatalogByFilter({ ids, isDeleted: true }),
        ).then((result) => {
          restoredIds = result.restoredIds ?? [];
          return result;
        }),
        t('library.trash.error.restore'),
        { quietSuccess: true },
      );
      return succeeded || restoredIds.length ? restoredIds : null;
    },
    [runCatalogMutation],
  );

  const purgeCatalogImages = useCallback(
    (imageIds: string[]) => {
      if (imageIds.length === 0) return Promise.resolve(false);
      return runCatalogMutation(
        runCatalogCommandInChunks('purge', imageIds, (ids) =>
          purgeCatalogByFilter({ ids, isDeleted: true }),
        ),
        t('library.trash.error.purge'),
      );
    },
    [runCatalogMutation],
  );

  const pendingFavoritesRef = useRef(new Set<string>());
  const toggleCatalogFavorite = useCallback(
    (imageId: string) => {
      if (pendingFavoritesRef.current.has(imageId)) return;
      const current =
        activeCatalog.view.byId.get(imageId) ??
        similarCatalog.view.byId.get(imageId) ??
        historyCatalog.view.byId.get(imageId);
      pendingFavoritesRef.current.add(imageId);
      void runCatalogMutation(
        updateCatalogImageRequest(imageId, {
          isFavorite: !(current?.isFavorite ?? false),
        }),
        'Unable to update favorite',
      ).finally(() => {
        pendingFavoritesRef.current.delete(imageId);
      });
    },
    [
      activeCatalog.view.byId,
      similarCatalog.view.byId,
      historyCatalog.view.byId,
      runCatalogMutation,
    ],
  );

  const clearCatalogWorkspace = useCallback(
    async (workspaceId: string) => {
      const succeeded = await runCatalogMutation(
        archiveCatalogByFilter({ workspaceId, isDeleted: false }),
        t('library.trash.error.moveWorkspace'),
      );
      if (!succeeded) throw new Error(t('library.trash.error.moveWorkspace'));
      forgetWorkspace(workspaceId);
    },
    [forgetWorkspace, runCatalogMutation],
  );

  const emptyCatalogTrash = useCallback(
    (workspaceId?: string | null) =>
      runCatalogMutation(
        purgeCatalogByFilter({ isDeleted: true, ...(workspaceId ? { workspaceId } : {}) }),
        t('library.trash.error.empty'),
      ),
    [runCatalogMutation],
  );

  return {
    activeCatalog,
    similarCatalog,
    historyCatalog,
    workspaceSummaries: workspaceSummaryCatalog.summaries,
    areWorkspaceSummariesLoaded: workspaceSummaryCatalog.isLoaded,
    trashSummary,
    catalogVisualGroupCount,
    queueResults,
    queueResultPreviews,
    refreshCatalogs,
    deleteCatalogImage,
    deleteCatalogImages,
    restoreCatalogImages,
    purgeCatalogImages,
    toggleCatalogFavorite,
    clearCatalogWorkspace,
    emptyCatalogTrash,
    hydrateCatalogDetail: activeCatalog.hydrateDetail,
  };
}
