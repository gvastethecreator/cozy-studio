import { useEffect } from 'react';
import { create } from 'zustand';
import {
  createCozyGenerateRequest,
  createCozyGenerationLink,
  updateCozyGenerationLink,
  type CozyBatchStatus,
  type CozyErrorCode,
  type CozyGenerationLink,
} from '../domain/integrations/cozy';
import {
  cozyGeneration,
  toCozyGenerationError,
  type CozyProviderOption,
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
import type { Session, SessionReceipt, Workspace } from '../types';
import { t } from '../../../lib/i18n';
import { useSettingsStore } from './settingsStore';
import { useUIStore } from './uiStore';
import { useWorkspaceStore } from './workspaceStore';

/** Requests sent to Cozy at the same time when a batch goes out. */
const SUBMIT_CONCURRENCY = 4;

export type CozyStudioState =
  | { phase: 'checking' }
  | { phase: 'ready'; providers: readonly CozyProviderOption[]; defaultProviderId: string }
  | { phase: 'error'; code: CozyErrorCode };

export interface CozyObservation {
  readonly requestId: string;
  readonly batchId: string;
  readonly cozyWorkspaceId: string;
  readonly jobIds: readonly string[];
  readonly status: CozyBatchStatus;
  readonly catalogImageIds?: readonly string[];
}

/** A receipt and where it lives: on a prompt's card or on a piece. */
export interface ReceiptEntry {
  readonly sessionId: string;
  readonly target: BatchTarget;
  readonly link: CozyGenerationLink;
}

/**
 * Why a plan or a generation cannot start. The UI says it before anything is sent; the
 * store throws it (`BatchBlockedError`) when a call arrives anyway.
 */
export type BatchBlocker =
  | { code: 'studio_checking' }
  | { code: 'studio_unavailable' }
  | { code: 'nothing_selected' }
  | { code: 'no_prompt'; names: readonly string[] }
  | { code: 'too_many'; max: number }
  | { code: 'busy' }
  | { code: 'provider_missing' }
  | { code: 'provider_sign_in'; provider: string }
  | { code: 'provider_setup'; provider: string };

export class BatchBlockedError extends Error {
  constructor(readonly blocker: BatchBlocker) {
    super(`Generation cannot start: ${blocker.code}`);
    this.name = 'BatchBlockedError';
  }
}

/** The receipts could not be saved, so nothing was sent. */
export class ReceiptSaveError extends Error {
  constructor() {
    super('The generation receipts could not be saved.');
    this.name = 'ReceiptSaveError';
  }
}

/** What a failed plan, batch, retry or refresh tells the person. */
export type BatchFailure =
  | { kind: 'blocked'; blocker: BatchBlocker }
  | { kind: 'save' }
  | {
      kind: 'cozy';
      code: CozyErrorCode;
    };

export function describeBatchFailure(failure: unknown): BatchFailure {
  if (failure instanceof BatchBlockedError) return { kind: 'blocked', blocker: failure.blocker };
  if (failure instanceof ReceiptSaveError) return { kind: 'save' };
  return { kind: 'cozy', code: toCozyGenerationError(failure).code };
}

interface CozyStoreState extends BatchGenerationApi {
  studio: CozyStudioState;
  loadStudio: () => Promise<void>;
  /** A pick shown at once while `session.imageProviderId` is being saved. */
  sessionProviders: Readonly<Record<string, string>>;
  /** Saves the session's provider with `session.patch`; the next session starts with it. */
  setSessionProvider: (sessionId: string, providerId: string) => Promise<void>;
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

/**
 * One provider per session. The one picked in this session; otherwise the remembered one,
 * or Cozy's default, in that order, as long as it is ready. Otherwise Cozy's default with its real
 * state (never another provider, so a signed-out default shows its sign-in blocker).
 */
export function resolveSessionProvider(
  studio: CozyStudioState,
  picked: string | undefined,
  remembered: string | undefined,
): CozyProviderOption | null {
  if (studio.phase !== 'ready') return null;
  const { providers } = studio;
  const find = (id: string | undefined) =>
    id ? providers.find((provider) => provider.providerId === id) : undefined;
  const ready = (id: string | undefined) => {
    const provider = find(id);
    return provider?.state === 'ready' ? provider : undefined;
  };
  return (
    find(picked) ??
    ready(studio.defaultProviderId) ??
    find(studio.defaultProviderId) ??
    ready(remembered) ??
    providers[0] ??
    null
  );
}

/** The cause for a provider that cannot generate, or null when it can. */
export function providerBlocker(provider: CozyProviderOption | null): BatchBlocker | null {
  if (!provider) return { code: 'provider_missing' };
  if (provider.state === 'sign_in') return { code: 'provider_sign_in', provider: provider.label };
  if (provider.state === 'setup') return { code: 'provider_setup', provider: provider.label };
  return null;
}

export function studioBlocker(studio: CozyStudioState): BatchBlocker | null {
  if (studio.phase === 'checking') return { code: 'studio_checking' };
  if (studio.phase === 'error') return { code: 'studio_unavailable' };
  return null;
}

let loading: Promise<void> | null = null;
const imageProviderWrites = new Map<string, number>();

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
  sessionProviders: {},
  setSessionProvider: async (sessionId, providerId) => {
    const write = (imageProviderWrites.get(sessionId) ?? 0) + 1;
    imageProviderWrites.set(sessionId, write);
    set((state) => ({ sessionProviders: { ...state.sessionProviders, [sessionId]: providerId } }));
    const latest = () => imageProviderWrites.get(sessionId) === write;
    // The next session starts with the provider used last.
    if (useSettingsStore.getState().globalSettings.cozyProviderId !== providerId)
      useSettingsStore.getState().updateGlobalSettings({ cozyProviderId: providerId });
    try {
      await useWorkspaceStore
        .getState()
        .patchSession(sessionId, { set: { imageProviderId: providerId } });
    } catch (error) {
      if (latest())
        useUIStore.getState().addToast(t('promptWizard.client.choiceNotSaved'), 'error');
      throw error;
    } finally {
      // Only the newest pick may leave the optimistic state; an older save must not wipe it.
      if (latest()) {
        imageProviderWrites.delete(sessionId);
        set((state) => {
          const { [sessionId]: _saved, ...rest } = state.sessionProviders;
          return { sessionProviders: rest };
        });
      }
    }
  },
  planBatch: (items) => planCozyBatch(items),
  generateBatch: (items) => generateCozyBatch(items),
}));

/**
 * The source the batch bar and every prompt card read, so both show one provider.
 * `setProvider` is a no-op without a session.
 */
export function useSessionProvider(sessionId: string | null | undefined) {
  const studio = useCozyStore((state) => state.studio);
  const pending = useCozyStore((state) =>
    sessionId ? state.sessionProviders[sessionId] : undefined,
  );
  const saved = useWorkspaceStore((state) =>
    sessionId ? findSessionIn(state.workspaces, sessionId)?.imageProviderId : undefined,
  );
  const picked = pending ?? saved;
  const remembered = useSettingsStore((state) => state.globalSettings.cozyProviderId);
  useEffect(() => {
    if (useCozyStore.getState().studio.phase === 'checking')
      void useCozyStore.getState().loadStudio();
  }, []);
  const provider = resolveSessionProvider(studio, picked, remembered);
  return {
    studio,
    providers: studio.phase === 'ready' ? studio.providers : [],
    provider,
    /** Why generation cannot start with this provider, or null. */
    blocker: studioBlocker(studio) ?? providerBlocker(provider),
    setProvider: (providerId: string) => {
      if (sessionId)
        void useCozyStore
          .getState()
          .setSessionProvider(sessionId, providerId)
          .catch(() => undefined);
    },
  };
}

// --- Batches: one image is a batch of one ----------------------------------------------------

function findSessionIn(workspaces: readonly Workspace[], sessionId: string): Session | undefined {
  for (const workspace of workspaces)
    for (const session of workspace.sessions) if (session.id === sessionId) return session;
  return undefined;
}

function findSession(sessionId: string): Session | undefined {
  return findSessionIn(useWorkspaceStore.getState().workspaces, sessionId);
}

function targetId(target: BatchTarget) {
  return target.kind === 'result' ? target.resultId : target.elementId;
}

/** Every receipt of a session, newest last within each prompt or piece. */
export function receiptsOf(session: Session): ReceiptEntry[] {
  return [
    ...session.results.flatMap((result) =>
      (result.cozyGenerations ?? []).map((link) => ({
        sessionId: session.id,
        target: { kind: 'result', resultId: result.id } as BatchTarget,
        link,
      })),
    ),
    ...(session.elements ?? []).flatMap((element) =>
      element.generations.map((link) => ({
        sessionId: session.id,
        target: { kind: 'element', elementId: element.id } as BatchTarget,
        link,
      })),
    ),
  ];
}

/** The stored receipt with this identity, or null when its prompt or piece is gone. */
function storedReceipt(entry: ReceiptEntry): CozyGenerationLink | null {
  const session = findSession(entry.sessionId);
  if (!session) return null;
  const links =
    entry.target.kind === 'result'
      ? session.results.find(
          (result) => entry.target.kind === 'result' && result.id === entry.target.resultId,
        )?.cozyGenerations
      : session.elements?.find(
          (element) => entry.target.kind === 'element' && element.id === entry.target.elementId,
        )?.generations;
  return links?.find((link) => link.requestId === entry.link.requestId) ?? null;
}

/** Every receipt of a session goes in one `session.patch`, whatever the batch size. */
async function saveReceipts(entries: readonly ReceiptEntry[]): Promise<void> {
  const bySession = new Map<string, SessionReceipt[]>();
  for (const { sessionId, target, link } of entries) {
    const receipt: SessionReceipt =
      target.kind === 'result'
        ? { resultId: target.resultId, receipt: link }
        : { elementId: target.elementId, receipt: link };
    bySession.set(sessionId, [...(bySession.get(sessionId) ?? []), receipt]);
  }
  try {
    for (const [sessionId, receipts] of bySession)
      await useWorkspaceStore.getState().patchSession(sessionId, { receipts });
  } catch {
    throw new ReceiptSaveError();
  }
}

function validateItems(items: readonly BatchGenerationItem[]) {
  if (!items.length) throw new BatchBlockedError({ code: 'nothing_selected' });
  if (items.length > MAX_BATCH_ITEMS)
    throw new BatchBlockedError({ code: 'too_many', max: MAX_BATCH_ITEMS });
  const empty = items.filter((item) => !item.prompt.trim()).map((item) => item.key);
  if (empty.length) throw new BatchBlockedError({ code: 'no_prompt', names: empty });
  for (const item of items)
    if (!Number.isInteger(item.count) || item.count < 1 || item.count > MAX_IMAGES_PER_ITEM)
      throw new BatchBlockedError({ code: 'too_many', max: MAX_IMAGES_PER_ITEM });
}

async function readyStudio() {
  if (useCozyStore.getState().studio.phase !== 'ready') await useCozyStore.getState().loadStudio();
  const { studio } = useCozyStore.getState();
  const blocked = studioBlocker(studio);
  if (blocked || studio.phase !== 'ready')
    throw new BatchBlockedError(blocked ?? { code: 'studio_unavailable' });
  return studio;
}

function providerFor(
  item: BatchGenerationItem,
  studio: Extract<CozyStudioState, { phase: 'ready' }>,
) {
  const provider = item.providerId
    ? (studio.providers.find((candidate) => candidate.providerId === item.providerId) ?? null)
    : resolveSessionProvider(
        studio,
        useCozyStore.getState().sessionProviders[item.sessionId] ??
          findSession(item.sessionId)?.imageProviderId,
        useSettingsStore.getState().globalSettings.cozyProviderId,
      );
  const blocked = providerBlocker(provider);
  if (blocked || !provider) throw new BatchBlockedError(blocked ?? { code: 'provider_missing' });
  return provider;
}

/** The analyzed image goes as reference unless the session says no. */
function sourceReferenceUrl(session: Session | undefined) {
  const media = session?.media;
  if (!media || session?.useSourceReference === false || !media.mimeType.startsWith('image/'))
    return Promise.resolve(null);
  return cozyGeneration.importReference(media);
}

function buildRequests(
  items: readonly BatchGenerationItem[],
  studio: Extract<CozyStudioState, { phase: 'ready' }>,
  workspaceId: string,
  sourceUrls: ReadonlyMap<string, string | null>,
) {
  return items.map((item) => {
    const sourceUrl = sourceUrls.get(item.sessionId) ?? null;
    const provider = providerFor(item, studio);
    return createCozyGenerateRequest({
      prompt: item.prompt,
      providerId: provider.providerId,
      googleImageModel: provider.googleImageModel,
      workspaceId,
      aspectRatio: item.aspectRatio,
      imageSize: item.imageSize,
      count: item.count,
      referenceIds: item.referenceIds ?? [],
      referenceUrls: sourceUrl ? [sourceUrl] : [],
    });
  });
}

/** A plan saves nothing and uploads nothing: the source image is not part of it. */
async function planCozyBatch(items: readonly BatchGenerationItem[]): Promise<BatchGenerationPlan> {
  validateItems(items);
  const studio = await readyStudio();
  for (const item of items) providerFor(item, studio);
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
async function submitOne(saved: CozyGenerationLink): Promise<CozyGenerationLink> {
  try {
    const batch = await cozyGeneration.submit(saved.request);
    return updateCozyGenerationLink(saved, {
      batchId: batch.id,
      cozyWorkspaceId: batch.workspaceId,
      jobIds: batch.jobs.map((job) => job.id),
      status: batch.status,
      lastError: undefined,
    });
  } catch (failure) {
    const error = toCozyGenerationError(failure);
    return updateCozyGenerationLink(saved, {
      status:
        error.code === 'rejected' || error.code === 'invalid_request' ? 'rejected' : 'unknown',
      lastError: { code: error.code },
    });
  }
}

async function mapLimited<T, R>(
  list: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = Array.from({ length: list.length });
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const index = next++;
      results[index] = await run(list[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return results;
}

/** Sends saved receipts and saves every answer in one write per session. */
async function submitEntries(entries: readonly ReceiptEntry[]): Promise<ReceiptEntry[]> {
  const sent = await mapLimited(entries, SUBMIT_CONCURRENCY, async (entry) => ({
    ...entry,
    link: await submitOne(entry.link),
  }));
  await saveReceipts(sent);
  return sent;
}

async function generateCozyBatch(
  items: readonly BatchGenerationItem[],
): Promise<BatchGenerationReceipt> {
  validateItems(items);
  const studio = await readyStudio();
  for (const item of items) providerFor(item, studio);
  const workspaceId = await cozyGeneration.ensureWorkspace();
  const sourceUrls = new Map<string, string | null>();
  for (const sessionId of new Set(items.map((item) => item.sessionId)))
    sourceUrls.set(sessionId, await sourceReferenceUrl(findSession(sessionId)));
  const requests = buildRequests(items, studio, workspaceId, sourceUrls);
  const saved = items.map((item, index) => ({
    key: item.key,
    entry: {
      sessionId: item.sessionId,
      target: item.target,
      link: createCozyGenerationLink({
        promptId: targetId(item.target),
        analysisId: item.sessionId,
        request: requests[index]!,
      }),
    } satisfies ReceiptEntry,
  }));
  // Every receipt is saved before the first request goes out. A prompt or piece deleted
  // meanwhile keeps no receipt, so its request is not sent.
  await saveReceipts(saved.map(({ entry }) => entry));
  const kept = saved.filter(({ entry }) => storedReceipt(entry));
  const sent = await submitEntries(kept.map(({ entry }) => entry));
  return {
    items: sent.map((entry, index) => ({
      key: kept[index]!.key,
      target: entry.target,
      link: entry.link,
    })),
  };
}

/** Sends unconfirmed receipts again with the same identity (after an uncertain answer). */
export async function retryReceipts(entries: readonly ReceiptEntry[]): Promise<void> {
  const unsent = entries.filter((entry) => !entry.link.batchId);
  if (unsent.length) await submitEntries(unsent);
}

/**
 * One status read per receipt: the batch state and, once Cozy may have made images, its catalog
 * images. Every change is saved in one write per session; nothing is written when nothing changed.
 */
export async function refreshReceipts(entries: readonly ReceiptEntry[]): Promise<void> {
  const reads = await Promise.allSettled(
    entries.map(async (entry) => {
      const batch = await cozyGeneration.batch(entry.link.batchId ?? entry.link.requestId);
      const page =
        batch.status === 'queued'
          ? null
          : await cozyGeneration.results(batch.workspaceId, batch.id);
      return { entry, batch, page };
    }),
  );
  const changed: ReceiptEntry[] = [];
  for (const read of reads) {
    if (read.status !== 'fulfilled') continue;
    const { entry, batch, page } = read.value;
    const current = storedReceipt(entry);
    if (!current) continue;
    const merged = mergeCozyObservation(current, {
      requestId: current.requestId,
      batchId: batch.id,
      cozyWorkspaceId: batch.workspaceId,
      jobIds: batch.jobs.map((job) => job.id),
      status: batch.status,
      ...(page ? { catalogImageIds: page.images.map((image) => image.id) } : {}),
    });
    if (merged) changed.push({ ...entry, link: merged });
  }
  if (changed.length) await saveReceipts(changed);
  const failed = reads.filter((read) => read.status === 'rejected');
  // A read that could not reach Cozy at all is an error; a partial one waits for the next event.
  if (failed.length && failed.length === reads.length) throw failed[0]!.reason;
}
