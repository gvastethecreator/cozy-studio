import { addToastToStore } from '../contexts/toastStore';
import type { CatalogMoveResult } from '../packages/shared/src';
import { moveCatalogImages } from '../services/studio-api/catalog';
import { t } from './i18n';

/**
 * Sends moved images back to the workspace that each one came from, as the server reported it.
 * False when some could not go back.
 */
export async function undoCatalogMove(result: CatalogMoveResult) {
  const idsBySource = new Map<string, string[]>();
  for (const { id, fromWorkspaceId } of result.moved)
    idsBySource.set(fromWorkspaceId, [...(idsBySource.get(fromWorkspaceId) ?? []), id]);
  const results = await Promise.all(
    [...idsBySource].map(([sourceId, ids]) => moveCatalogImages(sourceId, ids)),
  );
  return results.every((undo) => undo.failed.length === 0);
}

/** Says where the images went, with an Undo, for a move that no selection bar reports. */
export function showMoveUndoToast(result: CatalogMoveResult, workspace: string) {
  if (!result.moved.length) return;
  addToastToStore(
    t('library.move.done', { count: result.moved.length, workspace }),
    'success',
    8000,
    {
      label: t('library.batch.undo'),
      run: async () => {
        const undone = await undoCatalogMove(result).catch(() => false);
        addToastToStore(
          t(undone ? 'library.batch.undone' : 'library.batch.undoFailed'),
          undone ? 'info' : 'error',
        );
      },
    },
  );
}
