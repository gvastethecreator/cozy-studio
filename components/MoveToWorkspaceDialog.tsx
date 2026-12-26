import { IconPlus as Plus, IconArrowBackUp } from '@tabler/icons-react';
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
  const [loaded, setLoaded] = useState<{
    workspaces: StudioWorkspace[];
    imageIds: string[];
  } | null>(null);
  const workspaces = loaded?.workspaces;
  const [{ target, targetChanged }, setChoice] = useState({ target: '', targetChanged: false });
  const [newName, setNewName] = useState('');
  const [undoRefs, setUndoRefs] = useState<Awaited<ReturnType<typeof previewMoveUndo>>>([]);
  const [moving, setMoving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const newNameRef = useRef<HTMLInputElement>(null);
  const warningRef = useRef<HTMLParagraphElement>(null);
  const others = (list: StudioWorkspace[]) =>
    workspaceId === '@all' ? list : list.filter(({ id }) => id !== workspaceId);
  useEffect(() => {
    let active = true;
    setLoadError(null);
    setUndoRefs([]);
    void previewMoveUndo(imageIds).then(
      (refs) => {
        if (active) setUndoRefs(refs);
      },
      () => {
        if (active) setUndoRefs([]);
      },
    );
    listWorkspaces().then(
      (list) => {
        if (!active) return;
        const destinations = others(list);
        setLoaded({ workspaces: list, imageIds });
        setChoice((choice) =>
          choice.target === NEW || destinations.some(({ id }) => id === choice.target)
            ? choice
            : { target: destinations[0]?.id ?? NEW, targetChanged: Boolean(choice.target) },
        );
      },
      (error: unknown) => {
        if (!active) return;
        setLoaded(null);
        setLoadError(error instanceof Error ? error.message : '');
      },
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `others` depends on workspaceId only.
  }, [workspaceId, attempt, imageIds]);
  const creating = target === NEW;
  const hasWorkspaces = Boolean(workspaces);
  useEffect(() => {
    if (targetChanged) warningRef.current?.scrollIntoView({ block: 'nearest' });
    else if (creating) newNameRef.current?.focus();
  }, [targetChanged, creating, hasWorkspaces]);

  // The title, the submitted selection and any Undo offer must describe the same images.
  const ready = loaded?.imageIds === imageIds && imageIds.length > 0;
  const previous = ready ? undoRefs : [];
  const canMove = ready && !targetChanged && target && (!creating || newName.trim());

  const move = async () => {
    if (moving || !workspaces || !canMove) return;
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
        setLoaded({ workspaces: [...workspaces, destination], imageIds });
        setChoice({ target: destination.id, targetChanged: false });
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
    if (moving || !ready) return;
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
  const undoLabel = source
    ? t('library.move.undoTo', { count: previous.length, workspace: source.name })
    : t('library.move.undoPrevious', { count: previous.length });
  const row = (id: string) => ({
    type: 'radio' as const,
    name: 'move-target',
    value: id,
    checked: target === id,
    disabled: moving,
    onChange: () => setChoice({ target: id, targetChanged: false }),
  });
  return createPortal(
    <TaskDialog
      dialog={dialog}
      title={t('library.move.heading', { count: imageIds.length })}
      hint={
        <span className="text-[12px]">
          {t('library.move.description', { count: imageIds.length })}
        </span>
      }
      aside={
        previous.length > 0 && (
          <Button
            variant="ghost"
            type="button"
            size="sm"
            className="gap-1 px-1 text-[13px] text-muted-foreground"
            aria-label={undoLabel}
            data-tooltip={undoLabel}
            disabled={moving}
            onClick={() => void undo()}
          >
            <IconArrowBackUp aria-hidden="true" />
            {t('library.batch.undo')}
          </Button>
        )
      }
      busy={moving}
      initialFocus="input:checked"
      className="overflow-clip"
      bodyClassName="px-3"
      onSubmit={() => void move()}
      action={{
        label: t('library.move.submit'),
        disabled: !canMove,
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
        <fieldset className="move-targets grid min-w-0 gap-0.5">
          <legend className="sr-only">{t('library.move.target')}</legend>
          {targetChanged && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-2 pb-2">
              <p ref={warningRef} role="alert" className="text-[color:var(--wb-warning)]">
                {t('library.move.targetGone')}
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setChoice({ target, targetChanged: false })}
              >
                {t('library.move.confirmTarget')}
              </Button>
            </div>
          )}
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
    </TaskDialog>,
    document.fullscreenElement ?? document.body,
  );
}
