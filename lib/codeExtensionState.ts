import type { StudioExtensionListItem } from '../packages/shared/src/extensionUsage';
import { useCallback, useSyncExternalStore } from 'react';
import type {
  CodeExtensionListItem,
  CodeExtensionsResponse,
  ExtensionViewHandoff,
  ExtensionViewLink,
} from '../packages/shared/src/extensionApi/api';
import {
  type ExtensionViewAction,
  extensionWorkflowLabel,
  localizeExtension,
} from '../packages/shared/src/extensionApi/manifest';
import {
  findWorkflowLabel,
  workflowLabelTitle,
  type WorkflowLabel,
  type WorkflowLabels,
} from '../packages/shared/src/extensionApi/workflowLabels';
import { addToastToStore } from '../contexts/toastStore';
import { enableCodeExtension, listCodeExtensions } from '../services/studio-api/codeExtensions';
import { getLanguage, t, useT } from './i18n';
import { getExtensionRecipe, setExtensionRecipes } from './recipeIds';

// The code extensions Studio knows about (ADR 0016), shared by the rail, the extension view and
// Settings → Extensions. It loads once on first use and again after each change.

let extensions: readonly StudioExtensionListItem[] = [];
let invalid: CodeExtensionsResponse['invalid'] = [];
let keptData: CodeExtensionsResponse['keptData'] = [];
let workflowLabels: WorkflowLabels = {};
let loading: Promise<void> | null = null;
let loadedOnce = false;
let requestSequence = 0;
const listeners = new Set<() => void>();

export async function enableReviewedExtension(...args: Parameters<typeof enableCodeExtension>) {
  const extension = await enableCodeExtension(...args);
  if (extension.missingRuns?.length) {
    addToastToStore(
      t('extensions.missingRunImages', {
        label: extension.title,
        runs: extension.missingRuns.join(', '),
      }),
      'warning',
      12000,
    );
  }
  return extension;
}

export function refreshCodeExtensions() {
  const sequence = ++requestSequence;
  loading = listCodeExtensions()
    .then((response) => {
      if (sequence !== requestSequence) return;
      extensions = response.extensions;
      if (response.previousSearchIndex) {
        try {
          const key = 'cozy-image-search-offer';
          if (!localStorage.getItem(key) && !extensions.some((item) => item.librarySearch))
            addToastToStore(t('library.similar.offer'), 'info', 15000);
          localStorage.setItem(key, '1');
        } catch {
          /* Private browsing can block persistent notices. */
        }
      }
      for (const id of handoffs.keys()) if (!enabledView(id)) handoffs.delete(id);
      if (dock && !enabledView(dock.extensionId)) closeExtensionDock();
      keptData = response.keptData;
      invalid = response.invalid;
      workflowLabels = response.workflowLabels ?? {};
      loadedOnce = true;
      setExtensionRecipes(extensions);
      for (const listener of listeners) listener();
    })
    .catch(() => undefined)
    .finally(() => {
      if (sequence === requestSequence) loading = null;
    });
  return loading;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1 && !loading) void refreshCodeExtensions();
  return () => listeners.delete(listener);
}

// Every reader gets the titles in the interface language; the list keeps its identity until the
// extensions or the language change.
let shown: { from: typeof extensions; language: string; list: typeof extensions } | null = null;

function extensionsIn(language: string) {
  if (shown?.from !== extensions || shown.language !== language)
    shown = {
      from: extensions,
      language,
      list: extensions.map((extension) => localizeExtension(extension, language)),
    };
  return shown.list;
}

export function useCodeExtensions() {
  const { language } = useT();
  return useSyncExternalStore(subscribe, () => extensionsIn(language));
}

/** Names an extension that another answer mentions by id, in the interface language. */
export function useExtensionTitle() {
  const list = useCodeExtensions();
  return useCallback(
    (id: string, fallback: string) => list.find((item) => item.id === id)?.title ?? fallback,
    [list],
  );
}

/** The list outside React, loaded at least once (for example when a generation starts). */
export async function currentCodeExtensions() {
  if (!loadedOnce) await (loading ?? refreshCodeExtensions());
  return extensionsIn(getLanguage());
}

/**
 * The title an installed extension gives a recipe id, in the Studio language, from its manifest
 * (ADR 0019); null when no installed extension declares it.
 */
export function extensionWorkflowTitle(recipeId: unknown): string | null {
  const entry = getExtensionRecipe(recipeId);
  if (entry) return extensionWorkflowLabel(entry.workflow, getLanguage()).title;
  const cached = cachedWorkflowLabel(recipeId);
  return cached ? workflowLabelTitle(cached, getLanguage()) : null;
}

/** The last label Studio saw for a workflow id, also after its extension was removed. */
export function cachedWorkflowLabel(recipeId: unknown): WorkflowLabel | null {
  return typeof recipeId === 'string' ? findWorkflowLabel(workflowLabels, recipeId) : null;
}

export function useInvalidExtensionFolders() {
  return useSyncExternalStore(subscribe, () => invalid);
}

/** Data folders of code extensions that are no longer installed. */
export function useCodeExtensionKeptData() {
  return useSyncExternalStore(subscribe, () => keptData);
}

export function enabledView(id: string) {
  return extensions.find((item) => item.id === id && item.ui && item.state === 'enabled');
}

export function extensionActions(
  list: readonly CodeExtensionListItem[],
  placement: ExtensionViewAction['placements'][number],
) {
  return list.flatMap((extension) =>
    extension.state === 'enabled' && extension.ui
      ? (extension.viewActions ?? [])
          .filter((action) => action.placements.includes(placement))
          .map((action) => ({ extension, action, label: action.labels[getLanguage()] }))
      : [],
  );
}

type Dock = { extensionId: string; handoff: ExtensionViewHandoff };
let dock: Dock | null = null;
const dockListeners = new Set<() => void>();
function setDock(next: Dock | null) {
  dock = next;
  for (const listener of dockListeners) listener();
}
export const closeExtensionDock = () => setDock(null);
export function useExtensionDock() {
  return useSyncExternalStore(
    (listener) => {
      dockListeners.add(listener);
      return () => dockListeners.delete(listener);
    },
    () => dock,
  );
}
export function runExtensionAction(
  extensionId: string,
  actionId: string,
  context: Omit<ExtensionViewHandoff, 'id' | 'action'> = {},
) {
  const extension = enabledView(extensionId);
  const action = extension?.viewActions?.find((item) => item.id === actionId);
  if (!action) return false;
  const input = { ...context, action: action.id };
  if (action.target === 'dock')
    setDock({ extensionId, handoff: { ...input, id: ++nextHandoffId } });
  else openExtensionView(extensionId, input);
  return true;
}

const LINK_ID = /^[a-zA-Z0-9_-]{1,128}$/;
export function extensionHash(id: string, link: ExtensionViewLink = {}) {
  if (!EXTENSION_ID.test(id)) throw new Error('Invalid extension id');
  const params = new URLSearchParams();
  for (const key of ['project', 'session'] as const) {
    const value = link[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || !LINK_ID.test(value)) throw new Error('Invalid view link');
    params.set(key, value);
  }
  return '#' + extensionViewId(id) + (params.size ? '?' + params.toString() : '');
}
export function parseExtensionHash(hash: string) {
  if (!hash.startsWith('ext/') && !hash.startsWith('#ext/')) return;
  const [view, query, extra] = hash.replace(/^#/, '').split('?');
  if (extra !== undefined) return;
  if (!isExtensionView(view)) return;
  const link: ExtensionViewLink = {};
  for (const [key, value] of new URLSearchParams(query)) {
    if ((key !== 'project' && key !== 'session') || link[key] !== undefined || !LINK_ID.test(value))
      return;
    link[key] = value;
  }
  return { view, link };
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

/**
 * Code extensions that ship in the beta still being polished: their rail entry and view title
 * carry the beta badge. First-party list, like the host's organizer plan migration; an extension
 * cannot declare this itself, because the badge must show on the versions already installed.
 */
export const BETA_EXTENSION_IDS: ReadonlySet<string> = new Set(['cozy.organizer']);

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
