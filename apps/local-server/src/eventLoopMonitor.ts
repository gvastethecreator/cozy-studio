/**
 * Measures how late a 100 ms timer fires. The lag is the time the event loop spent on synchronous
 * work (SQLite, file I/O, parsing): every request waits that long. Health reports it.
 */
const SAMPLE_MS = 100;
const WINDOW_MS = 60_000;
const RECORD_LAG_MS = 200;
const STALL_LAG_MS = 1_000;

export interface EventLoopStatus {
  lagMs: number;
  maxLagMsLastMinute: number;
  stallsOver1sSinceStart: number;
  lastStall: { at: string; lagMs: number } | null;
}

let current: { read: () => EventLoopStatus; stop: () => void } | null = null;

let watchdog: Worker | undefined;
const active = new Set<{ label: string }>();
const reportActive = () =>
  watchdog?.postMessage([...active].slice(-REQUEST_HISTORY).map((r) => r.label));

const REQUEST_HISTORY = 64;
const recentRequests: Array<{ label: string; startMs: number; endMs: number | null }> = [];

/**
 * Records one request so a stall can name the requests it overlapped. A synchronous handler
 * starts and ends inside the stall, with a duration close to the lag. Call the result when done.
 */
export function trackRequest(label: string) {
  const entry = { label, startMs: performance.now(), endMs: null as number | null };
  active.add(entry);
  recentRequests.push(entry);
  if (recentRequests.length > REQUEST_HISTORY) recentRequests.shift();
  reportActive();
  return () => {
    active.delete(entry);
    entry.endMs = performance.now();
    reportActive();
  };
}

function describeStallRequests(stallEndMs: number, lagMs: number) {
  const stallStartMs = stallEndMs - lagMs - SAMPLE_MS;
  return recentRequests
    .filter((entry) => entry.startMs <= stallEndMs && (entry.endMs ?? stallEndMs) >= stallStartMs)
    .map((entry) => ({ ...entry, durationMs: (entry.endMs ?? stallEndMs) - entry.startMs }))
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, 5)
    .map(
      (entry) =>
        `${entry.label} ${Math.round(entry.durationMs)} ms${entry.endMs === null ? ' (still running)' : ''}`,
    );
}

export function startEventLoopMonitor(
  onStall: (lagMs: number, requests: string[]) => void,
  marker: string,
) {
  current?.stop();
  watchdog = new Worker(new URL('./stallWorker.ts', import.meta.url).href);
  watchdog.postMessage(marker);
  watchdog.unref();
  let expected = performance.now() + SAMPLE_MS;
  let lagMs = 0;
  let stalls = 0;
  let lastStall: EventLoopStatus['lastStall'] = null;
  let recent: Array<{ atMs: number; lagMs: number }> = [];
  const timer = setInterval(() => {
    watchdog?.postMessage(null);
    const now = performance.now();
    lagMs = Math.max(0, Math.round(now - expected));
    expected = now + SAMPLE_MS;
    if (lagMs >= RECORD_LAG_MS) recent.push({ atMs: now, lagMs });
    if (lagMs >= STALL_LAG_MS) {
      stalls += 1;
      lastStall = { at: new Date().toISOString(), lagMs };
      onStall(lagMs, describeStallRequests(now, lagMs));
    }
  }, SAMPLE_MS);
  timer.unref?.();
  current = {
    read: () => {
      const since = performance.now() - WINDOW_MS;
      recent = recent.filter((entry) => entry.atMs >= since);
      return {
        lagMs,
        maxLagMsLastMinute: Math.max(lagMs, ...recent.map((entry) => entry.lagMs)),
        stallsOver1sSinceStart: stalls,
        lastStall,
      };
    },
    stop: () => {
      clearInterval(timer);
      watchdog?.terminate();
      watchdog = undefined;
    },
  };
  return current;
}

/** Null until the server starts the monitor (tests and tools do not). */
export function readEventLoopStatus(): EventLoopStatus | null {
  return current?.read() ?? null;
}
