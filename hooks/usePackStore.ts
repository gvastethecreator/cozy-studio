import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type {
  StoreErrorCode,
  StoreGiftOffer,
  StorePack,
  StoreState,
} from '../packages/shared/src/store';
import { storeErrorCode, storeFailureText } from '../lib/storeCopy';
import { getStoreState, listStoreGifts, listStorePacks } from '../services/studio-api/store';

export type PackStore = NonNullable<StoreState['store']>;

interface StoreFeatures {
  store: boolean;
  gifts: boolean;
  /** The person can hide the links. */
  links: boolean;
}

// The settings, which every page reads anyway, say what this Studio has. Most have neither a store
// nor a gift address: then nothing here asks for anything.
let features: StoreFeatures = { store: false, gifts: false, links: false };
const NOTHING: StoreState = { store: null };
let current = NOTHING;
let asked: Promise<StoreState> | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Tells every surface what the settings of this Studio say about a store and gifts. */
export function setStoreFeatures(next: StoreFeatures) {
  if (JSON.stringify(next) === JSON.stringify(features)) return;
  const first = next.store && !features.store;
  features = next;
  for (const listener of listeners) listener();
  if (first) void readPackStore();
}

export function refreshPackStore() {
  if (!features.store) return Promise.resolve(NOTHING);
  asked = getStoreState()
    .then((state) => {
      if (JSON.stringify(state) !== JSON.stringify(current)) {
        current = state;
        for (const listener of listeners) listener();
      }
      return current;
    })
    .catch(() => {
      asked = null;
      return current;
    });
  return asked;
}

/** The answer of this page, asked once. */
const readPackStore = () => asked ?? refreshPackStore();

/** The pack store of this Studio, or null when it has none. Then nothing about it shows. */
export const usePackStore = () =>
  useSyncExternalStore(
    subscribe,
    () => current,
    () => NOTHING,
  ).store;

/**
 * The plain address of the store for a link, or null. It carries nothing about the person or
 * about what they looked for.
 */
export function useStoreLink() {
  const store = usePackStore();
  const show = useSyncExternalStore(
    subscribe,
    () => features.links,
    () => false,
  );
  return show ? (store?.url ?? null) : null;
}

export const openStore = (url: string) => void window.open(url, '_blank', 'noopener,noreferrer');

/** Whether this Studio has a gift address. */
export const giftsAvailable = () => features.gifts;
export const useGiftsAvailable = () => useSyncExternalStore(subscribe, giftsAvailable, () => false);

const CONNECT_POLL_MS = 1_500;
const PROGRESS_POLL_MS = 500;

/** Follows a sign-in that goes on in the browser. */
export function useStoreConnecting(store: PackStore | null, onConnected: () => void) {
  const connecting = Boolean(store?.connecting);
  const account = store?.account;
  const waited = useRef(false);
  const done = useRef(onConnected);
  done.current = onConnected;
  useEffect(() => {
    if (!connecting) return;
    waited.current = true;
    const timer = window.setInterval(() => void refreshPackStore(), CONNECT_POLL_MS);
    return () => window.clearInterval(timer);
  }, [connecting]);
  useEffect(() => {
    if (connecting || !waited.current) return;
    waited.current = false;
    if (account === 'connected') done.current();
  }, [connecting, account]);
}

interface StoreList {
  packs: StorePack[] | null;
  gifts: StoreGiftOffer[];
  stale: StoreErrorCode | null;
  error: string | null;
}

/**
 * The person's packs and the gifts that wait for them. Studio asks the store when the list opens
 * and when the window comes back, never in the background.
 */
export function useStorePacks(onInstalled: () => void) {
  const [list, setList] = useState<StoreList>({ packs: null, gifts: [], stale: null, error: null });
  const [loading, setLoading] = useState(false);
  const installed = useRef(onInstalled);
  installed.current = onInstalled;
  const running = useRef(false);
  const last = useRef<StorePack[]>([]);

  const show = useCallback((packs: StorePack[]) => {
    const finished = packs.some(
      (pack) =>
        pack.installedVersion &&
        last.current.some(
          (before) =>
            before.id === pack.id &&
            before.installedVersion !== pack.installedVersion &&
            before.version === pack.version,
        ),
    );
    last.current = packs;
    setList((before) => ({ ...before, packs }));
    if (finished) installed.current();
  }, []);

  const refresh = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setLoading(true);
    try {
      const { packs, stale } = await listStorePacks();
      // A gift that cannot be read must not hide the packs.
      const gifts = stale ? [] : await listStoreGifts().catch(() => []);
      show(packs);
      setList((before) => ({ ...before, gifts, stale, error: null }));
    } catch (reason) {
      const code = storeErrorCode(reason);
      if (code !== 'signed_out')
        setList((before) => ({ ...before, error: storeFailureText(reason) }));
    } finally {
      running.current = false;
      setLoading(false);
      // The answer can say that the store no longer knows this Studio.
      void refreshPackStore();
    }
  }, [show]);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  const busy = list.packs?.some((pack) => pack.install) ?? false;
  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => {
      listStorePacks(true)
        .then(({ packs }) => show(packs))
        .catch(() => undefined);
    }, PROGRESS_POLL_MS);
    return () => window.clearInterval(timer);
  }, [busy, show]);

  return { ...list, loading, refresh, show };
}
