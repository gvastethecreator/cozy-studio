import { useCallback, useEffect, useState } from 'react';
import { t, useT } from '../lib/i18n';
import { isImportTag } from '../lib/sourceTags';
import type {
  CatalogCollection,
  CatalogOrganizeInput,
  CatalogOrganizeResult,
  CatalogOrganizeHistoryEntry,
  CatalogTag,
} from '../packages/shared/src';
import { addToastToStore, removeToastFromStore } from '../contexts/toastStore';
import {
  CATALOG_ORGANIZATION_CHANGED,
  CATALOG_TAG_APPEARANCE_CHANGED,
  type CatalogTagAppearanceDetail,
  listCatalogCollections,
  listCatalogTags,
  organizeCatalogImages,
  undoCatalogOrganize,
  notifyCatalogOrganizationChanged,
} from '../services/studio-api/catalog';

const EMPTY_TAGS: CatalogTag[] = [];
const EMPTY_COLLECTIONS: CatalogCollection[] = [];

// The image viewer mounts several pickers and menus at once. They share one request per workspace
// instead of each asking the server; a change starts a new generation so no refresh reuses an old answer.
let organizationGeneration = 0;
if (typeof window !== 'undefined')
  window.addEventListener(CATALOG_ORGANIZATION_CHANGED, () => {
    organizationGeneration += 1;
  });
const pendingOrganization = new Map<
  string,
  Promise<[PromiseSettledResult<CatalogTag[]>, PromiseSettledResult<CatalogCollection[]>]>
>();

function loadCatalogOrganization(workspaceId: string) {
  const key = `${organizationGeneration}:${workspaceId}`;
  const pending = pendingOrganization.get(key);
  if (pending) return pending;
  const request =
    workspaceId === '@all'
      ? Promise.allSettled([
          listCatalogTags('@all', { scope: 'all' }),
          Promise.resolve(EMPTY_COLLECTIONS),
        ])
      : Promise.allSettled([listCatalogTags(workspaceId), listCatalogCollections(workspaceId)]);
  pendingOrganization.set(key, request);
  void request.then(() => pendingOrganization.delete(key));
  return request;
}

let organizeToastId: string | null = null;

export function summarizeOrganizeCounts(counts: CatalogOrganizeHistoryEntry['counts']) {
  const images = (count: number) => t('library.organize.imageCount', { count: String(count) });
  const parts = [
    ...Object.entries(counts.tagsAdded).map(([tag, count]) =>
      t('library.organize.addedTag', { tag, images: images(count) }),
    ),
    ...Object.entries(counts.tagsRemoved).map(([tag, count]) =>
      t('library.organize.removedTag', { tag, images: images(count) }),
    ),
  ];
  if (counts.collection?.added)
    parts.push(
      t('library.organize.addedCollection', {
        count: String(counts.collection.added),
        images: images(counts.collection.added),
        name: counts.collection.name,
      }),
    );
  if (counts.removedFrom?.removed)
    parts.push(
      t('library.organize.removedCollection', {
        count: String(counts.removedFrom.removed),
        images: images(counts.removedFrom.removed),
        name: counts.removedFrom.name,
      }),
    );
  return parts.join('; ');
}

const undoInFlight = new Set<string>();

/** Reverses one organize change, or several (newest first) that one action made together. */
export async function undoOrganization(operationIds: string | string[], summary: string) {
  const ids = typeof operationIds === 'string' ? [operationIds] : [...operationIds].reverse();
  const pending = ids.filter((id) => !undoInFlight.has(id));
  if (pending.length === 0) return;
  for (const id of pending) undoInFlight.add(id);
  try {
    let skipped = 0;
    let alreadyUndone = true;
    for (const operationId of pending) {
      const result = await undoCatalogOrganize(operationId);
      notifyCatalogOrganizationChanged(result);
      skipped += result.skippedImageIds.length;
      alreadyUndone &&= Boolean(result.alreadyUndone);
    }
    if (organizeToastId) removeToastFromStore(organizeToastId);
    organizeToastId = null;
    addToastToStore(
      skipped
        ? t(alreadyUndone ? 'catalog.undo.alreadySkipped' : 'catalog.undo.doneSkipped', {
            summary,
            count: skipped,
          })
        : t(alreadyUndone ? 'catalog.undo.already' : 'catalog.undo.done', { summary }),
      'success',
    );
  } catch (cause) {
    addToastToStore(cause instanceof Error ? cause.message : t('catalog.undoFailed'), 'error');
  } finally {
    for (const id of pending) undoInFlight.delete(id);
  }
}

function summarizeOrganizeResults(results: CatalogOrganizeResult[]) {
  const tagsAdded: Record<string, number> = {};
  const tagsRemoved: Record<string, number> = {};
  for (const result of results) {
    for (const [tag, ids] of Object.entries(result.tags.added))
      tagsAdded[tag] = (tagsAdded[tag] ?? 0) + ids.length;
    for (const [tag, ids] of Object.entries(result.tags.removed))
      tagsRemoved[tag] = (tagsRemoved[tag] ?? 0) + ids.length;
  }
  const [single] = results;
  return summarizeOrganizeCounts({
    tagsAdded,
    tagsRemoved,
    collection:
      results.length === 1 && single.collection
        ? { name: single.collection.name, added: single.collection.addedImageIds.length }
        : null,
    removedFrom:
      results.length === 1 && single.removedFrom
        ? { name: single.removedFrom.name, removed: single.removedFrom.removedImageIds.length }
        : null,
  });
}

/** One Undo toast for one user action, even when it changed several workspaces. */
function showOrganizeUndoToast(results: CatalogOrganizeResult[]) {
  const operationIds = results.flatMap((result) =>
    result.operationId ? [result.operationId] : [],
  );
  if (operationIds.length === 0) return;
  const summary = summarizeOrganizeResults(results);
  if (organizeToastId) removeToastFromStore(organizeToastId);
  organizeToastId = addToastToStore(summary, 'success', 8000, {
    label: t('library.organize.undo'),
    run: () => undoOrganization(operationIds, summary),
  });
}

export async function organizeWithUndo(input: Omit<CatalogOrganizeInput, 'source'>) {
  const result = await organizeCatalogImages({ ...input, source: 'ui' });
  notifyCatalogOrganizationChanged(result);
  showOrganizeUndoToast([result]);
  return result;
}

/**
 * Applies one tag change to images of several workspaces (All workspaces). The server organizes
 * one workspace per call, so this keeps the action whole on the client: a failed call reverses
 * the workspaces already changed and rethrows, and a single Undo reverses every workspace.
 */
export async function organizeAcrossWorkspacesWithUndo(
  groups: { workspaceId: string; imageIds: string[] }[],
  changes: Omit<CatalogOrganizeInput, 'source' | 'workspaceId' | 'imageIds'>,
) {
  const results: CatalogOrganizeResult[] = [];
  try {
    for (const group of groups) {
      const result = await organizeCatalogImages({ ...changes, ...group, source: 'ui' });
      notifyCatalogOrganizationChanged(result);
      results.push(result);
    }
  } catch (cause) {
    for (const done of [...results].reverse()) {
      if (!done.operationId) continue;
      try {
        notifyCatalogOrganizationChanged(await undoCatalogOrganize(done.operationId));
      } catch {
        /* The rethrown error below already tells the user the change failed. */
      }
    }
    throw cause;
  }
  showOrganizeUndoToast(results);
  return results;
}

export function useCatalogOrganization(workspaceId: string, enabled = true) {
  const { language } = useT();
  const [tags, setTags] = useState<CatalogTag[]>([]);
  const [collections, setCollections] = useState<CatalogCollection[]>([]);
  // Loading means this workspace has no result yet; background refreshes keep the current lists.
  const [loadedWorkspaceId, setLoadedWorkspaceId] = useState<string | null>(null);
  const [errors, setErrors] = useState({ tag: '', collection: '' });
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => {
    organizationGeneration += 1;
    setRevision((value) => value + 1);
  }, []);
  useEffect(() => {
    // The module listener already started a new generation, so these refetches share a request.
    const refetch = () => setRevision((value) => value + 1);
    window.addEventListener(CATALOG_ORGANIZATION_CHANGED, refetch);
    return () => window.removeEventListener(CATALOG_ORGANIZATION_CHANGED, refetch);
  }, []);
  useEffect(() => {
    // A color change patches the lists in place; counts and images stay as they are.
    const patchColors = (event: Event) => {
      const detail = (event as CustomEvent<CatalogTagAppearanceDetail>).detail;
      if (detail.workspaceId !== workspaceId) return;
      const colors = new Map(detail.tagColors.map((tag) => [tag.name, tag.color] as const));
      setTags((current) =>
        current.map((tag) =>
          colors.has(tag.name) ? { ...tag, color: colors.get(tag.name)! } : tag,
        ),
      );
    };
    window.addEventListener(CATALOG_TAG_APPEARANCE_CHANGED, patchColors);
    return () => window.removeEventListener(CATALOG_TAG_APPEARANCE_CHANGED, patchColors);
  }, [workspaceId]);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setErrors({ tag: '', collection: '' });
    void loadCatalogOrganization(workspaceId).then(([nextTags, nextCollections]) => {
      if (cancelled) return;
      // Keep recently used entries first. SQLite NOCASE only folds ASCII.
      const collator = new Intl.Collator(language);
      const byUseThenName = (
        a: CatalogTag | CatalogCollection,
        b: CatalogTag | CatalogCollection,
      ) =>
        (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? '') || collator.compare(a.name, b.name);
      setLoadedWorkspaceId(workspaceId);
      setTags(
        nextTags.status === 'fulfilled'
          ? nextTags.value.filter((tag) => !isImportTag(tag.name)).sort(byUseThenName)
          : [],
      );
      setCollections(
        nextCollections.status === 'fulfilled'
          ? [...nextCollections.value].sort(byUseThenName)
          : [],
      );
      setErrors({
        tag:
          nextTags.status === 'rejected'
            ? nextTags.reason instanceof Error
              ? nextTags.reason.message
              : t('catalog.loadTagsFailed')
            : '',
        collection:
          nextCollections.status === 'rejected'
            ? nextCollections.reason instanceof Error
              ? nextCollections.reason.message
              : t('catalog.loadCollectionsFailed')
            : '',
      });
    });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, enabled, revision, language]);
  return {
    tags: loadedWorkspaceId === workspaceId ? tags : EMPTY_TAGS,
    collections: loadedWorkspaceId === workspaceId ? collections : EMPTY_COLLECTIONS,
    errors,
    loading: enabled && loadedWorkspaceId !== workspaceId,
    refresh,
  };
}

/** An image's tags after an organize call, from the ids the result lists per tag. */
export function applyOrganizeResult(
  imageId: string,
  tags: string[],
  result: CatalogOrganizeResult,
) {
  const has = (byTag: Record<string, string[]>) =>
    Object.keys(byTag).filter((tag) => byTag[tag].includes(imageId));
  const removed = new Set(has(result.tags.removed));
  return [...new Set([...tags.filter((tag) => !removed.has(tag)), ...has(result.tags.added)])];
}
