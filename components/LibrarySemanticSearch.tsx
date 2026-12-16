import React, { useEffect, useRef, useState } from 'react';
import { IconPhotoSearch, IconSearch, IconX } from '@tabler/icons-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import Tooltip from './StudioTooltip';
import { useT } from '../lib/i18n';
import {
  SEMANTIC_RESULT_LIMIT,
  type SemanticQuery,
  type SemanticStatus,
  type SemanticAction,
} from '../packages/shared/src/catalogSemantic';
import { semanticSearchStatus, changeSemanticSearch } from '../services/studio-api/catalog';
import type { GeneratedImage } from '../types';
import { useWorkspaceState } from '../contexts/WorkspaceContext';

interface Props {
  workspaceId: string;
  query?: SemanticQuery;
  onChange: (query: SemanticQuery | null) => void;
  example?: GeneratedImage;
}

/** Mounted per workspace. Only an explicit action may install files or change the index. */
export function LibrarySemanticSearch({ workspaceId, query, onChange, example }: Props) {
  const { t, formatNumber } = useT();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<SemanticStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  const polling = useRef(false);
  const [confirm, setConfirm] = useState(false);
  const [text, setText] = useState('');
  const revision = useRef(0);
  const { similarityRequest, setSimilarityRequest } = useWorkspaceState();
  const requested = similarityRequest === workspaceId;
  useEffect(() => {
    if (busy) return;
    const token = ++revision.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      try {
        const next = await semanticSearchStatus(workspaceId);
        if (revision.current !== token) return;
        setStatus(next);
        setReadFailed(false);
        polling.current = ['downloading', 'checking', 'indexing'].includes(next.phase);
        if (requested) {
          setText(query && 'text' in query ? query.text : '');
          setFailed(false);
          setOpen(true);
          setSimilarityRequest(null);
        }
        if (polling.current) timer = setTimeout(read, 1200);
      } catch {
        if (revision.current !== token) return;
        // A failed read while a long job runs must not stop the poll.
        if (polling.current) {
          setReadFailed(true);
          timer = setTimeout(read, 3000);
        } else setFailed(true);
        if (requested) {
          setOpen(true);
          setSimilarityRequest(null);
        }
      }
    };
    void read();
    return () => {
      ++revision.current;
      clearTimeout(timer);
    };
  }, [workspaceId, open, busy, requested, setSimilarityRequest, query]);
  const act = async (action: SemanticAction) => {
    if (busy || (action === 'purge' && !confirm)) return;
    setBusy(true);
    setConfirm(false);
    setFailed(false);
    try {
      setStatus(
        await changeSemanticSearch(
          workspaceId,
          action,
          action === 'purge' ? 'purge-index' : undefined,
        ),
      );
      if (query && ['disable', 'purge', 'rebuild'].includes(action)) onChange(null);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  // A popover mounted already open skips initial focus. Mount the trigger during the status read.
  if (!status?.supported && !query && !failed && !open && !requested) return null;
  const title = t('library.similar.title');
  const phase = status?.phase;
  const canSearch =
    status && status.indexed > 0 && ['ready', 'indexing', 'paused'].includes(status.phase);
  const setup = phase === 'off' || phase === 'error';
  // A silent re-check keeps the form mounted so typing and focus survive; only submit waits.
  const showForm = canSearch || (phase === 'checking' && !!status && status.indexed > 0);
  const total = t('library.similar.limit', { count: SEMANTIC_RESULT_LIMIT });
  const size = (bytes: number) => formatNumber(Math.ceil(bytes / 1_000_000));
  const submit = (value: SemanticQuery) => {
    onChange(value);
    setOpen(false);
  };
  const actionButton = (action: SemanticAction) => (
    <Button
      type="button"
      size="sm"
      variant={action === 'activate' ? 'default' : 'secondary'}
      disabled={busy}
      onClick={() => void act(action)}
    >
      {t(`library.similar.action.${action}`)}
    </Button>
  );
  return (
    <div className={query ? 'library-similar is-active' : 'library-similar'}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          setConfirm(false);
          if (next) {
            setFailed(false);
            setText(query && 'text' in query ? query.text : '');
          }
        }}
      >
        <Tooltip content={title} position="bottom" className={query ? 'min-w-0 flex-1' : ''}>
          <PopoverTrigger
            render={<Button variant="ghost" size="sm" />}
            type="button"
            aria-label={title}
            aria-expanded={open}
            className={query ? 'library-tool min-w-0 flex-1 shrink justify-start' : 'library-tool'}
            data-active={query ? '' : undefined}
          >
            <IconPhotoSearch aria-hidden="true" />
            {query && (
              <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">
                {'text' in query ? query.text : t('library.similar.example')}
              </span>
            )}
          </PopoverTrigger>
        </Tooltip>
        <PopoverContent
          align="start"
          side="bottom"
          initialFocus={showForm ? 'auto' : 'content'}
          aria-label={title}
          className="w-[min(25rem,92vw)] max-h-[80vh] overflow-auto p-4 text-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-semibold">{title}</h3>
            {phase && (
              <span role="status" className="text-xs text-muted-foreground">
                {t(`library.similar.phase.${phase}`)}
              </span>
            )}
          </div>
          {failed && <p role="alert">{t('library.similar.actionError')}</p>}
          {readFailed && <p role="alert">{t('library.similar.readError')}</p>}
          {phase === 'unavailable' && <p>{t('library.similar.unsupported')}</p>}
          {status?.supported && (
            <>
              {status.error && <p role="alert">{t(`library.similar.error.${status.error}`)}</p>}
              {setup && (
                <>
                  <p>{t('library.similar.intro')}</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {t('library.similar.cost', {
                      download: size(status.downloadBytes),
                      installed: size(status.installedBytes),
                    })}
                  </p>
                </>
              )}
              {phase === 'downloading' && (
                <div className="grid gap-1">
                  <progress
                    className="w-full accent-current"
                    aria-label={t('library.similar.phase.downloading')}
                    value={status.downloadedBytes}
                    max={status.downloadBytes}
                  />
                  <span className="text-xs">
                    {t('library.similar.transfer', {
                      current: size(status.downloadedBytes),
                      total: size(status.downloadBytes),
                    })}
                  </span>
                </div>
              )}
              {phase === 'indexing' && status.total > 0 && (
                <progress
                  className="w-full accent-current"
                  aria-label={t('library.similar.phase.indexing')}
                  value={status.indexed + status.failed}
                  max={status.total}
                />
              )}
              {(status.total > 0 || phase === 'ready') && (
                <p role="status" className="text-xs text-muted-foreground">
                  {t('library.similar.indexed', { indexed: status.indexed, total: status.total })}
                  {status.failed > 0 && ' ' + t('library.similar.failed', { count: status.failed })}
                </p>
              )}
              {showForm && (
                <>
                  <form
                    className="flex gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (canSearch && text.trim()) submit({ text: text.trim() });
                    }}
                  >
                    <Input
                      aria-label={t('library.similar.prompt')}
                      placeholder={t('library.similar.placeholder')}
                      autoComplete="off"
                      maxLength={512}
                      value={text}
                      onChange={(event) => setText(event.target.value)}
                    />
                    <Button
                      type="submit"
                      disabled={busy || !canSearch || !text.trim()}
                      aria-label={t('library.similar.submit')}
                      size="icon"
                    >
                      <IconSearch aria-hidden="true" />
                    </Button>
                  </form>
                  {example ? (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy || !canSearch}
                      onClick={() => submit({ imageId: example.id })}
                    >
                      <img
                        className="size-7 rounded object-cover"
                        alt=""
                        src={example.thumbnail || example.src}
                      />
                      {t('library.similar.useExample')}
                    </Button>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {t('library.similar.selectExample')}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">{total}</p>
                </>
              )}
              {setup && actionButton('activate')}
              {(phase === 'downloading' || phase === 'checking') && actionButton('disable')}
              {phase === 'indexing' && actionButton('pause')}
              {phase === 'paused' && actionButton('resume')}
              {(phase !== 'off' || status.indexed > 0 || status.failed > 0) &&
                phase !== 'downloading' &&
                phase !== 'checking' && (
                  <details className="border-t border-border pt-3">
                    <summary className="cursor-pointer text-xs text-muted-foreground">
                      {t('library.similar.manage')}
                    </summary>
                    {confirm ? (
                      <div className="grid gap-2 pt-3">
                        <p role="alert">{t('library.similar.confirm')}</p>
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => setConfirm(false)}
                          >
                            {t('confirm.cancel')}
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={() => void act('purge')}
                          >
                            {t('library.similar.action.purge')}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2 pt-3">
                        {phase === 'ready' && actionButton('pause')}
                        {(phase === 'ready' || phase === 'paused') && actionButton('rebuild')}
                        {phase !== 'off' && actionButton('disable')}
                        {(status.indexed > 0 || status.failed > 0) && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={() => setConfirm(true)}
                          >
                            {t('library.similar.action.purge')}
                          </Button>
                        )}
                      </div>
                    )}
                  </details>
                )}
            </>
          )}
        </PopoverContent>
      </Popover>
      {query && (
        <Tooltip content={t('library.similar.literal')} position="bottom">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={t('library.similar.literal')}
            onClick={() => onChange(null)}
          >
            <IconX aria-hidden="true" />
          </Button>
        </Tooltip>
      )}
    </div>
  );
}
