import {
  CatalogOrganizeConflict,
  CatalogOrganizeError,
  MAX_CATALOG_COLLECTION_NAME,
} from '../../../shared/src/catalogCollections';
import { MAX_CATALOG_TAGS, normalizeImageHashtag } from '../../../shared/src/catalogTags';
import type {
  OrganizerPlan,
  OrganizerPlanEngine,
  OrganizerPlanGroup,
} from '../../../shared/src/organizer';
import type { CozyCatalogAccess, OrganizerCatalogImageSummary } from './cozyCatalog';
import { LibraryError } from './errors';
import type { LocalLibrary } from './library';

const MAX_ORGANIZE_BATCH = 100;
/** Images one Organizer plan may cover (agent run, Suggest or an MCP proposal). */
export const MAX_ORGANIZER_IMAGES = 500;
/**
 * Studio keeps the newest 100 organize changes per workspace. A run must stay under that so its
 * oldest batch can still be undone when the run finishes.
 */
const MAX_RUN_OPERATIONS_PER_WORKSPACE = 90;
/** Extra tags one image may get on top of its group's tags. */
const MAX_IMAGE_EXTRA_TAGS = 5;
const CONTROL_CHAR = /[\u0000-\u001f\u007f]/u;

type Record_ = Record<string, unknown>;

const isRecord = (value: unknown): value is Record_ =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const requiredId = (value: unknown, label: string): string => {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 200 ||
    CONTROL_CHAR.test(value)
  ) {
    throw new LibraryError('invalid', 'payload', { detail: `${label} is not valid.` });
  }
  return value.trim();
};

const optionalString = (value: unknown, label: string, maxLen: number): string | null => {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || CONTROL_CHAR.test(value)) {
    throw new LibraryError('invalid', 'payload', { detail: `${label} is not valid.` });
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
};

function sanitizeCollectionName(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || CONTROL_CHAR.test(value)) {
    throw new LibraryError('invalid', 'payload', { detail: 'Collection name is not valid.' });
  }
  const trimmed = value.trim();
  if (trimmed.length > MAX_CATALOG_COLLECTION_NAME) {
    throw new LibraryError('invalid', 'payload', {
      detail: `Collection names can have up to ${MAX_CATALOG_COLLECTION_NAME} characters.`,
    });
  }
  return trimmed;
}

function sanitizeTags(value: unknown, max = MAX_CATALOG_TAGS): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) {
    throw new LibraryError('invalid', 'payload', {
      detail: `Use an array of up to ${max} tags.`,
    });
  }
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (typeof raw !== 'string') {
      throw new LibraryError('invalid', 'payload', { detail: 'Tags must be strings.' });
    }
    try {
      const tag = normalizeImageHashtag(raw);
      if (!seen.has(tag)) {
        seen.add(tag);
        normalized.push(tag);
      }
    } catch (error) {
      throw new LibraryError('invalid', 'payload', {
        detail: error instanceof Error ? error.message : 'Invalid tag.',
      });
    }
  }
  return normalized;
}

function sanitizeIdList(value: unknown, label: string, allowEmpty = false): string[] {
  if (!Array.isArray(value)) {
    throw new LibraryError('invalid', 'payload', { detail: `${label} must be an array.` });
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    const id = requiredId(item, label);
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  if (!allowEmpty && out.length === 0) {
    throw new LibraryError('invalid', 'payload', { detail: `${label} cannot be empty.` });
  }
  return out;
}

/** Per-image extra tags, only for images of the group, without the group's own tags. */
function sanitizeImageTags(
  value: unknown,
  imageIds: readonly string[],
  groupTags: readonly string[],
): Record<string, string[]> | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) {
    throw new LibraryError('invalid', 'payload', { detail: 'group.imageTags must be an object.' });
  }
  const members = new Set(imageIds);
  const groupTagSet = new Set(groupTags);
  const out: Record<string, string[]> = {};
  for (const [id, tags] of Object.entries(value)) {
    if (!members.has(id)) continue;
    const extra = sanitizeTags(tags, MAX_IMAGE_EXTRA_TAGS).filter((tag) => !groupTagSet.has(tag));
    if (extra.length) out[id] = extra;
  }
  return Object.keys(out).length ? out : undefined;
}

function assertOrganizerLibraryId(library: LocalLibrary, libraryId: unknown): void {
  const expected = library.status().libraryId;
  if (typeof libraryId !== 'string' || libraryId !== expected) {
    throw new LibraryError('invalid', 'payload', {
      detail: 'libraryId does not match the current Prompt Wizard library.',
    });
  }
}

const hasExtras = (group: Pick<OrganizerPlanGroup, 'imageTags'>) =>
  Boolean(group.imageTags && Object.keys(group.imageTags).length > 0);

function validateEditableGroups(
  rawGroups: unknown,
  allowedWorkspaceIds?: Set<string>,
): OrganizerPlanGroup[] {
  if (!Array.isArray(rawGroups) || rawGroups.length === 0) {
    throw new LibraryError('invalid', 'payload', { detail: 'Plan requires at least one group.' });
  }
  const groups: OrganizerPlanGroup[] = [];
  for (let index = 0; index < rawGroups.length; index += 1) {
    const raw = rawGroups[index];
    if (!isRecord(raw)) {
      throw new LibraryError('invalid', 'payload', {
        detail: 'Organizer group must be an object.',
      });
    }
    const workspaceId = requiredId(raw.workspaceId, 'group.workspaceId');
    if (
      allowedWorkspaceIds &&
      allowedWorkspaceIds.size > 0 &&
      !allowedWorkspaceIds.has(workspaceId)
    ) {
      throw new LibraryError('invalid', 'payload', {
        detail: `Group workspaceId '${workspaceId}' is outside the declared scope.`,
      });
    }
    const collection = sanitizeCollectionName(raw.collection);
    const tags = sanitizeTags(raw.tags);
    const included = typeof raw.included === 'boolean' ? raw.included : true;
    const imageIds = sanitizeIdList(raw.imageIds, 'group.imageIds', !included);
    const imageTags = sanitizeImageTags(raw.imageTags, imageIds, tags);
    if (included && !collection && tags.length === 0 && !imageTags) {
      throw new LibraryError('invalid', 'payload', {
        detail: 'Each included group must propose a collection name or at least one tag.',
      });
    }
    const reason = optionalString(raw.reason, 'group.reason', 400) ?? '';
    const id =
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 120)
        : `grp_${index + 1}_${crypto.randomUUID().slice(0, 8)}`;
    groups.push({
      id,
      workspaceId,
      collection,
      tags,
      imageIds,
      ...(imageTags ? { imageTags } : {}),
      reason,
      included,
    });
  }
  return groups;
}

/** Keeps only the ids that are live in the group's workspace; returns the rest as skipped. */
function resolveGroups(
  groups: OrganizerPlanGroup[],
  byId: Map<string, OrganizerCatalogImageSummary>,
): { groups: OrganizerPlanGroup[]; skipped: string[] } {
  const skipped = new Set<string>();
  const resolved: OrganizerPlanGroup[] = [];
  for (const group of groups) {
    const validIds = group.imageIds.filter((id) => {
      const found = byId.get(id);
      const ok = Boolean(found) && found!.workspaceId === group.workspaceId;
      if (!ok) skipped.add(id);
      return ok;
    });
    if (validIds.length > 0) resolved.push(withImages(group, validIds));
  }
  return { groups: resolved, skipped: [...skipped] };
}

/** The group narrowed to `imageIds`, with its per-image extras narrowed too. */
function withImages(group: OrganizerPlanGroup, imageIds: string[]): OrganizerPlanGroup {
  const { imageTags, ...rest } = group;
  const keptIds = new Set(imageIds);
  const kept = imageTags
    ? Object.fromEntries(Object.entries(imageTags).filter(([id]) => keptIds.has(id)))
    : undefined;
  return {
    ...rest,
    imageIds,
    ...(kept && Object.keys(kept).length ? { imageTags: kept } : {}),
  };
}

const planImageIds = (plan: Pick<OrganizerPlan, 'groups' | 'unchangedIds'>) =>
  new Set([...plan.groups.flatMap((group) => group.imageIds), ...plan.unchangedIds]);

export function proposeOrganizerPlan(
  library: LocalLibrary,
  catalog: CozyCatalogAccess | undefined,
  args: Record_,
): OrganizerPlan {
  if (!catalog?.queryForOrganizer) {
    throw new LibraryError('invalid', 'cozyLibraryUnavailable');
  }
  assertOrganizerLibraryId(library, args.libraryId);

  const workspaceIds =
    args.workspaceIds === undefined ? [] : sanitizeIdList(args.workspaceIds, 'workspaceIds', true);
  const declaredWorkspaces = new Set(workspaceIds);
  const groups = validateEditableGroups(
    args.groups,
    declaredWorkspaces.size > 0 ? declaredWorkspaces : undefined,
  );
  const allGroupWorkspaceIds = [
    ...new Set([...workspaceIds, ...groups.map((group) => group.workspaceId)]),
  ];
  const unchangedInput =
    args.unchangedIds === undefined ? [] : sanitizeIdList(args.unchangedIds, 'unchangedIds', true);
  const requestedIds = [
    ...new Set([...groups.flatMap((group) => group.imageIds), ...unchangedInput]),
  ];
  // A plan covers at most MAX_ORGANIZER_IMAGES; larger plans are refused, never cut.
  if (requestedIds.length > MAX_ORGANIZER_IMAGES) {
    throw new LibraryError('invalid', 'organizerTooManyImages', {
      count: requestedIds.length,
      max: MAX_ORGANIZER_IMAGES,
    });
  }
  const catalogResult = catalog.queryForOrganizer({
    workspaceIds: allGroupWorkspaceIds.length > 0 ? allGroupWorkspaceIds : undefined,
    imageIds: requestedIds,
  });
  const byId = new Map(catalogResult.images.map((img) => [img.id, img]));
  const resolved = resolveGroups(groups, byId);
  if (resolved.groups.length === 0) {
    throw new LibraryError('invalid', 'payload', {
      detail: 'None of the proposed images belong to active catalog workspaces.',
    });
  }
  const unchangedIds = unchangedInput.filter((id) => byId.has(id));
  const now = new Date().toISOString();
  const plan: OrganizerPlan = {
    id: `org_${crypto.randomUUID().slice(0, 12)}`,
    source: 'agent',
    agentLabel: optionalString(args.agentLabel, 'agentLabel', 120) ?? 'External Agent',
    status: 'pending_review',
    workspaceIds: allGroupWorkspaceIds,
    mode: 'full',
    guidance: optionalString(args.guidance, 'guidance', 500),
    totalImages: new Set([...resolved.groups.flatMap((group) => group.imageIds), ...unchangedIds])
      .size,
    groups: resolved.groups,
    unchangedIds,
    operationIds: [],
    skippedImageIds: resolved.skipped,
    error: null,
    createdAt: now,
    updatedAt: now,
    confirmedAt: null,
    appliedAt: null,
    undoneAt: null,
  };
  return library.saveOrganizerPlan(plan);
}

export function getOrganizerPlan(library: LocalLibrary, args: Record_): OrganizerPlan {
  const planId = requiredId(args.planId, 'planId');
  const plan = library.readOrganizerPlan(planId);
  if (!plan) {
    throw new LibraryError('not_found', 'payload', {
      detail: `Organizer plan '${planId}' was not found.`,
    });
  }
  return plan;
}

function readPlan(library: LocalLibrary, planId: string): OrganizerPlan {
  const safeId = requiredId(planId, 'planId');
  const existing = library.readOrganizerPlan(safeId);
  if (!existing) {
    throw new LibraryError('not_found', 'payload', {
      detail: `Organizer plan '${safeId}' was not found.`,
    });
  }
  return existing;
}

/**
 * Confirms a plan, optionally with the user's review edits. Edits may only narrow or
 * rearrange the reviewed plan: groups stay in the plan's workspaces, images stay in its original
 * image set, and every id is re-resolved against the catalog. A `failed` plan is confirmed again
 * without edits, so Apply finishes only the batches that were not written.
 */
export function confirmOrganizerPlan(
  library: LocalLibrary,
  catalog: CozyCatalogAccess | undefined,
  planId: string,
  edits?: { groups?: unknown },
): OrganizerPlan {
  const existing = readPlan(library, planId);
  const retry = existing.status === 'failed';
  if (existing.status !== 'pending_review' && existing.status !== 'confirmed' && !retry) {
    throw new LibraryError('conflict', 'organizerPlanStatus', { status: existing.status });
  }
  let groups = existing.groups;
  let skipped = existing.skippedImageIds;
  if (edits?.groups !== undefined && !retry) {
    if (!catalog?.queryForOrganizer) throw new LibraryError('invalid', 'cozyLibraryUnavailable');
    const edited = validateEditableGroups(edits.groups, new Set(existing.workspaceIds));
    const original = planImageIds(existing);
    const outside = edited.flatMap((group) => group.imageIds).filter((id) => !original.has(id));
    if (outside.length) {
      throw new LibraryError('invalid', 'payload', {
        detail: `${outside.length} images are not part of the reviewed plan.`,
      });
    }
    const included = edited.filter((group) => group.imageIds.length > 0);
    const lookup = catalog.queryForOrganizer({
      imageIds: [...new Set(included.flatMap((group) => group.imageIds))],
    });
    const resolved = resolveGroups(
      included,
      new Map(lookup.images.map((image) => [image.id, image])),
    );
    groups = [...resolved.groups, ...edited.filter((group) => group.imageIds.length === 0)];
    skipped = [...new Set([...skipped, ...resolved.skipped])];
  }
  const now = new Date().toISOString();
  return library.saveOrganizerPlan({
    ...existing,
    groups,
    skippedImageIds: skipped,
    status: 'confirmed',
    error: null,
    confirmedAt: existing.confirmedAt ?? now,
    updatedAt: now,
  });
}

interface ApplyBatch {
  workspaceId: string;
  imageIds: string[];
  addTags?: string[];
  addToCollection?: string;
  /** One unit per image of the batch: `group|part|image`. */
  units: string[];
}

/**
 * The organize calls of a plan. Per group: one call (per 100 images) with the collection and the
 * tags every image gets, then one call per extra tag for only the images that have it. Units that
 * were already written (`appliedBatches`) are left out.
 */
function planBatches(groups: OrganizerPlanGroup[], applied: ReadonlySet<string>): ApplyBatch[] {
  const batches: ApplyBatch[] = [];
  const push = (
    group: OrganizerPlanGroup,
    part: string,
    ids: string[],
    change: Pick<ApplyBatch, 'addTags' | 'addToCollection'>,
  ) => {
    const pending = ids.filter((id) => !applied.has(`${group.id}|${part}|${id}`));
    for (let offset = 0; offset < pending.length; offset += MAX_ORGANIZE_BATCH) {
      const chunk = pending.slice(offset, offset + MAX_ORGANIZE_BATCH);
      batches.push({
        workspaceId: group.workspaceId,
        imageIds: chunk,
        ...change,
        units: chunk.map((id) => `${group.id}|${part}|${id}`),
      });
    }
  };
  for (const group of groups) {
    if (!group.included || group.imageIds.length === 0) continue;
    const collection = group.collection.trim();
    if (collection || group.tags.length) {
      push(group, 'base', group.imageIds, {
        ...(group.tags.length ? { addTags: group.tags } : {}),
        ...(collection ? { addToCollection: collection } : {}),
      });
    }
    const extraTags = new Set(Object.values(group.imageTags ?? {}).flat());
    for (const tag of extraTags) {
      if (group.tags.includes(tag)) continue;
      const ids = group.imageIds.filter((id) => group.imageTags?.[id]?.includes(tag));
      if (ids.length) push(group, `tag:${tag}`, ids, { addTags: [tag] });
    }
  }
  return batches;
}

/** The tags an image of a group ends up with: the group's tags plus its own extras. */
const tagsFor = (group: OrganizerPlanGroup, id: string) => [
  ...new Set([...group.tags, ...(group.imageTags?.[id] ?? [])]),
];

/**
 * Re-reads every image before the first write. An image that was trashed, moved to another
 * workspace or would pass the tag limit leaves the plan (it goes to `skippedImageIds`), and the
 * plan is saved for the user to review again. Returns the ids that drifted.
 */
function dropDriftedImages(
  library: LocalLibrary,
  catalog: CozyCatalogAccess,
  plan: OrganizerPlan,
): { plan: OrganizerPlan; drifted: string[] } {
  if (!catalog.queryForOrganizer) return { plan, drifted: [] };
  const ids = [...new Set(plan.groups.filter((g) => g.included).flatMap((g) => g.imageIds))];
  if (ids.length === 0) return { plan, drifted: [] };
  const live = new Map(
    catalog.queryForOrganizer({ imageIds: ids }).images.map((image) => [image.id, image]),
  );
  const drifted = new Set<string>();
  for (const group of plan.groups) {
    if (!group.included) continue;
    for (const id of group.imageIds) {
      const image = live.get(id);
      if (!image || image.workspaceId !== group.workspaceId) {
        drifted.add(id);
        continue;
      }
      const after = new Set([...image.tags, ...tagsFor(group, id)]);
      if (after.size > MAX_CATALOG_TAGS) drifted.add(id);
    }
  }
  if (drifted.size === 0) return { plan, drifted: [] };
  const groups = plan.groups
    .map((group) =>
      withImages(
        group,
        group.imageIds.filter((id) => !drifted.has(id)),
      ),
    )
    .filter((group) => group.imageIds.length > 0);
  const next = library.saveOrganizerPlan({
    ...plan,
    groups,
    skippedImageIds: [...new Set([...plan.skippedImageIds, ...drifted])],
    updatedAt: new Date().toISOString(),
  });
  return { plan: next, drifted: [...drifted] };
}

export function applyOrganizerPlan(
  library: LocalLibrary,
  catalog: CozyCatalogAccess | undefined,
  planId: string,
  expectedSource?: 'ui' | 'agent',
): OrganizerPlan {
  if (!catalog?.applyOrganizeBatch) {
    throw new LibraryError('invalid', 'cozyLibraryUnavailable');
  }
  let existing = readPlan(library, planId);
  if (existing.status === 'applied') {
    return existing;
  }
  if (existing.status !== 'confirmed') {
    throw new LibraryError('conflict', 'planNotConfirmed', {
      code: 'plan_not_confirmed',
    });
  }

  const drift = dropDriftedImages(library, catalog, existing);
  if (drift.drifted.length > 0) {
    throw new LibraryError('conflict', 'organizerPlanStale', {
      code: 'plan_stale',
      count: drift.drifted.length,
    });
  }
  existing = drift.plan;

  const applied = new Set(existing.appliedBatches ?? []);
  const batches = planBatches(existing.groups, applied);
  if (batches.length === 0) {
    if (applied.size > 0) {
      // Every batch was written before (a retried run): the plan is applied.
      const doneAt = new Date().toISOString();
      return library.saveOrganizerPlan({
        ...existing,
        status: 'applied',
        appliedAt: existing.appliedAt ?? doneAt,
        updatedAt: doneAt,
      });
    }
    throw new LibraryError('invalid', 'payload', {
      detail: 'Select at least one group with images to apply.',
    });
  }
  const perWorkspace = new Map<string, number>();
  for (const batch of batches) {
    perWorkspace.set(batch.workspaceId, (perWorkspace.get(batch.workspaceId) ?? 0) + 1);
  }
  const crowded = [...perWorkspace.values()].find(
    (count) => count > MAX_RUN_OPERATIONS_PER_WORKSPACE,
  );
  if (crowded !== undefined) {
    throw new LibraryError('invalid', 'organizerTooManyBatches', {
      count: crowded,
      max: MAX_RUN_OPERATIONS_PER_WORKSPACE,
    });
  }

  let current: OrganizerPlan = library.saveOrganizerPlan({
    ...existing,
    status: 'applying',
    error: null,
    updatedAt: new Date().toISOString(),
  });

  const batchSource = expectedSource ?? existing.source;
  for (const batch of batches) {
    try {
      const result = catalog.applyOrganizeBatch({
        source: batchSource,
        workspaceId: batch.workspaceId,
        imageIds: batch.imageIds,
        ...(batch.addTags ? { addTags: batch.addTags } : {}),
        ...(batch.addToCollection ? { addToCollection: batch.addToCollection } : {}),
      });
      // Every written batch is saved at once, so a crash leaves an undoable record.
      current = library.saveOrganizerPlan({
        ...current,
        operationIds: result.operationId
          ? [...current.operationIds, result.operationId]
          : current.operationIds,
        appliedBatches: [...(current.appliedBatches ?? []), ...batch.units],
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      const faulty =
        error instanceof CatalogOrganizeError && error.imageIds?.length ? error.imageIds.length : 0;
      const message = error instanceof Error ? error.message : 'Failed to apply organize batches.';
      library.saveOrganizerPlan({
        ...current,
        status: 'failed',
        error: message.slice(0, 500),
        updatedAt: new Date().toISOString(),
      });
      throw new LibraryError('conflict', 'organizerApplyFailed', {
        code: 'apply_failed',
        detail: message.slice(0, 300),
        count: faulty,
      });
    }
  }

  const doneAt = new Date().toISOString();
  return library.saveOrganizerPlan({
    ...current,
    status: 'applied',
    appliedAt: doneAt,
    updatedAt: doneAt,
  });
}

/**
 * Run-level undo. Every operation is checked first: when a newer change in one of the
 * run's workspaces is still active, nothing is reversed and the call answers `newer_change`. An
 * operation whose history is gone is reported in `undoMissingOperationIds`, never counted as
 * undone; the plan is then `partially_undone`.
 */
export function undoOrganizerRun(
  library: LocalLibrary,
  catalog: CozyCatalogAccess | undefined,
  planId: string,
): OrganizerPlan {
  if (!catalog?.undoOrganizeBatch) {
    throw new LibraryError('invalid', 'cozyLibraryUnavailable');
  }
  const existing = readPlan(library, planId);
  if (existing.status === 'undone') {
    return existing;
  }
  if (
    existing.status !== 'applied' &&
    existing.status !== 'failed' &&
    existing.status !== 'partially_undone'
  ) {
    throw new LibraryError('conflict', 'organizerPlanStatus', { status: existing.status });
  }
  const blocking = catalog.checkOrganizeUndo?.(existing.operationIds).blockingOperationId;
  if (blocking) {
    throw new LibraryError('conflict', 'organizerNewerChange', {
      code: 'newer_change',
      operationId: blocking,
    });
  }

  const skipped = new Set<string>(existing.skippedImageIds);
  const missing = new Set<string>(existing.undoMissingOperationIds ?? []);
  // Newest first, so collection creation and tag deltas unwind cleanly.
  for (const opId of [...existing.operationIds].reverse()) {
    let res: ReturnType<NonNullable<CozyCatalogAccess['undoOrganizeBatch']>>;
    try {
      res = catalog.undoOrganizeBatch(opId);
    } catch (error) {
      if (error instanceof CatalogOrganizeConflict) {
        // A change landed between the check and this batch: keep what was reversed, say so.
        library.saveOrganizerPlan({
          ...existing,
          skippedImageIds: [...skipped],
          error: error.message.slice(0, 500),
          updatedAt: new Date().toISOString(),
        });
        throw new LibraryError('conflict', 'organizerNewerChange', {
          code: 'newer_change',
          operationId: error.operationId,
        });
      }
      throw error;
    }
    if (!res) {
      missing.add(opId);
      continue;
    }
    for (const id of res.skippedImageIds) skipped.add(id);
  }

  const now = new Date().toISOString();
  return library.saveOrganizerPlan({
    ...existing,
    status: missing.size > 0 ? 'partially_undone' : 'undone',
    skippedImageIds: [...skipped],
    undoMissingOperationIds: [...missing],
    error: null,
    undoneAt: now,
    updatedAt: now,
  });
}

// --- Per-image results -> plan (merge pass) -------------------------------------------------

/** One image's answer, from the agent or from Suggest. */
export interface OrganizerImageResult {
  id: string;
  workspaceId: string;
  tags: string[];
  collection: string | null;
}

/** Normalized whole name: case, accents and separators folded, plural "s" dropped. */
export function collectionKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .map((word) => singular(word))
    .join(' ');
}

const singular = (word: string) =>
  word.length > 4 && word.endsWith('ies')
    ? `${word.slice(0, -3)}y`
    : word.length > 3 && word.endsWith('s') && !word.endsWith('ss')
      ? word.slice(0, -1)
      : word;

/** A tag the catalog accepts: spaces become hyphens; null when it is still not valid. */
export function slugTag(raw: string): string | null {
  try {
    return normalizeImageHashtag(
      raw
        .trim()
        .replace(/^#/, '')
        .replace(/\s+/g, '-')
        .replace(/[^\p{L}\p{M}\p{N}_-]/gu, '')
        .toLocaleLowerCase(),
    );
  } catch {
    return null;
  }
}

/**
 * The merge pass. Batches answer on their own, so names drift (`character` vs `characters`,
 * `Props` vs `props`). Per workspace it folds tags and collections by their normalized name onto
 * the workspace's existing name when there is one, else onto the most used spelling. Then it
 * groups images by collection: tags every image of a group shares become the group's tags, the
 * rest stay that image's own extras. Images with nothing to add stay unchanged.
 */
export function mergeOrganizerResults(
  results: OrganizerImageResult[],
  vocabulary: {
    existingTagsByWorkspace: Record<string, string[]>;
    existingCollectionsByWorkspace: Record<string, string[]>;
  },
): { groups: OrganizerPlanGroup[]; unchangedIds: string[] } {
  const byWorkspace = new Map<string, OrganizerImageResult[]>();
  for (const result of results) {
    const list = byWorkspace.get(result.workspaceId) ?? [];
    list.push(result);
    byWorkspace.set(result.workspaceId, list);
  }
  const groups: OrganizerPlanGroup[] = [];
  const unchangedIds: string[] = [];
  for (const [workspaceId, items] of byWorkspace) {
    const canonical = (
      names: string[],
      existing: readonly string[],
      key: (value: string) => string,
    ) => {
      const counts = new Map<string, Map<string, number>>();
      for (const name of names) {
        const k = key(name);
        if (!k) continue;
        const spellings = counts.get(k) ?? new Map<string, number>();
        spellings.set(name, (spellings.get(name) ?? 0) + 1);
        counts.set(k, spellings);
      }
      const pick = new Map<string, string>();
      for (const [k, spellings] of counts) {
        const known = existing.find((name) => key(name) === k);
        pick.set(k, known ?? [...spellings.entries()].sort((a, b) => b[1] - a[1])[0]![0]);
      }
      return (name: string) => pick.get(key(name)) ?? name;
    };
    const tagName = canonical(
      items.flatMap((item) => item.tags),
      vocabulary.existingTagsByWorkspace[workspaceId] ?? [],
      (tag) => singular(tag.toLocaleLowerCase().replace(/_/g, '-')),
    );
    const collectionName = canonical(
      items.flatMap((item) => (item.collection ? [item.collection] : [])),
      vocabulary.existingCollectionsByWorkspace[workspaceId] ?? [],
      collectionKey,
    );
    const byCollection = new Map<string, { collection: string; items: OrganizerImageResult[] }>();
    for (const item of items) {
      const tags = [...new Set(item.tags.map(tagName))];
      const collection = item.collection ? collectionName(item.collection) : '';
      if (!collection && tags.length === 0) {
        unchangedIds.push(item.id);
        continue;
      }
      const key = collection ? collectionKey(collection) : '';
      const entry = byCollection.get(key) ?? { collection, items: [] };
      entry.items.push({ ...item, tags });
      byCollection.set(key, entry);
    }
    for (const entry of [...byCollection.values()].sort(
      (a, b) => b.items.length - a.items.length,
    )) {
      const shared = entry.items[0]!.tags.filter((tag) =>
        entry.items.every((item) => item.tags.includes(tag)),
      );
      const sharedSet = new Set(shared);
      const imageTags: Record<string, string[]> = {};
      for (const item of entry.items) {
        const extra = item.tags.filter((tag) => !sharedSet.has(tag)).slice(0, MAX_IMAGE_EXTRA_TAGS);
        if (extra.length) imageTags[item.id] = extra;
      }
      groups.push({
        id: `grp_${groups.length + 1}_${crypto.randomUUID().slice(0, 6)}`,
        workspaceId,
        collection: entry.collection,
        tags: shared,
        imageIds: entry.items.map((item) => item.id),
        ...(Object.keys(imageTags).length ? { imageTags } : {}),
        reason: '',
        included: true,
      });
    }
  }
  return { groups, unchangedIds };
}

/** A new `analyzing` or `pending_review` in-app plan. */
export function newInAppPlan(input: {
  engine: OrganizerPlanEngine;
  agentLabel: string;
  status: 'analyzing' | 'pending_review';
  workspaceIds: string[];
  mode: OrganizerPlan['mode'];
  guidance: string | null;
  totalImages: number;
  truncated: boolean;
}): OrganizerPlan {
  const now = new Date().toISOString();
  return {
    id: `org_${crypto.randomUUID().slice(0, 12)}`,
    source: 'ui',
    engine: input.engine,
    agentLabel: input.agentLabel,
    status: input.status,
    workspaceIds: input.workspaceIds,
    mode: input.mode,
    guidance: input.guidance,
    totalImages: input.totalImages,
    ...(input.truncated ? { truncated: true } : {}),
    groups: [],
    unchangedIds: [],
    operationIds: [],
    skippedImageIds: [],
    progress: null,
    error: null,
    createdAt: now,
    updatedAt: now,
    confirmedAt: null,
    appliedAt: null,
    undoneAt: null,
  };
}

/** The scope of an in-app run, validated. */
export function organizerScope(input: {
  workspaceIds?: unknown;
  imageIds?: unknown;
  mode?: unknown;
  guidance?: unknown;
}) {
  const imageIds = Array.isArray(input.imageIds)
    ? sanitizeIdList(input.imageIds, 'imageIds', true)
    : [];
  if (imageIds.length > MAX_ORGANIZER_IMAGES) {
    throw new LibraryError('invalid', 'organizerTooManyImages', {
      count: imageIds.length,
      max: MAX_ORGANIZER_IMAGES,
    });
  }
  const mode: OrganizerPlan['mode'] =
    input.mode === 'unorganized' || input.mode === 'full' || input.mode === 'selection'
      ? input.mode
      : imageIds.length
        ? 'selection'
        : 'unorganized';
  return {
    mode,
    imageIds,
    workspaceIds: Array.isArray(input.workspaceIds)
      ? sanitizeIdList(input.workspaceIds, 'workspaceIds', true)
      : [],
    guidance: optionalString(input.guidance, 'guidance', 500),
  };
}

/** The scope's images and vocabulary, from the catalog. */
export function queryOrganizerScope(
  catalog: CozyCatalogAccess | undefined,
  scope: ReturnType<typeof organizerScope>,
) {
  if (!catalog?.queryForOrganizer) {
    throw new LibraryError('invalid', 'cozyLibraryUnavailable');
  }
  return catalog.queryForOrganizer({
    workspaceIds: scope.workspaceIds.length ? scope.workspaceIds : undefined,
    imageIds: scope.mode === 'selection' && scope.imageIds.length ? scope.imageIds : undefined,
    unorganizedOnly: scope.mode === 'unorganized',
    limit: MAX_ORGANIZER_IMAGES,
  });
}

// --- Suggest: the zero-cost text heuristic ---------------------------------------------------

const TOPIC_CLUSTERS: Array<{ collection: string; tag: string; pattern: RegExp }> = [
  {
    collection: 'Characters & Portraits',
    tag: 'character',
    pattern:
      /\b(character|portrait|face|hero|villain|knight|mage|warrior|avatar|person|girl|boy|man|woman|creature|monster|mascot|turnaround|sheet|expression)\b/i,
  },
  {
    collection: 'Environments & Worlds',
    tag: 'environment',
    pattern:
      /\b(landscape|environment|forest|city|street|room|interior|exterior|sky|mountain|dungeon|castle|temple|ocean|architecture|building|scene|backdrop|background)\b/i,
  },
  {
    collection: 'Items & Props',
    tag: 'props',
    pattern:
      /\b(item|prop|sword|weapon|shield|potion|artifact|chest|icon|ui|badge|tool|vehicle|ship|car|food|product|object|bottle|key)\b/i,
  },
  {
    collection: 'Style & Lookdev',
    tag: 'lookdev',
    pattern:
      /\b(pixel|isometric|watercolor|oil|cel|anime|comic|cyberpunk|noir|sketch|concept|clay|lowpoly|voxel|vector|minimal|retro|vaporwave)\b/i,
  },
  {
    collection: 'Lighting & Mood',
    tag: 'mood',
    pattern:
      /\b(cinematic|neon|golden|sunset|night|moonlight|fog|dramatic|shadow|glow|studio|softbox|rim|bloom|volumetric)\b/i,
  },
];

const STOP_WORDS = new Set([
  'the',
  'and',
  'with',
  'for',
  'that',
  'this',
  'from',
  'into',
  'your',
  'their',
  'image',
  'create',
  'generate',
  'generated',
  'imported',
  'style',
  'high',
  'detail',
  'detailed',
  'quality',
  'best',
  'render',
  'art',
  'soft',
  'light',
  'very',
  'over',
  'under',
]);

/** Tags from one image's own text: existing workspace tags it mentions, then its top words. */
function ownCandidateTags(
  text: string,
  existingWorkspaceTags: readonly string[],
  guidanceTerms: readonly string[],
): string[] {
  const tags: string[] = [];
  const tagSet = new Set<string>();
  const addTag = (tag: string | null) => {
    if (!tag || tagSet.has(tag)) return;
    tagSet.add(tag);
    tags.push(tag);
  };
  const lower = text.toLowerCase();
  for (const existing of existingWorkspaceTags) {
    if (tags.length >= 2) break;
    if (existing.length >= 3 && new RegExp(`\\b${escapeRegExp(existing)}\\b`, 'i').test(lower)) {
      addTag(existing);
    }
  }
  for (const term of guidanceTerms) {
    if (lower.includes(term)) addTag(term);
  }
  const counts = new Map<string, number>();
  for (const word of lower.match(/[a-z][a-z0-9_-]{2,20}/g) ?? []) {
    if (!STOP_WORDS.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  for (const [word] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    if (tags.length >= 3) break;
    addTag(slugTag(word));
  }
  return tags;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Suggest: the free heuristic, kept as the labeled zero-cost fallback. It reads only each
 * image's own prompt, existing tags and Wizard summary (never `origin`), so a tag lands only on
 * the images whose own text has it. Duplicate detection by prompt was removed.
 */
export function runSuggestOrganizerPlan(
  library: LocalLibrary,
  catalog: CozyCatalogAccess | undefined,
  input: {
    workspaceIds?: unknown;
    imageIds?: unknown;
    mode?: unknown;
    guidance?: unknown;
  },
): OrganizerPlan {
  const scope = organizerScope(input);
  const queried = queryOrganizerScope(catalog, scope);
  const visualSummaries = library.listVisualSummariesByCatalogId();
  const guidanceTerms = scope.guidance
    ? (scope.guidance.toLowerCase().match(/[a-z][a-z0-9_-]{2,20}/g) ?? []).filter(
        (term) => !STOP_WORDS.has(term),
      )
    : [];
  const results: OrganizerImageResult[] = queried.images.map((image) => {
    const text = [image.prompt ?? '', visualSummaries.get(image.id) ?? ''].join(' ').trim();
    const cluster = TOPIC_CLUSTERS.find((candidate) => candidate.pattern.test(text));
    const own = ownCandidateTags(
      text,
      queried.existingTagsByWorkspace[image.workspaceId] ?? [],
      guidanceTerms,
    ).filter((tag) => !image.tags.includes(tag));
    const tags = [...new Set([...(cluster ? [cluster.tag] : []), ...own])].filter(
      (tag) => !image.tags.includes(tag),
    );
    return {
      id: image.id,
      workspaceId: image.workspaceId,
      tags,
      collection: cluster?.collection ?? null,
    };
  });
  const merged = mergeOrganizerResults(results, queried);
  const plan = newInAppPlan({
    engine: 'suggest',
    agentLabel: 'Suggest',
    status: 'pending_review',
    workspaceIds: scope.workspaceIds.length
      ? scope.workspaceIds
      : [...new Set(queried.images.map((item) => item.workspaceId))],
    mode: scope.mode,
    guidance: scope.guidance,
    totalImages: queried.images.length,
    truncated: queried.truncated,
  });
  return library.saveOrganizerPlan({
    ...plan,
    groups: merged.groups,
    unchangedIds: merged.unchangedIds,
  });
}
