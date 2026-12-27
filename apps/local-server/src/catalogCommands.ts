import { catalogBatch } from './catalogBatch';
import {
  errorServerText,
  MAX_CATALOG_SELECT_IDS,
  ALREADY_IN_LIBRARY,
  type CatalogBatchChangedEventPayload,
  type CatalogBatchCommandResult,
  type CatalogCommandFilter,
  type CatalogImage,
  type CatalogMoveInput,
  type CatalogMoveResult,
} from '../../../packages/shared/src';

import { fileMoveFailure } from './catalogFileMoves';

type CatalogUpdatePatch = {
  isFavorite?: boolean;
  workspaceId?: string | null;
};

export type CatalogCommandResult =
  | { ok: true; image: CatalogImage }
  | { ok: false; reason: 'not_found' }
  | { ok: false; reason: typeof ALREADY_IN_LIBRARY; duplicateOf: string };

export interface CreateCatalogCommandsDependencies {
  listCatalogImageIds: (filters: CatalogCommandFilter) => string[];
  getCatalogImage: (id: string) => CatalogImage | null;
  updateCatalogImage: (
    id: string,
    patch: CatalogUpdatePatch,
    operationId?: string,
  ) => CatalogImage | null;
  softDeleteCatalogImage: (id: string) => CatalogImage | null;
  restoreCatalogImage: (id: string) => CatalogImage | null;
  purgeCatalogImage: (
    id: string,
    batch: { thumbnailUses?: Map<string, number> },
  ) => CatalogImage | null | Promise<CatalogImage | null>;
  publishEvent: (type: string, payload: unknown) => void;
  /** The live entry of the restore workspace that already holds an archived image's bytes. */
  findRestoreDuplicate?: (id: string) => string | null;
}

function resultFor(
  image: CatalogImage | null,
  publishEvent: CreateCatalogCommandsDependencies['publishEvent'],
): CatalogCommandResult {
  if (!image) return { ok: false, reason: 'not_found' };
  publishEvent('catalog.updated', image);
  return { ok: true, image };
}

function hasScopeFilter(filters: CatalogCommandFilter) {
  return Boolean(
    (filters.ids && filters.ids.length > 0) ||
    typeof filters.workspaceId === 'string' ||
    typeof filters.batchId === 'string',
  );
}

function resolveBatchEventScope(
  filters: CatalogCommandFilter,
): CatalogBatchChangedEventPayload['scope'] {
  if (typeof filters.workspaceId === 'string') {
    return { kind: 'workspace', workspaceId: filters.workspaceId };
  }
  if (typeof filters.batchId === 'string') {
    return { kind: 'batch', batchId: filters.batchId };
  }
  if (filters.ids && filters.ids.length > 0) return { kind: 'selection' };
  return { kind: 'all' };
}

export function createCatalogCommands({
  listCatalogImageIds,
  getCatalogImage,
  updateCatalogImage,
  softDeleteCatalogImage,
  restoreCatalogImage,
  purgeCatalogImage,
  publishEvent,
  findRestoreDuplicate = () => null,
}: CreateCatalogCommandsDependencies) {
  async function runBatchCommand({
    action,
    filters,
    run,
    isSkipped = () => false,
  }: {
    action: CatalogBatchCommandResult['action'];
    filters: CatalogCommandFilter;
    run: (id: string) => CatalogImage | null | Promise<CatalogImage | null>;
    /** True for an id `run` left unchanged on purpose: it is neither changed nor failed. */
    isSkipped?: (id: string) => boolean;
  }): Promise<CatalogBatchCommandResult> {
    const ids = listCatalogImageIds(filters);
    const failed: CatalogBatchCommandResult['failed'] = [];
    let changedCount = 0;
    const relocatedIds: string[] = [];

    for await (const id of catalogBatch(action, ids)) {
      try {
        const image = await run(id);
        if (!image) {
          // Adding the same reference can restore a Trash entry between slices.
          if (action === 'purge' && getCatalogImage(id)?.isDeleted === false) continue;
          failed.push({ id, reason: 'not_found' });
          continue;
        }
        if (!isSkipped(id)) {
          changedCount += 1;
          if (changedCount <= MAX_CATALOG_SELECT_IDS || (action === 'restore' && filters.ids))
            relocatedIds.push(id);
        }
      } catch (error) {
        failed.push({
          id,
          reason: 'operation_failed',
          messageText: errorServerText(error),
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }

    if (changedCount > 0) {
      publishEvent('catalog.batch_changed', {
        action,
        changedCount,
        scope: resolveBatchEventScope(filters),
        ...(changedCount <= MAX_CATALOG_SELECT_IDS && { relocatedIds }),
      } satisfies CatalogBatchChangedEventPayload);
    }

    return {
      ok: true,
      action,
      matchedCount: ids.length,
      changedCount,
      ...(action === 'restore' && filters.ids && { restoredIds: relocatedIds }),
      failed,
    };
  }

  return {
    update(id: string, patch: CatalogUpdatePatch) {
      return resultFor(updateCatalogImage(id, patch), publishEvent);
    },
    softDelete(id: string) {
      return resultFor(softDeleteCatalogImage(id), publishEvent);
    },
    restore(id: string): CatalogCommandResult {
      const duplicateOf = getCatalogImage(id)?.isDeleted ? findRestoreDuplicate(id) : null;
      if (duplicateOf) return { ok: false, reason: ALREADY_IN_LIBRARY, duplicateOf };
      return resultFor(restoreCatalogImage(id), publishEvent);
    },
    /**
     * Moves each image on its own through updateCatalogImage, so one failure stops only that image.
     * The caller checks that the workspace exists.
     */
    async moveImages({ workspaceId, imageIds }: CatalogMoveInput): Promise<CatalogMoveResult> {
      const operationId = crypto.randomUUID();
      const known = new Set(listCatalogImageIds({ ids: imageIds }));
      const live = new Set(listCatalogImageIds({ ids: imageIds, isDeleted: false }));
      const there = new Set(listCatalogImageIds({ ids: imageIds, workspaceId }));
      const result: CatalogMoveResult = {
        workspaceId,
        moved: [],
        skipped: [],
        failed: [],
        retryImageIds: [],
      };
      for await (const id of catalogBatch('move', imageIds)) {
        const reason = !known.has(id)
          ? 'not_found'
          : !live.has(id)
            ? 'archived'
            : there.has(id)
              ? 'already_in_workspace'
              : null;
        if (reason) {
          result.skipped.push({ id, reason });
          continue;
        }
        try {
          const fromWorkspaceId = getCatalogImage(id)?.workspaceId || 'default';
          const image = updateCatalogImage(id, { workspaceId }, operationId);
          if (image)
            result.moved.push({ id, operationId, filePath: image.filePath, fromWorkspaceId });
          else result.skipped.push({ id, reason: 'not_found' });
        } catch (error) {
          result.failed.push({ id, error: fileMoveFailure(error) });
        }
      }
      result.retryImageIds = result.failed.map(({ id }) => id);
      if (result.moved.length)
        publishEvent('catalog.batch_changed', {
          action: 'move',
          changedCount: result.moved.length,
          relocatedIds: result.moved.map(({ id }) => id),
          scope: { kind: 'selection' },
        } satisfies CatalogBatchChangedEventPayload);
      return result;
    },
    async archiveByFilter(filters: CatalogCommandFilter): Promise<CatalogBatchCommandResult> {
      if (!hasScopeFilter(filters)) {
        return {
          ok: true,
          action: 'archive',
          matchedCount: 0,
          changedCount: 0,
          failed: [],
        } satisfies CatalogBatchCommandResult;
      }
      return runBatchCommand({
        action: 'archive',
        filters: { ...filters, isDeleted: filters.isDeleted ?? false },
        run: softDeleteCatalogImage,
      });
    },
    /**
     * An archived image whose bytes are already a live entry of its workspace stays in the Trash
     * and is reported in `skipped`. `keepDuplicates` restores it anyway (Undo of an archive).
     */
    async restoreByFilter(
      filters: CatalogCommandFilter,
      { keepDuplicates = false }: { keepDuplicates?: boolean } = {},
    ): Promise<CatalogBatchCommandResult> {
      let rehomedCount = 0;
      const skipped: NonNullable<CatalogBatchCommandResult['skipped']> = [];
      const skippedIds = new Set<string>();
      const result = await runBatchCommand({
        action: 'restore',
        filters: { ...filters, isDeleted: filters.isDeleted ?? true },
        run: (id) => {
          const image = getCatalogImage(id);
          const duplicateOf = image?.isDeleted && !keepDuplicates ? findRestoreDuplicate(id) : null;
          if (duplicateOf) {
            skipped.push({ id, reason: ALREADY_IN_LIBRARY, duplicateOf });
            skippedIds.add(id);
            return image;
          }
          const before = image?.workspaceId || 'default';
          const restored = restoreCatalogImage(id);
          if (restored && (restored.workspaceId || 'default') !== before) rehomedCount += 1;
          return restored;
        },
        isSkipped: (id) => skippedIds.has(id),
      });
      return {
        ...result,
        ...(rehomedCount > 0 && { rehomedCount }),
        ...(skipped.length > 0 && { skipped }),
      };
    },
    async purgeByFilter(filters: CatalogCommandFilter) {
      const batch = {};
      return runBatchCommand({
        action: 'purge',
        filters: { ...filters, isDeleted: true },
        run: (id) => purgeCatalogImage(id, batch),
      });
    },
  };
}
