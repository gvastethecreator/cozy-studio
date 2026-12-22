import React, { useEffect, useRef, useState } from 'react';
import { IconPhotoSearch, IconSearch, IconX } from '@tabler/icons-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { ProgressBar } from './ui/progress-bar';
import Tooltip from './StudioTooltip';
import { ComfyDot } from './comfy/comfyParts';
import { WidgetHeader, WidgetNotice, WidgetRow, WidgetRows } from './shell/widgetParts';
import { useT } from '../lib/i18n';
import {
  RANKED_RESULT_LIMIT,
  type RankedQuery,
  type RankedStatus,
  type RankedAction,
} from '../packages/shared/src/catalogRanked';
import { rankedSearchStatus, changeRankedSearch } from '../services/studio-api/catalog';
import type { GeneratedImage } from '../types';
import { StudioApiError } from '../services/studio-api/http';

/** The state dots of the status bar panels. */
const PHASE_DOTS = {
  unavailable: 'off',
  off: 'off',
  cancelled: 'off',
  downloading: 'starting',
  checking: 'starting',
  indexing: 'starting',
  paused: 'off',
  ready: 'running',
  error: 'failed',
} as const satisfies Record<RankedStatus['phase'], string>;

interface Props {
  extensionId: string;
  workspaceId: string;
  query?: RankedQuery;
  onChange: (query: RankedQuery | null) => void;
  example?: GeneratedImage;
}

/** Mounted per workspace. Only an explicit action may install files or change the index. */
export function LibraryRankedSearch({ extensionId, workspaceId, query, onChange, example }: Props) {
  const { t, formatNumber } = useT();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<RankedStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<RankedStatus['error']>(null);
  const [failed, setFailed] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  const polling = useRef(false);
  const [confirm, setConfirm] = useState(false);
  const [text, setText] = useState('');
  const revision = useRef(0);
  useEffect(() => {
    if (busy) return;
    const token = ++revision.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      try {
        const next = await rankedSearchStatus(workspaceId);
        if (revision.current !== token) return;
        setStatus(next);
        setReadFailed(false);
        polling.current = ['downloading', 'checking', 'indexing'].includes(next.phase);
        if (polling.current) timer = setTimeout(read, 1200);
      } catch {
        if (revision.current !== token) return;
        // A failed read while a long job runs must not stop the poll.
        if (polling.current) {
          setReadFailed(true);
          timer = setTimeout(read, 3000);
        } else setFailed(true);
      }
    };
    void read();
    return () => {
      ++revision.current;
      clearTimeout(timer);
    };
  }, [workspaceId, open, busy, query]);
  const act = async (action: RankedAction) => {
    if (busy || (action === 'purge' && !confirm)) return;
    setActionError(null);
    setBusy(true);
    setConfirm(false);
    setFailed(false);
    try {
      setStatus(
        await changeRankedSearch(
          extensionId,
          workspaceId,
          action,
          status,
          action === 'purge' ? 'purge-index' : undefined,
        ),
      );
      if (query && ['disable', 'purge', 'rebuild'].includes(action)) onChange(null);
    } catch (error) {
      if (status && error instanceof StudioApiError && action === 'activate')
        setActionError(error.status === 507 ? 'space' : 'network');
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  // A popover mounted already open skips initial focus. Mount the trigger during the status read.

  const title = t('library.similar.title');
  const phase = status?.phase;
  const canSearch =
    status && status.indexed > 0 && ['ready', 'indexing', 'paused'].includes(status.phase);
  const setup = phase === 'off' || phase === 'cancelled' || phase === 'error';
  // A silent re-check keeps the form mounted so typing and focus survive; only submit waits.
  const showForm = canSearch || (phase === 'checking' && !!status && status.indexed > 0);
  const busyPhase = phase === 'downloading' || phase === 'checking' || phase === 'indexing';
  const hasCounts = !!status && phase !== 'downloading' && (status.total > 0 || phase === 'ready');
  const quiet = 'm-0 text-[color:var(--wb-muted)]';
  const size = (bytes: number) => formatNumber(Math.ceil(bytes / 1_000_000));
  const submit = (value: RankedQuery) => {
    onChange(value);
    setOpen(false);
  };
  const actionButton = (action: RankedAction) => (
    <Button
      type="button"
      size="sm"
      variant={action === 'activate' ? 'default' : 'secondary'}
      disabled={busy}
      onClick={() => void act(action)}
    >
      {action === 'activate' && status?.modelId
        ? t('library.similar.download')
        : action === 'disable' && phase === 'downloading'
          ? t('confirm.cancel')
          : t(`library.similar.action.${action}`)}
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
          className="w-[min(22rem,92vw)] max-h-[80vh] overflow-auto p-3 text-xs"
        >
          <div className="flex flex-col gap-3">
            <WidgetHeader icon={<IconPhotoSearch size={18} aria-hidden="true" />} title={title}>
              {phase && (
                <>
                  <ComfyDot status={PHASE_DOTS[phase]} className="size-1.5" />
                  <span>
                    {phase === 'off' && status?.modelId
                      ? t('library.similar.missing')
                      : t(`library.similar.phase.${phase}`)}
                  </span>
                </>
              )}
            </WidgetHeader>
            {failed && (
              <WidgetNotice tone="danger" alert>
                {t('library.similar.actionError')}
              </WidgetNotice>
            )}
            {readFailed && (
              <WidgetNotice tone="warning" alert>
                {t('library.similar.readError')}
              </WidgetNotice>
            )}
            {phase === 'unavailable' && <p className={quiet}>{t('library.similar.unsupported')}</p>}
            {status?.supported && (
              <>
                {actionError && (
                  <WidgetNotice tone="danger" alert>
                    {t(`library.similar.error.${actionError}`)}
                  </WidgetNotice>
                )}
                {status.error && (
                  <WidgetNotice tone="danger" alert>
                    {t(`library.similar.error.${status.error}`)}
                  </WidgetNotice>
                )}
                {setup && <p className={quiet}>{t('library.similar.intro')}</p>}
                {busyPhase && (
                  <ProgressBar
                    label={t(`library.similar.phase.${status.phase}`)}
                    value={
                      phase === 'downloading' && status.downloadBytes > 0
                        ? (status.downloadedBytes / status.downloadBytes) * 100
                        : phase === 'indexing' && status.total > 0
                          ? ((status.indexed + status.failed) / status.total) * 100
                          : null
                    }
                  />
                )}
                {(setup || phase === 'downloading' || hasCounts) && (
                  <WidgetRows>
                    {setup &&
                      status.downloadBytes > 0 &&
                      status.downloads?.map((file) => (
                        <WidgetRow key={file.name} label={file.name} className="tabular-nums">
                          {file.source} ·{' '}
                          {t('library.similar.megabytes', {
                            size: formatNumber(Math.round(file.bytes / 1_000_000)),
                          })}
                        </WidgetRow>
                      ))}
                    {((setup && status.downloadBytes > 0) || phase === 'downloading') && (
                      <WidgetRow
                        label={t('library.similar.row.download')}
                        note={t('library.similar.row.downloadNote')}
                        className="tabular-nums"
                      >
                        {phase === 'downloading'
                          ? t('library.similar.transfer', {
                              current: size(status.downloadedBytes),
                              total: size(status.downloadBytes),
                            })
                          : t('library.similar.row.upTo', { size: size(status.downloadBytes) })}
                      </WidgetRow>
                    )}
                    {setup && (
                      <WidgetRow
                        label={t('library.similar.row.disk')}
                        note={t('library.similar.row.diskNote')}
                        className="tabular-nums"
                      >
                        {t('library.similar.row.about', { size: size(status.installedBytes) })}
                      </WidgetRow>
                    )}
                    {hasCounts && (
                      <WidgetRow label={t('library.similar.row.indexed')} className="tabular-nums">
                        {t('library.similar.indexed', {
                          indexed: formatNumber(status.indexed),
                          total: formatNumber(status.total),
                        })}
                      </WidgetRow>
                    )}
                    {hasCounts && status.failed > 0 && (
                      <WidgetRow label={t('library.similar.row.failed')} className="tabular-nums">
                        {formatNumber(status.failed)}
                      </WidgetRow>
                    )}
                  </WidgetRows>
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
                        data-tooltip={t('library.similar.limit', { count: RANKED_RESULT_LIMIT })}
                        size="icon"
                      >
                        <IconSearch aria-hidden="true" />
                      </Button>
                    </form>
                    {example ? (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={busy || !canSearch}
                        onClick={() => submit({ imageId: example.id })}
                      >
                        <img
                          className="size-5 rounded object-cover"
                          alt=""
                          src={example.thumbnail || example.src}
                        />
                        {t('library.similar.useExample')}
                      </Button>
                    ) : (
                      <p className={quiet}>{t('library.similar.selectExample')}</p>
                    )}
                  </>
                )}
                {setup && actionButton('activate')}
                {(phase === 'downloading' || phase === 'checking') && actionButton('disable')}
                {phase === 'indexing' && actionButton('pause')}
                {phase === 'paused' && actionButton('resume')}
                {(!setup || status.indexed > 0 || status.failed > 0) &&
                  phase !== 'downloading' &&
                  phase !== 'checking' && (
                    <details className="studio-disclosure library-similar-manage">
                      <summary>{t('library.similar.manage')}</summary>
                      {confirm ? (
                        <div className="grid gap-2 pt-1">
                          <p role="alert" className="m-0">
                            {t('library.similar.confirm')}
                          </p>
                          <div className="flex gap-2">
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              className="flex-1"
                              onClick={() => setConfirm(false)}
                            >
                              {t('confirm.cancel')}
                            </Button>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              className="flex-1"
                              onClick={() => void act('purge')}
                            >
                              {t('library.similar.action.purge')}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(9rem,100%),1fr))] gap-2 pt-1">
                          {phase === 'ready' && actionButton('pause')}
                          {(phase === 'ready' || phase === 'paused') && actionButton('rebuild')}
                          {phase !== 'off' && actionButton('disable')}
                          {(status.indexed > 0 || status.failed > 0) && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              className="viewer-danger-quiet"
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
          </div>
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
