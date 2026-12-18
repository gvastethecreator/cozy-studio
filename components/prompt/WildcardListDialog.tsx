import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useT } from '../../lib/i18n';
import { WILDCARD_MAX_ENTRY_CHARS } from '../../packages/shared/src/wildcards/limits';
import { parseListText } from '../../packages/shared/src/wildcards/listText';
import type {
  WildcardListText,
  WildcardSaveResult,
  WildcardImportResult,
} from '../../packages/shared/src/wildcards/types';
import { StudioApiError } from '../../services/studio-api/http';
import {
  getWildcardListText,
  importWildcardFiles,
  saveWildcardList,
  type WildcardListIndexEntry,
  type WildcardSourceSummary,
} from '../../services/studio-api/wildcards';
import { isTooLarge, selectionFromDrop, type WildcardSelection } from './wildcardImport';
import { WildcardImportSource } from './WildcardImportSource';

export type WildcardListAction =
  | { kind: 'create'; collection: string }
  | { kind: 'edit'; list: WildcardListIndexEntry }
  | { kind: 'import' };

type WildcardListDialogPhase =
  | { kind: 'editing' }
  | { kind: 'saving' }
  | { kind: 'conflict' }
  | { kind: 'discard_confirm'; resume: 'editing' | 'conflict' };

/** The collection name a folder or file suggests, in the characters a collection allows. */
function suggestedName(selection: WildcardSelection | null) {
  const name = selection?.name ?? '';
  return (selection?.folder ? name : name.replace(/\.(zip|txt|ya?ml|json)$/i, ''))
    .replace(/[^\p{L}\p{N}_ -]+/gu, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

export function WildcardListDialog({
  action,
  sources,
  onClose,
  onSaved,
}: {
  action: WildcardListAction;
  sources: WildcardSourceSummary[];
  onClose: () => void;
  onSaved: (result: WildcardSaveResult | WildcardImportResult) => void;
}) {
  const { t } = useT();
  const choicesId = useId();
  const [open, setOpen] = useState(true);
  const initialCollection = action.kind === 'create' ? action.collection : '';
  const [collection, setCollection] = useState(initialCollection);
  const [path, setPath] = useState('');
  const [file, setFile] = useState<(WildcardListText & { crlf: boolean }) | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const listId = action.kind === 'edit' ? action.list.id : null;
  const [text, setText] = useState('');
  const [copy, setCopy] = useState(false);
  const [phase, setPhase] = useState<WildcardListDialogPhase>({ kind: 'editing' });
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<WildcardSelection | null>(null);
  const [dragging, setDragging] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  // Reading dropped files is async and can take seconds. Only the latest drop may land, and none
  // once a save or a close has started: an answer arriving then would rewrite the form under the
  // person's hands or pull focus into a closing dialog.
  const dropGeneration = useRef(0);
  const busy = phase.kind === 'saving';
  const conflict = phase.kind === 'conflict';
  const discardResume = phase.kind === 'discard_confirm' ? phase.resume : 'editing';
  const edit = action.kind === 'edit' && !copy;
  const importing = action.kind === 'import';
  const dirty = edit
    ? !!file && text !== file.text
    : !!(copy || text || path || picked || collection !== initialCollection);

  useEffect(() => {
    if (!listId) return;
    const controller = new AbortController();
    getWildcardListText(listId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        const normalized = result.text.replace(/\r\n/g, '\n');
        setFile({ ...result, text: normalized, crlf: normalized !== result.text });
        setText(normalized);
      })
      .catch(() => {
        if (!controller.signal.aborted) setReadFailed(true);
      });
    return () => controller.abort();
  }, [listId]);

  const close = () => {
    if (busy) return;
    dropGeneration.current += 1;
    if (dirty)
      setPhase((current) =>
        current.kind === 'discard_confirm'
          ? current
          : {
              kind: 'discard_confirm',
              resume: current.kind === 'conflict' ? 'conflict' : 'editing',
            },
      );
    else setOpen(false);
  };

  const save = async () => {
    if (!open || busy || (edit && (!file || conflict))) return;
    setError(null);
    dropGeneration.current += 1;
    setPhase({ kind: 'saving' });
    try {
      // Studio reads a plain name as a new collection, so the visible name of an existing one
      // goes as its id. An import always makes a new collection.
      const typed = collection.trim();
      if (importing) onSaved(await importWildcardFiles(typed, picked!.files));
      else {
        const same = sources.find(
          (source) =>
            source.kind === 'user' &&
            source.title.toLocaleLowerCase() === typed.toLocaleLowerCase(),
        );
        const destination = { collection: same?.id ?? typed, path: path.trim() };
        const badLine = parseListText(text).firstSkippedLine;
        if (badLine) {
          setError(t('wildcards.manage.badLine', { line: badLine, max: WILDCARD_MAX_ENTRY_CHARS }));
          return;
        }
        // Textarea normalizes line breaks. Keep the original file's CRLF convention on edits.
        const content = file?.crlf ? text.replace(/\n/g, '\r\n') : text;
        onSaved(
          await saveWildcardList({
            ...(edit && file
              ? { collection: file.source, path: file.path, revision: file.revision }
              : destination),
            text: content,
          }),
        );
      }
      setOpen(false);
    } catch (reason) {
      if (reason instanceof StudioApiError && reason.code === 'wildcard_revision_conflict') {
        if (edit) setPhase({ kind: 'conflict' });
        setError(t(edit ? 'wildcards.manage.conflict' : 'wildcards.manage.exists'));
      } else if (
        reason instanceof StudioApiError &&
        reason.code === 'wildcard_collection_conflict'
      ) {
        setError(t('wildcards.manage.collectionExists'));
      } else {
        const message =
          reason instanceof StudioApiError ? reason.message : t('wildcards.manage.failed');
        const failed = reason instanceof StudioApiError ? reason.payload?.file : null;
        setError(
          typeof failed === 'string'
            ? t('wildcards.manage.importFileError', { file: failed, message })
            : message,
        );
      }
    } finally {
      setPhase((current) => (current.kind === 'saving' ? { kind: 'editing' } : current));
    }
  };

  const select = (next: WildcardSelection | null) => {
    setError(null);
    if (next && !next.files.length) {
      setError(t('server.wildcard.noLists'));
      return;
    }
    if (next && isTooLarge(next)) {
      setError(t('server.wildcard.tooLarge'));
      return;
    }
    // The name follows the choice until the person writes their own.
    if (!collection.trim() || collection === suggestedName(picked))
      setCollection(suggestedName(next));
    setPicked(next);
    if (next) nameInput.current?.focus();
  };

  const pick = (next: WildcardSelection | null) => {
    dropGeneration.current += 1;
    select(next);
  };

  const drop = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    if (!open || busy || phase.kind === 'discard_confirm') return;
    const generation = ++dropGeneration.current;
    void selectionFromDrop(event.dataTransfer)
      .then((next) => {
        if (generation !== dropGeneration.current) return;
        if (next) select(next);
        else setError(t('wildcards.manage.importOne'));
      })
      .catch(() => {
        if (generation === dropGeneration.current) setError(t('wildcards.manage.importUnreadable'));
      });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        initialFocus={edit ? 'textarea' : importing ? '[data-wildcard-choose]' : 'input'}
        className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
        {...(importing && {
          // The whole dialog takes the drop, and the page behind it does not.
          onDragOver: (event: React.DragEvent) => {
            event.preventDefault();
            event.stopPropagation();
            setDragging(!busy);
          },
          onDragLeave: (event: React.DragEvent) => {
            event.stopPropagation();
            if (!event.currentTarget.contains(event.relatedTarget as Node | null))
              setDragging(false);
          },
          onDrop: drop,
        })}
      >
        <DialogHeader>
          <DialogTitle>
            {t(
              importing
                ? 'wildcards.manage.import'
                : edit
                  ? 'wildcards.manage.edit'
                  : 'wildcards.manage.new',
            )}
          </DialogTitle>
          <DialogDescription className="break-words">
            {edit && action.kind === 'edit'
              ? action.list.id
              : t(importing ? 'wildcards.manage.importNote' : 'wildcards.manage.newHint')}
          </DialogDescription>
        </DialogHeader>
        {importing ? (
          <div className="grid gap-4 text-sm">
            <WildcardImportSource
              picked={picked}
              dragging={dragging}
              disabled={busy}
              onPick={pick}
            />
            <label className="grid gap-1">
              {t('wildcards.manage.newCollection')}
              <Input
                ref={nameInput}
                value={collection}
                disabled={busy}
                autoComplete="off"
                onChange={(event) => setCollection(event.target.value)}
              />
            </label>
          </div>
        ) : !edit ? (
          <div className="grid gap-3 text-sm">
            <label className="grid gap-1">
              {t('wildcards.manage.collection')}
              <Input
                value={collection}
                disabled={busy}
                list={choicesId}
                autoComplete="off"
                onChange={(event) => setCollection(event.target.value)}
              />
            </label>
            <datalist id={choicesId}>
              {sources
                .filter((source) => source.kind === 'user' && source.enabled)
                .map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.title}
                  </option>
                ))}
            </datalist>
            <label className="grid gap-1">
              {t('wildcards.manage.path')}
              <Input
                value={path}
                disabled={busy}
                autoComplete="off"
                placeholder={t('wildcards.manage.pathExample')}
                onChange={(event) => setPath(event.target.value)}
              />
            </label>
          </div>
        ) : null}
        {!importing && !readFailed ? (
          <div className="grid gap-1 text-sm">
            <label className="grid gap-1">
              {t('wildcards.browser.entries')}
              <Textarea
                className="max-h-[38dvh] min-h-40 font-mono"
                spellCheck={false}
                value={text}
                readOnly={busy || (edit && !file)}
                onChange={(event) => setText(event.target.value)}
              />
            </label>
            <p className="text-xs text-muted-foreground">{t('wildcards.manage.textHint')}</p>
            {edit && (
              <p className="text-xs text-muted-foreground">{t('wildcards.manage.backup')}</p>
            )}
          </div>
        ) : null}
        {readFailed && (
          <p className="text-sm text-[color:var(--wb-danger)]" role="alert">
            {t('wildcards.manage.readFailed')}
          </p>
        )}
        {edit && !file && !readFailed ? <p role="status">{t('wildcards.manage.loading')}</p> : null}
        {error && (
          <p className="text-sm text-[color:var(--wb-danger)]" role="alert">
            {error}
          </p>
        )}
        {phase.kind === 'discard_confirm' ? (
          <>
            <p role="alert" className="text-sm">
              {t('wildcards.manage.discard')}
            </p>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setPhase({ kind: discardResume })}
              >
                {t('settings.chrome.keepEditing')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  dropGeneration.current += 1;
                  setOpen(false);
                }}
              >
                {t('settings.chrome.discardChanges')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <DialogFooter>
            <Button type="button" variant="secondary" disabled={busy} onClick={close}>
              {t('confirm.cancel')}
            </Button>
            {conflict && file ? (
              <Button
                type="button"
                onClick={() => {
                  setCopy(true);
                  setCollection(file.source);
                  setPath(file.path + '-copy');
                  setPhase({ kind: 'editing' });
                  setError(null);
                }}
              >
                {t('wildcards.manage.copy')}
              </Button>
            ) : (
              <Button
                type="button"
                disabled={
                  busy ||
                  (edit ? !dirty : !collection.trim() || (importing ? !picked : !path.trim())) ||
                  (!importing && !text.trim())
                }
                onClick={() => void save()}
              >
                {t(
                  importing
                    ? busy
                      ? 'wildcards.manage.importing'
                      : 'wildcards.manage.importShort'
                    : edit
                      ? 'wildcards.manage.save'
                      : 'wildcards.manage.create',
                )}
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
