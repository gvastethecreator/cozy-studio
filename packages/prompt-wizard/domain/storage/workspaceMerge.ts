interface ReportSession {
  id: string;
  updatedAt?: number;
  isAnalyzed?: boolean;
  technicalAnalysis?: string | null;
  analysisProvenance?: { analyzedAt?: number };
  results?: readonly unknown[];
}

interface WorkspaceSnapshot<T extends ReportSession> {
  id: string;
  sessions: T[];
  deletedSessionIds?: readonly string[];
  revivedSessionIds?: readonly string[];
}

function sessionHasReport(session: ReportSession): boolean {
  return Boolean(
    session.isAnalyzed ||
    session.technicalAnalysis ||
    session.analysisProvenance ||
    (session.results && session.results.length > 0),
  );
}

function reportTime(session: ReportSession): number {
  const analyzedAt = session.analysisProvenance?.analyzedAt;
  if (typeof analyzedAt === 'number' && Number.isFinite(analyzedAt)) return analyzedAt;
  return session.updatedAt || 0;
}

function keepReport<T extends ReportSession>(stored: T, incoming: T): T {
  if (stored.id !== incoming.id) return incoming;
  const storedHasReport = sessionHasReport(stored);
  const incomingHasReport = sessionHasReport(incoming);
  if (storedHasReport && !incomingHasReport) return stored;
  if (storedHasReport && incomingHasReport && reportTime(stored) > reportTime(incoming))
    return stored;
  return incoming;
}

/**
 * A stale full snapshot must not drop another writer's session or move its report.
 * An intentional delete records the session id. That tombstone wins over a stale copy.
 * Restoring the session sends its id in revivedSessionIds and clears the tombstone.
 * A delete in this same write wins over a revive flag still carried on that snapshot.
 */
export function mergeWorkspaceSnapshot<T extends WorkspaceSnapshot<ReportSession>>(
  stored: T,
  incoming: T,
): T {
  if (stored.id !== incoming.id) return incoming;
  const tombstones = new Set<string>([
    ...(stored.deletedSessionIds ?? []),
    ...(incoming.deletedSessionIds ?? []),
  ]);
  const deletedNow = new Set(incoming.deletedSessionIds ?? []);
  for (const id of incoming.revivedSessionIds ?? []) {
    if (!deletedNow.has(id)) tombstones.delete(id);
  }
  const storedSessions = new Map(stored.sessions.map((session) => [session.id, session]));
  const seen = new Set<string>();
  const sessions: T['sessions'] = [];
  for (const session of incoming.sessions) {
    if (tombstones.has(session.id)) continue;
    seen.add(session.id);
    const previous = storedSessions.get(session.id);
    sessions.push(previous ? keepReport(previous, session) : session);
  }
  for (const previous of stored.sessions) {
    if (!seen.has(previous.id) && !tombstones.has(previous.id)) sessions.push(previous);
  }
  const merged = { ...incoming, sessions };
  delete merged.revivedSessionIds;
  if (tombstones.size > 0) merged.deletedSessionIds = [...tombstones];
  else delete merged.deletedSessionIds;
  return merged;
}
