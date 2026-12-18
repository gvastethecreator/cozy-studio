import { Field, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { IconFolderShare } from '@tabler/icons-react';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CatalogMoveResult, StudioWorkspace } from '../packages/shared/src';
import { useToastUi } from '../contexts/GlobalContext';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useT } from '../lib/i18n';
import { moveCatalogImages } from '../services/studio-api/catalog';
import { listWorkspaces } from '../services/studio-api/workspaces';
import { WorkspaceMark } from './workspaces/WorkspaceMark';

/** Moves the selected images, file and catalog entry, to another existing workspace. */
export function MoveToWorkspaceDialog({
  imageIds,
  workspaceId,
  onClose: onClosed,
  onMoved,
}: {
  imageIds: string[];
  workspaceId: string;
  onClose: () => void;
  onMoved: (result: CatalogMoveResult, targetName: string) => void;
}) {
  const [dialogOpen, setDialogOpen] = React.useState(true);
  const onClose = () => setDialogOpen(false);

  const { t } = useT();
  const { addToast } = useToastUi();
  const [targets, setTargets] = useState<StudioWorkspace[] | null>(null);
  const [target, setTarget] = useState('');
  const [moving, setMoving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setTargets(null);
    setTarget('');
    setLoadError(null);
    let active = true;
    listWorkspaces().then(
      (workspaces) => {
        if (!active) return;
        const others =
          workspaceId === '@all' ? workspaces : workspaces.filter(({ id }) => id !== workspaceId);
        setTargets(others);
        setTarget(others[0]?.id ?? '');
      },
      (error: unknown) => {
        if (!active) return;
        setLoadError(error instanceof Error ? error.message : '');
      },
    );
    return () => {
      active = false;
    };
  }, [workspaceId, attempt]);
  const move = async () => {
    const name = targets?.find(({ id }) => id === target)?.name ?? target;
    setMoving(true);
    try {
      const result = await moveCatalogImages(target, imageIds);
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
      else
        addToast(
          t('library.move.done', { count: result.moved.length, workspace: name }),
          'success',
        );
      onMoved(result, name);
      onClose();
    } catch (error) {
      addToast(error instanceof Error ? error.message : t('library.move.failed'), 'error');
      setMoving(false);
    }
  };
  return createPortal(
    <Dialog
      open={dialogOpen}
      onOpenChange={(next) => {
        if (!next && !moving) onClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed();
      }}
    >
      <DialogContent
        showCloseButton={false}
        initialFocus={'select'}
        aria-label={t('library.move.heading')}
        onClick={(event) => event.stopPropagation()}
        className="max-w-md sm:max-w-md gap-0 p-5"
      >
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <IconFolderShare aria-hidden="true" className="size-5" />
          {t('library.move.heading')}
        </h2>
        <p className="mt-1 text-xs text-[color:var(--wb-muted)]">
          {t('library.move.description', { count: imageIds.length })}
        </p>
        {loadError !== null ? (
          <div className="mt-4 space-y-2">
            <p
              role="alert"
              className="text-xs text-[color:var(--wb-warning)] [overflow-wrap:anywhere]"
            >
              {t('library.move.loadFailed')} {loadError}
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setAttempt((n) => n + 1)}
            >
              {t('library.retry')}
            </Button>
          </div>
        ) : targets === null ? (
          <p role="status" className="mt-4 text-xs">
            {t('library.move.loading')}
          </p>
        ) : targets.length === 0 ? (
          <p className="mt-4 text-xs">{t('library.move.noTargets')}</p>
        ) : (
          (() => {
            const selectedWorkspace = targets.find(({ id }) => id === target) ?? null;
            return (
              <Field className="mt-4 block text-xs">
                <FieldLabel className="block">{t('library.move.target')}</FieldLabel>
                <Select<string>
                  modal={false}
                  value={String(target)}
                  disabled={moving}
                  onValueChange={(nextValue: string | null) => setTarget(nextValue ?? '')}
                  items={targets.map(({ id, name }) => ({ value: id, label: name }))}
                >
                  <SelectTrigger className="studio-well mt-1 h-auto w-full py-1.5">
                    <span className="flex min-w-0 items-center gap-2">
                      {selectedWorkspace ? (
                        <WorkspaceMark
                          accent={selectedWorkspace.accent}
                          emoji={selectedWorkspace.emoji}
                          size="xs"
                        />
                      ) : null}
                      <SelectValue className="whitespace-normal [overflow-wrap:anywhere]" />
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {targets.map(({ id, name, accent, emoji }) => (
                      <SelectItem
                        key={id}
                        value={id}
                        label={name}
                        className="[&_[data-slot=select-item-text]]:whitespace-normal [overflow-wrap:anywhere]"
                      >
                        <span className="flex items-center gap-2">
                          <WorkspaceMark accent={accent} emoji={emoji} size="xs" />
                          <span>{name}</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            );
          })()
        )}
        <div className="mt-5 flex justify-end gap-2">
          <Button
            variant="secondary"
            type="button"
            onClick={onClose}
            disabled={moving}
            className=" rounded border border-[color:var(--wb-line)] px-3 py-2 text-xs"
          >
            {t('library.move.cancel')}
          </Button>
          <Button
            variant="default"
            type="button"
            onClick={() => void move()}
            disabled={moving || !target}
            className=" rounded px-3 py-2 text-xs font-semibold"
          >
            {moving ? t('library.move.moving') : t('library.move.submit')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>,
    document.body,
  );
}
