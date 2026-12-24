import { useEffect, useSyncExternalStore } from 'react';
import type { StoreGift } from '../packages/shared/src/store';
import { dismissGift, getGift, lookForGift, prepareGift } from '../services/studio-api/store';
import { giftsAvailable, useGiftsAvailable } from './usePackStore';

const PROGRESS_POLL_MS = 300;

// The gift of this page. Studio asks for it once; it never appears in the middle of the work.
let gift: StoreGift | null = null;
let asked = false;
let looked = false;
const listeners = new Set<() => void>();

export function setGift(next: StoreGift | null) {
  gift = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The gift that waits in the status bar, or null. */
export function useGift(enabled: boolean) {
  const available = useGiftsAvailable() && enabled;
  const value = useSyncExternalStore(
    subscribe,
    () => gift,
    () => null,
  );
  useEffect(() => {
    if (!available || asked) return;
    asked = true;
    getGift()
      .then((answer) => setGift(answer.gift))
      .catch(() => undefined);
  }, [available]);
  return available ? value : null;
}

/** The person opened the list of packs: Studio reads the gift file for its next start. */
export async function lookForNextGift() {
  if (looked || !giftsAvailable()) return;
  looked = true;
  await lookForGift().catch(() => undefined);
}

export async function hideGift() {
  setGift(null);
  await dismissGift().catch(() => undefined);
}

/** Brings the pack to this computer and follows it. Resolves when it is here or when it stopped. */
export async function bringGift(signal: AbortSignal) {
  let next = (await prepareGift()).gift;
  while (!signal.aborted) {
    setGift(next);
    if (next?.phase !== 'downloading') return next;
    await new Promise((resolve) => setTimeout(resolve, PROGRESS_POLL_MS));
    if (signal.aborted) return null;
    next = (await getGift('state')).gift;
  }
  return null;
}
