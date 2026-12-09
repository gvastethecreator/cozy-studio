import { useCatalogWorkspaceSummaries } from './useCatalogWorkspaceSummaries';
import { useCatalogPage, type UseCatalogResult } from './useCatalogPage';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type {
  CatalogImage,
  CatalogOriginFilter,
  CatalogScope,
  CatalogSortOption,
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
  purgeCatalogByFilter,
  restoreCatalogByFilter,
  updateCatalogImage as updateCatalogImageRequest,
} from '../services/studio-api/catalog';
import { toStudioAssetUrl } from '../services/studio-api/assetUrls';

export interface UseStudioCatalogControllerOptions {
  query?: string;
  favorites?: boolean;
  unorganized?: boolean;
  collectionId?: string;
  sort?: CatalogSortOption;
  scope?: CatalogScope;
  origin?: CatalogOriginFilter;
  historyEnabled?: boolean;
  historyRecipeId?: string | null;
  historySelectedId?: string | null;
  activeWorkspaceId: string;
  isTrashOpen: boolean;
  addToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

export interface UseStudioCatalogControllerResult {
  activeCatalog: UseCatalogResult;
  historyCatalog: UseCatalogResult;
  workspaceSummaries: CatalogWorkspaceSummary[];
  trashCatalog: UseCatalogResult;
  catalogVisualGroupCount: number;
  queueResults: ReturnType<typeof buildStudioQueueResultPreviews>;
  queueResultPreviews: Array<{ id: string; src: string }>;
  catalogTrashGroups: ReturnType<typeof buildArchivedImageGroupsFromCatalog>;
  refreshCatalogs: (scope?: CatalogRefreshScope) => Promise<void>;
  deleteCatalogImage: (imageId: string) => void;
  /** Resolves true when the archive call succeeded. */
  deleteCatalogImages: (imageIds: string[]) => Promise<boolean>;
  toggleCatalogFavorite: (imageId: string) => void;
  clearCatalogWorkspace: (workspaceId: string) => Promise<void>;
  restoreCatalogBatch: (batchId: string) => void;
  restoreAllCatalogTrash: () => void;
  emptyCatalogTrash: () => void;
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
  origin = 'outputs',
  historyEnabled = false,
  historyRecipeId,
  historySelectedId,
  activeWorkspaceId,
  isTrashOpen,
  addToast,
}: UseStudioCatalogControllerOptions): UseStudioCatalogControllerResult {
  const isAllScope = scope === 'all';
  const activeCatalog = useCatalogPage({
    q: query,
    favorite: favorites ? true : undefined,
    unorganized: unorganized ? true : undefined,
    sort,
    scope: isAllScope ? 'all' : undefined,
    origin,
    workspaceId: isAllScope ? undefined : activeWorkspaceId,
    collectionId: isAllScope ? undefined : collectionId,
    deleted: false,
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
  const trashCatalog = useCatalogPage({
    deleted: true,
    enabled: isTrashOpen,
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
  const refreshTrashCatalog = trashCatalog.refresh;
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
        ]);
        reconciliationPolicy?.acknowledge(scope, reconciliationGeneration);
        return;
      }

      if (scope.kind === 'trash') {
        if (isTrashOpen) await refreshTrashCatalog();
        reconciliationPolicy?.acknowledge(scope, reconciliationGeneration);
        return;
      }

      await Promise.all([
        refreshActiveCatalog(),
        refreshWorkspaceSummaries(),
        ...(isTrashOpen ? [refreshTrashCatalog()] : []),
      ]);
      reconciliationPolicy?.acknowledge(scope, reconciliationGeneration);
    },
    [
      refreshActiveCatalog,
      refreshWorkspaceSummaries,
      refreshTrashCatalog,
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
      );
    },
    [runCatalogMutation],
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

  const emptyCatalogTrash = useCallback(() => {
    if (trashCatalog.entries.length === 0) {
      return;
    }

    void runCatalogMutation(
      purgeCatalogByFilter({ isDeleted: true }),
      'Unable to empty catalog trash',
    );
  }, [runCatalogMutation, trashCatalog.entries]);

  return {
    activeCatalog,
    historyCatalog,
    workspaceSummaries: workspaceSummaryCatalog.summaries,
    trashCatalog,
    catalogVisualGroupCount,
    queueResults,
    queueResultPreviews,
    catalogTrashGroups,
    refreshCatalogs,
    deleteCatalogImage,
    deleteCatalogImages,
    toggleCatalogFavorite,
    clearCatalogWorkspace,
    restoreCatalogBatch,
    restoreAllCatalogTrash,
    emptyCatalogTrash,
    hydrateCatalogDetail: activeCatalog.hydrateDetail,
  };
}
