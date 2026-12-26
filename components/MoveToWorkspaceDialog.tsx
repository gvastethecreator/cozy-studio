import { IconPlus as Plus } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  pickNextWorkspaceAccent,
  type CatalogMoveResult,
  type StudioWorkspace,
} from '../packages/shared/src';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TaskDialog, useTaskDialog } from '@/components/ui/task-dialog';
import { useToastUi } from '../contexts/GlobalContext';
import { useWorkspaceState } from '../contexts/WorkspaceContext';
import { useCatalogWorkspaceSummaries } from '../hooks/useCatalogWorkspaceSummaries';
import { formatNumber, useT } from '../lib/i18n';
import { undoCatalogMove } from '../lib/catalogMove';
import { moveCatalogImages, previewMoveUndo } from '../services/studio-api/catalog';
import {
  createWorkspace,
  listWorkspaces,
  mapStudioWorkspaceToUi,
} from '../services/studio-api/workspaces';
import { WorkspaceMark } from './workspaces/WorkspaceMark';

/** Not a workspace id: the row that makes one. */
const NEW = '+new';

/** Moves the selected images, file and catalog entry, to another workspace, or to a new one. */
export function MoveToWorkspaceDialog({
  imageIds,
  workspaceId,
  onClose,
  onMoved,
  onUndone,
}: {
  imageIds: string[];
  workspaceId: string;
  onClose: () => void;
  onUndone?: () => void;
  onMoved: (result: CatalogMoveResult, targetName: string) => void;
}) {
  const dialog = useTaskDialog(onClose);
  const { t } = useT();
  const { addToast } = useToastUi();
  const { adoptWorkspace } = useWorkspaceState();
  const { summaries, isLoaded: counted } = useCatalogWorkspaceSummaries();
  const [workspaces, setWorkspaces] = useState<StudioWorkspace[] | null>(null);
  const [target, setTarget] = useState('');
  const [newName, setNewName] = useState('');
  const [previous, setPrevious] = useState<Awaited<ReturnType<typeof previewMoveUndo>>>([]);
  const [moving, setMoving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const newNameRef = useRef<HTMLInputElement>(null);
  const others = (list: StudioWorkspace[]) =>
    workspaceId === '@all' ? list : list.filter(({ id }) => id !== workspaceId);
  useEffect(() => {
    let active = true;
    setLoadError(null);
    setPrevious([]);
    void previewMoveUndo(imageIds).then(
      (refs) => {
        if (active) setPrevious(refs);
      },
      () => {
        if (active) setPrevious([]);
      },
    );
    listWorkspaces().then(
      (list) => {
        if (!active) return;
        setWorkspaces(list);
        setTarget(others(list)[0]?.id ?? NEW);
      },
      (error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : '');
      },
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `others` depends on workspaceId only.
  }, [workspaceId, attempt, imageIds]);
  const creating = target === NEW;
  useEffect(() => {
    if (creating) newNameRef.current?.focus();
  }, [creating]);

  const move = async () => {
    if (moving || !workspaces || !target || (creating && !newName.trim())) return;
    setMoving(true);
    try {
      let destination = workspaces.find(({ id }) => id === target);
      if (!destination) {
        destination = await createWorkspace({
          name: newName.trim(),
          accent: pickNextWorkspaceAccent(workspaces.map(({ accent }) => accent)),
        });
        adoptWorkspace(mapStudioWorkspaceToUi(destination), { activate: false });
        // If the move fails now, the next try uses the workspace that this one made.
        setWorkspaces([...workspaces, destination]);
        setTarget(destination.id);
      }
      const { id, name } = destination;
      const result = await moveCatalogImages(id, imageIds);
      if (result.skipped.length || result.failed.length)
        addToast(
          t('library.move.partial', {
            workspace: name,
            moved: result.moved.length,
            skipped: result.skipped.length,
            failed: result.failed.length,
          }),
          result.failed.length ? 'error' : 'info',
        );
      // The Library's own message says a full move, with Undo.
      onMoved(result, name);
      dialog.close();
    } catch (error) {
      addToast(error instanceof Error ? error.message : t('library.move.failed'), 'error');
      setMoving(false);
    }
  };
  const undo = async () => {
    if (moving) return;
    setMoving(true);
    try {
      const restored = await undoCatalogMove(previous);
      if (restored.length) onUndone?.();
      dialog.close();
    } catch {
      addToast(t('library.batch.undoFailed'), 'error');
      setMoving(false);
    }
  };
  const source = workspaces?.find(
    (w) =>
      w.id === previous[0]?.fromWorkspaceId &&
      previous.every((ref) => ref.fromWorkspaceId === w.id),
  );
  const row = (id: string) => ({
    type: 'radio' as const,
    name: 'move-target',
    value: id,
    checked: target === id,
    disabled: moving,
    onChange: () => setTarget(id),
  });
  return createPortal(
    <TaskDialog
      dialog={dialog}
      title={t('library.move.heading', { count: imageIds.length })}
      hint={t('library.move.description', { count: imageIds.length })}
      busy={moving}
      initialFocus="input:checked"
      bodyClassName="px-3"
      onSubmit={() => void move()}
      action={{
        label: t('library.move.submit'),
        disabled: !workspaces || !target || (creating && !newName.trim()),
        status: moving ? 'pending' : undefined,
        pendingLabel: t('library.move.moving'),
      }}
    >
      {loadError !== null ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2">
          <p
            role="alert"
            className="min-w-0 [overflow-wrap:anywhere] text-[color:var(--wb-warning)]"
          >
            {t('library.move.loadFailed')} {loadError}
          </p>
          <Button
            variant="secondary"
            type="button"
            size="sm"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {t('library.retry')}
          </Button>
        </div>
      ) : !workspaces ? (
        <p role="status" className="px-2 text-[color:var(--wb-muted)]">
          {t('library.move.loading')}
        </p>
      ) : (
        <fieldset className="grid min-w-0 gap-0.5">
          <legend className="sr-only">{t('library.move.target')}</legend>
          {others(workspaces).map(({ id, name, accent, emoji }) => (
            <label key={id} className="task-option">
              <input {...row(id)} className="sr-only" />
              <WorkspaceMark accent={accent} emoji={emoji} keepEmpty />
              <span className="min-w-0 flex-1 wrap-anywhere">{name}</span>
              {counted ? (
                <span className="task-option-count">
                  {formatNumber(
                    summaries.find((summary) => summary.workspaceId === id)?.imageCount ?? 0,
                  )}
                </span>
              ) : null}
            </label>
          ))}
          <label className="task-option">
            <input {...row(NEW)} className="sr-only" />
            <span className="grid size-6 shrink-0 place-items-center">
              <Plus aria-hidden="true" className="size-4" />
            </span>
            {creating ? (
              <>
                <span id="move-new-name" className="sr-only">
                  {t('workspaces.nameLabel')}
                </span>
                <Input
                  aria-labelledby="move-new-name"
                  ref={newNameRef}
                  placeholder={t('workspaces.nameLabel')}
                  className="min-w-0 flex-1"
                  maxLength={80}
                  value={newName}
                  disabled={moving}
                  onChange={(event) => setNewName(event.target.value)}
                />
              </>
            ) : (
              <span className="min-w-0 flex-1">{t('library.move.new')}</span>
            )}
          </label>
        </fieldset>
      )}
      {workspaces && previous.length > 0 && (
        <Button
          type="button"
          variant="secondary"
          className="max-w-full h-auto min-h-8 whitespace-normal wrap-anywhere"
          disabled={moving}
          onClick={() => void undo()}
        >
          {source
            ? t('library.move.undoTo', { count: previous.length, workspace: source.name })
            : t('library.move.undoPrevious', { count: previous.length })}
        </Button>
      )}
    </TaskDialog>,
    document.fullscreenElement ?? document.body,
  );
}
