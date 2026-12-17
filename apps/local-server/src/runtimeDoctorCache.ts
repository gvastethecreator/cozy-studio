/**
 * Stale-while-revalidate cache for a CLI Runtime Doctor. Request paths read it without waiting on
 * a CLI: an expired report stays in use while one background probe replaces it.
 */
export function createRuntimeDoctorCache<Report>({
  maxAgeMs,
  probe,
  checking,
}: {
  maxAgeMs: number;
  probe: () => Promise<Report>;
  /** The report that `read` returns before the first probe finishes. */
  checking: () => Report;
}) {
  let cached: { report: Report; expiresAt: number } | null = null;
  let inFlight: Promise<Report> | null = null;
  // Each probe gets a number. Only the newest one may fill the cache.
  let generation = 0;

  const start = () => {
    const run = ++generation;
    const probing: Promise<Report> = probe().then(
      (report) => {
        // A probe that began before a fresh one is dropped: its answer predates the action.
        if (run !== generation) return inFlight ?? cached?.report ?? report;
        cached = { report, expiresAt: Date.now() + maxAgeMs };
        return report;
      },
      (error: unknown) => {
        if (run !== generation && inFlight) return inFlight;
        throw error;
      },
    );
    inFlight = probing;
    void probing
      .catch(() => undefined)
      .finally(() => {
        if (run === generation) inFlight = null;
      });
    return probing;
  };

  const refresh = ({ fresh = false }: { fresh?: boolean } = {}) =>
    fresh ? start() : (inFlight ?? start());

  const revalidate = () => {
    // A failed probe keeps the last report; the next read tries again.
    if (!cached || cached.expiresAt <= Date.now()) refresh().catch(() => undefined);
  };

  return {
    /** The last report, or `checking` before the first probe finishes. Never waits. */
    read(): Report {
      revalidate();
      return cached?.report ?? checking();
    },
    /** The last report. Waits only while the first probe runs. */
    load(): Promise<Report> {
      revalidate();
      return cached ? Promise.resolve(cached.report) : refresh();
    },
    /**
     * Starts a probe, or joins the one in flight. With `fresh` it always starts a new probe: use
     * it after an action, so a probe that began earlier cannot answer for the new state.
     */
    refresh,
  };
}
