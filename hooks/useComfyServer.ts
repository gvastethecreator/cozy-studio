import { useEffect, useSyncExternalStore } from 'react';
import type { ComfyServerState } from '../packages/shared/src/comfyServer';
import { COMFY_LAUNCHER_EVENT } from '../packages/shared/src/extensionApi/comfyLauncher';
import { getComfyServer } from '../services/studio-api/comfyLauncher';
import { createStudioEventStream } from '../services/studioEventSource';

// One ComfyUI state for the status bar, Create's button and the embedded view. It reads on the
// launcher's events, on focus and when asked, and now and then while the window is visible: a
// ComfyUI started or closed outside Studio sends no event.

const CHECK_MS = 20_000;

let state: ComfyServerState | null = null;
const listeners = new Set<() => void>();
let reading: Promise<void> | null = null;
/** Reads asked for while one runs; `detect` when they must detect installs again. */
let queued: { detect: boolean; reads: number } | null = null;
let disconnect: (() => void) | null = null;

export function preloadComfyServer() {
  return getComfyServer(false)
    .then((next) => {
      state = next;
      for (const listener of listeners) listener();
    })
    .catch(() => undefined);
}

export function refreshComfyServer(detect = false, reads = 1) {
  void readComfyServer(detect, reads);
}

/** The manual check stays busy through any detection queued behind an earlier read. */
export function detectComfyServer() {
  return readComfyServer(true, 1);
}

function readComfyServer(detect: boolean, reads: number): Promise<void> {
  if (reading) {
    queued = {
      detect: detect || queued?.detect === true,
      reads: Math.max(reads, queued?.reads ?? 0),
    };
    return reading;
  }
  // Reads after this one run one after the other: they are not merged into one.
  if (reads > 1) queued = { detect: false, reads: reads - 1 };
  reading = getComfyServer(detect)
    .then(
      (next) => {
        state = next;
        for (const listener of listeners) listener();
      },
      // Studio is away: keep what it last said, so an open ComfyUI stays on screen.
      () => undefined,
    )
    .finally(() => {
      reading = null;
      const next = queued;
      queued = null;
      if (next) return readComfyServer(next.detect, next.reads);
    });
  return reading;
}

/**
 * A provider's own check disagrees with the shared state. The server keeps a silent ComfyUI for one
 * read, so it asks twice and every surface agrees.
 */
export function recheckComfyServer() {
  refreshComfyServer(false, 2);
}

function connect() {
  const stream = createStudioEventStream();
  const off = stream.onEvent?.((event) => {
    const { type, payload } = event as { type?: string; payload?: { state?: string } };
    if (type === COMFY_LAUNCHER_EVENT) refreshComfyServer();
    // New model files can complete a provider, so its files are checked again.
    if (type === 'comfy.models' && payload?.state === 'done') refreshComfyServer(true);
  });
  const visible = () => document.visibilityState === 'visible';
  const look = () => {
    if (visible()) refreshComfyServer();
  };
  const timer = window.setInterval(look, CHECK_MS);
  window.addEventListener('focus', look);
  document.addEventListener('visibilitychange', look);
  refreshComfyServer(true);
  return () => {
    off?.();
    stream.close();
    window.clearInterval(timer);
    window.removeEventListener('focus', look);
    document.removeEventListener('visibilitychange', look);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  disconnect ??= connect();
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    disconnect?.();
    disconnect = null;
  };
}

export function useComfyServer() {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => null,
  );
}

/** Reads again each time `open` turns on, detecting installs anew. */
export function useComfyServerRefresh(open: boolean) {
  useEffect(() => {
    if (open) refreshComfyServer(true);
  }, [open]);
}
