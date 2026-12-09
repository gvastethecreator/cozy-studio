import { MAX_CATALOG_COLLECTION_NAME } from '../../../shared/src/catalogCollections';
import { MAX_CATALOG_TAGS, normalizeImageHashtag } from '../../../shared/src/catalogTags';
import type {
  OrganizerDuplicateGroup,
  OrganizerPlan,
  OrganizerPlanGroup,
} from '../../../shared/src/organizer';
import type { PromptWizardEvent } from '../../../shared/src/types';
import type { CozyCatalogAccess, OrganizerCatalogImageSummary } from './cozyCatalog';
import { LibraryError } from './errors';
import type { LocalLibrary } from './library';

const MAX_ORGANIZE_BATCH = 100;
const MAX_ORGANIZER_IMAGES = 500;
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

function sanitizeTags(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_CATALOG_TAGS) {
    throw new LibraryError('invalid', 'payload', {
      detail: `Use an array of up to ${MAX_CATALOG_TAGS} tags.`,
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

function assertOrganizerLibraryId(library: LocalLibrary, libraryId: unknown): void {
  const expected = library.status().libraryId;
  if (typeof libraryId !== 'string' || libraryId !== expected) {
    throw new LibraryError('invalid', 'payload', {
      detail: 'libraryId does not match the current Prompt Wizard library.',
    });
  }
}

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
    if (included && !collection && tags.length === 0) {
      throw new LibraryError('invalid', 'payload', {
        detail: 'Each included group must propose a collection name or at least one tag.',
      });
    }
    const reason =
      optionalString(raw.reason, 'group.reason', 400) ??
      (collection ? `Grouped under ${collection}` : `Tagged ${tags.join(', ')}`);
    const id =
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 120)
        : `grp_${index + 1}_${crypto.randomUUID().slice(0, 8)}`;
    groups.push({ id, workspaceId, collection, tags, imageIds, reason, included });
  }
  return groups;
}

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
  const requestedIds = [...new Set(groups.flatMap((group) => group.imageIds))];
  const catalogResult = catalog.queryForOrganizer({
    workspaceIds: allGroupWorkspaceIds.length > 0 ? allGroupWorkspaceIds : undefined,
    imageIds: requestedIds,
    limit: MAX_ORGANIZER_IMAGES,
  });
  const byId = new Map(catalogResult.images.map((img) => [img.id, img]));
  const skipped = new Set<string>();
  const resolvedGroups: OrganizerPlanGroup[] = [];
  for (const group of groups) {
    const validIds: string[] = [];
    for (const id of group.imageIds) {
      const found = byId.get(id);
      if (!found || found.workspaceId !== group.workspaceId) {
        skipped.add(id);
      } else {
        validIds.push(id);
      }
    }
    if (validIds.length > 0) {
      resolvedGroups.push({ ...group, imageIds: validIds });
    }
  }
  if (resolvedGroups.length === 0) {
    throw new LibraryError('invalid', 'payload', {
      detail: 'None of the proposed images belong to active catalog workspaces.',
    });
  }

  const unchangedIds =
    args.unchangedIds === undefined
      ? []
      : sanitizeIdList(args.unchangedIds, 'unchangedIds', true).filter((id) => byId.has(id));
  const now = new Date().toISOString();
  const uniqueImages = new Set([
    ...resolvedGroups.flatMap((group) => group.imageIds),
    ...unchangedIds,
  ]);
  const plan: OrganizerPlan = {
    id: `org_${crypto.randomUUID().slice(0, 12)}`,
    source: 'agent',
    agentLabel: optionalString(args.agentLabel, 'agentLabel', 120) ?? 'External Agent',
    status: 'pending_review',
    workspaceIds: allGroupWorkspaceIds,
    mode: 'full',
    guidance: optionalString(args.guidance, 'guidance', 500),
    totalImages: uniqueImages.size,
    groups: resolvedGroups,
    duplicates: [],
    unchangedIds,
    operationIds: [],
    skippedImageIds: [...skipped],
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

export function confirmOrganizerPlan(
  library: LocalLibrary,
  planId: string,
  edits?: { groups?: unknown },
): OrganizerPlan {
  const safeId = requiredId(planId, 'planId');
  const existing = library.readOrganizerPlan(safeId);
  if (!existing) {
    throw new LibraryError('not_found', 'payload', {
      detail: `Organizer plan '${safeId}' was not found.`,
    });
  }
  if (existing.status !== 'pending_review' && existing.status !== 'confirmed') {
    throw new LibraryError('conflict', 'payload', {
      detail: `Cannot confirm plan in status '${existing.status}'.`,
    });
  }
  const groups =
    edits?.groups !== undefined ? validateEditableGroups(edits.groups) : existing.groups;
  const now = new Date().toISOString();
  const next: OrganizerPlan = {
    ...existing,
    groups,
    status: 'confirmed',
    confirmedAt: existing.confirmedAt ?? now,
    updatedAt: now,
  };
  return library.saveOrganizerPlan(next);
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
  const safeId = requiredId(planId, 'planId');
  const existing = library.readOrganizerPlan(safeId);
  if (!existing) {
    throw new LibraryError('not_found', 'payload', {
      detail: `Organizer plan '${safeId}' was not found.`,
    });
  }
  if (existing.status === 'applied') {
    return existing;
  }
  if (existing.status !== 'confirmed') {
    throw new LibraryError('conflict', 'planNotConfirmed', {
      code: 'plan_not_confirmed',
    });
  }

  const includedGroups = existing.groups.filter(
    (group) =>
      group.included &&
      group.imageIds.length > 0 &&
      (Boolean(group.collection.trim()) || group.tags.length > 0),
  );
  if (includedGroups.length === 0) {
    throw new LibraryError('invalid', 'payload', {
      detail: 'Select at least one group with images to apply.',
    });
  }

  const operationIds = [...existing.operationIds];
  const applyingPlan: OrganizerPlan = {
    ...existing,
    status: 'applying',
    error: null,
    updatedAt: new Date().toISOString(),
  };
  library.saveOrganizerPlan(applyingPlan);

  const batchSource = expectedSource ?? existing.source;
  try {
    for (const group of includedGroups) {
      const addToCollection = group.collection.trim() || undefined;
      const addTags = group.tags.length > 0 ? group.tags : undefined;
      for (let offset = 0; offset < group.imageIds.length; offset += MAX_ORGANIZE_BATCH) {
        const chunk = group.imageIds.slice(offset, offset + MAX_ORGANIZE_BATCH);
        const result = catalog.applyOrganizeBatch({
          source: batchSource,
          workspaceId: group.workspaceId,
          imageIds: chunk,
          ...(addTags ? { addTags } : {}),
          ...(addToCollection ? { addToCollection } : {}),
        });
        if (result.operationId) {
          operationIds.push(result.operationId);
        }
      }
    }
  } catch (error) {
    const failedPlan: OrganizerPlan = {
      ...applyingPlan,
      status: 'failed',
      operationIds,
      error: error instanceof Error ? error.message : 'Failed to apply organize batches.',
      updatedAt: new Date().toISOString(),
    };
    library.saveOrganizerPlan(failedPlan);
    throw new LibraryError('invalid', 'payload', {
      detail: failedPlan.error ?? 'Failed to apply organize plan.',
    });
  }

  const doneAt = new Date().toISOString();
  return library.saveOrganizerPlan({
    ...applyingPlan,
    status: 'applied',
    operationIds,
    appliedAt: doneAt,
    updatedAt: doneAt,
  });
}

export function undoOrganizerRun(
  library: LocalLibrary,
  catalog: CozyCatalogAccess | undefined,
  planId: string,
): OrganizerPlan {
  if (!catalog?.undoOrganizeBatch) {
    throw new LibraryError('invalid', 'cozyLibraryUnavailable');
  }
  const safeId = requiredId(planId, 'planId');
  const existing = library.readOrganizerPlan(safeId);
  if (!existing) {
    throw new LibraryError('not_found', 'payload', {
      detail: `Organizer plan '${safeId}' was not found.`,
    });
  }
  if (existing.status === 'undone') {
    return existing;
  }
  if (existing.status !== 'applied' && existing.status !== 'failed') {
    throw new LibraryError('conflict', 'payload', {
      detail: `Only applied or partially applied plans can be undone (status: '${existing.status}').`,
    });
  }

  const skipped = new Set<string>(existing.skippedImageIds);
  // Undo batches newest-first so collection creation and tag deltas unwind cleanly.
  for (const opId of [...existing.operationIds].reverse()) {
    const res = catalog.undoOrganizeBatch(opId);
    if (res?.skippedImageIds) {
      for (const id of res.skippedImageIds) skipped.add(id);
    }
  }

  const now = new Date().toISOString();
  return library.saveOrganizerPlan({
    ...existing,
    status: 'undone',
    skippedImageIds: [...skipped],
    undoneAt: now,
    updatedAt: now,
  });
}

// --- In-app smart clustering + Wizard analysis fusion ----------------------------------------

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
  {
    collection: 'Imported References',
    tag: 'reference',
    pattern: /\b(reference|ref|study|moodboard|imported)\b/i,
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
  'style',
  'high',
  'detail',
  'detailed',
  'quality',
  'best',
  'render',
  'art',
]);

function extractCandidateTags(
  text: string,
  existingWorkspaceTags: readonly string[],
  guidanceTerms: readonly string[],
): string[] {
  const tags: string[] = [];
  const lower = text.toLowerCase();
  for (const existing of existingWorkspaceTags) {
    if (
      existing.length >= 3 &&
      lower.includes(existing.toLowerCase()) &&
      !tags.includes(existing)
    ) {
      tags.push(existing);
    }
    if (tags.length >= 3) break;
  }
  for (const term of guidanceTerms) {
    if (lower.includes(term) && !tags.includes(term)) {
      tags.push(term);
    }
  }
  const words = lower.match(/[a-z][a-z0-9_-]{2,20}/g) ?? [];
  const counts = new Map<string, number>();
  for (const word of words) {
    if (STOP_WORDS.has(word)) continue;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  for (const [word] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    if (tags.length >= 4) break;
    try {
      const normalized = normalizeImageHashtag(word);
      if (!tags.includes(normalized)) tags.push(normalized);
    } catch {
      /* Ignore non-hashtag tokens. */
    }
  }
  return tags;
}

function matchExistingCollection(
  collectionName: string,
  existingCollections: readonly string[],
): string {
  const lower = collectionName.toLowerCase();
  for (const existing of existingCollections) {
    const existingLower = existing.toLowerCase();
    if (existingLower === lower || existingLower.includes(lower.split(' ')[0] ?? '')) {
      return existing;
    }
  }
  return collectionName;
}

function promptFingerprint(prompt: string | null): string {
  if (!prompt) return '';
  return prompt
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

export function runInAppOrganizerPlan(
  library: LocalLibrary,
  catalog: CozyCatalogAccess | undefined,
  input: {
    workspaceIds?: string[];
    imageIds?: string[];
    mode?: 'unorganized' | 'full' | 'selection';
    guidance?: string;
    agentLabel?: string;
  },
  publish?: (event: PromptWizardEvent) => void,
): OrganizerPlan {
  if (!catalog?.queryForOrganizer) {
    throw new LibraryError('invalid', 'cozyLibraryUnavailable');
  }
  const mode = input.mode ?? (input.imageIds?.length ? 'selection' : 'unorganized');
  const workspaceIds = input.workspaceIds?.length
    ? sanitizeIdList(input.workspaceIds, 'workspaceIds', true)
    : [];
  const imageIds = input.imageIds?.length
    ? sanitizeIdList(input.imageIds, 'imageIds', true)
    : undefined;
  const guidance = optionalString(input.guidance, 'guidance', 500);
  const agentLabel = optionalString(input.agentLabel, 'agentLabel', 120) ?? 'Cozy Smart Organizer';
  const sessionId = `organizer_${crypto.randomUUID().slice(0, 8)}`;

  publish?.({
    type: 'prompt_wizard.analysis_progress',
    payload: {
      sessionId,
      phase: 'starting',
      elapsedMs: 0,
    },
  });

  const queried = catalog.queryForOrganizer({
    workspaceIds: workspaceIds.length ? workspaceIds : undefined,
    imageIds,
    unorganizedOnly: mode === 'unorganized',
    limit: MAX_ORGANIZER_IMAGES,
  });

  const visualSummaries = library.listVisualSummariesByCatalogId();
  const guidanceTerms = guidance
    ? (guidance.toLowerCase().match(/[a-z][a-z0-9_-]{2,20}/g) ?? []).filter(
        (term) => !STOP_WORDS.has(term),
      )
    : [];

  publish?.({
    type: 'prompt_wizard.analysis_progress',
    payload: {
      sessionId,
      phase: 'thinking',
      elapsedMs: 120,
    },
  });

  const grouped = new Map<
    string,
    {
      workspaceId: string;
      collection: string;
      tags: Map<string, number>;
      items: OrganizerCatalogImageSummary[];
      reason: string;
    }
  >();
  const duplicateBuckets = new Map<string, OrganizerCatalogImageSummary[]>();

  for (const image of queried.images) {
    const visualNote = visualSummaries.get(image.id) ?? '';
    const text = [image.prompt ?? '', visualNote, image.tags.join(' '), image.origin]
      .join(' ')
      .trim();
    const existingTags = queried.existingTagsByWorkspace[image.workspaceId] ?? [];
    const existingCollections = queried.existingCollectionsByWorkspace[image.workspaceId] ?? [];

    let matchedCluster = TOPIC_CLUSTERS.find((cluster) => cluster.pattern.test(text));
    if (!matchedCluster && image.origin === 'imported') {
      matchedCluster = {
        collection: 'Imported References',
        tag: 'reference',
        pattern: /imported/i,
      };
    }
    const baseCollection = matchedCluster
      ? matchedCluster.collection
      : guidanceTerms.length > 0
        ? `${guidanceTerms[0]!.slice(0, 1).toUpperCase()}${guidanceTerms[0]!.slice(1)} Set`
        : 'Studio Generations';
    const collection = matchExistingCollection(baseCollection, existingCollections);
    const key = `${image.workspaceId}::${collection}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = {
        workspaceId: image.workspaceId,
        collection,
        tags: new Map(),
        items: [],
        reason: matchedCluster
          ? `Matched ${collection.toLowerCase()} signals across prompts and analysis metadata`
          : guidance
            ? `Grouped using guidance "${guidance.slice(0, 80)}"`
            : 'Grouped by common generation source and prompt themes',
      };
      grouped.set(key, entry);
    }
    entry.items.push(image);

    if (matchedCluster) {
      entry.tags.set(matchedCluster.tag, (entry.tags.get(matchedCluster.tag) ?? 0) + 2);
    }
    for (const tag of extractCandidateTags(text, existingTags, guidanceTerms)) {
      entry.tags.set(tag, (entry.tags.get(tag) ?? 0) + 1);
    }

    const fp = promptFingerprint(image.prompt);
    if (fp.length >= 24) {
      const dupKey = `${image.workspaceId}::${fp}`;
      const bucket = duplicateBuckets.get(dupKey) ?? [];
      bucket.push(image);
      duplicateBuckets.set(dupKey, bucket);
    }
  }

  const groups: OrganizerPlanGroup[] = [...grouped.values()]
    .sort((a, b) => b.items.length - a.items.length)
    .map((entry, index) => {
      const topTags = [...entry.tags.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([tag]) => tag)
        .filter((tag) => {
          try {
            normalizeImageHashtag(tag);
            return true;
          } catch {
            return false;
          }
        })
        .slice(0, 4);
      const existingTagUnion = new Set(entry.items.flatMap((img) => img.tags));
      const newTags = topTags.filter((tag) => !existingTagUnion.has(tag));
      return {
        id: `grp_${index + 1}_${crypto.randomUUID().slice(0, 6)}`,
        workspaceId: entry.workspaceId,
        collection: entry.collection,
        tags: newTags.length > 0 ? newTags : topTags.slice(0, 2),
        imageIds: entry.items.map((img) => img.id),
        reason: entry.reason,
        included: true,
      };
    });

  const duplicates: OrganizerDuplicateGroup[] = [...duplicateBuckets.values()]
    .filter((bucket) => bucket.length >= 2)
    .slice(0, 12)
    .map((bucket, index) => ({
      id: `dup_${index + 1}_${crypto.randomUUID().slice(0, 6)}`,
      workspaceId: bucket[0]!.workspaceId,
      label: bucket[0]!.prompt?.slice(0, 64).trim() || 'Near-identical prompt variants',
      bestImageId: bucket[0]!.id,
      imageIds: bucket.map((item) => item.id),
    }));

  const now = new Date().toISOString();
  const plan: OrganizerPlan = {
    id: `org_${crypto.randomUUID().slice(0, 12)}`,
    source: 'ui',
    agentLabel,
    status: 'pending_review',
    workspaceIds:
      workspaceIds.length > 0
        ? workspaceIds
        : [...new Set(queried.images.map((item) => item.workspaceId))],
    mode,
    guidance,
    totalImages: queried.images.length,
    groups,
    duplicates,
    unchangedIds: [],
    operationIds: [],
    skippedImageIds: [],
    error: null,
    createdAt: now,
    updatedAt: now,
    confirmedAt: null,
    appliedAt: null,
    undoneAt: null,
  };

  publish?.({
    type: 'prompt_wizard.analysis_progress',
    payload: {
      sessionId,
      phase: 'writing',
      elapsedMs: 240,
    },
  });

  return library.saveOrganizerPlan(plan);
}
