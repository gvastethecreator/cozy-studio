import { useCallback, useEffect, useRef } from 'react';
import type { ImageGenerationConfig } from '../types';
import { nextDraftRevision } from '../utils/idb';
import { registerDraftInputs } from '../services/studio-api/jobs';
import { StudioApiError } from '../services/studio-api/http';

type Drafts = Record<string, ImageGenerationConfig>;

function inputKeys(drafts: Drafts) {
  const keys = new Set<string>();
  for (const draft of Object.values(drafts)) {
    if (!Array.isArray(draft?.attachments)) continue;
    for (const input of draft.attachments) {
      for (const location of [input?.localPath, input?.sourceUrl, input?.dataUrl]) {
        if (typeof location !== 'string' || /^(?:data|blob):/i.test(location)) continue;
        if (location !== input?.localPath && !/^(?:https?:\/\/[^/]+)?\/library\//i.test(location))
          continue;
        const file = location.split(/[?#]/, 1)[0]!.replaceAll('\\', '/');
        const match =
          /(?:^|\/)\.studio\/(?:inputs|references\/(content|imports))\/([a-f0-9]{64})\.(png|jpe?g|gif|webp)$/i.exec(
            file,
          );
        if (!match) continue;
        const [, folder, hash, extension] = match;
        keys.add((folder ? `${folder}/${hash}.${extension}` : hash!).toLowerCase());
      }
    }
  }
  return [...keys].sort();
}

// Reuse the first vacant slot across reloads without ever sharing one with a live tab.
async function acquireSlot(signal: AbortSignal) {
  if (!navigator.locks) return crypto.randomUUID();
  for (let id = 1; !signal.aborted; id++) {
    const slot = String(id);
    const acquired = await new Promise<boolean>((resolve, reject) => {
      void navigator.locks
        .request('studio-drafts-' + slot, { ifAvailable: true }, async (lock) => {
          resolve(Boolean(lock));
          if (lock && !signal.aborted)
            await new Promise<void>((release) =>
              signal.addEventListener('abort', () => release(), { once: true }),
            );
        })
        .catch(reject);
    });
    if (acquired) return slot;
  }
  throw signal.reason;
}

interface Pending {
  keys: string[];
  identity?: { profile: string; revision: number; slot: string };
  saved: boolean;
  reserved: boolean;
}

function trackInputs(signal: AbortSignal) {
  let slot: string | undefined;
  let latest: Pending | undefined;
  const queue: Pending[] = [];
  let busy = false;
  let retry: number | undefined;

  async function flush() {
    if (busy || signal.aborted || !queue.length) return;
    busy = true;
    window.clearTimeout(retry);
    try {
      while (!signal.aborted && queue.length) {
        const item = queue[0]!;
        if (!item.identity) {
          slot ??= await acquireSlot(signal);
          const revision = await nextDraftRevision(item.keys.length > 0);
          if (!revision) {
            queue.shift();
            continue;
          }
          item.identity = { ...revision, slot };
        }
        if (signal.aborted) return;
        if (!item.reserved) {
          await registerDraftInputs({ ...item.identity, references: item.keys });
          item.reserved = true;
        }
        // A superseded write stays protected until a newer save is confirmed.
        if (item === latest) {
          if (!item.saved || signal.aborted) return;
          await registerDraftInputs({ ...item.identity, references: null });
        }
        queue.shift();
      }
    } catch (error) {
      if (error instanceof StudioApiError && [400, 409, 413].includes(error.status)) {
        // Neither a malformed nor a superseded revision can be repaired by replaying it.
        queue.shift();
        if (queue.length) queueMicrotask(() => void flush());
        return;
      }
      if (!signal.aborted) retry = window.setTimeout(() => void flush(), 30_000);
    } finally {
      busy = false;
    }
  }
  window.addEventListener('online', flush, { signal });
  signal.addEventListener('abort', () => window.clearTimeout(retry), { once: true });

  return (drafts: Drafts) => {
    const keys = inputKeys(drafts);
    if (!latest || keys.join() !== latest.keys.join()) {
      latest = { keys, saved: false, reserved: false };
      // Keep an in-flight retry immutable. Combine unsent reservations behind it,
      // retaining each distinct key once until the newest local write succeeds.
      if (queue.length > 2) {
        const keys = [...new Set(queue.splice(1).flatMap((item) => item.keys))];
        queue.push({ keys, saved: false, reserved: false });
      }
      queue.push(latest);
      void flush();
    }
    const item = latest;
    return () => {
      if (item.saved) return;
      item.saved = true;
      if (item.reserved) void flush();
    };
  };
}

export function useDraftInputRegistration() {
  const observe = useRef<ReturnType<typeof trackInputs> | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    observe.current = trackInputs(controller.signal);
    return () => controller.abort();
  }, []);
  return useCallback((drafts: Drafts) => observe.current?.(drafts), []);
}
