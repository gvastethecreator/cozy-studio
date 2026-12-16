import { useEffect, useId, useState } from 'react';
import { IconAlertTriangleFilled as Alert } from '@tabler/icons-react';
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
  importWildcardCollection,
  saveWildcardList,
  type WildcardListIndexEntry,
  type WildcardSourceSummary,
} from '../../services/studio-api/wildcards';
import { FolderPicker } from '../FolderPicker';

export type WildcardListAction =
  | { kind: 'create'; collection: string }
  | { kind: 'edit'; list: WildcardListIndexEntry }
  | { kind: 'import' };

/** The collection name a folder or file suggests: its own name without the extension. */
function nameFromPath(path: string) {
  const last = path.trim().split(/[\\/]/).filter(Boolean).pop() ?? '';
  return last.replace(/\.(zip|txt|ya?ml|json)$/i, '');
}

export function WildcardListDialog({
  action,
  sources,
  onClose,
  onSaved,
  onOpenImportFolders,
}: {
  action: WildcardListAction;
  sources: WildcardSourceSummary[];
  onClose: () => void;
  onSaved: (result: WildcardSaveResult | WildcardImportResult) => void;
  /** Leaves for the setting that lists the folders an import may read. */
  onOpenImportFolders: () => void;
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
  const [busy, setBusy] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const edit = action.kind === 'edit' && !copy;
  const importing = action.kind === 'import';
  const dirty = edit
    ? !!file && text !== file.text
    : !!(copy || text || path || collection !== initialCollection);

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
    if (dirty) setDiscard(true);
    else setOpen(false);
  };

  const save = async () => {
    if (!open || busy || (edit && (!file || conflict))) return;
    setError(null);
    setForbidden(false);
    setBusy(true);
    try {
      // Studio reads a plain name as a new collection, so the visible name of an existing one
      // goes as its id. An import always makes a new collection.
      const typed = collection.trim();
      const same = importing
        ? undefined
        : sources.find(
            (source) =>
              source.kind === 'user' &&
              source.title.toLocaleLowerCase() === typed.toLocaleLowerCase(),
          );
      const destination = { collection: same?.id ?? typed, path: path.trim() };
      if (importing) onSaved(await importWildcardCollection(destination));
      else {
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
        if (edit) setConflict(true);
        setError(t(edit ? 'wildcards.manage.conflict' : 'wildcards.manage.exists'));
      } else if (
        reason instanceof StudioApiError &&
        reason.code === 'wildcard_collection_conflict'
      ) {
        setError(t('wildcards.manage.collectionExists'));
      } else if (reason instanceof StudioApiError && reason.code === 'wildcard_import_forbidden') {
        setForbidden(true);
      } else
        setError(reason instanceof StudioApiError ? reason.message : t('wildcards.manage.failed'));
    } finally {
      setBusy(false);
    }
  };

  const changePath = (next: string) => {
    // The name follows the folder until the person writes their own.
    if (!collection.trim() || collection === nameFromPath(path)) setCollection(nameFromPath(next));
    setPath(next);
    setForbidden(false);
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
        initialFocus={edit ? 'textarea' : 'input'}
        className="max-h-[90dvh] overflow-y-auto sm:max-w-lg"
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
            <div className="grid gap-1">
              <label htmlFor={`${choicesId}-path`}>{t('wildcards.manage.importPath')}</label>
              <div className="wildcard-import-path">
                <Input
                  id={`${choicesId}-path`}
                  value={path}
                  disabled={busy}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={forbidden || undefined}
                  aria-describedby={`${choicesId}-allowed`}
                  placeholder={t('wildcards.manage.importPlaceholder')}
                  onChange={(event) => changePath(event.target.value)}
                />
                <FolderPicker
                  purpose="wildcards"
                  value={path}
                  disabled={busy}
                  allowTyping={false}
                  onPick={changePath}
                />
              </div>
              <div
                id={`${choicesId}-allowed`}
                className="wildcard-import-allowed"
                data-error={forbidden || undefined}
                role={forbidden ? 'alert' : undefined}
              >
                {forbidden ? <Alert width={14} height={14} aria-hidden="true" /> : null}
                <span>
                  {t(forbidden ? 'wildcards.manage.forbidden' : 'wildcards.manage.allowedOnly')}
                </span>
                <Button
                  type="button"
                  variant={forbidden ? 'secondary' : 'link'}
                  size="sm"
                  disabled={busy}
                  onClick={onOpenImportFolders}
                >
                  {t('wildcards.manage.allowedFolders')}
                </Button>
              </div>
            </div>
            <label className="grid gap-1">
              {t('wildcards.manage.newCollection')}
              <Input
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
        {discard ? (
          <>
            <p role="alert" className="text-sm">
              {t('wildcards.manage.discard')}
            </p>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setDiscard(false)}>
                {t('settings.chrome.keepEditing')}
              </Button>
              <Button type="button" variant="destructive" onClick={() => setOpen(false)}>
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
                  setConflict(false);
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
                  (edit ? !dirty : !collection.trim() || !path.trim()) ||
                  (!importing && !text.trim())
                }
                onClick={() => void save()}
              >
                {t(
                  importing
                    ? 'wildcards.manage.importShort'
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
