import { useSyncExternalStore } from 'react';
import type {
  CodeExtensionListItem,
  CodeExtensionsResponse,
  ExtensionViewHandoff,
} from '../packages/shared/src/extensionApi/api';
import { listCodeExtensions } from '../services/studio-api/codeExtensions';
import { getLanguage } from './i18n';
import { setExtensionRecipeIds } from './recipeIds';

// The code extensions Studio knows about (ADR 0016), shared by the rail, the extension view and
// Settings → Extensions. It loads once on first use and again after each change.

let extensions: readonly CodeExtensionListItem[] = [];
let workflowLabels = new Map<string, CodeExtensionListItem['workflows'][number]['labels']>();
let keptData: CodeExtensionsResponse['keptData'] = [];
let loading: Promise<void> | null = null;
let loadedOnce = false;
const listeners = new Set<() => void>();

export function refreshCodeExtensions() {
  loading = listCodeExtensions()
    .then((response) => {
      extensions = response.extensions;
      keptData = response.keptData;
      loadedOnce = true;
      // The enabled owner of a recipe id names it.
      workflowLabels = new Map();
      for (const extension of [...extensions].sort(
        (a, b) => Number(b.state === 'enabled') - Number(a.state === 'enabled'),
      ))
        for (const workflow of extension.workflows)
          if (!workflowLabels.has(workflow.recipeId))
            workflowLabels.set(workflow.recipeId, workflow.labels);
      setExtensionRecipeIds(workflowLabels.keys());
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

/** The list outside React, loaded at least once (for example when a generation starts). */
export async function currentCodeExtensions() {
  if (!loadedOnce) await (loading ?? refreshCodeExtensions());
  return extensions;
}

/**
 * The title an installed extension gives a recipe id, in the Studio language, from its manifest
 * (ADR 0019); null when no installed extension declares it.
 */
export function extensionWorkflowTitle(recipeId: unknown): string | null {
  const labels = typeof recipeId === 'string' ? workflowLabels.get(recipeId) : undefined;
  return labels ? extensionWorkflowLabel({ labels }, getLanguage()).title : null;
}

/** A workflow's manifest label in a language, English when it has none. */
export function extensionWorkflowLabel(
  workflow: Pick<CodeExtensionListItem['workflows'][number], 'labels'>,
  language: string,
) {
  return (language === 'es' ? workflow.labels.es : undefined) ?? workflow.labels.en;
}

/** The workflow an enabled extension declares for a recipe id, from the loaded list. */
export function enabledExtensionWorkflow(recipeId: string | null | undefined) {
  if (!recipeId) return null;
  for (const extension of extensions)
    if (extension.state === 'enabled') {
      const workflow = extension.workflows.find((item) => item.recipeId === recipeId);
      if (workflow) return workflow;
    }
  return null;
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

/** Enabled extensions with a view and at least one Library action (ADR 0016 → Library actions). */
export function libraryActionExtensions(list: readonly CodeExtensionListItem[]) {
  return list.filter(
    (extension) =>
      extension.state === 'enabled' && extension.ui !== null && extension.libraryActions.length > 0,
  );
}

// The latest Library handoff per extension. The view may not be mounted yet: it reads the
// handoff when it renders, and a new `id` tells it the handoff is new.
const handoffs = new Map<string, ExtensionViewHandoff>();
const handoffListeners = new Set<() => void>();
let nextHandoffId = 0;

/** Opens an extension's view with the selected images or one workspace. Nothing runs by itself. */
export function openExtensionView(extensionId: string, handoff: Omit<ExtensionViewHandoff, 'id'>) {
  handoffs.set(extensionId, { ...handoff, id: ++nextHandoffId });
  for (const listener of handoffListeners) listener();
  const hash = `#${extensionViewId(extensionId)}`;
  if (window.location.hash !== hash) window.location.hash = hash;
}

export function useExtensionHandoff(extensionId: string) {
  return useSyncExternalStore(
    (listener) => {
      handoffListeners.add(listener);
      return () => handoffListeners.delete(listener);
    },
    () => handoffs.get(extensionId),
  );
}
