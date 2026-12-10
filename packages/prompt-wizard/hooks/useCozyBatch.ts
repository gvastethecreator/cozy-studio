import { useEffect, useMemo, useRef } from 'react';
import { useLatestRef } from '../../../hooks/useLatestRef';
import { createStudioEventStream } from '../../../services/studioEventSource';
import type { CozyGenerationLink } from '../domain/integrations/cozy';
import { receiptsOf, refreshReceipts, type ReceiptEntry } from '../store/cozyStore';
import type { Session } from '../types';

/** A read waits this long after the last event, so a burst of jobs is read and saved together. */
const EVENT_SETTLE_MS = 1_000;
/** ...but never longer than this after the first event, so images keep appearing. */
const EVENT_MAX_WAIT_MS = 3_000;

const batchKey = (link: CozyGenerationLink) => link.batchId ?? link.requestId;

/**
 * Receipts Cozy can still change: sent and not finished, or finished before their images were
 * read. A receipt without a batch id is waiting for a retry, not for Cozy.
 */
function isWatched(link: CozyGenerationLink) {
  if (!link.batchId) return false;
  if (link.status === 'queued' || link.status === 'running' || link.status === 'needs_review')
    return true;
  return (
    (link.status === 'completed' || link.status === 'partial') && link.catalogImageIds.length === 0
  );
}

/** Coalesces bursts of Cozy receipt updates with both settle and max-wait bounds. */
function createCozyBatchCoalescer(onFlush: (batchIds: Set<string>) => void) {
  const dirty = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstMarkAt = 0;
  let stopped = false;

  const flush = () => {
    timer = undefined;
    const batchIds = new Set(dirty);
    dirty.clear();
    if (!stopped && batchIds.size > 0) onFlush(batchIds);
  };

  return {
    schedule(ids: Iterable<string>) {
      if (stopped) return;
      for (const id of ids) dirty.add(id);
      if (!dirty.size) return;
      const now = Date.now();
      if (timer === undefined) firstMarkAt = now;
      clearTimeout(timer);
      const wait = Math.min(EVENT_SETTLE_MS, Math.max(0, firstMarkAt + EVENT_MAX_WAIT_MS - now));
      timer = setTimeout(flush, wait);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      dirty.clear();
    },
  };
}

/**
 * The one monitor for a session's Cozy receipts, on prompt cards and on pieces.
 * It reads a batch when Cozy's event channel says one of its jobs or images changed, once when it
 * subscribes or a receipt starts being watched (a new batch, a reload), and once after the
 * channel reconnects. There is no timer loop. The reads of a burst are saved in one write per
 * session.
 */
export function useCozyBatch(session: Session | undefined) {
  const watched = useMemo(
    () => (session ? receiptsOf(session).filter(({ link }) => isWatched(link)) : []),
    [session],
  );
  const latest = useLatestRef(watched);
  const sessionId = session?.id;
  const markRef = useRef<(batchIds: Iterable<string>) => void>(() => undefined);
  /** Receipts already read once since the channel subscribed. */
  const seen = useRef(new Set<string>());

  useEffect(() => {
    if (!sessionId) return;
    const stream = createStudioEventStream();
    let queue = Promise.resolve();
    let stopped = false;

    const coalescer = createCozyBatchCoalescer((batchIds) => {
      queue = queue.then(async () => {
        const entries: ReceiptEntry[] = latest.current.filter(({ link }) =>
          batchIds.has(batchKey(link)),
        );
        if (stopped || !entries.length) return;
        // A failed read waits for the next event or reconnect; the card shows saved errors.
        await refreshReceipts(entries).catch(() => undefined);
      });
    });
    const mark = (batchIds: Iterable<string>) => {
      if (stopped) return;
      const known = new Set(latest.current.map(({ link }) => batchKey(link)));
      const matched: string[] = [];
      for (const id of batchIds) if (known.has(id)) matched.push(id);
      if (matched.length) coalescer.schedule(matched);
    };
    const markAll = () => mark(latest.current.map(({ link }) => batchKey(link)));
    markRef.current = mark;

    const offJob = stream.onJobUpdate('*', (job) => {
      if (job.batchId) mark([job.batchId]);
    });
    const offCatalog = stream.onCatalogChanged((event) => {
      if (event.type !== 'catalog.batch_changed' && event.image.batchId)
        mark([event.image.batchId]);
    });
    const offConnection = stream.onConnectionChange((connected) => {
      if (connected) markAll();
    });
    const offGap = stream.onRevisionGap?.(markAll);
    // Whatever moved while nobody listened is read once now.
    seen.current = new Set(latest.current.map(({ link }) => link.requestId));
    markAll();
    return () => {
      stopped = true;
      coalescer.stop();
      markRef.current = () => undefined;
      offJob();
      offCatalog();
      offConnection();
      offGap?.();
      stream.close();
    };
  }, [sessionId, latest]);

  // A receipt that starts being watched later (a new batch) is read once too.
  const watchedKey = watched.map(({ link }) => link.requestId).join('|');
  useEffect(() => {
    const fresh = watched
      .map(({ link }) => link)
      .filter((link) => !seen.current.has(link.requestId));
    for (const link of fresh) seen.current.add(link.requestId);
    if (fresh.length) markRef.current(fresh.map(batchKey));
    // `watched` changes with every save; only new receipts matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchedKey, sessionId]);
}
