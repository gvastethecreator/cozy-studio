import { useSyncExternalStore } from 'react';
import type {
  CodeExtensionListItem,
  CodeExtensionsResponse,
} from '../packages/shared/src/extensionApi/api';
import { listCodeExtensions } from '../services/studio-api/codeExtensions';

// The code extensions Studio knows about (ADR 0016), shared by the rail, the extension view and
// Settings → Extensions. It loads once on first use and again after each change.

let extensions: readonly CodeExtensionListItem[] = [];
let keptData: CodeExtensionsResponse['keptData'] = [];
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function refreshCodeExtensions() {
  loading = listCodeExtensions()
    .then((response) => {
      extensions = response.extensions;
      keptData = response.keptData;
      for (const listener of listeners) listener();
    })
    .catch(() => undefined)
    .finally(() => {
      loading = null;
    });
  return loading;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1 && !loading) void refreshCodeExtensions();
  return () => listeners.delete(listener);
}

export function useCodeExtensions() {
  return useSyncExternalStore(subscribe, () => extensions);
}

/** Data folders of code extensions that are no longer installed. */
export function useCodeExtensionKeptData() {
  return useSyncExternalStore(subscribe, () => keptData);
}

/** Hash route of an extension's view (`#ext/<id>`). */
export const EXTENSION_VIEW_PREFIX = 'ext/';
export type ExtensionViewId = `ext/${string}`;
const EXTENSION_ID = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;

export function isExtensionView(view: string): view is ExtensionViewId {
  return view.startsWith(EXTENSION_VIEW_PREFIX) && EXTENSION_ID.test(view.slice(4));
}

export function extensionViewId(id: string): ExtensionViewId {
  return `${EXTENSION_VIEW_PREFIX}${id}`;
}
