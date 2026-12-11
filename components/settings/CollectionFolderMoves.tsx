import { Button } from '@/components/ui/button';
import { useEffect, useState } from 'react';
import { useT } from '../../lib/i18n';
import {
  applyCollectionFolders,
  previewCollectionFolders,
  undoFileMoves,
  type CollectionFolderPreview,
} from '../../services/studio-api/catalog';

type MoveState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'preview'; preview: CollectionFolderPreview }
  | { kind: 'busy' }
  | { kind: 'done'; message: string; operationId?: string | null }
  | { kind: 'error'; message: string };

/**
 * "Move images" for one workspace with collection folders on (ADR 0018): a preview first, then the
 * move after the user confirms, with Undo. `openSignal` opens the preview, as when the switch turns on.
 */
export function CollectionFolderMoves({
  workspaceId,
  openSignal,
}: {
  workspaceId: string;
  openSignal: number;
}) {
  const { t } = useT();
  const [state, setState] = useState<MoveState>({ kind: 'idle' });
  const fail = (error: unknown) =>
    setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) });

  const loadPreview = () => {
    setState({ kind: 'loading' });
    previewCollectionFolders(workspaceId).then(
      (preview) => setState({ kind: 'preview', preview }),
      fail,
    );
  };
  useEffect(() => {
    if (!openSignal) return;
    let cancelled = false;
    setState({ kind: 'loading' });
    previewCollectionFolders(workspaceId).then(
      (preview) => !cancelled && setState({ kind: 'preview', preview }),
      (error: unknown) =>
        !cancelled &&
        setState({
          kind: 'error',
          message: error instanceof Error ? error.message : String(error),
        }),
    );
    return () => {
      cancelled = true;
    };
  }, [openSignal, workspaceId]);

  const move = () => {
    setState({ kind: 'busy' });
    applyCollectionFolders(workspaceId).then(
      (result) =>
        setState({
          kind: 'done',
          operationId: result.operationId,
          message: [
            t('settings.workspaces.collectionMovesDone', { count: String(result.movedCount) }),
            result.failed.length
              ? t('settings.workspaces.collectionMovesFailed', {
                  count: String(result.failed.length),
                })
              : '',
          ]
            .join(' ')
            .trim(),
        }),
      fail,
    );
  };
  const undo = (operationId: string) => {
    setState({ kind: 'busy' });
    undoFileMoves(operationId).then(
      (result) =>
        setState({
          kind: 'done',
          message: t('settings.output.undoWorkspaceFoldersDone', {
            moved: result.movedCount,
            skipped: result.skipped.length,
          }),
        }),
      fail,
    );
  };

  if (state.kind === 'idle')
    return (
      <Button
        variant="secondary"
        type="button"
        data-tooltip={t('settings.workspaces.collectionMovesHint')}
        onClick={loadPreview}
      >
        {t('settings.workspaces.collectionMovesAction')}
      </Button>
    );

  const close = (
    <Button variant="secondary" type="button" onClick={() => setState({ kind: 'idle' })}>
      {t(state.kind === 'preview' ? 'settings.workspaces.cancel' : 'settings.chrome.close')}
    </Button>
  );
  const note = 'text-[length:var(--wbp-label)] text-[color:var(--wb-muted)]';
  return (
    <div
      className="flex w-full flex-wrap items-center gap-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[color:var(--wb-well)] px-(--space-3) py-(--space-2)"
      data-collection-folder-moves={workspaceId}
    >
      {state.kind === 'loading' || state.kind === 'busy' ? (
        <span role="status" className={note}>
          {t('settings.workspaces.collectionMovesBusy')}
        </span>
      ) : null}
      {state.kind === 'error' ? (
        <>
          <span role="alert" className={note}>
            {state.message}
          </span>
          {close}
        </>
      ) : null}
      {state.kind === 'done' ? (
        <>
          <span role="status" className={note}>
            {state.message}
          </span>
          {state.operationId ? (
            <Button
              variant="secondary"
              type="button"
              data-tooltip={t('settings.output.undoWorkspaceFoldersHint')}
              onClick={() => undo(state.operationId!)}
            >
              {t('settings.output.undoWorkspaceFoldersAction')}
            </Button>
          ) : null}
          {close}
        </>
      ) : null}
      {state.kind === 'preview' ? (
        <>
          <div className="flex min-w-0 flex-1 flex-col gap-(--space-1)">
            <span className="text-[length:var(--wbp-label)] font-medium text-[color:var(--wb-ink)]">
              {state.preview.moveCount
                ? t('settings.workspaces.collectionMovesCount', {
                    count: String(state.preview.moveCount),
                  })
                : t('settings.workspaces.collectionMovesNone')}
            </span>
            {state.preview.collections.length ? (
              <span className="viewer-chips">
                {state.preview.collections.map((item) => (
                  <span key={item.name ?? ''} className="viewer-chip">
                    {item.name ?? t('settings.workspaces.collectionMovesRoot')} · {item.count}
                  </span>
                ))}
              </span>
            ) : null}
            {state.preview.outsideCount ? (
              <span
                className={note}
                data-tooltip={t('settings.workspaces.collectionMovesOutsideHint')}
              >
                {t('settings.workspaces.collectionMovesOutside', {
                  count: String(state.preview.outsideCount),
                })}
              </span>
            ) : null}
          </div>
          {state.preview.moveCount ? (
            <Button variant="default" type="button" onClick={move}>
              {t('settings.workspaces.collectionMovesConfirm', {
                count: String(state.preview.moveCount),
              })}
            </Button>
          ) : null}
          {close}
        </>
      ) : null}
    </div>
  );
}
