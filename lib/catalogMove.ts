import { addToastToStore } from '../contexts/toastStore';
import type { CatalogMoveReference, CatalogMoveResult } from '../packages/shared/src';
import { undoWorkspaceMoves } from '../services/studio-api/catalog';
import { t } from './i18n';

export async function undoCatalogMove(moved: CatalogMoveReference[]) {
  const result = await undoWorkspaceMoves(moved);
  const count = result.restored.length;
  const filed = result.skipped.filter((item) => item.reason === 'new_collections').length;
  const missing = new Set(result.missingCollections).size;
  const renamed = new Set(result.renamedCollections.map((item) => item.to)).size;
  const other = result.skipped.length - filed;
  const message = [
    t('library.move.restored', { count }),
    renamed && t('library.move.renamed', { count: renamed }),
    missing && t('library.move.missing', { count: missing }),
    filed && t('library.move.filed', { count: filed }),
    other && t('library.move.skipped', { count: other }),
  ]
    .filter(Boolean)
    .join(' ');
  addToastToStore(message, other ? 'error' : 'info', 8000);
  return result.restored;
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
        await undoCatalogMove(result.moved).catch(() =>
          addToastToStore(t('library.batch.undoFailed'), 'error'),
        );
      },
    },
  );
}
