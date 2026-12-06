import { useRef } from 'react';
import { useWorkspaceStore } from './workspaceStore';
import type { Session } from '../types';

/**
 * Keeps the objects of `previous` that did not change. A save answers with a fresh copy of the
 * whole session, so without this every result and piece looks new and every row repaints.
 */
export function shareStructure<T>(previous: unknown, next: T): T {
  if (Object.is(previous, next)) return next;
  if (Array.isArray(next)) {
    if (!Array.isArray(previous)) return next;
    const merged = next.map((item, index) => shareStructure(previous[index], item));
    return merged.length === previous.length &&
      merged.every((item, index) => item === previous[index])
      ? (previous as T)
      : (merged as T);
  }
  if (next && typeof next === 'object') {
    if (!previous || typeof previous !== 'object' || Array.isArray(previous)) return next;
    const before = previous as Record<string, unknown>;
    const keys = Object.keys(next);
    const merged: Record<string, unknown> = {};
    for (const key of keys) merged[key] = shareStructure(before[key], (next as any)[key]);
    return keys.length === Object.keys(before).length &&
      keys.every((key) => merged[key] === before[key])
      ? (previous as T)
      : (merged as T);
  }
  return next;
}

const findCurrent = (state: ReturnType<typeof useWorkspaceStore.getState>): Session | null =>
  state.workspaces
    .find((workspace) => workspace.id === state.activeWorkspaceId)
    ?.sessions.find((session) => session.id === state.currentSessionId) ?? null;

/** The session on screen, read now. For handlers; a component subscribes with the hooks below. */
export const getCurrentSession = (): Session | null => findCurrent(useWorkspaceStore.getState());

/**
 * One piece of the session on screen, subscribed to the workspace store only. A save answers with
 * a fresh copy of the session, but a part that did not change keeps its identity, so a component
 * that reads only that part, or a `memo` row, does not repaint.
 */
export function useCurrentSessionSelect<T>(pick: (session: Session | null) => T): T {
  const kept = useRef<T | undefined>(undefined);
  return useWorkspaceStore((state) => {
    kept.current = shareStructure(kept.current, pick(findCurrent(state)));
    return kept.current as T;
  });
}

const whole = (session: Session | null) => session;

/** The whole session on screen, with the identity of what a save did not change. */
export const useCurrentSession = (): Session | null => useCurrentSessionSelect(whole);
