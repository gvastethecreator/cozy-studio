import { useCatalogWorkspaceSummaries } from './useCatalogWorkspaceSummaries';
import { useCatalogPage, type UseCatalogResult } from './useCatalogPage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CatalogBatchCommandResult,
  CatalogImage,
  CatalogOriginFilter,
  CatalogScope,
  CatalogSortOption,
  CatalogTrashSummaryFacet,
  CatalogWorkspaceSummary,
} from '../packages/shared/src';
import { buildArchivedImageGroupsFromCatalog } from '../lib/studioCatalogTrashView';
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
      if (result.rehomedCount) total.rehomedCount = (total.rehomedCount ?? 0) + result.rehomedCount;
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
  query?: string;
  favorites?: boolean;
  unorganized?: boolean;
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
  historyCatalog: UseCatalogResult;
  workspaceSummaries: CatalogWorkspaceSummary[];
  areWorkspaceSummariesLoaded: boolean;
  trashCatalog: UseCatalogResult;
  trashSummary: CatalogTrashSummaryFacet | null;
  catalogVisualGroupCount: number;
  queueResults: ReturnType<typeof buildStudioQueueResultPreviews>;
  queueResultPreviews: Array<{ id: string; src: string }>;
  catalogTrashGroups: ReturnType<typeof buildArchivedImageGroupsFromCatalog>;
  refreshCatalogs: (scope?: CatalogRefreshScope) => Promise<void>;
  deleteCatalogImage: (imageId: string) => void;
  /** Resolves true when the archive call succeeded. */
  deleteCatalogImages: (imageIds: string[]) => Promise<boolean>;
  /** Resolves to the number of images restored, or null when the request failed. */
  restoreCatalogImages: (imageIds: string[]) => Promise<number | null>;
  purgeCatalogImages: (imageIds: string[]) => Promise<boolean>;
  toggleCatalogFavorite: (imageId: string) => void;
  clearCatalogWorkspace: (workspaceId: string) => Promise<void>;
  restoreCatalogBatch: (batchId: string) => void;
  restoreAllCatalogTrash: () => void;
  emptyCatalogTrash: (workspaceId?: string | null) => void;
  hydrateCatalogDetail: (imageId: string) => Promise<void>;
}

function belongsToWorkspace(workspaceId: string, entryWorkspaceId?: string | null) {
  return entryWorkspaceId === workspaceId || (!entryWorkspaceId && workspaceId === 'default');
}

function resolveCatalogMutationError(error: unknown, fallbackMessage: string) {
  return error instanceof Error ? error.message : fallbackMessage;
}

export function useStudioCatalogController({
  query = '',
  favorites = false,
  unorganized = false,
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
  const activeCatalog = useCatalogPage({
    q: query,
    favorite: favorites ? true : undefined,
    unorganized: isTrashScope || !unorganized ? undefined : true,
    sort,
    scope: isTrashScope ? 'trash' : isAllScope ? 'all' : undefined,
    // Trash lists every origin, so its grid, counts and Empty trash cover the same images.
    origin: isTrashScope ? 'all' : origin,
    workspaceId: isTrashScope
      ? trashWorkspaceId || undefined
      : isAllScope
        ? undefined
        : activeWorkspaceId,
    collectionId: isTrashScope || isAllScope ? undefined : collectionId,
    deleted: isTrashScope,
    pageSize: CATALOG_RENDER_BUDGET.activePageSize,
    preserveLoadedPages: true,
  });
  const hasLibraryFilters =
    Boolean(query) ||
    favorites ||
    unorganized ||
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
  const trashCatalog = useCatalogPage({
    deleted: true,
    enabled: false,
    pageSize: CATALOG_RENDER_BUDGET.trashPageSize,
  });

  const catalogVisualGroupCount = activeCatalog.view.byBatchId.size;
  const queueEntries = hasLibraryFilters ? historyCatalog.entries : activeCatalog.entries;
  const queueResults = useMemo(
    () =>
      buildStudioQueueResultPreviews(queueEntries, {
        limit: CATALOG_RENDER_BUDGET.queuePreviewLimit,
        toAssetUrl: toStudioAssetUrl,
      }),
    [queueEntries],
  );
  const queueResultPreviews = useMemo(
    () => queueResults.slice(0, 3).map(({ id, src }) => ({ id, src })),
    [queueResults],
  );
  const catalogTrashGroups = useMemo(
    () => buildArchivedImageGroupsFromCatalog(trashCatalog.view),
    [trashCatalog.view],
  );

  const refreshActiveCatalog = activeCatalog.refresh;
  const refreshWorkspaceSummaries = workspaceSummaryCatalog.refresh;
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

  useEffect(() => {
    const policy = createCatalogMutationReconciliationPolicy({
      reconcile: refreshCatalogs,
    });
    mutationReconciliationRef.current = policy;
    return () => {
      policy.dispose();
      if (mutationReconciliationRef.current === policy) {
        mutationReconciliationRef.current = null;
      }
    };
  }, [refreshCatalogs]);

  const runCatalogMutation = useCallback(
    async (operation: Promise<unknown>, fallbackMessage: string) => {
      try {
        const result = await operation;
        const toast = describeCatalogOperationResult(result);
        if (toast) addToast(toast.message, toast.type);
        mutationReconciliationRef.current?.request({ kind: 'all' });
        return toast?.type !== 'error';
      } catch (error) {
        addToast(resolveCatalogMutationError(error, fallbackMessage), 'error');
        return false;
      }
    },
    [addToast],
  );

  const deleteCatalogImage = useCallback(
    (imageId: string) => {
      void runCatalogMutation(
        deleteCatalogImageRequest(imageId),
        `Unable to archive image ${imageId}`,
      ).then((moved) => {
        // A single image leaves the view at once, so say where it went and offer the way back.
        if (!moved) return;
        addToast(t('library.batch.archived', { count: '1' }), 'success', TRASH_UNDO_TOAST_MS, {
          label: t('library.batch.undo'),
          run: () =>
            restoreCatalogByFilter({ ids: [imageId], isDeleted: true }).then(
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
        archiveCatalogByFilter({ ids: imageIds, isDeleted: false }),
        'Unable to archive selected images',
      );
    },
    [runCatalogMutation],
  );

  const restoreCatalogImages = useCallback(
    async (imageIds: string[]) => {
      if (imageIds.length === 0) return 0;
      let changedCount = 0;
      const succeeded = await runCatalogMutation(
        runCatalogCommandInChunks('restore', imageIds, (ids) =>
          restoreCatalogByFilter({ ids, isDeleted: true }),
        ).then((result) => {
          changedCount = result.changedCount;
          return result;
        }),
        'Unable to restore selected images',
      );
      return succeeded ? changedCount : null;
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
        'Unable to permanently delete selected images',
      );
    },
    [runCatalogMutation],
  );

  const toggleCatalogFavorite = useCallback(
    (imageId: string) => {
      const current = historyCatalog.view.byId.get(imageId) ?? activeCatalog.view.byId.get(imageId);

      void runCatalogMutation(
        updateCatalogImageRequest(imageId, {
          isFavorite: !(current?.isFavorite ?? false),
        }),
        'Unable to update favorite',
      );
    },
    [activeCatalog.view.byId, historyCatalog.view.byId, runCatalogMutation],
  );

  const clearCatalogWorkspace = useCallback(
    async (workspaceId: string) => {
      const succeeded = await runCatalogMutation(
        archiveCatalogByFilter({ workspaceId, isDeleted: false }),
        'Unable to archive workspace images',
      );
      if (!succeeded) throw new Error('Unable to archive workspace images');
    },
    [runCatalogMutation],
  );

  const restoreCatalogBatch = useCallback(
    (batchId: string) => {
      const entries = trashCatalog.view.byBatchId.get(batchId) ?? [];

      if (entries.length === 0) {
        return;
      }

      void runCatalogMutation(
        restoreCatalogByFilter({ batchId, isDeleted: true }),
        'Unable to restore catalog batch',
      );
    },
    [runCatalogMutation, trashCatalog.view.byBatchId],
  );

  const restoreAllCatalogTrash = useCallback(() => {
    if (trashCatalog.entries.length === 0) {
      return;
    }

    void runCatalogMutation(
      restoreCatalogByFilter({ isDeleted: true }),
      'Unable to restore catalog trash',
    );
  }, [runCatalogMutation, trashCatalog.entries]);

  const emptyCatalogTrash = useCallback(
    (workspaceId?: string | null) => {
      void runCatalogMutation(
        purgeCatalogByFilter({ isDeleted: true, ...(workspaceId ? { workspaceId } : {}) }),
        'Unable to empty catalog trash',
      );
    },
    [runCatalogMutation],
  );

  return {
    activeCatalog,
    historyCatalog,
    workspaceSummaries: workspaceSummaryCatalog.summaries,
    areWorkspaceSummariesLoaded: workspaceSummaryCatalog.isLoaded,
    trashCatalog,
    trashSummary,
    catalogVisualGroupCount,
    queueResults,
    queueResultPreviews,
    catalogTrashGroups,
    refreshCatalogs,
    deleteCatalogImage,
    deleteCatalogImages,
    restoreCatalogImages,
    purgeCatalogImages,
    toggleCatalogFavorite,
    clearCatalogWorkspace,
    restoreCatalogBatch,
    restoreAllCatalogTrash,
    emptyCatalogTrash,
    hydrateCatalogDetail: activeCatalog.hydrateDetail,
  };
}
