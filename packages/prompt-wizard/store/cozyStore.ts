import { create } from 'zustand';
import {
  createCozyGenerateRequest,
  createCozyGenerationLink,
  updateCozyGenerationLink,
  type CozyBatchStatus,
  type CozyErrorCode,
  type CozyGenerationLink,
  type CozyProvider,
} from '../domain/integrations/cozy';
import {
  CozyGenerationError,
  cozyGeneration,
  toCozyGenerationError,
} from '../services/cozyGeneration';
import {
  MAX_BATCH_ITEMS,
  MAX_IMAGES_PER_ITEM,
  type BatchGenerationApi,
  type BatchGenerationItem,
  type BatchGenerationPlan,
  type BatchGenerationReceipt,
  type BatchTarget,
} from '../domain/generation/batch';
import type { Session } from '../types';
import { ensureBase64Data } from '../utils/imageUtils';
import { useSettingsStore } from './settingsStore';
import { useWorkspaceStore } from './workspaceStore';

/** Wait until the previous status read finishes, then pause before the next one. */
export const COZY_MONITOR_DELAY_MS = 3_000;

export type CozyStudioState =
  | { phase: 'checking' }
  | { phase: 'ready'; providers: readonly CozyProvider[]; defaultProviderId: string }
  | { phase: 'error'; code: CozyErrorCode };

export interface CozyObservation {
  readonly requestId: string;
  readonly batchId: string;
  readonly cozyWorkspaceId: string;
  readonly jobIds: readonly string[];
  readonly status: CozyBatchStatus;
  readonly catalogImageIds?: readonly string[];
}

export type CozyMonitorMode = 'poll' | 'hydrate' | 'idle';

interface CozyStoreState extends BatchGenerationApi {
  studio: CozyStudioState;
  loadStudio: () => Promise<void>;
}

function sameIdSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const seen = new Set(right);
  return left.every((id) => seen.has(id));
}

function mergedIds(current: readonly string[], extra: readonly string[]): string[] {
  const seen = new Set(current);
  const next = [...current];
  for (const id of extra) {
    if (seen.has(id)) continue;
    seen.add(id);
    next.push(id);
  }
  return next;
}

/** Apply a status read onto the latest receipt. Null means the stored receipt stays untouched. */
export function mergeCozyObservation(
  current: CozyGenerationLink,
  observation: CozyObservation,
): CozyGenerationLink | null {
  if (current.requestId !== observation.requestId) return null;
  const catalogImageIds = observation.catalogImageIds
    ? mergedIds(current.catalogImageIds, observation.catalogImageIds)
    : current.catalogImageIds;
  const unchanged =
    current.status === observation.status &&
    current.batchId === observation.batchId &&
    current.cozyWorkspaceId === observation.cozyWorkspaceId &&
    sameIdSet(current.jobIds, observation.jobIds) &&
    sameIdSet(current.catalogImageIds, catalogImageIds) &&
    current.lastError === undefined;
  if (unchanged) return null;
  return updateCozyGenerationLink(current, {
    batchId: observation.batchId,
    cozyWorkspaceId: observation.cozyWorkspaceId,
    jobIds: observation.jobIds,
    status: observation.status,
    catalogImageIds,
    lastError: undefined,
  });
}

export function cozyMonitorMode(input: {
  visible: boolean;
  status: CozyGenerationLink['status'] | null;
  batchId: string | null;
  mutating: boolean;
  hydrated: boolean;
}): CozyMonitorMode {
  if (!input.visible || input.mutating || !input.batchId || !input.status) return 'idle';
  if (input.status === 'queued' || input.status === 'running') return 'poll';
  if ((input.status === 'completed' || input.status === 'partial') && !input.hydrated)
    return 'hydrate';
  return 'idle';
}

let loading: Promise<void> | null = null;

export const useCozyStore = create<CozyStoreState>((set) => ({
  studio: { phase: 'checking' },
  loadStudio: () => {
    loading ??= (async () => {
      set({ studio: { phase: 'checking' } });
      try {
        const { providers, defaultProviderId } = await cozyGeneration.providers();
        set({ studio: { phase: 'ready', providers, defaultProviderId } });
      } catch (error) {
        set({ studio: { phase: 'error', code: toCozyGenerationError(error).code } });
      } finally {
        loading = null;
      }
    })();
    return loading;
  },
  planBatch: (items) => planCozyBatch(items),
  generateBatch: (items) => generateCozyBatch(items),
}));

// --- Batches --------------------------------------------------------------------------------

function findSession(sessionId: string): Session | undefined {
  for (const workspace of useWorkspaceStore.getState().workspaces)
    for (const session of workspace.sessions) if (session.id === sessionId) return session;
  return undefined;
}

function targetId(target: BatchTarget) {
  return target.kind === 'result' ? target.resultId : target.elementId;
}

/** Saves a receipt where its target lives: on the prompt's card or on the piece. */
export async function saveBatchLink(
  sessionId: string,
  target: BatchTarget,
  link: CozyGenerationLink,
): Promise<void> {
  if (target.kind === 'element') {
    await useWorkspaceStore.getState().recordElementGeneration(sessionId, target.elementId, link);
    return;
  }
  await useWorkspaceStore.getState().updateSessionById(sessionId, (session) => {
    if (!session.results.some((result) => result.id === target.resultId))
      throw new Error('The prompt no longer exists.');
    return {
      ...session,
      updatedAt: Date.now(),
      results: session.results.map((result) => {
        if (result.id !== target.resultId) return result;
        const previous = result.cozyGenerations ?? [];
        return {
          ...result,
          cozyGenerations: previous.some((item) => item.requestId === link.requestId)
            ? previous.map((item) => (item.requestId === link.requestId ? link : item))
            : [...previous, link],
        };
      }),
    };
  });
}

function validateItems(items: readonly BatchGenerationItem[]) {
  if (!items.length || items.length > MAX_BATCH_ITEMS)
    throw new CozyGenerationError('invalid_request');
  for (const item of items)
    if (
      !item.prompt.trim() ||
      !Number.isInteger(item.count) ||
      item.count < 1 ||
      item.count > MAX_IMAGES_PER_ITEM
    )
      throw new CozyGenerationError('invalid_request');
}

async function readyStudio() {
  if (useCozyStore.getState().studio.phase !== 'ready') await useCozyStore.getState().loadStudio();
  const { studio } = useCozyStore.getState();
  if (studio.phase !== 'ready')
    throw new CozyGenerationError(studio.phase === 'error' ? studio.code : 'unavailable');
  return studio;
}

function providerFor(
  item: BatchGenerationItem,
  studio: Extract<CozyStudioState, { phase: 'ready' }>,
) {
  const remembered = useSettingsStore.getState().globalSettings.cozyProviderId;
  const wanted =
    item.providerId ??
    (studio.providers.some((provider) => provider.providerId === remembered)
      ? remembered
      : studio.defaultProviderId);
  const provider = studio.providers.find((candidate) => candidate.providerId === wanted);
  if (!provider?.canExecute) throw new CozyGenerationError('rejected');
  return provider.providerId;
}

/** The analyzed image goes as reference unless the session says no. */
async function sourceReferenceUrl(session: Session | undefined) {
  const media = session?.media;
  if (!media || session?.useSourceReference === false || !media.mimeType.startsWith('image/'))
    return null;
  const base64 = await ensureBase64Data(media);
  return cozyGeneration.importReference({
    name: media.name || 'prompt-wizard-reference',
    dataUrl: `data:${media.mimeType};base64,${base64}`,
  });
}

/** Reference for the plan: only what already is in the Library. A plan saves nothing. */
function buildRequests(
  items: readonly BatchGenerationItem[],
  studio: Extract<CozyStudioState, { phase: 'ready' }>,
  workspaceId: string,
  sourceUrls: ReadonlyMap<string, string | null>,
) {
  return items.map((item) => {
    const sourceUrl = item.referenceCatalogId ? null : (sourceUrls.get(item.sessionId) ?? null);
    return createCozyGenerateRequest({
      prompt: item.prompt,
      providerId: providerFor(item, studio),
      workspaceId,
      aspectRatio: item.aspectRatio,
      imageSize: item.imageSize,
      count: item.count,
      referenceIds: item.referenceCatalogId ? [item.referenceCatalogId] : [],
      referenceUrls: sourceUrl ? [sourceUrl] : [],
    });
  });
}

async function planCozyBatch(items: readonly BatchGenerationItem[]): Promise<BatchGenerationPlan> {
  validateItems(items);
  const studio = await readyStudio();
  const workspaceId = await cozyGeneration.ensureWorkspace();
  const requests = buildRequests(items, studio, workspaceId, new Map());
  const cozyPlan = await cozyGeneration.plan(requests);
  return {
    items: items.map((item, index) => ({
      key: item.key,
      providerId: requests[index]!.providerId,
      imageCount: item.count,
    })),
    totalImages: items.reduce((sum, item) => sum + item.count, 0),
    cozyPlan,
  };
}

/** Sends a saved receipt. An uncertain answer keeps it for a retry with the same identity. */
async function submitSaved(
  sessionId: string,
  target: BatchTarget,
  saved: CozyGenerationLink,
): Promise<CozyGenerationLink> {
  let latest = saved;
  try {
    const batch = await cozyGeneration.submit(saved.request);
    latest = updateCozyGenerationLink(saved, {
      batchId: batch.id,
      cozyWorkspaceId: batch.workspaceId,
      jobIds: batch.jobs.map((job) => job.id),
      status: batch.status,
      lastError: undefined,
    });
  } catch (failure) {
    const error = toCozyGenerationError(failure);
    latest = updateCozyGenerationLink(saved, {
      status:
        error.code === 'rejected' || error.code === 'invalid_request' ? 'rejected' : 'unknown',
      lastError: { code: error.code },
    });
  }
  await saveBatchLink(sessionId, target, latest);
  return latest;
}

async function generateCozyBatch(
  items: readonly BatchGenerationItem[],
): Promise<BatchGenerationReceipt> {
  validateItems(items);
  const studio = await readyStudio();
  const workspaceId = await cozyGeneration.ensureWorkspace();
  const sourceUrls = new Map<string, string | null>();
  for (const sessionId of new Set(items.map((item) => item.sessionId)))
    sourceUrls.set(sessionId, await sourceReferenceUrl(findSession(sessionId)));
  const requests = buildRequests(items, studio, workspaceId, sourceUrls);
  // Every receipt is saved before the first request goes out.
  const saved: CozyGenerationLink[] = [];
  for (const [index, item] of items.entries()) {
    const link = createCozyGenerationLink({
      promptId: targetId(item.target),
      analysisId: item.sessionId,
      request: requests[index]!,
    });
    await saveBatchLink(item.sessionId, item.target, link);
    saved.push(link);
  }
  const receipts: BatchGenerationReceipt['items'] = [];
  for (const [index, item] of items.entries())
    receipts.push({
      key: item.key,
      target: item.target,
      link: await submitSaved(item.sessionId, item.target, saved[index]!),
    });
  return { items: receipts };
}

/** Sends a saved receipt again with the same identity (after an uncertain answer). */
export function resubmitBatchLink(
  sessionId: string,
  target: BatchTarget,
  link: CozyGenerationLink,
) {
  if (link.batchId) return Promise.resolve(link);
  return submitSaved(sessionId, target, link);
}

/** One status read for a receipt: the batch state and the catalog images made so far. */
export async function observeBatchLink(
  sessionId: string,
  target: BatchTarget,
  link: CozyGenerationLink,
): Promise<void> {
  const batch = await cozyGeneration.batch(link.batchId ?? link.requestId);
  const page = await cozyGeneration.results(batch.workspaceId, batch.id);
  const merged = mergeCozyObservation(link, {
    requestId: link.requestId,
    batchId: batch.id,
    cozyWorkspaceId: batch.workspaceId,
    jobIds: batch.jobs.map((job) => job.id),
    status: batch.status,
    catalogImageIds: page.images.map((image) => image.id),
  });
  if (merged) await saveBatchLink(sessionId, target, merged);
}
